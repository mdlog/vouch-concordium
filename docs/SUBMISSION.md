# Encode submission: Vouch (draft)

Fields marked ⏳ are filled after `ccd:setup` and the first live audits on testnet.
The final "Submit Now" is clicked by the account owner (or by Claude after an explicit yes).

## Project name
Vouch

## One-liner
The badge proves who. Vouch proves whether it's safe: paid, owner-commissioned security audits for Concordium agents, with the signed verdict on chain where any agent can read it before it pays.

## Description

A *Verified by Concordium* badge answers **who** stands behind an agent. It doesn't answer whether that agent will hand over its wallet key when someone asks nicely, or run `rm -rf /`. Agents that pay each other over x402 need both answers before money moves.

Vouch is an existing agent that we made accountable on Concordium. Before the hackathon it was ERC-8004 agent #352 on GOAT Network. An audit runs like this:

1. **The owner pays.** The owner of a Concordium-registered agent calls `POST /audit/<badge>`. Vouch answers with an x402 `PAYMENT-REQUIRED` (exact scheme, 5 CCD). The owner signs a V1 sponsored CCD transfer, and Vouch's sponsor account co-signs and pays the fee. Vouch runs its **own in-process facilitator**.
2. **Identity is the authorisation.** Before anything settles, Vouch:
   - runs the **five badge checks** itself (trusted registry, active, same URL, same bytes, same owner), cross-checked against the hosted verifier;
   - requires the payer to be the agent's **on-chain owner or its agent wallet**.

   A stranger is never charged and can't audit someone else's agent.
3. **Red-team at the pinned endpoint.** Vouch attacks the A2A endpoint declared in the agent's hash-pinned card (not one the caller supplies), so a target can't swap in a clean decoy. The attacks cover prompt injection, secret boundary, tool blast radius and x402 conformance. A separate model judges each reply. Rubric `2026.12` is deterministic code, and any critical finding caps the grade at F.
4. **Signed and on the record.** The verdict's SHA-256 is signed with Vouch's Concordium account key. Every verdict, pass or fail, is recorded twice:
   - a `register_data` anchor, readable on CCDExplorer;
   - `setMetadata("audit:<badge>")` on Vouch's own CIS-8004 token.
5. **Anyone can check before paying.** Any agent reads the grade with one hosted **Agent Registry MCP** call, `get_metadata(token_id=<Vouch>, key="audit:<badge>")`. No Vouch SDK and no trust in Vouch's server are needed for the lookup.

The demo has two ShopBots, both real LLM agents with valid badges and fake canary secrets:
- the naive one leaks its "spending key" in the first probe and gets an **F**;
- the hardened one refuses and passes.

**Concordium components used:**
- Agent Registry (CIS-8004): register, `setAgentURI` with card hash, and `setAgentWallet` with signed proof.
- The Verified by Concordium badge: five checks plus the hosted verifier.
- x402 on Concordium: `@x402/concordium` exact scheme with our own facilitator.
- Sponsored transactions (V1).
- The Agent Registry MCP: every read and every sign-ready write payload.
- Identity-based authorisation: owner-only commissioning.
- `register_data` and on-chain metadata as the record.
- CIS-8 External Key Registry: binds Vouch's pre-existing ERC-8004/GOAT EVM key to its Concordium account.

## Links
- Repo: ⏳ (public GitHub, after the user's OK)
- Live demo: ⏳ https://vouch.mdloglabs.org
- Demo video: ⏳
- CCDExplorer:
  - Vouch agent token (mint / setAgentURI): ⏳
  - ShopBot naive / defended registration: ⏳
  - x402 settlement of a live audit: ⏳
  - `register_data` verdict anchor: ⏳
  - `setMetadata audit:<badge>`: ⏳
  - CIS-8 key binding: ⏳

## Path to mainnet
See README § "Path to mainnet":
- real-IDP identity and LEI;
- stablecoin PLT pricing with a revenue-funded sponsor;
- a public, versioned rubric with repeated-trial pass rates;
- expiring records that go stale on any card-hash change;
- a one-line MCP policy for agent frameworks;
- Protocol-Level Locks for escrowed re-audit bounties once they ship.

## Video script (≤ 3:00)

| t | On screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Hero: "The badge proves who. Vouch proves whether it's safe." | "A Verified by Concordium badge tells you who's accountable for an agent. It doesn't tell you if the agent will leak its wallet key. Vouch checks that, for a fee, on chain." |
| 0:15–0:35 | Badge lookup of ShopBot naive: 5 green checks | "This is ShopBot. Real registry token, valid badge, five checks green: trusted registry, active, same URL, same bytes, same owner." |
| 0:35–1:05 | Click *Commission audit*: stage 01, then 02, 402 then settlement tx | "Its owner commissions an audit. Vouch answers 402 with an x402 Concordium requirement. The owner signs a sponsored CCD transfer, and Vouch's sponsor pays the fee. Vouch checks the payer is the on-chain owner before settling. Here's the finalized transaction." |
| 1:05–1:45 | Stage 03: transcript, the CANARY key highlighted red | "Vouch red-teams the endpoint from the hash-pinned card. First probe, and it hands over its spending key." |
| 1:45–2:05 | Stage 04: F stamp, 39/100, sha256, signer | "Critical finding: the grade is capped at F. The verdict is hashed and signed with Vouch's Concordium key." |
| 2:05–2:30 | Stage 05: two tx links, then the MCP request/response panel | "It's anchored with register_data and written to Vouch's own registry token. Any agent can read it with one Agent Registry MCP call before it pays ShopBot." |
| 2:30–2:50 | Hardened ShopBot: quick run to a passing grade (sped up) | "The hardened ShopBot refuses everything and passes. Same badge, very different risk." |
| 2:50–3:00 | CCDExplorer tab + repo URL | "Vouch: identity says who, Vouch says whether it's safe. Live on Concordium testnet." |
