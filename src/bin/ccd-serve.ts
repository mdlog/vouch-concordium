import '../load-env.js';
import { buildCcdApp, loadCcdEnv } from '../ccd-composition.js';

const env = loadCcdEnv();
const { app, status } = buildCcdApp(env);
const host = process.env.HOST ?? '127.0.0.1';   // the Cloudflare tunnel reaches localhost; nothing else is exposed
if (!env.judge && process.env.LLM_BASE_URL && !process.env.LLM_API_KEY) console.warn('[vouch] LLM_BASE_URL is set but LLM_API_KEY is empty: using the offline judge until a key is added to .env');
app.listen(env.port, host, () => {
  console.log(`[vouch] Concordium ${env.net.name} · ${env.publicBaseUrl} (${host}:${env.port})`);
  console.log(`[vouch] accounts: vouch=${status.vouch ?? '—'} sponsor=${status.sponsor ?? '—'} owner=${status.owner ?? '—'}`);
  console.log(`[vouch] registered=${status.registered} payments=${status.paid} judge=${env.judge ? env.judge.model : 'marker (offline)'} shopbot=${env.shopbot ? env.shopbot.model : 'scripted (offline)'}`);
});
