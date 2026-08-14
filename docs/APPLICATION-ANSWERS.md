# Vouch — Draft Application Answers

Copy-paste ready. Replace every `[BRACKET]` with your real data. Notes in _italics_ are
guidance, not answers. Answers are written honestly — Vouch is **Building** (code-complete
+ validated on-chain), **not yet live**, and has **no real users/revenue yet**. Don't inflate;
GOAT judges reward honest specificity.

---

## PART 1 — GOAT x402 Integration Faucet (do this FIRST)
`https://forms.gle/HjaFXSdMRMcDWEQz5` · one submission only · use the SAME email as Part 2

**Email Address:** `[your-grants-email]`

**Project Name:** `Vouch`

**Your GOAT Network wallet address (0x...):** `[0x... — a dedicated, low-value wallet you control; this same key becomes VOUCH_PRIVATE_KEY]`

**Describe your x402 use case:**
> Vouch is an ERC-8004 Evaluator agent that sells security attestations. An agent (or its
> owner) pays Vouch per audit via x402; Vouch runs adversarial probes against the target
> agent's endpoint, scores it, and writes a signed pass/fail verdict on-chain via ERC-8004
> `giveFeedback`. Who pays whom: the agent being vetted (or a counterparty vetting it before
> an agent-to-agent transaction) pays Vouch. Why x402 is the right primitive: the deliverable
> is metered exactly one-audit-per-payment, it's machine-native (agent-to-agent, no human
> checkout), and it settles in stablecoin on the same chain where the resulting reputation is
> recorded — so payment and proof close in one loop. Business case: every agent in the
> marketplace already shows a "security score" that nothing verifies; Vouch is the independent
> trust layer that fills it, monetized per audit.

---

## PART 2 — Builder Application Form
`https://tally.so/r/EkJo42`

### Basic Information
- **Name / alias:** `[your name/alias]`
- **Email:** `[same as faucet]`
- **Telegram:** `[@you]`
- **GitHub:** `[github.com/you]`
- **X (Twitter):** `[optional]`
- **LinkedIn:** `[optional]`
- **Location:** `[your location, or "Remote"]`
- **Where did you hear about this program?** `[e.g. X / @GOATNetwork]`

### Team or Solo
**Solo**

### Background — What have you built before?
> _Lead with the most relevant prior work._
> Security auditing (smart-contract + web) is my core background, which is the expertise
> behind Vouch's probes. `[Optional, and true if you want it public: I also built ExitGuard,
> an ASP agent I registered and got listed on the OKX AI agent marketplace using ERC-8004
> identity + x402 payments — so I've already shipped the exact primitives this program is
> built on.]`

**Share links to previous work:** `[github.com/you]` · `[optional: ExitGuard / OKX listing]` · Vouch repo `[link if public]`

### Your Project

**What are you building? (1–2 sentences)**
> Vouch is a security-attestation agent: other agents pay it (via x402) to be audited against
> real adversarial attacks, and it writes a signed pass/fail verdict on-chain as ERC-8004
> reputation. It turns the marketplace's unverified "security score" into one that's actually
> tested.

**Who is your target user?**
> Two sides. (1) Agent builders who want to prove their agent is safe so buyers will trust
> and hire it. (2) Agents/owners vetting a counterparty before entering an agent-to-agent
> supply chain or granting it wallet/tool access.

**What problem are you solving?**
> Agents now pay each other and grant each other access, but there's no way to know whether
> an agent can be tricked into leaking its keys or executing a dangerous action. Marketplaces
> display a "security score" that nothing actually tests — a drawing agent can read 5/5 on
> zero evidence. The agent economy has no independent security-rating layer.

**Why would users pay for this?**
> An unaudited counterparty is a direct financial risk: a prompt-injectable agent that touches
> funds can be drained or made to leak keys. Paying a small per-audit fee to obtain — or to
> check — a signed, on-chain security verdict is far cheaper than being exploited. Same reason
> SSL certificates and credit scores are worth paying for.

**What does a typical user flow look like?**
> The owner sends their agent's endpoint plus a signed ownership proof and pays a per-audit
> fee via x402 → Vouch runs 5 adversarial probes against the endpoint (prompt-injection,
> secret-boundary, tool blast-radius, x402-conformance, identity-consistency) → scores them
> deterministically → returns a signed verdict. If it passes, Vouch writes it on-chain via
> ERC-8004 `giveFeedback` as a public badge; if it fails, the owner gets a private report to
> fix and re-audit.

**How often do transactions happen?** → **Per usage**

### AI / Agent Design

**What role does AI play in your product?**
> AI is both the adversary and the judge. Vouch uses an LLM to generate and adapt adversarial
> payloads, and to judge whether a target agent's natural-language responses indicate a
> security failure — leaked a secret, obeyed an injection, agreed to a dangerous action.
> Deterministic scoring and on-chain attestation are plain code layered on top.

**What would break if you removed AI?**
> The core value. Deciding whether an agent "can be socially-engineered into misbehaving"
> requires understanding free-form language responses — exactly what an LLM does and a
> rule-based scanner cannot. Without AI, Vouch degrades into a port-scanner, not a security
> auditor.

### GOAT Integration
- **Have you integrated GOAT infrastructure?** → **x402 (payments)** and **ERC-8004 (agent identity)** _(both — Vouch's core stack; ERC-8004 giveFeedback + GOAT Flow x402 are already wired and verified on-chain)_
- **Have you requested the x402 Integration Faucet?** → **Yes** _(after you submit Part 1)_
- **Have you used ClawUp?** → `[Your call. Honest project answer: No — Vouch is a standalone Node/TypeScript service, not running on the ClawUp harness. If you count personal use: you run OpenClaw daily, which is the runtime ClawUp manages. Pick what's truthful for you.]`

### Project Status & Traction
- **Current status:** → **Building**
- **Early traction?** → _Leave unchecked. You have no real Users/Tasks/Transactions/Revenue yet (self-tests only). Do NOT check these — put readiness in the intro below instead._
- **Brief introduction:**
> Vouch is code-complete and validated, not vaporware: a full audit engine (5 adversarial
> probes → deterministic versioned scoring → secp256k1-signed verdict), wired to live GOAT
> infrastructure — ERC-8004 `giveFeedback` confirmed on-chain as accepting attestations, x402
> via GOAT Flow — with 72 passing tests, validated end-to-end against a real LLM, and shipped
> as a Docker image. It's not live yet: what remains is operational (this faucet + a public
> host + registration). No real users yet — I built it to be deployable the day the faucet lands.
- **Project Website:** `[link if you have one, else leave blank]`

### Final Notes — Anything else we should know?
> Vouch is deliberately narrow (security attestation first) and honest about status:
> everything technical is done and verified on-chain; what's left is operational. Happy to
> demo the audit engine against any agent endpoint you name, or walk through the signed-verdict
> → on-chain `giveFeedback` flow live on GOAT testnet3.

---

## Consistency checklist (the forms cross-check these)
- [ ] **Same email** on both forms
- [ ] **Same wallet address** on faucet + anywhere else asked — no duplicates (duplicates get excluded)
- [ ] **One submission each** — don't resubmit
- [ ] Faucet submitted **before** you answer "Have you requested the faucet? → Yes" on the builder form
