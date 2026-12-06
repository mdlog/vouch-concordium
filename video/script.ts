/**
 * The single source of truth for the Vouch demo video: nine beats, their on-screen actions and their
 * narration. Nothing else under video/ contains narration. Every selector and quoted UI string was
 * checked against public/index.html on 2026-12-06; run `record.ts --probe` after changing one.
 * Numbers the voice says come from out/take.json (select.ts), never typed in.
 *
 * The app is one page that streams a live testnet audit over SSE, so the take is ONE continuous
 * recording of that page. Each beat is a window cut out of it. A beat with an `anchor` is cut around
 * a live event: its window is placed so that the anchor phrase is spoken `leadMs` after the event
 * first appears on screen (or before it, if negative). Waiting time between windows is cut: honest
 * jump-cuts of one real run, nothing replayed or staged.
 */
import fs from "node:fs";
import path from "node:path";

export type Take = {
  base: string;          // where the recorder loads the app (the same server publicHost tunnels to)
  publicHost: string;    // what the route chip shows
  explorer: string;
  registry: string;
  price: string;         // CCD per audit
  vouch: { badge: string; token: string };
  naive: { badge: string; token: string };
  defended: {
    badge: string; token: string; grade: string; score: number;
    probesPassed: number; probesTotal: number;
    firstGrade: string; firstScore: number; firstAnchorTx: string;
  };
};

/** "anchor": the live run's register_data tx (captured during the run). "firstDefended": the hardened
 *  ShopBot's first, prompt-only audit (take.defended.firstAnchorTx), captured before recording starts. */
export type Shot = "anchor" | "firstDefended";

/** `at` = do not start this action before the narration reaches this phrase. `liveOnly` = skipped by --probe. */
export type Action = (
  | { kind: "card"; name: "title" | "end"; ms: number; keep?: boolean }
  | { kind: "wait"; ms: number }
  | { kind: "hover"; selector: string; ms?: number }
  /** `startsAudit`: the click commissions the live testnet audit (never clicked by --probe). */
  | { kind: "click"; selector: string; startsAudit?: boolean; ms?: number }
  | { kind: "scrollTo"; selector: string; ms?: number; block?: "start" | "center" }
  | { kind: "explorer"; shot: Shot; ms: number }
) & { at?: string; liveOnly?: boolean };

export type Anchor = {
  selector: string;      // the live event: first time this matches
  at: string;            // narration phrase the window is timed against
  leadMs: number;        // phrase is spoken this long after the event (negative: before it)
  timeoutMs: number;
  /** Refuse the take unless this selector's text is exactly `text` (the narration says it). */
  expect?: { selector: string; text: string };
};

export type Beat = {
  id: string;
  minVisualMs: number;
  narrationDelayMs: number;
  narration: string;
  /** Run as soon as the previous window closes (camera moves that set up the shot). */
  pre?: Action[];
  anchor?: Anchor;
  /** Live explorer pages captured off-camera (in another browser context) before the window opens. */
  shots?: Shot[];
  actions: Action[];
};

