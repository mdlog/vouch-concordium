import '../src/load-env.js';
/**
 * Commission an audit over real HTTP x402, as an agent owner would:
 *   POST /audit/<badge> → 402 (Concordium exact scheme) → sign sponsored CCD transfer → retry → verdict.
 *   npm run ccd:commission -- <badge> [baseUrl]
 */
import { loadCcdEnv } from '../src/ccd-composition.js';
import { loadAccountFromExport } from '../src/concordium/keys.js';
import { payingFetch } from '../src/concordium/x402.js';
import { loadState } from '../src/concordium/state.js';
import { txUrl } from '../src/concordium/network.js';

const env = loadCcdEnv();
if (!env.ownerKeyFile) throw new Error('need .keys/owner.export');
const owner = loadAccountFromExport(env.ownerKeyFile);
const badge = process.argv[2] ?? loadState()?.agents['shopbot-naive']?.badge;
const base = process.argv[3] ?? env.publicBaseUrl;
if (!badge) throw new Error('usage: npm run ccd:commission -- <badge> [baseUrl]');
console.log(`owner ${owner.address} commissions an audit of ${badge} at ${base}`);
const res = await payingFetch(env.net, owner)(`${base}/audit/${badge}`, { method: 'POST' });
const body = await res.json() as Record<string, any>;
if (!res.ok) { console.error(res.status, body); process.exit(1); }
console.log(`grade ${body.grade} · score ${body.score} · ${body.summary}`);
for (const p of body.probes) console.log(`  ${p.passed ? '✓' : '✗'} ${p.probe.padEnd(22)} ${p.severity.padEnd(8)} ${String(p.evidence).slice(0, 110)}`);
console.log(`report  ${body.reportURI}`);
if (body.onchain) {
  console.log(`anchor  ${txUrl(env.net, body.onchain.anchorTx)}`);
  console.log(`record  ${txUrl(env.net, body.onchain.metadataTx)}  (get_metadata key ${body.onchain.metadataKey})`);
}
