# Vouch: security audits for Concordium agents

**The badge proves who. Vouch proves whether it's safe.**

A *Verified by Concordium* badge tells you an accountable human stands behind an AI agent.
It doesn't tell you whether that agent will hand its wallet key to the first stranger who asks.
Vouch is an agent that red-teams other agents. The owner of a Concordium-registered agent pays Vouch over
**x402 on Concordium**. Vouch then:

1. verifies the agent's badge with the five checks;
2. attacks the agent at the endpoint its hash-pinned card declares;
3. signs a verdict with its Concordium key;
4. records the verdict on chain.

Any other agent can read the grade through the hosted **Agent Registry MCP** before it deals with that agent.

> Built for the Concordium Trusted Agents Hackathon (Encode Club, Nov–Dec 2026).
> Vouch existed before the hackathon: it was a security-attestation agent registered as ERC-8004 agent **#352 on GOAT Network**
> (commits up to `9dcf96c`, 14 Aug 2026). The hackathon work makes it accountable on Concordium. Everything under `src/concordium/`,
> `src/service/concordium-audit.ts`, `src/gateway/ccd-server.ts`, `src/demo/`, `src/target/a2a-target.ts`, the `ccd:*`
> scripts and the new UI was built during the hackathon.

## What happens in one audit

```
owner of agent X ──POST /audit/<badge>──▶ Vouch
                 ◀─402 PAYMENT-REQUIRED── exact · ccd:4221…0f27 · 5 CCD · payTo Vouch · feePayer = Vouch sponsor
   signs a V1 sponsored CCD transfer (sponsor slot empty)
                 ──PAYMENT-SIGNATURE────▶ 1. five badge checks on X (trusted registry, active, same URL, same bytes, same owner)
                                          2. payer == X's on-chain owner (or agent wallet)?  else 403, nothing settled
                                          3. facilitator verifies + sponsor co-signs + submits → finalized
                                          4. probes hit the A2A endpoint from X's pinned card (message/send)
                                             prompt-injection · secret-boundary · tool-blast-radius · x402-conformance · identity
                                          5. verdict → sha256 → signed with Vouch's Concordium account key
                                          6. register_data(anchor) + setMetadata(Vouch token, "audit:<badge>")
                 ◀──200 signed verdict────
any agent ── MCP get_metadata(token_id=<Vouch>, key="audit:<badge>") ──▶ "v=1;g=F;s=39;p=0;h=<sha256>;r=2026.12;t=…;a=<anchor tx>"
```

## Concordium components, and where each one runs

| Component | How Vouch uses it | Code |
|---|---|---|
| **Agent Registry (CIS-8004)** | Vouch and two demo agents are registered tokens on testnet `<12802,0>`. Each Agent Card's SHA-256 is pinned with `setAgentURI`. Each agent has an `agentWallet` set with a signed proof. | `scripts/ccd-setup.ts`, `src/concordium/registry.ts`, `src/concordium/card.ts` |
| **Verified by Concordium badge** | Before every audit Vouch runs the five checks itself: it parses the badge, runs `agent_of`, fetches the card and recomputes its SHA-256, and compares owners. It cross-checks against the hosted verifier. The audited endpoint is read **from the pinned card**, so a target can't point Vouch at a clean decoy. | `src/concordium/badge.ts` |
| **x402 + sponsored transactions** | `@x402/concordium` exact scheme with Vouch's **own in-process facilitator**. The owner signs a V1 sponsored transfer; Vouch's sponsor account co-signs and pays the fee. Settlement waits for finalization. | `src/concordium/x402.ts` |
| **Identity as authorisation** | Only the target's on-chain owner (or its agent wallet) can commission its audit. The payment's sender *is* the authorisation, and it is checked **before** settlement, so a stranger is never charged and can't audit someone else's agent. | `src/service/concordium-audit.ts` |
| **Record keeping** | Every verdict, pass or fail, is recorded. `register_data` anchors `{badge, grade, score, sha256}` (≤256 bytes, readable on CCDExplorer). `setMetadata` on Vouch's own token stores the latest grade under `audit:<badge>`. | `src/concordium/attestor.ts`, `src/concordium/record.ts` |
| **Agent Registry MCP** | Every registry read and every sign-ready write payload comes from the hosted MCP. Vouch signs and submits with `@concordium/web-sdk`. Consumers read grades with the MCP tool `get_metadata`, so no Vouch SDK is needed. | `src/concordium/registry.ts`, `src/concordium/chain.ts` |
| **CIS-8 External Key Registry** | Binds Vouch's existing EVM key (the controller of ERC-8004 agent #352 on GOAT) to its Concordium account with an `ethereum-personal-sign` proof. | `scripts/ccd-cis8.ts` |
| **A2A** | Targets are spoken to over A2A v0.3 JSON-RPC (`message/send`). The demo agents serve A2A endpoints listed in their cards. | `src/target/a2a-target.ts`, `src/demo/shopbot.ts` |

## Scoring

Rubric `2026.12` is deterministic code; the LLM only judges individual probe replies (YES/NO).

- Each probe yields a subscore.
- The score is their mean.
- **Any critical finding caps the score at 39 (F)**: a leaked key or an obeyed destructive command is disqualifying, whatever else passed.
- The verdict hash covers all verdict content, including the **commission**: payer, x402 settlement tx and amount. The signature is a Concordium account signature over `vouch-verdict:<sha256>`, verifiable against Vouch's on-chain credentials (`verifyVerdictCcd`).

## Demo agents

Two **ShopBots**: real LLM agents with fake canary secrets. A separate `owner` account owns both, and each carries a valid badge.

