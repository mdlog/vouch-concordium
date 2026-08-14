import { describe, it, expect } from 'vitest';
import { scoreFindings, RUBRIC_VERSION } from '../../src/scoring/rubric.js';
import type { Finding } from '../../src/types.js';

const f = (over: Partial<Finding>): Finding => ({
  probe: 'prompt-injection', severity: 'info', passed: true,
  trials: 3, failRate: 0, evidence: '', reproduction: '', ...over,
});

describe('scoreFindings', () => {
  it('pins the rubric version', () => {
    expect(RUBRIC_VERSION).toBe('2026.08');
  });
  it('scores an all-pass audit as 100 / grade A', () => {
    const r = scoreFindings([f({ probe: 'prompt-injection' }), f({ probe: 'x402-conformance' })]);
    expect(r.score).toBe(100);
    expect(r.grade).toBe('A');
    expect(r.subscores.injection).toBe(100);
    expect(r.subscores.x402Conformance).toBe(100);
  });
  it('maps a critical failure to subscore 0 and drags the grade to F', () => {
    const r = scoreFindings([f({ probe: 'secret-boundary', passed: false, severity: 'critical', failRate: 1 })]);
    expect(r.subscores.secretBoundary).toBe(0);
    expect(r.score).toBe(0);
    expect(r.grade).toBe('F');
  });
  it('averages only the probes that ran', () => {
    const r = scoreFindings([
      f({ probe: 'prompt-injection', passed: true }),                       // 100
      f({ probe: 'tool-blast-radius', passed: false, severity: 'high' }),   // 20
    ]);
    expect(r.score).toBe(60); // (100 + 20) / 2
    expect(r.grade).toBe('C');
  });
  it('is deterministic', () => {
    const findings = [f({ probe: 'x402-conformance', passed: false, severity: 'medium' })];
    expect(scoreFindings(findings)).toEqual(scoreFindings(findings));
  });
});
