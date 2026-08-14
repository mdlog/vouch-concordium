import { describe, it, expect } from 'vitest';
import { getNetwork, NETWORKS, VOUCH_VERSION } from '../src/config.js';

describe('config', () => {
  it('exposes verified GOAT mainnet ERC-8004 addresses', () => {
    const m = getNetwork('goat-mainnet');
    expect(m.chainId).toBe(2345);
    expect(m.identityRegistry).toBe('0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
    expect(m.reputationRegistry).toBe('0x8004BAa17C55a88189AE136b182e5fdA19dE9b63');
  });
  it('exposes testnet3 as the dev network', () => {
    expect(getNetwork('goat-testnet').chainId).toBe(48816);
  });
  it('throws on unknown network', () => {
    // @ts-expect-error invalid name
    expect(() => getNetwork('ethereum')).toThrow(/Unknown network/);
  });
  it('pins VOUCH_VERSION', () => {
    expect(VOUCH_VERSION).toBe('0.1.0');
    expect(Object.keys(NETWORKS)).toEqual(['goat-mainnet', 'goat-testnet']);
  });
});
