import '../src/load-env.js';
/**
 * Create Vouch's three testnet accounts (vouch, sponsor, owner) from this machine, without a
 * browser wallet:
 *   1. a 24-word BIP-39 seed is generated once into .keys/seed-phrase.txt (chmod 600; it can be
 *      restored into Concordium Wallet for Web to view the accounts);
 *   2. a V1 identity request goes to the Concordium *Test* IDP (ipIdentity 0), which issues a test
 *      identity from fictional attributes — no documents, test networks only;
 *   3. three credentials (credNumber 0, 1, 2) are deployed, creating three accounts;
 *   4. each account gets testnet CCD from the wallet-proxy faucet;
 *   5. keys are written as wallet-export files .keys/{vouch,sponsor,owner}.export (chmod 600).
 * Idempotent: every step is skipped when its output already exists. Nothing secret is printed.
 */
import { existsSync, readFileSync } from 'node:fs';
import {
  ConcordiumHdWallet, createIdentityRequest, createCredentialPayload, signCredentialTransaction,
  serializeCredentialDeploymentPayload, getAccountAddress, TransactionExpiry, AccountAddress, TransactionHash,
  type IdentityObjectV1, type Versioned,
} from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import { KEYS, WALLET_PROXY, loadOrCreateSeed, testIdp, writeSecret } from './ccd-wallet-lib.js';

const ROLES = ['vouch', 'sponsor', 'owner'] as const;
const IDP_INDEX = 0;
const IDENTITY_INDEX = 0;
const REDIRECT = 'http://localhost/vouch-identity';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl());
const { seedHex, created } = loadOrCreateSeed();
console.log(`seed: ${created ? 'generated' : 'reused'} (${KEYS}/seed-phrase.txt)`);
const wallet = ConcordiumHdWallet.fromHex(seedHex, 'Testnet');
const globalContext = await client.getCryptographicParameters();
const idp = await testIdp();

// ---- 2. identity ---------------------------------------------------------------------------
const identityFile = `${KEYS}/identity.json`;
async function obtainIdentity(): Promise<IdentityObjectV1> {
  if (existsSync(identityFile)) {
    console.log('identity: reused');
    return (JSON.parse(readFileSync(identityFile, 'utf8')) as Versioned<IdentityObjectV1>).value;
  }
  const arThreshold = Math.max(1, Object.keys(idp.arsInfos).length - 1);
  const idObjectRequest = createIdentityRequest({
    ipInfo: idp.ipInfo, arsInfos: idp.arsInfos, globalContext, arThreshold, seed: seedHex, net: 'Testnet', identityIndex: IDENTITY_INDEX,
  });
  const start = `${idp.metadata.issuanceStart}?scope=identity&response_type=code&redirect_uri=${encodeURIComponent(REDIRECT)}&state=${encodeURIComponent(JSON.stringify({ idObjectRequest }))}`;
  const r1 = await fetch(start, { redirect: 'manual' });
  const formUrl = r1.headers.get('location');
  if (r1.status !== 302 || !formUrl) throw new Error(`IDP start: HTTP ${r1.status}`);
  const [, idCredPub, sig] = new URL(formUrl).pathname.match(/\/verify\/v1\/([0-9a-f]+)\/([0-9a-f]+)/) ?? [];
  if (!idCredPub || !sig) throw new Error(`unexpected verifier URL ${formUrl}`);

  // Fictional test attributes, in the same shape as the Test IDP's own "Fill random test values".
  const now = new Date();
  const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '');
  const yearsFrom = (n: number) => new Date(Date.UTC(now.getUTCFullYear() + n, 0, 15));
  const form = new URLSearchParams({
    id_cred_pub: idCredPub, endpoint_version: 'v1', id_cred_pub_signature: sig,
    firstName: 'Vouch', lastName: 'Testoperator', sex: '0', dob: '19900115',
    countryOfResidence: 'DK', nationality: 'DK', idDocType: '1', idDocNo: 'TEST-DOC-352352', idDocIssuer: 'DK',
    idDocIssuedAt: ymd(yearsFrom(-2)), idDocExpiresAt: ymd(yearsFrom(5)), nationalIdNo: 'TEST-N-352352', taxIdNo: 'TEST-T-352352',
    expiry: `${now.getUTCFullYear() + 10}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`,
  });
  const r2 = await fetch(new URL('/api/submit', formUrl), { method: 'POST', body: form, redirect: 'manual' });
  let loc = r2.headers.get('location') ?? '';
  // the verifier may bounce through the IDP before landing on our redirect URI
  for (let hops = 0; loc && !loc.startsWith(REDIRECT) && hops < 5; hops++) {
    const r = await fetch(loc, { redirect: 'manual' });
    loc = r.headers.get('location') ?? '';
  }
  if (!loc.startsWith(REDIRECT)) throw new Error(`IDP submit: HTTP ${r2.status}, no redirect to ${REDIRECT} (${(await r2.text()).slice(0, 300)})`);
  const hash = new URL(loc).hash.slice(1);
  const params = new URLSearchParams(hash);
  if (params.get('error')) throw new Error(`IDP error: ${params.get('error')}`);
  const codeUri = params.get('code_uri');
  if (!codeUri) throw new Error(`no code_uri in redirect: ${hash.slice(0, 200)}`);
  for (let i = 0; i < 60; i++) {
    const res = await (await fetch(codeUri)).json() as { status: string; token?: { identityObject: Versioned<IdentityObjectV1> }; detail?: string };
    if (res.status === 'done' && res.token) {
      writeSecret(identityFile, JSON.stringify(res.token.identityObject));
      console.log('identity: issued by Test IDP');
      return res.token.identityObject.value;
    }
    if (res.status === 'error') throw new Error(`identity rejected: ${res.detail}`);
    await sleep(2000);
  }
  throw new Error('identity still pending after 2 minutes');
}
const idObject = await obtainIdentity();

