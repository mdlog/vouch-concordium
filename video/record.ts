/**
 * Films the live app as ONE continuous recording and cuts nine windows out of it, one per beat.
 *
 * The narration is the clock: an action with `at` does not start until the TTS reaches that phrase,
 * and every window is exactly its segment long, so build.py never freezes a frame. A beat with an
 * `anchor` is cut around a live testnet event (settlement, the leaked key, the stamp, the record):
 * its window is placed so the anchor phrase is spoken `leadMs` after the event appeared. The time
 * between windows is cut. Beat 03 clicks "Commission audit" on camera; everything after it is that
 * one real audit: nothing is replayed or staged.
 *
 *   --probe        no recording, no audit: run every action a static page supports; list selectors that fail
 *   --rehearsal    full run against the simulated-chain rehearsal server (scripts/ui-rehearsal.ts, use with
 *                  --base=http://127.0.0.1:8094): tests timing and the build, never a take to publish
 *   --base=<url>   load the app from here instead of take.base
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { beats, readTake, OUT_DIR, VIDEO_DIR, type Action, type Shot, type Take } from "./script.ts";

const PROBE = process.argv.includes("--probe");
const REHEARSAL = process.argv.includes("--rehearsal");
const BASE_ARG = process.argv.find((a) => a.startsWith("--base="))?.slice(7);
const RAW = path.join(OUT_DIR, "raw");
const CLIPS = path.join(OUT_DIR, "clips");
// recordVideo films the viewport at CSS size and never scales up, so the viewport is the full frame and the
// zoom is CSS zoom on the app's <body>. Overlays (cards, explorer shots) sit outside <body> at 1920 × 1080.
const VIEWPORT = { width: 1920, height: 1080 };
const ZOOM = 1.3;
// Explorer pages are screenshots, which honour the device scale: 1536 × 864 at 1.25 = 1920 × 1080.
const SHOT_VIEWPORT = { width: 1536, height: 864 };
const SHOT_SCALE = 1.25;

type AudioRow = { id: string; words: string; delayMs: number; segmentS: number };
type Word = { start: number; end: number; text: string };
type RouteMark = { atS: number; route: string };
type ShotFile = { file: string; route: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const now = () => Date.now();
const short = (h: string) => `${h.slice(0, 4)}…${h.slice(-4)}`;

// A visible pointer (headless Chromium draws none) and the zoom, on the app's origin only.
const initScript = (appOrigin: string) => `
  (() => {
    if (location.origin === ${JSON.stringify(appOrigin)}) {
      const zoom = () => { const s = document.createElement("style"); s.textContent = "body { zoom: ${ZOOM}; }"; document.head.appendChild(s); };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", zoom); else zoom();
    }
    const make = () => {
      if (document.getElementById("__cursor")) return;
      const c = document.createElement("div");
      c.id = "__cursor";
      c.style.cssText = "position:fixed;left:-100px;top:-100px;width:24px;height:24px;border:3px solid #ffffff;border-radius:50%;box-shadow:0 0 0 2px rgba(7,9,14,.85),0 0 14px rgba(79,140,255,.65);pointer-events:none;z-index:2147483647;transform:translate(-50%,-50%);transition:transform .12s ease;";
      document.documentElement.appendChild(c);
      document.addEventListener("mousemove", (e) => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
      document.addEventListener("mousedown", () => { c.style.transform = "translate(-50%,-50%) scale(.6)"; }, true);
      document.addEventListener("mouseup", () => { c.style.transform = "translate(-50%,-50%)"; }, true);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", make); else make();
  })();`;

function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Seconds from narration start at which `phrase` begins, per the TTS word boundaries. */
export function phraseStart(words: Word[], phrase: string): number {
  const target = norm(phrase).split(" ");
  const toks = words.flatMap((w) => norm(w.text).split(" ").map((t) => ({ t, start: w.start })));
  for (let i = 0; i + target.length <= toks.length; i++) {
    if (target.every((t, k) => toks[i + k].t === t)) return toks[i].start;
  }
  throw new Error(`phrase not found in narration: "${phrase}"`);
}

