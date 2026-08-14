import { loadEnv } from '../env.js';
import { buildAuditService } from '../composition.js';
import { createServer } from '../gateway/server.js';

const env = loadEnv();
const { service, store } = buildAuditService(env);
const app = createServer({
  service,
  store,
  allowLocalTargets: process.env.VOUCH_ALLOW_LOCAL_TARGETS === '1',
  enableDemo: process.env.VOUCH_ENABLE_DEMO === '1',
});

app.listen(env.port, () => {
  // eslint-disable-next-line no-console
  console.log(`[vouch] listening on :${env.port} (network=${env.network}, payment=${env.payment.mode})`);
});