// ---- 3–5. accounts --------------------------------------------------------------------------
async function faucet(address: string): Promise<string> {
  const res = await fetch(`${WALLET_PROXY}/v0/testnetGTUDrop/${address}`, { method: 'PUT' });
  const body = await res.text();
  if (!res.ok) return `faucet HTTP ${res.status}: ${body.slice(0, 160)}`;
  try { return `faucet tx ${JSON.parse(body).submissionId}`; } catch { return `faucet: ${body.slice(0, 160)}`; }
}

for (const [credNumber, role] of ROLES.entries()) {
  const file = `${KEYS}/${role}.export`;
  if (existsSync(file)) { console.log(`${role}: exists`); continue; }
  const expiry = TransactionExpiry.futureMinutes(10);
  const payload = createCredentialPayload({
    ipInfo: idp.ipInfo, globalContext, arsInfos: idp.arsInfos, idObject, revealedAttributes: [],
    seedAsHex: seedHex, net: 'Testnet', identityIndex: IDENTITY_INDEX, credNumber,
  }, expiry);
  const signKey = wallet.getAccountSigningKey(IDP_INDEX, IDENTITY_INDEX, credNumber).toString('hex');
  const verifyKey = wallet.getAccountPublicKey(IDP_INDEX, IDENTITY_INDEX, credNumber).toString('hex');
  const signature = await signCredentialTransaction(payload, signKey);
  const address = AccountAddress.toBase58(getAccountAddress(payload.unsignedCdi.credId));

  const already = await client.getAccountInfo(AccountAddress.fromBase58(address)).then(() => true, () => false);
  if (!already) {
    const tx = await client.sendCredentialDeploymentTransaction(serializeCredentialDeploymentPayload([signature], payload), expiry);
    console.log(`${role}: credential deployment ${TransactionHash.toHexString(tx)}`);
    const out = await client.waitForTransactionFinalization(tx);
    if (out.summary?.type !== 'accountCreation') throw new Error(`${role}: account creation failed: ${JSON.stringify(out.summary).slice(0, 300)}`);
  }
  writeSecret(file, JSON.stringify({
    type: 'concordium-browser-wallet-account', v: 0, environment: 'testnet',
    value: {
      address,
      credentials: { '0': payload.unsignedCdi.credId },
      accountKeys: { threshold: 1, keys: { '0': { threshold: 1, keys: { '0': { signKey, verifyKey } } } } },
    },
  }, null, 2));
  console.log(`${role}: ${address}  (${await faucet(address)})`);
}
console.log('\nnext: npm run ccd:accounts');