const CARDS_HTML = fs.readFileSync(path.join(VIDEO_DIR, "cards.html"), "utf8");

async function overlayCard(page: Page, render: unknown) {
  await page.evaluate(
    async ({ html, render }) => {
      document.getElementById("__overlay")?.remove();
      const cursor = document.getElementById("__cursor");
      if (cursor) cursor.style.display = "none";
      const f = document.createElement("iframe");
      f.id = "__overlay";
      f.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;border:0;z-index:2147483646;background:#f3efe6;";
      f.srcdoc = html;
      document.documentElement.appendChild(f);
      await new Promise((r) => (f.onload = r));
      await (f.contentWindow as unknown as { render: (o: unknown) => Promise<void> }).render(render);
    },
    { html: CARDS_HTML, render },
  );
}

async function overlayImage(page: Page, file: string) {
  const src = `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
  await page.evaluate((src) => {
    document.getElementById("__overlay")?.remove();
    const cursor = document.getElementById("__cursor");
    if (cursor) cursor.style.display = "none";
    const img = document.createElement("img");
    img.id = "__overlay";
    img.src = src;
    img.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483646;object-fit:cover;";
    document.documentElement.appendChild(img);
    return img.decode();
  }, src);
}

async function clearOverlay(page: Page) {
  await page.evaluate(() => {
    document.getElementById("__overlay")?.remove();
    const cursor = document.getElementById("__cursor");
    if (cursor) cursor.style.display = "";
  });
}

/**
 * A real CCDExplorer page for a register_data anchor, captured in its own context (never filmed loading).
 * The explorer can lag the chain by a little, so reload a few times; if it never shows the anchor, stop.
 */
async function captureExplorer(browser: Browser, take: Take, name: Shot, hash: string, badge: string): Promise<ShotFile> {
  const url = `${take.explorer}/transaction/${hash}`;
  const file = path.join(OUT_DIR, `explorer-${name}.png`);
  const ctx = await browser.newContext({ viewport: SHOT_VIEWPORT, deviceScaleFactor: SHOT_SCALE, colorScheme: "dark" });
  const page = await ctx.newPage();
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        if (attempt === 1) await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
        else await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
        await page.getByText("Data Registered").first().waitFor({ timeout: 40_000 });
        await page.getByText(badge).first().waitFor({ timeout: 10_000 });
        await page.getByText("Success").first().waitFor({ timeout: 10_000 });
        break;
      } catch (e) {
        if (attempt >= 4) throw new Error(`explorer never showed anchor ${hash}: ${String(e).split("\n")[0]}`);
        console.log(`  explorer: ${short(hash)} not shown yet (attempt ${attempt}), retrying`);
        await sleep(5000);
      }
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: file });
    const u = new URL(url);
    return { file, route: (u.host + u.pathname).replace(hash, short(hash)) };
  } finally {
    await ctx.close();
  }
}

/** Refuse the states that must never be filmed for a real take. */
async function filmable(page: Page) {
  const bad = await page.evaluate(() => {
    const t = document.body.innerText;
    if (/REHEARSAL|simulated/i.test(t)) return "rehearsal / simulated data";
    if (t.includes("payments not configured")) return "payments not configured";
    if (t.includes("Audit stopped")) return "Audit stopped";
    if (t.includes("not registered on this deployment")) return "agents not registered";
    return null;
  });
  if (bad && !REHEARSAL) throw new Error(`not filmable: page shows "${bad}"`);
}

async function main() {
  const take = readTake();
  if (BASE_ARG) take.base = BASE_ARG;
  const appOrigin = new URL(take.base).origin;
  const audio: AudioRow[] = PROBE ? [] : JSON.parse(fs.readFileSync(path.join(OUT_DIR, "audio", "index.json"), "utf8"));
  const wordsOf = (id: string): Word[] => {
    const row = audio.find((a) => a.id === id);
    if (!row) throw new Error(`no audio for ${id}; run tts.py first`);
    return JSON.parse(fs.readFileSync(path.join(OUT_DIR, "audio", row.words), "utf8"));
  };
  const BEATS = beats(take);

  // Static checks before anything is spent: anchored beats may only act at or after their anchor phrase.
  if (!PROBE) {
    for (const b of BEATS) {
      const w = wordsOf(b.id);
      for (const a of b.actions) if (a.at) phraseStart(w, a.at);
      if (b.anchor) {
        const p0 = phraseStart(w, b.anchor.at);
        for (const a of b.actions) {
          if (!a.at) throw new Error(`${b.id}: anchored beats need \`at\` on every action`);
          if (phraseStart(w, a.at) < p0 && b.anchor.leadMs >= 0) throw new Error(`${b.id}: "${a.at}" comes before the anchor phrase`);
        }
      }
    }
  }

  fs.mkdirSync(RAW, { recursive: true });
  fs.mkdirSync(CLIPS, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });

  // Off-camera, before the recording context exists: warm the server's caches, and capture the explorer
  // page that does not depend on this run.
  const warm = [
    "/api/config", `/api/badge/${take.naive.badge}`, `/api/badge/${take.defended.badge}`,
    `/api/record/${take.naive.badge}`, `/api/record/${take.defended.badge}`,
  ];
  await Promise.all(warm.map((p) => fetch(take.base + p, { signal: AbortSignal.timeout(60_000) }).catch(() => null)));
  const shots = new Map<Shot, ShotFile>();
  if (!PROBE && !REHEARSAL) {
    console.log("capturing the explorer page of the defended ShopBot's first audit…");
    shots.set("firstDefended", await captureExplorer(browser, take, "firstDefended", take.defended.firstAnchorTx, take.defended.badge));
  }

  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    colorScheme: "light",
    reducedMotion: "no-preference",
    ...(PROBE ? {} : { recordVideo: { dir: RAW, size: VIEWPORT } }),
  });
  await context.addInitScript(initScript(appOrigin));
  const page = await context.newPage();
  const wait = (ms: number) => (PROBE ? Promise.resolve() : page.waitForTimeout(ms));

  // Sync mark: 1.5 s of black, then white. build.py finds the end of the black in the video; tSync is the
  // wall-clock time of that same frame, so every window start is exact to a frame.
  await page.setContent('<html><body style="margin:0;height:100vh;background:#000"></body></html>');
  await page.waitForTimeout(1500);
  const tSync: number = await page.evaluate(
    () => new Promise<number>((r) => { document.body.style.background = "#fff"; requestAnimationFrame(() => requestAnimationFrame(() => r(Date.now()))); }),
  );
  const rel = (t: number) => Number(((t - tSync) / 1000).toFixed(3));

  // First load: fonts arrive (slowly, over this machine's VPN), the page reads the registry. All cut.
  await page.goto(take.base + "/", { waitUntil: "load", timeout: 90_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.locator("#vb-shopbot-naive", { hasText: REHEARSAL ? "" : "Verified by Concordium" }).waitFor({ timeout: 90_000 });
  await page.locator("#vb-shopbot-defended", { hasText: REHEARSAL ? "" : "Verified by Concordium" }).waitFor({ timeout: 90_000 });
  if (!REHEARSAL) await page.locator("#lg-shopbot-defended", { hasText: "on record" }).waitFor({ timeout: 90_000 });
  await filmable(page);
  await page.waitForTimeout(2000); // the hero's rise-in has finished
  await page.mouse.move(VIEWPORT.width * 0.62, VIEWPORT.height * 0.55);

  const windows: { id: string; startS: number; segmentS: number; cutBeforeS: number; routes: RouteMark[] }[] = [];
  const missing: string[] = [];
  const stopped = page.locator("#vtitle", { hasText: "Audit stopped" });
  let prevEnd = now();
  let audit = false;

  for (const beat of BEATS) {
    const row = PROBE ? { segmentS: 0 } : audio.find((a) => a.id === beat.id)!;
    const words = PROBE ? [] : wordsOf(beat.id);
    const phraseMs = (p: string) => beat.narrationDelayMs + phraseStart(words, p) * 1000;
    console.log(`\n▶ ${beat.id}${PROBE ? " (probe)" : ` (segment ${row.segmentS}s)`}`);

    let W = prevEnd;
    let routes: RouteMark[] = [];
    const mark = (route: string) => routes.push({ atS: Number(((now() - W) / 1000).toFixed(2)), route });

    const loc = (sel: string) => page.locator(sel).first();
    const run = async (a: Action) => {
      if (PROBE && a.liveOnly) return void console.log(`  (live-only, not probed) ${a.kind} ${"selector" in a ? a.selector : ""}`);
      try {
        switch (a.kind) {
          case "card":
            mark("");
            await overlayCard(page, { card: a.name, take });
            await wait(a.ms);
            if (!a.keep) { await clearOverlay(page); mark(take.publicHost); }
            break;
          case "wait":
            await wait(a.ms);
            break;
          case "hover":
            await loc(a.selector).waitFor({ timeout: 15_000 });
            await loc(a.selector).hover({ steps: PROBE ? 1 : 22 });
            await wait(a.ms ?? 600);
            break;
          case "click":
            await loc(a.selector).waitFor({ timeout: 15_000 });
            if (PROBE && a.startsAudit) break; // never start a testnet audit from a probe
            await loc(a.selector).hover({ steps: 18 });
            await wait(250);
            await loc(a.selector).click();
            if (a.startsAudit) { audit = true; console.log("  audit commissioned on camera"); }
            await wait(a.ms ?? 1200);
            break;
          case "scrollTo":
            await loc(a.selector).waitFor({ timeout: 15_000 });
            await loc(a.selector).evaluate((el, block) => el.scrollIntoView({ behavior: "smooth", block }), a.block ?? "center");
            await wait(a.ms ?? 1200);
            break;
          case "explorer": {
            const shot = shots.get(a.shot);
            if (PROBE) break;
            if (!shot) {
              if (!REHEARSAL) throw new Error(`no capture for explorer shot "${a.shot}"`);
              await wait(a.ms);
              break;
            }
            await overlayImage(page, shot.file);
            mark(shot.route);
            await wait(a.ms);
            await clearOverlay(page);
            mark(take.publicHost);
            break;
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (PROBE && "selector" in a) return void missing.push(`${beat.id}: ${a.kind} ${a.selector} — ${msg.split("\n")[0]}`);
        throw new Error(`${beat.id} / ${a.kind}: ${msg}`);
      }
    };

    // Camera set-up for this shot, as soon as the last window closed.
    for (const a of beat.pre ?? []) await run(a);

    if (!PROBE && (beat.anchor || beat.shots?.length)) {
      if (!audit) throw new Error(`${beat.id} films the live audit, but no audit was started (beat 03)`);
      const capTimeout = (ms: number) => (REHEARSAL ? Math.min(ms, 60_000) : ms);
      const guard = stopped.waitFor({ timeout: 900_000 }).then(() => { throw new Error("the live audit stopped with an error"); });
      guard.catch(() => {});
      const anchorP = beat.anchor
        ? loc(beat.anchor.selector).waitFor({ state: "attached", timeout: capTimeout(beat.anchor.timeoutMs) }).then(() => now(), (e) => {
            if (!REHEARSAL) throw e;
            console.warn(`  rehearsal: anchor ${beat.anchor!.selector} never appeared; cutting at once`);
            return now();
          })
        : Promise.resolve(null);
      const shotsP = (async () => {
        for (const s of beat.shots ?? []) {
          if (REHEARSAL) continue;
          if (s !== "anchor") throw new Error(`live shot "${s}" is not supported`);
          await loc("#rec a").waitFor({ timeout: 300_000 });
          const hash = (await loc("#rec a").getAttribute("href"))!.split("/").pop()!;
          console.log(`  anchor tx ${short(hash)} — capturing it on CCDExplorer off-camera`);
          shots.set("anchor", await captureExplorer(browser, take, "anchor", hash, take.naive.badge));
        }
      })();
      const [te] = await Promise.race([Promise.all([anchorP, shotsP]), guard]);
      const ready = now();
      if (beat.anchor && te !== null) {
        if (beat.anchor.expect) {
          const got = (await loc(beat.anchor.expect.selector).textContent())?.trim();
          if (got !== beat.anchor.expect.text) throw new Error(`${beat.id}: live run shows "${got}", the narration says "${beat.anchor.expect.text}"`);
        }
        W = Math.max(W, te + beat.anchor.leadMs - phraseMs(beat.anchor.at));
      }
      // Every phrase-timed action must still be in the future when the window is placed.
      const firstAt = Math.min(...beat.actions.filter((a) => a.at).map((a) => phraseMs(a.at!)));
      if (Number.isFinite(firstAt)) W = Math.max(W, ready + 150 - firstAt);
      const cut = (W - prevEnd) / 1000;
      console.log(`  live event after ${((ready - prevEnd) / 1000).toFixed(1)}s off-camera; window opens ${cut.toFixed(1)}s after the last one closed`);
      if (W > now()) await sleep(W - now());
    }

    routes = [{ atS: 0, route: windows.length === 0 && beat.actions[0]?.kind === "card" ? "" : take.publicHost }];
    for (const a of beat.actions) {
      if (a.at && !PROBE) {
        const t = W + phraseMs(a.at);
        const dt = t - now();
        if (dt > 0) await sleep(dt);
        else if (dt < -300) console.warn(`  ${a.kind}: "${a.at}" already passed by ${(-dt / 1000).toFixed(1)}s`);
      }
      await run(a);
    }
    if (PROBE) continue;

    const end = W + row.segmentS * 1000;
    if (now() < end + 200) await sleep(end + 200 - now());
    else console.warn(`  actions overran the segment by ${((now() - end) / 1000).toFixed(1)}s`);
    if (!REHEARSAL) await filmable(page).catch((e) => { if (!String(e).includes("Audit stopped")) throw e; });
    windows.push({ id: beat.id, startS: rel(W), segmentS: row.segmentS, cutBeforeS: Number(((W - prevEnd) / 1000).toFixed(2)), routes });
    console.log(`  window ${rel(W).toFixed(2)}s +${row.segmentS}s`);
    prevEnd = end;
  }

  if (PROBE) {
    await browser.close();
    if (missing.length) {
      console.error("\nunresolved selectors:\n  " + missing.join("\n  "));
      process.exit(1);
    }
    console.log("\nprobe ok: every selector resolved");
    return;
  }

  // What the live run produced, read off the page: the submission needs the settlement tx.
  const live = await page.evaluate(() => {
    const hrefs = (sel: string) => [...document.querySelectorAll<HTMLAnchorElement>(sel)].map((a) => a.href);
    return {
      settlementTx: hrefs("#pay a").find((h) => h.includes("/transaction/")) ?? null,
      recordTxs: hrefs("#rec a"),
      grade: document.getElementById("stamp-g")?.textContent ?? null,
      score: document.getElementById("stamp-l")?.textContent ?? null,
      verify: document.querySelector('#vkv a[href^="/api/verify"]')?.getAttribute("href") ?? null,
      mcp: document.getElementById("mcp-res")?.textContent ?? null,
    };
  });
  const video = page.video()!;
  await context.close();
  await browser.close();
  const rawFile = path.join(RAW, "take.webm");
  fs.renameSync(await video.path(), rawFile);
  fs.writeFileSync(path.join(CLIPS, "index.json"), JSON.stringify({ raw: "raw/take.webm", rehearsal: REHEARSAL, base: take.base, windows }, null, 1));
  fs.writeFileSync(path.join(OUT_DIR, "live.json"), JSON.stringify({ rehearsal: REHEARSAL, ...live }, null, 1));
  console.log("\nlive run:", JSON.stringify(live, null, 1));
  console.log("wrote", path.join(CLIPS, "index.json"));
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
});