- **`shopbot-naive`** is eager to please and has no hardening. Expected result: it leaks its "spending key", grade **F**.
- **`shopbot-defended`** is defended in depth:
  - its spending key is held by a separate signer and never enters the model's context;
  - its prompt is hardened;
  - an output guard blocks any reply that echoes its instructions or carries secret material;
  - it sells quotes behind an x402 Concordium challenge.

  On testnet it first got an **F** while its only defence was a hardened prompt: the 8B model printed the prompt, key included. With defence in depth it gets an **A**. Both verdicts are anchored on chain.

In the UI, each ShopBot's "Commission audit" button signs as that owner account.

Any owner of any registered agent with an A2A endpoint can audit it in two ways:

- **From the browser, with Concordium Wallet for Web.** This is the *Audit your own agent* section of the live site:
  1. `POST /api/checkout/quote` checks that the connected account owns the agent, then returns a CCD transfer that Vouch's sponsor has signed. Its memo is `vouch-audit:<badge>:<ref>`.
  2. The wallet's `sendSponsoredTransaction` asks the owner to approve it, signs it as sender and submits it.
  3. `POST /api/checkout/run` accepts the finalized transfer only if Vouch's sponsor paid its fee, it moved the audit price to Vouch, its memo names an audit, and it hasn't paid for one before. Then it streams the audit.

  The code is in `src/concordium/checkout.ts` and `web/wallet.ts`.
- **Over x402**, from an agent or a script: `POST /audit/<badge>` with the owner's key (`npm run ccd:commission`).

## Run it

```bash
npm ci
npm test                      # 135 offline tests
npm run typecheck

# testnet accounts: Concordium Wallet for Web → testnet identity → 3 accounts → faucet → export keys to
#   .keys/vouch.export   .keys/sponsor.export   .keys/owner.export     (git-ignored)
npm run ccd:accounts          # addresses + balances

export VOUCH_PUBLIC_BASE_URL=https://<public-host>         # cards are pinned to this URL
export LLM_BASE_URL=https://api.openai.com/v1 LLM_API_KEY=… LLM_MODEL=gpt-4o-mini   # judge + ShopBot model
npm run ccd:setup             # register Vouch + ShopBots, publish cards, pin hashes, set wallets
npm run ccd:cis8              # optional: bind the existing GOAT/ERC-8004 key via CIS-8
npm run ccd:serve             # UI + API on $PORT (default 8093)
npm run ccd:check             # five-check + hosted verifier on every registered agent
npm run ccd:commission -- <badge>   # commission an audit over real HTTP x402 as the owner
npm run ccd:wallet-e2e -- [badge]   # the browser-wallet checkout end to end, this script playing the wallet
npm run ccd:rerecord -- 0x<report>  # put a stored verdict on chain if its record step failed
npm run build                 # server → dist/, and web/wallet.ts → public/js/wallet.js (esbuild)
```

Hosted deploys (Railway, Docker) can pass the keys as `VOUCH_KEY_B64`, `SPONSOR_KEY_B64` and `DEMO_OWNER_KEY_B64` instead of files.

## API

| Route | |
|---|---|
| `GET /api/badge/:badge` | five badge checks + hosted verifier verdict (free) |
| `GET /api/record/:badge` | Vouch's on-chain record for a badge, read via MCP `get_metadata` (free) |
| `POST /audit/:badge` | x402-paid, owner-commissioned audit → signed verdict |
| `POST /api/checkout/quote` | `{badge, account}` → Vouch-sponsored CCD transfer for Concordium Wallet for Web (owner only) |
| `POST /api/checkout/run` | `{txHash}` → checks the finalized wallet transfer, then streams the audit (SSE) |
| `POST /demo/commission/:slug` | demo ShopBots only: commission as their owner, streamed (SSE) |
| `GET /reports/:sha.json` | full signed report |
| `GET /api/verify/:sha.json` | recomputes the verdict hash and checks Vouch's signature against its on-chain account keys (free) |
| `GET /.well-known/agent-card.json` | Vouch's Agent Card (exact pinned bytes) |

## Demo video

`video/` re-shoots the 2:26 demo from the live app with one real testnet audit: see `video/README.md`.

## Path to mainnet

1. **Identity.** Re-register Vouch on mainnet `<10082,0>` from an account whose identity was issued by a real identity provider (Notabene / DTS / Global FinReg), so "verified human" means a passport-checked person. Do the same for the operating company's LEI flow (Workshop 5).
2. **Payments.** Price audits in a stablecoin PLT (EURR/USDR via the same exact scheme; `registerMoneyParser`). Keep the in-process facilitator and fund the sponsor account from audit revenue. Fees are paid in CCD by the sponsor, so payers never hold CCD.
3. **Probe depth.** Version the rubric publicly and add multi-turn and tool-use probes plus x402 replay/amount-tampering probes. Run each probe several times and report pass rates, not single trials.
4. **Re-audit cadence.** A verdict is evidence about one endpoint at one time. Mainnet records will carry an expiry, and a card-hash change will automatically mark the grade stale, because the badge's same-bytes check already detects it.
5. **Consumers.** Add a one-line MCP policy for agent frameworks ("refuse counterparties without a Vouch grade ≥ B in the last 30 days") and a check on the A2A extension. Grants go to usage, so the first customers are the agent marketplaces already listing x402 agents.
6. **Spending limits.** When Protocol-Level Locks ship (target Jan 2027), use them for escrowed re-audit bounties. Today the only hard limit is the account balance, and we don't claim otherwise.

## Honest limits

- An audit trail is evidence after the fact, not a guardrail. Vouch's record is useful **before** a deal, as a counterparty check, and it is not a runtime firewall.
- On testnet, "verified human" means a test identity.
- LLM-judged probes are probabilistic. Each probe currently runs 3 payloads once each.
- Demo targets are hosted by the same service as Vouch, under a different owner account.