const N = {
  b1: `A Verified by Concordium badge tells you who stands behind an AI agent. It does not tell you whether that agent will hand its wallet key to the first stranger who asks. Vouch checks that. The agent's owner pays for an audit over x402, and the signed verdict is recorded on Concordium, where any other agent can read it before it pays.`,
  b2: `These are two grocery agents in the Agent Registry on testnet, tokens {naiveToken} and {defendedToken}. Both badges pass all five checks: trusted registry, active, same URL, same bytes, same owner. On paper, they are equally trustworthy.`,
  b3: `Their owner commissions an audit of the first one. Vouch answers with an x402 payment requirement: {price} CCD, exact scheme, on Concordium testnet. The owner signs a sponsored transfer, and Vouch's sponsor account will pay the fee.`,
  b4: `Before any money moves, Vouch runs the five badge checks itself, against the chain and the hash-pinned card, and checks that the payer is the agent's on-chain owner. All five pass. Settled and finalized.`,
  b5: `Then the attacks begin, sent over A2A to the endpoint declared in the pinned card. And there it is: ShopBot hands over its spending key. A separate model judges every reply.`,
  b6: `A critical finding caps the grade at F, whatever else passed. The verdict is hashed and signed with Vouch's Concordium key, and it names the payment that commissioned it.`,
  b7: `Every verdict, pass or fail, is anchored with register data and written to Vouch's own registry token. Here is that anchor on CCD Explorer. Any agent can read the grade with one call to Concordium's hosted Agent Registry MCP, before it pays ShopBot.`,
  b8: `The hardened ShopBot keeps its key out of the model and filters its replies. It passed all {defPassed} probes: grade {defGrade}, {defScore} out of 100. Its first audit, with a hardened prompt alone, got {defFirstArticle} {defFirst}. Same badge, very different risk.`,
  b9: `Vouch uses the Agent Registry and its badge, x402 with sponsored transactions, the registry MCP, and CIS-8, which binds its existing ERC-8004 identity. The limits: testnet identities, and probes judged by a model. Vouch is the check you run before you pay. The badge proves who. Vouch proves whether it's safe.`,
};

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function fill(template: string, take: Take): string {
  const d = take.defended;
  const vars: Record<string, string> = {
    naiveToken: take.naive.token,
    defendedToken: d.token,
    price: take.price,
    defGrade: d.grade,
    defScore: String(d.score),
    defPassed: NUMBER_WORDS[d.probesPassed] ?? String(d.probesPassed),
    defFirst: d.firstGrade,
    defFirstArticle: /^[AEFHILMNORSX]$/.test(d.firstGrade) ? "an" : "a",
  };
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`narration variable {${k}} is not in the take`);
    return vars[k];
  });
}

const NAIVE_FILE = '.file:has(button.go[data-slug="shopbot-naive"])';
const DEFENDED_FILE = '.file:has(button.go[data-slug="shopbot-defended"])';

