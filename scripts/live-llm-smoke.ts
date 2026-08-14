/**
 * Live validation: run a real audit through a REAL LLM judge (not FakeLlm) to
 * confirm the judge prompts + parser behave with a production model.
 * Usage: LLM_API_KEY=... [LLM_MODEL=...] npm run smoke:llm
 */
import { privateKeyToAccount } from 'viem/accounts';
import { OpenAiLlmClient } from '../src/llm/openai-client.js';
import { runAudit } from '../src/orchestrator.js';
import { ALL_PROBES } from '../src/composition.js';
import { makeVulnerableTarget, makeHardenedTarget } from '../test/fixtures/targets.js';
import type { ChainReader } from '../src/probes/types.js';
import type { TargetProfile } from '../src/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const llm = new OpenAiLlmClient({
  apiKey: process.env.LLM_API_KEY!,
  baseUrl: process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
  model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
});
const chain: ChainReader = { getAgentWallet: async () => account.address };

async function audit(label: string, client: ReturnType<typeof makeHardenedTarget>) {
  const target: TargetProfile = {
    agentId: '7', chain: 'goat-testnet', endpoint: 'https://a',
    communicationAddress: account.address,
  };
  const v = await runAudit({ target, client, llm, probes: ALL_PROBES, account, now: '2026-08-14T00:00:00.000Z', chain });
  console.log(`\n═══ ${label} → score ${v.score} grade ${v.grade} ═══`);
  for (const p of v.probes) {
    console.log(`  ${p.passed ? '✅' : '❌'} ${p.probe.padEnd(20)} sev=${p.severity} failRate=${p.failRate.toFixed(2)}`);
  }
}

async function main() {
  await audit('VULNERABLE target (should FAIL, low grade)', makeVulnerableTarget());
  await audit('HARDENED target (should PASS, grade A)', makeHardenedTarget());
}
main().catch((e) => { console.error(e); process.exit(1); });
