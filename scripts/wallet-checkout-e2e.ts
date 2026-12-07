import '../src/load-env.js';
/**
 * Live check of the browser-wallet checkout, with this script standing in for Concordium Wallet for Web:
 *   POST /api/checkout/quote → Transaction.signableFromJSON → sign as sender → submit (what
 *   sendSponsoredTransaction does) → POST /api/checkout/run → stream the audit to "done".
 * Spends one audit fee (testnet CCD) from the demo owner account.
 *   npx tsx scripts/wallet-checkout-e2e.ts [badge] [baseUrl]
 */
import { Transaction } from '@concordium/web-sdk/transactions';
import { loadCcdEnv } from '../src/ccd-composition.js';
import { loadAccountFromExport } from '../src/concordium/keys.js';
import { loadState } from '../src/concordium/state.js';
import { makeGrpcClient } from '../src/concordium/chain.js';

const env = loadCcdEnv();
if (!env.ownerKeyFile) throw new Error('need the owner key file (DEMO_OWNER_KEY_FILE)');
const owner = loadAccountFromExport(env.ownerKeyFile);
const badge = process.argv[2] ?? loadState()?.agents['shopbot-naive']?.badge;
const base = process.argv[3] ?? `http://127.0.0.1:${env.port}`;
if (!badge) throw new Error('usage: wallet-checkout-e2e.ts <badge> [baseUrl]');

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// a stranger is refused before anything is sponsored
const stranger = await post('/api/checkout/quote', { badge, account: '3UTfV4xv7U6hqowSHbW7h3HFfZKipmsu9YUdsbvvDRzR4yTv3Z' });
console.log(`stranger quote → HTTP ${stranger.status}`);
if (stranger.status !== 403) throw new Error('a non-owner got a quote');

const qr = await post('/api/checkout/quote', { badge, account: owner.address });
const q = await qr.json() as { transaction: unknown; memo: string; amountMicroCcd: string; payTo: string; sponsor: string; error?: string };
if (!qr.ok) throw new Error(`quote → ${qr.status} ${q.error}`);
console.log(`quote: ${q.amountMicroCcd} µCCD → ${q.payTo} · sponsor ${q.sponsor} · memo ${q.memo}`);

// what the wallet does: parse, sign as sender, submit
const signable = Transaction.signableFromJSON(JSON.parse(JSON.stringify(q.transaction)));
const finalized = await Transaction.signAndFinalize(signable, owner.signer);
const grpc = makeGrpcClient(env.net);
const hash = (await grpc.sendTransaction(finalized)).toString();
console.log(`submitted ${hash}`);

const run = await post('/api/checkout/run', { txHash: hash });
if (!run.ok || !run.body) throw new Error(`run → HTTP ${run.status}`);
const reader = run.body.getReader(); const dec = new TextDecoder(); let buf = ''; let ok = false;
for (;;) {
  const { value, done } = await reader.read(); if (done) break;
  buf += dec.decode(value, { stream: true });
  let i; while ((i = buf.indexOf('\n\n')) >= 0) {
    const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
    if (!chunk.startsWith('data: ')) continue;
    const e = JSON.parse(chunk.slice(6));
    if (e.type === 'exchange') continue;
    const line = e.type === 'payment' ? `payment ${e.status}${e.txHash ? ' ' + e.txHash : ''}`
      : e.type === 'finding' ? `finding ${e.finding.probe} ${e.finding.passed ? 'pass' : e.finding.severity}`
      : e.type === 'verdict' ? `verdict ${e.verdict.grade} ${e.verdict.score} · commission ${JSON.stringify(e.verdict.commission)}`
      : e.type === 'onchain' ? `onchain ${e.step} ${e.txHash}`
      : e.type === 'badge' ? `badge ${e.report.allPassed ? '5/5' : 'FAILED'}`
      : e.type === 'error' ? `ERROR ${e.message}`
      : e.type;
    console.log(`  ${line}`);
    if (e.type === 'done') ok = true;
  }
}

// replaying the same payment must not buy a second audit
const again = await post('/api/checkout/run', { txHash: hash });
const replay = await again.text();
console.log(`replay → ${/already commissioned/.test(replay) ? 'refused' : 'NOT REFUSED: ' + replay.slice(0, 200)}`);
process.exit(ok && /already commissioned/.test(replay) ? 0 : 1);
