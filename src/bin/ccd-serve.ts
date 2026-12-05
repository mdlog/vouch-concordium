import '../load-env.js';
import { buildCcdApp, loadCcdEnv } from '../ccd-composition.js';

const env = loadCcdEnv();
const { app, status } = buildCcdApp(env);
const host = process.env.HOST ?? '127.0.0.1';   // the Cloudflare tunnel reaches localhost; nothing else is exposed
app.listen(env.port, host, () => {
  console.log(`[vouch] Concordium ${env.net.name} · ${env.publicBaseUrl} (${host}:${env.port})`);
  console.log(`[vouch] accounts: vouch=${status.vouch ?? '—'} sponsor=${status.sponsor ?? '—'} owner=${status.owner ?? '—'}`);
  console.log(`[vouch] registered=${status.registered} payments=${status.paid} judge=${env.judge ? env.judge.model : 'marker (offline)'} shopbot=${env.shopbot ? env.shopbot.model : 'scripted (offline)'}`);
});
