import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

export function pairingKey(code) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code ?? '')) throw new Error('Enter the full worker pairing code.');
  return Buffer.from(code, 'base64url');
}

export function seal(key, context, value) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64url');
}

export function open(key, context, encoded) {
  const packet = Buffer.from(encoded, 'base64url');
  if (packet.length < 29) throw new Error('Invalid encrypted packet.');
  const cipher = createDecipheriv('aes-256-gcm', key, packet.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(packet.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(packet.subarray(28)), cipher.final()]).toString());
}

export function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}
