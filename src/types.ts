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
  mode: 'self-audit';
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
}
