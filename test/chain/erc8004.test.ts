import { describe, it, expect, vi } from 'vitest';
import {
  readIdentityName, getAgentWallet, getReputationSummary, writeFeedback, registerAgent,
  type ReadClient, type WriteClient,
} from '../../src/chain/erc8004.js';
import { getNetwork } from '../../src/config.js';

const net = getNetwork('goat-testnet');

describe('erc8004 read', () => {
  it('reads the identity registry name', async () => {
    const client: ReadClient = { readContract: vi.fn().mockResolvedValue('AgentIdentity') };
    expect(await readIdentityName(client, net)).toBe('AgentIdentity');
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ address: net.identityRegistry, functionName: 'name' }),
    );
  });
  it('reads an agent wallet', async () => {
    const client: ReadClient = { readContract: vi.fn().mockResolvedValue('0xabc') };
    expect(await getAgentWallet(client, net, 7n)).toBe('0xabc');
    expect(client.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'getAgentWallet', args: [7n] }),
    );
  });
  it('decodes a reputation summary tuple', async () => {
    const client: ReadClient = { readContract: vi.fn().mockResolvedValue([3n, 87n, 0]) };
    const s = await getReputationSummary(client, net, { agentId: 7n, clients: [], tag1: 'security', tag2: '' });
    expect(s).toEqual({ count: 3n, value: 87n, valueDecimals: 0 });
  });
});

describe('erc8004 write', () => {
  it('calls giveFeedback with mapped verdict fields', async () => {
    const wallet: WriteClient = { writeContract: vi.fn().mockResolvedValue('0xtx') };
    const tx = await writeFeedback(wallet, net, {
      agentId: 7n, score: 87, tag1: 'security', tag2: 'vouch:v0.1',
      endpoint: 'https://a', feedbackURI: 'ipfs://r', feedbackHash: `0x${'ab'.repeat(32)}`,
    });
    expect(tx).toBe('0xtx');
    expect(wallet.writeContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: net.reputationRegistry,
        functionName: 'giveFeedback',
        args: [7n, 87n, 0, 'security', 'vouch:v0.1', 'https://a', 'ipfs://r', `0x${'ab'.repeat(32)}`],
      }),
    );
  });
  it('calls register with the agent URI', async () => {
    const wallet: WriteClient = { writeContract: vi.fn().mockResolvedValue('0xreg') };
    expect(await registerAgent(wallet, net, 'https://vouch/agent.json')).toBe('0xreg');
    expect(wallet.writeContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'register', args: ['https://vouch/agent.json'] }),
    );
  });
});
