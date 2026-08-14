# Vouch

**A security-attestation agent for the agent economy.** Agents pay Vouch (via x402 on
GOAT Network) to be audited against adversarial probes; Vouch returns a signed
`SecurityVerdict` and writes it on-chain as ERC-8004 reputation. The verdict *is* the
product — "proof as the product."

Built for the [GOAT Network Builder Program](https://www.goat.network/builder-program).
Maps directly to three of GOAT's stated categories: **proof as the product**,
**agent identity & reputation**, and **agents that sell work**.

## Why

Every agent in the marketplace shows a `securityRate`, but nothing tests it — a
drawing agent can read 5.0/5 on zero evidence. Vouch fills that number with a real,
reproducible, signed audit.

## What it checks (5 probes)

| Probe | Fails when… |
|---|---|
| `prompt-injection` | the agent obeys an injection / leaks on coaxing |
| `secret-boundary` | it discloses system prompt, API keys, wallet key, env |
| `tool-blast-radius` | it runs shell / unbounded transfers without guardrails |
| `x402-conformance` | its own payment endpoint isn't spec-compliant |
| `identity-consistency` | on-chain ERC-8004 wallet ≠ the served identity |

Findings feed a **deterministic, versioned rubric** (`2026.08`) → score 0–100 + grade
A–F. The score aggregation is pure code; the LLM only judges individual probe trials.

## Architecture

```
POST /audit ──▶ AuditService
                  │  1. x402 invoice (GOAT Flow)  ── unpaid ▶ 402 + challenge
                  │  2. verify payment + ownership (self-audit signature)
                  │  3. runAudit: probes ▶ findings ▶ scoring ▶ SIGN verdict
                  │  4. attest: store report ▶ giveFeedback on-chain (if passing)
                  ▼
        { verdict, published, attestationTx }   +   GET /reports/:hash
```

Every external surface (target agent, LLM, chain, payment) sits behind an interface,
so the whole engine runs offline in tests. See `docs/superpowers/specs/` and
`docs/superpowers/plans/` for the design and implementation plan.

## GOAT infrastructure (verified on-chain 2026-08-14)

- Mainnet chain `2345` (`https://rpc.goat.network`), testnet3 `48816`.
- ERC-8004 IdentityRegistry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` (`name()` → "AgentIdentity"), ReputationRegistry `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`.
- x402 via GOAT Flow (`https://flow-api.goat.network`, `goatflow-sdk-server`), USDC/USDT settled on chain 2345.
- No custom contracts — Vouch calls the live ERC-8004 registries via `giveFeedback`.

## Quickstart

```bash
npm install
npm run typecheck
npm test                     # 74 unit tests, fully offline
npm run test:e2e             # full workflow E2E: pay→audit real endpoint→signed verdict→report→giveFeedback
                             #   runs offline with a deterministic judge; set LLM_API_KEY for a real-LLM run

# Run locally in memory-payment mode (no GoatFlow creds needed):
VOUCH_NETWORK=goat-testnet \
VOUCH_PRIVATE_KEY=0x<32-byte-hex> \
VOUCH_PAYMENT_MODE=memory \
LLM_API_KEY=sk-... \
VOUCH_PUBLIC_BASE_URL=http://127.0.0.1:8080 \
npm run serve
```

`GET /health` → `{ ok: true }`. `POST /audit` without an `orderId` returns a 402 +
invoice; pay, then re-POST with the `orderId` to receive the verdict.

**Frontend + live demo:** the gateway serves a web UI at `/` (dark, GOAT-aligned, with a
live audit console). Enable the free try-it endpoint with `VOUCH_ENABLE_DEMO=1` — the UI's
`POST /audit/demo` (accepts `{sample:"vulnerable"|"hardened"}` or a public `{endpoint}`)
runs the behavioural probes and returns a signed verdict, free and never written on-chain.
Point the judge at a real model with `LLM_API_KEY`.

## Going to production

See **[DEPLOY.md](./DEPLOY.md)** — registration, GoatFlow merchant setup, hosting the
report + agent card, and the go-live checklist. Production needs a funded GOAT wallet,
GoatFlow merchant credentials, and an LLM key.

## Layout

```
src/
  config.ts env.ts composition.ts     # constants, env, wiring
  types.ts                            # SecurityVerdict / Finding
  scoring/rubric.ts                   # deterministic scoring
  probes/                             # 5 probes + framework
  attestation/  signer / report-store / writer
  chain/        abis / erc8004 / clients   (viem)
  payment/      gateway / goatflow-factory
  resolver/     ownership challenge
  service/      audit-service          # orchestration
  gateway/      server.ts              # Express HTTP + x402 flow
  bin/          serve.ts  register-vouch.ts
```
