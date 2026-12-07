import '../src/load-env.js';
/**
 * Record a stored verdict on chain when the audit's own record step failed (e.g. a gRPC deadline).
 * Every verdict, pass or fail, belongs on the record; this finishes the job for one that was paid for,
 * signed and stored, but not anchored.
 *   npm run ccd:rerecord -- 0x<report id>
 */
import { loadCcdEnv } from '../src/ccd-composition.js';
import { loadAccountFromExport } from '../src/concordium/keys.js';
import { loadState } from '../src/concordium/state.js';
import { GrpcChainWriter, makeGrpcClient } from '../src/concordium/chain.js';
import { RegistryClient } from '../src/concordium/registry.js';
import { recordVerdict } from '../src/concordium/attestor.js';
import { FileReportStore } from '../src/attestation/report-store.js';
import { txUrl } from '../src/concordium/network.js';

const id = process.argv[2];
if (!id || !/^0x[0-9a-f]{64}$/.test(id)) throw new Error('usage: npm run ccd:rerecord -- 0x<report id>');
const env = loadCcdEnv();
if (!env.vouchKeyFile) throw new Error('need the Vouch key file');
const vouch = loadAccountFromExport(env.vouchKeyFile);
const state = loadState()?.agents.vouch;
if (!state) throw new Error('Vouch is not registered');
const store = new FileReportStore(env.reportsDir, env.publicBaseUrl);
const v = await store.read(id);
if (v.onchain) { console.log(`already recorded: ${JSON.stringify(v.onchain)}`); process.exit(0); }
const badge = v.target.agentId;
console.log(`recording ${id} · ${badge} · ${v.grade} ${v.score}`);
const onchain = await recordVerdict({
  chain: new GrpcChainWriter(makeGrpcClient(env.net)), registry: new RegistryClient(env.net), net: env.net,
  vouch, vouchTokenId: BigInt(state.tokenId), threshold: env.publishThreshold,
  onStep: (step, tx) => console.log(`  ${step} ${txUrl(env.net, tx.txHash)}`),
}, badge, v);
await store.save({ ...v, onchain });
console.log('recorded and stored');
process.exit(0);
