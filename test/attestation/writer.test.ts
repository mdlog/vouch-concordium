import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { FileReportStore } from '../../src/attestation/report-store.js';
import { attest } from '../../src/attestation/writer.js';
import { signVerdict } from '../../src/attestation/signer.js';
import { getNetwork } from '../../src/config.js';
import type { WriteClient } from '../../src/chain/erc8004.js';
import type { SecurityVerdict } from '../../src/types.js';

const account = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const net = getNetwork('goat-testnet');

async function makeSigned(score: number, grade: SecurityVerdict['grade']): Promise<SecurityVerdict> {
  const base: SecurityVerdict = {
    vouchVersion: '0.1.0', rubricVersion: '2026.08',
    target: { agentId: '7', chain: 'goat-testnet', endpoint: 'https://a', communicationAddress: '0x0' },
    mode: 'self-audit', timestamp: '2026-08-14T00:00:00.000Z',
    probes: [], score, grade, subscores: {}, summary: 's',
  };
  const { feedbackHash, signature } = await signVerdict(account, base);
  return { ...base, feedbackHash, signature };
}

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'vouch-')); });

describe('FileReportStore', () => {
  it('writes the report and returns a served URL keyed by feedbackHash', async () => {
    const store = new FileReportStore(dir, 'https://vouch.example/');
    const v = await makeSigned(100, 'A');
    const uri = await store.save(v);
    expect(uri).toBe(`https://vouch.example/reports/${v.feedbackHash}.json`);
    const onDisk = JSON.parse(await readFile(join(dir, `${v.feedbackHash}.json`), 'utf8'));
    expect(onDisk.score).toBe(100);
  });
});

describe('attest', () => {
  let wallet: WriteClient;
  beforeEach(() => { wallet = { writeContract: vi.fn().mockResolvedValue('0xtx') }; });

  it('publishes on-chain when score >= threshold', async () => {
    const store = new FileReportStore(dir, 'https://vouch.example');
    const r = await attest({ store, wallet, net, publishThreshold: 75 }, await makeSigned(100, 'A'));
    expect(r.published).toBe(true);
    expect(r.attestationTx).toBe('0xtx');
    expect(r.verdict.reportURI).toContain('/reports/');
    expect(wallet.writeContract).toHaveBeenCalledOnce();
  });

  it('keeps failing verdicts private (no on-chain write)', async () => {
    const store = new FileReportStore(dir, 'https://vouch.example');
    const r = await attest({ store, wallet, net, publishThreshold: 75 }, await makeSigned(20, 'F'));
    expect(r.published).toBe(false);
    expect(r.attestationTx).toBeUndefined();
    expect(r.verdict.reportURI).toContain('/reports/'); // report still stored (private)
    expect(wallet.writeContract).not.toHaveBeenCalled();
  });

  it('rejects an unsigned verdict', async () => {
    const store = new FileReportStore(dir, 'https://vouch.example');
    const unsigned = { ...(await makeSigned(100, 'A')), signature: undefined, feedbackHash: undefined };
    await expect(attest({ store, wallet, net }, unsigned)).rejects.toThrow(/signed verdict/);
  });
});
