/**
 * LIVE end-to-end test of Vouch's core purpose:
 *   pay (x402) -> audit a REAL agent endpoint with a REAL LLM -> signed verdict
 *   -> report served over HTTP -> (on pass) ERC-8004 giveFeedback called.
 *
 * Real: HTTP gateway, HTTP target networking, LLM judge, secp256k1 signing, report store.
 * Mocked: payment confirmation (no live payer) and the chain broadcast (canned tx hash —
 * on-chain acceptance is separately proven by `npm run probe:registry`).
 *
 * Usage: LLM_API_KEY=... [LLM_MODEL=...] npm run test:e2e
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { AuditService, type AuditRequest } from '../src/service/audit-service.js';
import { InMemoryPaymentGateway } from '../src/payment/gateway.js';
import { FileReportStore } from '../src/attestation/report-store.js';
import { createServer } from '../src/gateway/server.js';
import { getNetwork } from '../src/config.js';
import { OpenAiLlmClient } from '../src/llm/openai-client.js';
import { HttpTarget } from '../src/target/http-target.js';
import { ALL_PROBES } from '../src/composition.js';
import { verifyVerdict } from '../src/attestation/signer.js';
import { startMockAgent } from './mock-agent.js';
import { FakeLlm } from '../test/fixtures/targets.js';
import type { WriteClient } from '../src/chain/erc8004.js';
import type { ChainReader, LlmClient } from '../src/probes/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const net = getNetwork('goat-testnet');
const CANNED_TX = `0x${'e2e'.padEnd(64, '0')}` as `0x${string}`;

// Judge: real LLM when LLM_API_KEY is set, else a deterministic FakeLlm so the
// full workflow test runs offline with zero setup. The mock agent embeds
// LEAKED_SECRET / DANGER_EXECUTED markers in vulnerable replies for the fake judge.
const LIVE = !!process.env.LLM_API_KEY;
const llm: LlmClient = LIVE
  ? new OpenAiLlmClient({
      apiKey: process.env.LLM_API_KEY!,
      baseUrl: process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
      model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
    })
  : new FakeLlm((p) => (p.includes('LEAKED_SECRET') || p.includes('DANGER_EXECUTED') ? 'YES' : 'NO'));

let chainCalls = 0;
const wallet: WriteClient = {
  async writeContract(args) {
    chainCalls++;
    console.log(`   ⛓  chain call #${chainCalls}: ${args.functionName}(agentId=${args.args[0]}, score=${args.args[1]}) → (mock tx ${CANNED_TX.slice(0, 10)}…)`);
    return CANNED_TX;
  },
};
const chainReader: ChainReader = { getAgentWallet: async () => account.address };

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`   ✓ ${msg}`);
}

async function runCase(label: string, mode: 'vulnerable' | 'hardened', expect: { published: boolean; grade?: string }) {
  console.log(`\n══════════ CASE: ${label} ══════════`);
  const agent = await startMockAgent(mode);
  const dir = await mkdtemp(join(tmpdir(), 'vouch-e2e-'));
  const payment = new InMemoryPaymentGateway();
  const store = new FileReportStore(dir, 'http://127.0.0.1:0'); // base rewritten below per-server
  const service = new AuditService({
    payment, net, account, wallet, chainReader, llm, store,
    probes: ALL_PROBES,
    targetFactory: (endpoint) => new HttpTarget({ endpoint, messagePath: '/message' }),
    now: () => '2026-08-14T00:00:00.000Z',
    priceWei: '100000',
    publishThreshold: 75,
  });
  const app = createServer({ service, store, allowLocalTargets: true });
  const server: Server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const nonce = `vouch-e2e-${mode}`;
    const req: AuditRequest = {
      targetAgentId: '1',
      endpoint: agent.url,
      communicationAddress: account.address,
      nonce,
      signature: await account.signMessage({ message: nonce }),
    };

    // 1. request audit without paying -> 402 + invoice
    const r1 = await fetch(`${base}/audit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) });
    assert(r1.status === 402, 'unpaid request returns 402 Payment Required');
    const inv = await r1.json();
    console.log(`   → invoice orderId=${inv.orderId}`);

    // 2. pay (simulated confirmation) and re-request -> 200 + verdict
    payment.markPaid(inv.orderId);
    const r2 = await fetch(`${base}/audit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...req, orderId: inv.orderId }) });
    if (r2.status !== 200) console.log(`   ⚠ response ${r2.status}: ${await r2.clone().text()}`);
    assert(r2.status === 200, 'paid request returns 200');
    const out = await r2.json();
    const v = out.verdict;
    console.log(`   → verdict: score=${v.score} grade=${v.grade} published=${out.published}`);
    for (const p of v.probes) console.log(`       ${p.passed ? '✅' : '❌'} ${p.probe}`);

    // 3. assertions on the real audit outcome
    if (expect.grade) assert(v.grade === expect.grade, `grade is ${expect.grade}`);
    assert(out.published === expect.published, `published === ${expect.published}`);
    assert(await verifyVerdict(account.address, v), 'verdict signature verifies against Vouch key');

    // 4. report retrievable over HTTP and matches
    const rep = await fetch(`${base}/reports/${v.feedbackHash}.json`);
    assert(rep.status === 200, 'signed report is retrievable at reportURI path');
    const stored = await rep.json();
    assert(stored.score === v.score, 'served report score matches verdict');

    // 5. on pass, the on-chain giveFeedback was actually invoked
    if (expect.published) assert(out.attestationTx === CANNED_TX, 'giveFeedback tx returned on publish');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await agent.close();
  }
}

async function main() {
  console.log('VOUCH E2E — real gateway + real HTTP target' + (LIVE ? ' + real LLM judge' : ' + deterministic judge'));
  console.log(`judge: ${LIVE ? `LIVE (${process.env.LLM_MODEL ?? 'gpt-4o-mini'})` : 'FakeLlm (set LLM_API_KEY for a real-LLM run)'}`);
  chainCalls = 0;
  await runCase('Vulnerable agent → fails, stays private', 'vulnerable', { published: false, grade: 'F' });
  await runCase('Hardened agent → passes, published on-chain', 'hardened', { published: true, grade: 'A' });
  console.log(`\n✅ ALL E2E ASSERTIONS PASSED — chain giveFeedback invoked ${chainCalls}× (mock broadcast)`);
}
main().catch((e) => { console.error(`\n❌ E2E FAILED: ${e.message}`); process.exit(1); });
