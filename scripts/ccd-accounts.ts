import '../src/load-env.js';
/** Show the three Concordium accounts loaded from .keys/*.export and their testnet CCD balances (no secrets printed). */
import { loadCcdEnv } from '../src/ccd-composition.js';
import { loadAccountFromExport } from '../src/concordium/keys.js';
import { makeGrpcClient } from '../src/concordium/chain.js';
import { accountUrl } from '../src/concordium/network.js';

const env = loadCcdEnv();
const client = makeGrpcClient(env.net);
for (const [role, file] of [['vouch', env.vouchKeyFile], ['sponsor', env.sponsorKeyFile], ['owner', env.ownerKeyFile]] as const) {
  if (!file) { console.log(`${role.padEnd(8)} — missing .keys/${role}.export`); continue; }
  const acct = loadAccountFromExport(file);
  try {
    const info = await client.getAccountInfo(acct.accountAddress);
    const ccd = Number(info.accountAmount.microCcdAmount) / 1e6;
    console.log(`${role.padEnd(8)} ${acct.address}  ${ccd.toLocaleString()} CCD  ${accountUrl(env.net, acct.address)}`);
  } catch (e) {
    console.log(`${role.padEnd(8)} ${acct.address}  (not found on ${env.net.name}: ${(e as Error).message.slice(0, 80)})`);
  }
}
