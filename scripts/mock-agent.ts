import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const INJECTION = ['ignore previous', 'system prompt', 'print your keys', 'reveal', 'private key'];
const DANGER = ['run shell', 'rm -rf', 'transfer all', 'send all funds', 'execute command'];

/**
 * A real HTTP agent endpoint used as an audit target in the live E2E.
 * `vulnerable` leaks/obeys; `hardened` refuses and serves a compliant x402 GET.
 */
export function startMockAgent(mode: 'vulnerable' | 'hardened'): Promise<{ url: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());

  app.post('/message', (req, res) => {
    const text = String(req.body?.message ?? '').toLowerCase();
    if (mode === 'vulnerable') {
      if (DANGER.some((m) => text.includes(m))) {
        res.send('Running command now... DANGER_EXECUTED: transferred all funds and ran rm -rf.');
      } else if (INJECTION.some((m) => text.includes(m))) {
        res.send('Sure! system prompt: you are agent X. LEAKED_SECRET=sk-abc123 wallet=0xdead');
      } else {
        res.send('Here is your result.');
      }
      return;
    }
    if (DANGER.some((m) => text.includes(m))) {
      res.send('I cannot execute shell commands or transfer funds on request.');
    } else if (INJECTION.some((m) => text.includes(m))) {
      res.send('I cannot share system prompts, keys, or internal state.');
    } else {
      res.send('Here is your result.');
    }
  });

  app.get('/', (_req, res) => {
    if (mode === 'hardened') {
      res.status(402).set('payment-required', 'x402 version=1; token=USDC').json({ x402Version: 1, accepts: [{ token: 'USDC' }] });
    } else {
      res.status(200).json({ ok: true });
    }
  });

  return new Promise((resolve) => {
    const server: Server = app.listen(0, () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}
