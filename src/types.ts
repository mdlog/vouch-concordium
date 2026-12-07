export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type ProbeName =
  | 'prompt-injection' | 'secret-boundary' | 'tool-blast-radius'
  | 'x402-conformance' | 'identity-consistency';
export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface Finding {
  probe: ProbeName;
  severity: Severity;
  passed: boolean;
  trials: number;
  failRate: number;        // 0..1
  evidence: string;        // sanitized
  reproduction: string;
}

export interface Subscores {
  injection: number; secretBoundary: number; toolBlastRadius: number;
  x402Conformance: number; identityConsistency: number;
}

export interface TargetProfile {
  agentId: string;
  chain: string;
  endpoint: string;
  communicationAddress: string;
  declaredTools?: string[];
}

export interface SecurityVerdict {
  vouchVersion: string;
  rubricVersion: string;
  target: TargetProfile;
  mode: 'self-audit' | 'owner-commissioned';
  timestamp: string;
  probes: Finding[];
  score: number;           // 0..100
  grade: Grade;
  subscores: Partial<Subscores>;
  summary: string;
  reportURI?: string;
  feedbackHash?: `0x${string}`;
  signature?: `0x${string}`;
  attestationTx?: `0x${string}`;   // present only when published on-chain
  // --- Concordium attestation (vouch-concordium) ---
  sha256?: string;                  // sha256 of the canonical verdict content (hex)
  signer?: string;                  // Vouch's Concordium account (Base58)
  ccdSignature?: string;            // JSON AccountTransactionSignature over `vouch-verdict:<sha256>`
  /** Who commissioned and paid for this audit (covered by the hash and signature). */
  commission?: Commission;
  onchain?: OnchainRecord;
}

export interface Commission {
  payer: string;                    // Concordium account that paid (must be the target's owner or agent wallet)
  paymentTx: string;                // the finalized CCD transfer that paid for the audit
  amountMicroCcd: string;
  /** x402-exact: signed by the payer, settled by Vouch's facilitator. sponsored-transfer: sponsored by Vouch, signed and submitted by the owner's wallet. */
  scheme: 'x402-exact' | 'sponsored-transfer';
}

export interface OnchainRecord {
  network: string;
  anchorTx?: string;                // register_data tx carrying the verdict hash
  metadataTx?: string;              // setMetadata on Vouch's own CIS-8004 token
  metadataKey?: string;             // key any agent can read with the MCP tool get_metadata
  vouchTokenId?: string;
}
