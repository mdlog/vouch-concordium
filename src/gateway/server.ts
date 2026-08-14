import express, { type Express, type Request, type Response } from 'express';
import type { AuditService, AuditRequest } from '../service/audit-service.js';
import { PaymentRequiredError, OwnershipError } from '../service/audit-service.js';
import type { FileReportStore } from '../attestation/report-store.js';
import { isAllowedTargetUrl } from '../util/url-guard.js';

const REQUIRED_FIELDS: (keyof AuditRequest)[] = [
  'targetAgentId', 'endpoint', 'communicationAddress', 'nonce', 'signature',
];
const REPORT_ID = /^0x[0-9a-fA-F]{64}$/;

export function createServer(deps: {
  service: AuditService;
  store: FileReportStore;
  allowLocalTargets?: boolean;   // opt-in: permit http/localhost targets (testing / trusted self-host)
}): Express {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'vouch' });
  });

  app.post('/audit', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<AuditRequest> & { orderId?: string };
    const missing = REQUIRED_FIELDS.filter((k) => !body[k]);
    if (missing.length) {
      res.status(400).json({ error: `missing fields: ${missing.join(', ')}` });
      return;
    }
    if (!isAllowedTargetUrl(body.endpoint!, { allowLocal: deps.allowLocalTargets })) {
      res.status(400).json({ error: 'endpoint must be a public https URL' });
      return;
    }
    const auditReq = body as AuditRequest;
    try {
      if (!body.orderId) {
        const inv = await deps.service.createInvoice(auditReq);
        res.status(402).json({ orderId: inv.orderId, challenge: inv.challenge });
        return;
      }
      const result = await deps.service.fulfill(body.orderId, auditReq);
      res.status(200).json({
        verdict: result.verdict, published: result.published, attestationTx: result.attestationTx,
      });
    } catch (err) {
      if (err instanceof PaymentRequiredError) {
        res.status(402).json({ orderId: err.orderId, challenge: err.challenge });
        return;
      }
      if (err instanceof OwnershipError) {
        res.status(403).json({ error: 'ownership verification failed' });
        return;
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/reports/:file', async (req: Request, res: Response) => {
    const id = req.params.file.replace(/\.json$/, '');
    if (!REPORT_ID.test(id)) {
      res.status(400).json({ error: 'bad report id' });
      return;
    }
    try {
      res.json(await deps.store.read(id));
    } catch {
      res.status(404).json({ error: 'not found' });
    }
  });

  return app;
}
