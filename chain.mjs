import { readFile } from 'node:fs/promises';

const networks = {
  'base-sepolia': { label: 'Base Sepolia public testnet', chainId: '0x14a34', rpc: 'https://sepolia.base.org', explorer: 'https://sepolia.basescan.org' },
  base: { label: 'Base mainnet', chainId: '0x2105', rpc: 'https://mainnet.base.org', explorer: 'https://basescan.org' }
};
const addressPattern = /^0x[a-f0-9]{40}$/i;
const identifierPattern = /^0x[a-f0-9]{64}$/i;
const config = JSON.parse(await readFile(new URL('./chain/config.json', import.meta.url), 'utf8'));
const network = networks[process.env.AUIN_CHAIN || config.chain];
const address = process.env.AUIN_REGISTRY_ADDRESS || config.registry;
const validRegistry = network && addressPattern.test(address ?? '') ? address : null;

export function registryInfo(workerId) {
  const id = '0x' + workerId;
  return {
    label: network?.label,
    chainId: network?.chainId,
    registry: validRegistry,
    explorer: validRegistry ? network.explorer + '/address/' + validRegistry : null,
    id,
    joinData: '0xad677d0b' + workerId,
    leaveData: '0x5265303c' + workerId
  };
}

export function membershipData(owner, id) {
  if (!addressPattern.test(owner ?? '') || !identifierPattern.test(id ?? '')) throw new Error('Invalid wallet or worker identifier.');
  return '0xb7424c44' + owner.slice(2).toLowerCase().padStart(64, '0') + id.slice(2).toLowerCase();
}

export async function confirmedMembership(owner, id) {
  if (!validRegistry) throw new Error('The public registry is awaiting deployment.');
  const result = await fetch(network.rpc, {
    method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(7000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call',
      params: [{ to: validRegistry, data: membershipData(owner, id) }, 'safe'] })
  });
  if (!result.ok) throw new Error('Public registry is temporarily unavailable.');
  const { result: value } = await result.json();
  if (!/^0x0{63}[01]$/.test(value ?? '')) throw new Error('The configured address did not return an AUIN membership result.');
  return value.endsWith('1');
}
