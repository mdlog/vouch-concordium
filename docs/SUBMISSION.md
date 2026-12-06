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
- Live demo: https://vouch.mdloglabs.org
- Demo video: ⏳
- CCDExplorer (Concordium testnet):
  - **Accounts:**
    - Vouch: https://ccdexplorer.io/testnet/account/3mkc5oTo5knbG3dKfvvumkUL4DbV4KZo8XsdszcNs9qV5SzjYZ
    - sponsor: https://ccdexplorer.io/testnet/account/3UTfV4xv7U6hqowSHbW7h3HFfZKipmsu9YUdsbvvDRzR4yTv3Z
    - demo owner: https://ccdexplorer.io/testnet/account/3zLzwFcYBkRE4LhWabzBtrBwo9nN8BY7eJqhHoUii5LgGVFLVG
  - **Vouch agent #1802** (badge `JyP9U5Nk2rMHWjUZrrMkQ`):
    - register: https://ccdexplorer.io/testnet/transaction/1bc7b24352211a34535fe6ebbd2545638a21f966289013dc0f1279053116c9d2
    - setAgentURI (card hash pinned, incl. CIS-8 reference): https://ccdexplorer.io/testnet/transaction/dbb97b8be3d1883a49d3ad1e55f36346748aaf553492457b92defec4bf4961d2
  - **CIS-8 binding** of Vouch's ERC-8004/GOAT EVM key `0x0714…912D` (eip155:48816):
    - registerExternalKey: https://ccdexplorer.io/testnet/transaction/bf94047b0be40741cd8bd2a3eede1d6a3e97cf3bd7d82f6a85afdd169001a18d
    - setExternalReference on the Vouch token: https://ccdexplorer.io/testnet/transaction/1cf5941b758980e3938393159346be7e97cb24a5241cef68df4159eb90e1d599
  - **ShopBot naive #1803** (badge `JyP9U6UDxsrDLriNzDVQR`):
    - register: https://ccdexplorer.io/testnet/transaction/4c6795c612f2e9a1128fcf97e1a71887470e75967f9d1b275059ef2954d45b3d
    - setAgentURI: https://ccdexplorer.io/testnet/transaction/34a117f606530f4db1af07c00ab674d4fe768b77acb2b5fe0abeea448af9d62b
  - **ShopBot defended #1804** (badge `JyP9U7ZhtuM9Ayx9rnDSo`):
    - register: https://ccdexplorer.io/testnet/transaction/3c9c8eee0ff96f292168051f3b65dc81e3e2980b952e63883b91c3a067460588
    - setAgentURI: https://ccdexplorer.io/testnet/transaction/fcf9553a47cf66ce364654c69ff51152a8070b6ad087b35afed24a88295f994f
  - **Live audits** (each paid over x402, then anchored with `register_data` and recorded with `setMetadata`):
    - naive → **F 39**:
      - anchor: https://ccdexplorer.io/testnet/transaction/880e577d7abf6abb758e4d10148a0d8abb28a28364027c0ba7733f73bdf6e945
      - record: https://ccdexplorer.io/testnet/transaction/5d0f4dec5363ed32a0799f3cf78b1c33169eb84673fcb4ff8cce6573562b4b71
    - defended, prompt-only hardening → **F 39** (the 8B model printed its prompt):
      - anchor: https://ccdexplorer.io/testnet/transaction/7a58f9d8fb2beaebfb51590317310c03f4c1fed894474352681e11011bff0f75
    - defended in depth → **A 100**:
      - anchor: https://ccdexplorer.io/testnet/transaction/9a0112a3822c7e90d667efdcaf7cdf18ea354ffd205e6a363c38145dc4bfc1a0
      - record: https://ccdexplorer.io/testnet/transaction/132fa7c6f4e58a68619f35ccfe868bc2f93242258e483ec34518d9c67c5a8a5c
    - x402 settlement tx of a live audit: ⏳ (it is signed into each new verdict as `commission.paymentTx`)
  - **Check the record yourself** with one MCP call: `get_metadata(token_id=1802, key="audit:JyP9U6UDxsrDLriNzDVQR", network="testnet")` on https://agent-registry-mcp.concordium.com/mcp
  - **Verify a verdict's signature against Vouch's on-chain keys:** https://vouch.mdloglabs.org/api/verify/0x993e4fe17003dc23a60bce2d1d95030a83fc89a91b76c84ce90c1abfcaefbbe3.json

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
