import '../src/load-env.js';
/**
 * Bring the existing agent along: bind Vouch's EVM key — the key that controls ERC-8004
 * agent #352 on GOAT Network testnet3 — to Vouch's Concordium account through the CIS-8
 * External Key Registry (proof scheme: ethereum-personal-sign), then point Vouch's
 * CIS-8004 token at that binding with setExternalReference.
 *
 *   VOUCH_EVM_KEY_FILE=/path/to/.testnet-key npm run ccd:cis8
 * The key file is read in-process only; nothing secret is printed.
 */
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import { loadCcdEnv } from '../src/ccd-composition.js';
import { loadAccountFromExport } from '../src/concordium/keys.js';
import { RegistryClient } from '../src/concordium/registry.js';
import { GrpcChainWriter, makeGrpcClient } from '../src/concordium/chain.js';
import { loadState, saveState } from '../src/concordium/state.js';
import { txUrl } from '../src/concordium/network.js';

const env = loadCcdEnv();
const keyFile = process.env.VOUCH_EVM_KEY_FILE ?? '/media/mdlog/mdlog/Project-MDlabs/MDlabs-home/GOAT/vouch/.testnet-key';
const EVM_NAMESPACE = process.env.VOUCH_EVM_NAMESPACE ?? 'eip155:48816';   // GOAT testnet3, where Vouch is ERC-8004 agent #352
if (!env.vouchKeyFile) throw new Error('need .keys/vouch.export');
const vouch = loadAccountFromExport(env.vouchKeyFile);
const evm = privateKeyToAccount(readFileSync(keyFile, 'utf8').trim() as `0x${string}`);
const registry = new RegistryClient(env.net);
const chain = new GrpcChainWriter(makeGrpcClient(env.net));
const state = loadState();
if (!state?.agents.vouch) throw new Error('run npm run ccd:setup first');

const externalKey = { namespace: EVM_NAMESPACE, key_type: 'secp256k1-uncompressed', public_key_hex: evm.publicKey.slice(2) };
console.log(`EVM agent key ${evm.address} (${EVM_NAMESPACE}) → Concordium ${vouch.address}`);

const existing = await registry.ownerOfKey(externalKey) as { owner?: string; status?: string } | null;
let registerTx = state.cis8?.registerTx;
if (existing && JSON.stringify(existing).includes(vouch.address)) {
  console.log('  = CIS-8 binding already active');
} else {
  const { bytes_hex } = await registry.cis8CanonicalBytes({
    concordium_account: vouch.address, external_namespace: EVM_NAMESPACE, external_key_namespace: EVM_NAMESPACE,
    external_key_type: 'secp256k1-uncompressed', external_public_key_hex: externalKey.public_key_hex, proof_scheme: 'ethereum-personal-sign',
  });
  const signature = await evm.signMessage({ message: { raw: `0x${bytes_hex}` } });   // EIP-191 personal_sign over the canonical bytes
  const call = await registry.buildCis8Register(vouch.address, externalKey, { scheme: 'ethereum-personal-sign', signature_hex: signature.slice(2) }, [
    { key: 'agent', value: `ERC-8004 agent #352 on ${EVM_NAMESPACE} (IdentityRegistry 0x556089008Fc0a60cD09390Eca93477ca254A5522)` },
    { key: 'concordiumAgent', value: `CIS-8004 ${state.agents.vouch.badge}` },
  ]);
  const out = await chain.updateContract(vouch, call);
  if (!out.success) throw new Error(`CIS-8 register rejected: ${out.rejectReason}`);
  registerTx = out.txHash;
  console.log(`  ✓ CIS-8 registerExternalKey: ${txUrl(env.net, out.txHash)}`);
}

let externalReferenceTx = state.cis8?.externalReferenceTx;
if (!externalReferenceTx) {
  try {
    const ref = { contract_address: { index: Number(env.net.cis8.index), subindex: Number(env.net.cis8.subindex) }, kind: 'Cis8', key: externalKey };
    const out = await chain.updateContract(vouch, await registry.buildSetExternalReference(vouch.address, BigInt(state.agents.vouch.tokenId), ref));
    if (out.success) { externalReferenceTx = out.txHash; console.log(`  ✓ setExternalReference on Vouch token: ${txUrl(env.net, out.txHash)}`); }
    else console.warn(`  ! setExternalReference rejected (binding still valid): ${out.rejectReason}`);
  } catch (e) { console.warn(`  ! setExternalReference skipped: ${(e as Error).message}`); }
}

state.cis8 = { externalKey: `${EVM_NAMESPACE}:${evm.address}`, registerTx: registerTx!, externalReferenceTx, evmAddress: evm.address };
saveState(state);
console.log(`\nowner_of_key now: ${JSON.stringify(await registry.ownerOfKey(externalKey)).slice(0, 300)}`);
console.log('Re-run npm run ccd:setup to put the external reference into Vouch\'s card (re-pins the hash).');