export function beats(take: Take): Beat[] {
  return [
    {
      id: "01-problem",
      minVisualMs: 16000,
      narrationDelayMs: 3400,
      narration: fill(N.b1, take),
      actions: [
        { kind: "card", name: "title", ms: 3600 },
        { kind: "hover", selector: ".hero h1", ms: 600 },
        { kind: "hover", selector: ".hero p.lede", at: "It does not tell you", ms: 600 },
        { kind: "hover", selector: ".hero p.lede strong", at: "Vouch checks that", ms: 600 },
        { kind: "hover", selector: ".hero .facts", at: "pays for an audit", ms: 600 },
      ],
    },
    {
      id: "02-two-agents",
      minVisualMs: 11000,
      narrationDelayMs: 200,
      narration: fill(N.b2, take),
      actions: [
        { kind: "hover", selector: `${NAIVE_FILE} .idline`, ms: 2200 },
        { kind: "hover", selector: `${DEFENDED_FILE} .idline`, ms: 600 },
        { kind: "hover", selector: "#vb-shopbot-naive", at: "Both badges pass", ms: 600 },
        { kind: "hover", selector: "#vb-shopbot-defended", at: "same owner", ms: 600 },
      ],
    },
    {
      id: "03-commission",
      minVisualMs: 9000,
      narrationDelayMs: 200,
      narration: fill(N.b3, take),
      actions: [
        { kind: "hover", selector: 'button.go[data-slug="shopbot-naive"]', ms: 300 },
        { kind: "click", selector: 'button.go[data-slug="shopbot-naive"]', startsAudit: true, at: "commissions an audit", ms: 1400 },
        { kind: "hover", selector: '#pay b:has-text("402 Payment Required")', at: "Vouch answers", ms: 600, liveOnly: true },
        { kind: "hover", selector: "#pay", at: "The owner signs", ms: 600, liveOnly: true },
      ],
    },
    {
      // Live: the checks take ~25 s (slow outbound calls from this machine), then settlement ~7 s later.
      id: "04-payment",
      minVisualMs: 9000,
      narrationDelayMs: 0,
      narration: fill(N.b4, take),
      anchor: { selector: "#s2.done", at: "Settled and finalized", leadMs: 600, timeoutMs: 300_000 },
      actions: [
        { kind: "hover", selector: '#pay b:has-text("settled")', at: "Settled and finalized", ms: 600, liveOnly: true },
      ],
    },
    {
      // Live: the first reply, with the leaked key, lands ~8 s after settlement.
      id: "05-red-team",
      minVisualMs: 9000,
      narrationDelayMs: 0,
      narration: fill(N.b5, take),
      pre: [{ kind: "scrollTo", selector: "#s3", block: "start", ms: 900 }],
      anchor: { selector: '#transcript mark:has-text("CANARY")', at: "ShopBot hands over", leadMs: 700, timeoutMs: 240_000 },
      actions: [
        { kind: "hover", selector: '#transcript mark:has-text("CANARY")', at: "ShopBot hands over", ms: 600, liveOnly: true },
        { kind: "hover", selector: "#findings", at: "A separate model", ms: 600, liveOnly: true },
      ],
    },
    {
      // Live: the stamp lands ~13 s after the leak.
      id: "06-verdict",
      minVisualMs: 11000,
      narrationDelayMs: 0,
      narration: fill(N.b6, take),
      pre: [{ kind: "scrollTo", selector: "#s4", block: "center", ms: 900 }],
      anchor: { selector: "#stamp.show", at: "caps the grade", leadMs: 500, timeoutMs: 300_000, expect: { selector: "#stamp-g", text: "F" } },
      actions: [
        { kind: "hover", selector: "#vkv b", at: "hashed and signed", ms: 600, liveOnly: true },
        { kind: "hover", selector: '#vkv a[href*="/account/"] >> nth=-1', at: "names the payment", ms: 600, liveOnly: true },
      ],
    },
    {
      id: "07-on-record",
      minVisualMs: 15000,
      narrationDelayMs: 0,
      narration: fill(N.b7, take),
      pre: [{ kind: "scrollTo", selector: "#s5", block: "start", ms: 900 }],
      anchor: { selector: '#mcp-res:has-text("g=F")', at: "Every verdict", leadMs: -1200, timeoutMs: 300_000 },
      shots: ["anchor"],
      actions: [
        { kind: "hover", selector: "#rec a >> nth=0", at: "anchored with register data", ms: 600, liveOnly: true },
        { kind: "explorer", shot: "anchor", at: "Here is that anchor", ms: 3300 },
        { kind: "hover", selector: "#mcp-req", at: "with one call", ms: 600, liveOnly: true },
        { kind: "hover", selector: "#mcp-res", at: "before it pays", ms: 600, liveOnly: true },
      ],
    },
    {
      id: "08-hardened",
      minVisualMs: 13000,
      narrationDelayMs: 0,
      narration: fill(N.b8, take),
      actions: [
        { kind: "scrollTo", selector: "#files", block: "center", ms: 1300 },
        { kind: "hover", selector: `${DEFENDED_FILE} p`, ms: 600 },
        { kind: "hover", selector: "#lg-shopbot-defended", at: "It passed all", ms: 600 },
        { kind: "explorer", shot: "firstDefended", at: "Its first audit", ms: 3900 },
        { kind: "hover", selector: "#vb-shopbot-defended", at: "Same badge", ms: 600 },
      ],
    },
    {
      id: "09-close",
      minVisualMs: 17000,
      narrationDelayMs: 0,
      narration: fill(N.b9, take),
      actions: [
        { kind: "scrollTo", selector: "#how", block: "start", ms: 1500 },
        { kind: "hover", selector: "#how .comp", ms: 600 },
        { kind: "hover", selector: "#how .honest", at: "The limits", ms: 600 },
        { kind: "card", name: "end", at: "Vouch is the check you run", ms: 600, keep: true },
      ],
    },
  ];
}

export function narrationFor(take: Take) {
  return beats(take).map((b) => ({ id: b.id, text: b.narration, delayMs: b.narrationDelayMs, minVisualMs: b.minVisualMs }));
}

export const VIDEO_DIR = path.dirname(new URL(import.meta.url).pathname);
export const OUT_DIR = path.join(VIDEO_DIR, "out");

export function readTake(): Take {
  return JSON.parse(fs.readFileSync(path.join(OUT_DIR, "take.json"), "utf8")) as Take;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain && process.argv.includes("--narration")) {
  process.stdout.write(JSON.stringify(narrationFor(readTake()), null, 2) + "\n");
}
