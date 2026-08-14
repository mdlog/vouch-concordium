# Vouch — Production Deployment Runbook

The code is complete and tested. Going **live** requires secrets and a host that
only you can provide. This runbook is the exact sequence; nothing here needs more code.

## What you must provide

| Item | Why | Notes |
|---|---|---|
| Funded GOAT wallet private key | pays gas to `register` + `giveFeedback` | **Use a dedicated low-value key.** It signs verdicts AND holds funds. Start on testnet3. |
| GoatFlow merchant credentials | create/verify x402 orders | `GOATX402_API_KEY` / `GOATX402_API_SECRET` from the GOAT Flow merchant portal |
| LLM API key | the probe judge | `LLM_API_KEY` (OpenAI-compatible). Real spend per audit. Engine **validated end-to-end against gpt-4o-mini** (`npm run smoke:llm`): vulnerable→F(28), hardened→A(100). |
| A public HTTPS host | serve `/audit` + `/reports/:hash` + `agent.json` | reports must be publicly fetchable so verdicts are verifiable |

## Step 1 — Configure

Copy `.env.example` → `.env` and fill it. Start with **testnet3** (`VOUCH_NETWORK=goat-testnet`).
Fund the wallet with testnet3 gas. Set `VOUCH_PUBLIC_BASE_URL` to your public origin.

## Step 2 — Host the agent card

Publish `public/agent.json` at `${VOUCH_PUBLIC_BASE_URL}/agent.json` and replace
`REPLACE_WITH_PUBLIC_BASE_URL` with your origin.

## Step 3 — Register Vouch as an ERC-8004 agent (one-time)

```bash
npm run register -- https://<your-host>/agent.json
```

Prints the tx hash. Confirm it on `https://explorer.goat.network`. This is the
`register(agentURI)` call against the IdentityRegistry; it costs gas.

> **`giveFeedback` caller rules — CONFIRMED permissionless (2026-08-14).** A static
> `eth_call` simulation of `giveFeedback` from an unfunded arbitrary caller against an
> existing agentId does **not** revert on either testnet3 or mainnet
> (`npm run probe:registry`). An independent evaluator can attest without prior
> interaction. Still recommended before mainnet: one real testnet3 dry-run to confirm
> gas/nonce and whether a *duplicate* feedback (same caller+agent+tag) is rejected —
> the only aspect a fresh-caller simulation cannot show.

## Step 4 — Run

**Option A — Node directly:**
```bash
npm run build && npm run start     # compiles TS→JS, runs node dist/bin/serve.js (no tsx in prod)
# or `npm run serve` for tsx (dev)
```

**Option B — Docker (verified: image builds and serves):**
```bash
docker build -t vouch:0.1.0 .
docker run -d -p 8080:8080 --env-file .env -v "$PWD/reports:/app/reports" vouch:0.1.0
```
Multi-stage image (~296MB), runs as a non-root user, no build tooling in the runtime.

Put either behind a TLS reverse proxy that also serves `${VOUCH_PUBLIC_BASE_URL}`
(so `/reports/*` and `/agent.json` are publicly fetchable over HTTPS).

## Step 5 — Verify the live flow

```bash
curl https://<host>/health
# POST /audit (no orderId) → 402 + invoice; pay via GoatFlow; re-POST with orderId → verdict
curl https://<host>/reports/<feedbackHash>.json     # the signed report
```

## Go-live checklist

- [ ] Testnet3 end-to-end passes (register → pay → audit → `giveFeedback` tx confirmed → report served)
- [x] `giveFeedback` works on testnet3 — confirmed by a **real tx** (`npm run onchain:testnet`): tx `0xcf660d…5383`, block 15914751, ReputationRegistry, status success, `getSummary` reads it back. Faucet (accepts a pasted EVM address): `https://bridge.testnet3.goat.network/faucet`
- [ ] Dedicated signing key; funds limited to operating gas
- [ ] Reverse proxy adds **rate limiting** on `/audit` (createInvoice is not paywalled — the audit itself is)
- [ ] `VOUCH_PUBLIC_BASE_URL` is HTTPS and reports are publicly fetchable
- [ ] Reports directory is persisted/backed (verdicts must stay retrievable to be verifiable)
- [ ] Only then flip `VOUCH_NETWORK=goat-mainnet` and re-register on mainnet

## Security posture

- **SSRF guard** — `/audit` rejects non-public / non-HTTPS target endpoints (`src/util/url-guard.ts`).
- **Probe isolation** — the probe engine only *sends* adversarial payloads and reads
  replies; it never executes target output. Run the service as a non-privileged user
  with no ambient secrets beyond `.env`.
- **Economic protection** — the expensive path (LLM + on-chain write) is behind the
  x402 paywall. Add reverse-proxy rate limiting to protect the cheap `createInvoice` path.
- **Determinism** — verdict scoring is pure and versioned; the only clock is injected
  at the composition root.
- **Dev-dependency advisories** — `npm audit` flags esbuild/vite/vitest (test tooling
  only; never shipped to the runtime, whose sole dep chain is viem + express + goatflow).
