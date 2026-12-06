/**
 * Reads every number the narration says from the live deployment and the chain, and writes out/take.json.
 * Refuses to write a take the narration would contradict.
 *
 *   node --experimental-strip-types video/select.ts [--base=http://127.0.0.1:8093]
 */
import fs from "node:fs";
import path from "node:path";
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs";
import { TransactionHash } from "@concordium/web-sdk";
import { OUT_DIR, type Take } from "./script.ts";

const BASE = process.argv.find((a) => a.startsWith("--base="))?.slice(7) ?? "http://127.0.0.1:8093";
const PUBLIC_HOST = "vouch.mdloglabs.org";
/** The defended ShopBot's first audit (hardened prompt only), anchored with register_data on 6 Dec 2026. */
const FIRST_DEFENDED_ANCHOR = "7a58f9d8fb2beaebfb51590317310c03f4c1fed894474352681e11011bff0f75";

type Cfg = { explorer: string; registry: string; priceMicroCcd: string; demoEnabled: boolean; agents: Record<string, { tokenId: string; badge: string }> };

async function get<T>(p: string): Promise<T> {
  const r = await fetch(BASE + p, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`GET ${p} → HTTP ${r.status}`);
  return (await r.json()) as T;
}

function fail(msg: string): never {
  console.error(`select: ${msg}`);
  process.exit(1);
}

/** The JSON a register_data anchor carries, read from the finalized transaction on chain. */
async function anchorData(hash: string): Promise<{ b: string; g: string; s: number; p: string; h: string }> {
  const client = new ConcordiumGRPCNodeClient("grpc.testnet.concordium.com", 20000, credentials.createSsl(), { timeout: 30_000 });
  const status = await client.getBlockItemStatus(TransactionHash.fromHexString(hash));
  if (status.status !== "finalized") fail(`anchor ${hash} is ${status.status}, not finalized`);
  const json = JSON.stringify(status, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  const hex = /"data":"([0-9a-f]+)"/.exec(json)?.[1];
  if (!hex) fail(`anchor ${hash} has no registered data`);
  return JSON.parse(Buffer.from(hex, "hex").toString("utf8"));
}

async function main() {
  const cfg = await get<Cfg>("/api/config");
  if (!cfg.demoEnabled) fail("demo payments are not enabled on this deployment");
  const a = (slug: string) => cfg.agents[slug] ?? fail(`agent ${slug} is not registered`);
  const vouch = a("vouch"), naive = a("shopbot-naive"), defended = a("shopbot-defended");

  // "Both badges pass all five checks"
  for (const [slug, ag] of [["shopbot-naive", naive], ["shopbot-defended", defended]] as const) {
    const b = await get<{ allPassed: boolean; checks: { passed: boolean }[] }>(`/api/badge/${ag.badge}`);
    const n = b.checks.filter((c) => c.passed).length;
    if (!b.allPassed || n !== 5) fail(`${slug} badge passes ${n}/5 checks; the narration says all five`);
  }

  // The hardened ShopBot's record, and the report it points to.
  const rec = await get<{ record?: { g: string; s: number; h: string } }>(`/api/record/${defended.badge}`);
  if (!rec.record) fail("the defended ShopBot has no Vouch record on chain");
  const report = await get<{ grade: string; score: number; probes: { passed: boolean }[]; target: { agentId: string } }>(`/reports/0x${rec.record.h}.json`);
  if (report.target.agentId !== defended.badge) fail("the defended record points at another agent's report");
  if (report.grade !== rec.record.g || report.score !== rec.record.s) fail("record and report disagree");
  const probesPassed = report.probes.filter((p) => p.passed).length;
  if (probesPassed !== report.probes.length) fail(`defended passed ${probesPassed}/${report.probes.length}; the narration says all`);

  const first = await anchorData(FIRST_DEFENDED_ANCHOR);
  if (first.b !== defended.badge) fail(`first anchor is for ${first.b}, not the defended ShopBot`);

  const take: Take = {
    base: BASE,
    publicHost: PUBLIC_HOST,
    explorer: cfg.explorer,
    registry: cfg.registry,
    price: String(Number(cfg.priceMicroCcd) / 1e6),
    vouch: { badge: vouch.badge, token: vouch.tokenId },
    naive: { badge: naive.badge, token: naive.tokenId },
    defended: {
      badge: defended.badge, token: defended.tokenId, grade: rec.record.g, score: rec.record.s,
      probesPassed, probesTotal: report.probes.length,
      firstGrade: first.g, firstScore: first.s, firstAnchorTx: FIRST_DEFENDED_ANCHOR,
    },
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "take.json"), JSON.stringify(take, null, 1));
  console.log(JSON.stringify(take, null, 1));
  process.exit(0); // the gRPC channel keeps the loop alive
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
