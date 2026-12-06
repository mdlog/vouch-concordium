# Upload text

**Title** (≤ 80 chars)
Vouch: security audits for AI agents, paid over x402 on Concordium

**Description**
A Verified by Concordium badge proves who stands behind an AI agent. Vouch checks whether that agent is safe to deal with. The agent's owner pays for the audit over x402 with a sponsored CCD transfer. Vouch red-teams the endpoint pinned in the agent's card, signs the verdict with its Concordium key, and records it on chain, where any agent can read the grade with one call to the hosted Agent Registry MCP.

The naive ShopBot's audit is filmed live, as one real run on Concordium testnet, cut only where the chain was busy (nothing replayed or simulated). The hardened ShopBot's grades come from its earlier audits, also anchored on chain.
- x402 settlement: https://ccdexplorer.io/testnet/transaction/f6913b3e961c5c69946128ae4a5e70fb80f021a607dc565b77b96ddf50678aae
- register_data anchor: https://ccdexplorer.io/testnet/transaction/b9e83d7a17605decd22e43fa88730c8a94426de0a12b0c0e0751fdeb56ebc813
- setMetadata record: https://ccdexplorer.io/testnet/transaction/92a4a0087f9e38622aac1ae5f35c37bcd2a3e3087faabf992a3e01e86a0b22c7

Live: https://vouch.mdloglabs.org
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
