import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { digest } from './crypto.mjs';

const serialize = value => JSON.stringify(value);
const genesis = '0'.repeat(64);

export function verifyLedger(blocks, publicKey) {
  let previous = genesis;
  for (const [index, block] of blocks.entries()) {
    const { hash, signature, ...content } = block;
    if (content.index !== index || content.previous !== previous ||
        hash !== digest(serialize(content)) ||
        !verify(null, Buffer.from(hash), publicKey, Buffer.from(signature, 'base64url'))) return false;
    previous = hash;
  }
  return true;
}

export async function loadWorker(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const identity = join(directory, 'identity.json');
  let keys;
  try {
    keys = JSON.parse(await readFile(identity, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    keys = generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    try {
      await writeFile(identity, serialize(keys), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      keys = JSON.parse(await readFile(identity, 'utf8'));
    }
  }
  const filename = join(directory, 'receipts.json');
  let blocks = [];
  try {
    blocks = JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!Array.isArray(blocks) || !verifyLedger(blocks, keys.publicKey)) throw new Error('Worker receipt ledger failed verification.');
  return {
    id: digest(keys.publicKey).slice(0, 24),
    summary: () => ({
      jobs: blocks.length,
      tokens: blocks.reduce((total, block) => total + block.tokens, 0),
      tip: blocks.at(-1)?.hash ?? genesis
    }),
    async record(tokens) {
      const content = { index: blocks.length, previous: blocks.at(-1)?.hash ?? genesis, time: Date.now(), tokens };
      const hash = digest(serialize(content));
      const signature = sign(null, Buffer.from(hash), keys.privateKey).toString('base64url');
      const next = [...blocks, { ...content, hash, signature }];
      await writeFile(filename + '.new', serialize(next), { mode: 0o600 });
      await rename(filename + '.new', filename);
      blocks = next;
    }
  };
}
