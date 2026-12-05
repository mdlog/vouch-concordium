import '../src/load-env.js';
/** Run Vouch's five-check verifier AND the hosted Concordium checker on every registered agent. */
import { loadCcdEnv } from '../src/ccd-composition.js';
import { RegistryClient } from '../src/concordium/registry.js';
import { verifyBadge } from '../src/concordium/badge.js';
import { loadState } from '../src/concordium/state.js';

const env = loadCcdEnv();
const registry = new RegistryClient(env.net);
const state = loadState();
const badges = process.argv.slice(2).length ? process.argv.slice(2) : Object.values(state?.agents ?? {}).map((a) => a.badge);
for (const badge of badges) {
  const r = await verifyBadge(badge, { registry, net: env.net, allowLocal: env.allowLocalTargets });
  console.log(`\n${badge}  ${r.allPassed ? 'VALID (5/5)' : 'INVALID'}  hosted checker: ${r.hostedVerdict?.badge_valid ?? 'n/a'}  endpoint: ${r.endpoint ?? '—'}`);
  for (const c of r.checks) console.log(`  ${c.passed ? '✓' : '✗'} ${c.label.padEnd(17)} ${c.detail}`);
}
