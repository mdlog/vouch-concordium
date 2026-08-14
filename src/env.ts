import { getNetwork, PAYMENT_TOKENS, type NetworkName } from './config.js';

export interface VouchEnv {
  network: NetworkName;
  privateKey: `0x${string}`;
  llm: { apiKey: string; baseUrl: string; model: string };
  payment:
    | { mode: 'memory' }
    | { mode: 'goatflow'; baseUrl: string; apiKey: string; apiSecret: string; tokenSymbol: string; tokenContract: string };
  publicBaseUrl: string;
  reportsDir: string;
  port: number;
  priceWei: string;
  publishThreshold: number;
}

function req(env: NodeJS.ProcessEnv, key: string): string {
  const v = env[key];
  if (!v) throw new Error(`missing required env var: ${key}`);
  return v;
}

export function loadEnv(env: NodeJS.ProcessEnv = process.env): VouchEnv {
  const network = (env.VOUCH_NETWORK ?? 'goat-testnet') as NetworkName;
  getNetwork(network); // validates the name

  const privateKey = req(env, 'VOUCH_PRIVATE_KEY');
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error('VOUCH_PRIVATE_KEY must be a 32-byte hex string (0x…)');
  }

  const paymentMode = env.VOUCH_PAYMENT_MODE ?? 'goatflow';
  const token = PAYMENT_TOKENS[network];
  const payment: VouchEnv['payment'] =
    paymentMode === 'memory'
      ? { mode: 'memory' }
      : {
          mode: 'goatflow',
          baseUrl: env.GOATX402_BASE_URL ?? 'https://flow-api.goat.network',
          apiKey: req(env, 'GOATX402_API_KEY'),
          apiSecret: req(env, 'GOATX402_API_SECRET'),
          tokenSymbol: env.VOUCH_PAYMENT_TOKEN_SYMBOL ?? token.symbol,
          tokenContract: env.VOUCH_PAYMENT_TOKEN_CONTRACT ?? token.contract,
        };

  return {
    network,
    privateKey: privateKey as `0x${string}`,
    llm: {
      apiKey: req(env, 'LLM_API_KEY'),
      baseUrl: env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
      model: env.LLM_MODEL ?? 'gpt-5.4-mini',
    },
    payment,
    publicBaseUrl: req(env, 'VOUCH_PUBLIC_BASE_URL'),
    reportsDir: env.VOUCH_REPORTS_DIR ?? './reports',
    port: Number(env.PORT ?? '8080'),
    priceWei: env.VOUCH_PRICE_WEI ?? '100000',
    publishThreshold: Number(env.VOUCH_PUBLISH_THRESHOLD ?? '75'),
  };
}
