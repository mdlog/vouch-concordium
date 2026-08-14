import { parseAbi } from 'viem';

// ERC-8004 IdentityRegistry (ABI-compatible with @goatnetwork/agentkit@0.2.3).
export const IDENTITY_ABI = parseAbi([
  'function name() view returns (string)',
  'function register(string agentURI) returns (uint256 agentId)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'function getAgentWallet(uint256 agentId) view returns (address)',
]);

// ERC-8004 ReputationRegistry (signature verified from agentkit give-feedback.js).
export const REPUTATION_ABI = parseAbi([
  'function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)',
  'function getSummary(uint256 agentId, address[] clientAddresses, string tag1, string tag2) view returns (uint64 count, int128 summaryValue, uint8 summaryValueDecimals)',
]);
