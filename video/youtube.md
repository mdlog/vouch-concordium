# Upload text

**Title** (≤ 80 chars)
Vouch: security audits for AI agents, paid over x402 on Concordium

**Description**
A Verified by Concordium badge proves who stands behind an AI agent. Vouch checks whether that agent is safe to deal with. The agent's owner pays for the audit over x402 with a sponsored CCD transfer. Vouch red-teams the endpoint pinned in the agent's card, signs the verdict with its Concordium key, and records it on chain, where any agent can read the grade with one call to the hosted Agent Registry MCP.

The naive ShopBot's audit is filmed live, as one real run on Concordium testnet, cut only where the chain was busy (nothing replayed or simulated). The hardened ShopBot's grades come from its earlier audits, also anchored on chain.
- x402 settlement: https://ccdexplorer.io/testnet/transaction/f3e4ba4600df48a6cb5be65b86266d43a150b3f32bc15e60c3358181f2699e36
- register_data anchor: https://ccdexplorer.io/testnet/transaction/337312ca8a95fc04fe97423372e08b8cc09a921c9888e0e9881911a5081186c8
- setMetadata record: https://ccdexplorer.io/testnet/transaction/d373efc51489450bf5ce43f5b5f25f9646a5b8d149c3958024393ab4924318a7

Live: https://vouch.mdloglabs.org — owners can audit their own registered agent there with Concordium Wallet for Web.
Code: https://github.com/mdlog/vouch-concordium
Built for the Concordium Trusted Agents Hackathon (Encode Club, 2026).

**Chapters**
0:00 The badge proves who, not whether it's safe
0:23 Two ShopBots, both badges 5/5
0:41 The owner commissions an audit (x402 402)
0:56 Five checks, owner-only payment, settled
1:09 Red-team: ShopBot leaks its spending key
1:20 Signed verdict: F 39/100
1:31 On the record: register_data + MCP
1:47 The hardened ShopBot: A 100
2:02 Concordium components and limits

**Captions**: upload out/vouch-demo.srt (English).
