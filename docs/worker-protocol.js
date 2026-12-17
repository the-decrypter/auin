const utf8 = new TextEncoder();
const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const encode = value => btoa(Array.from(value, c => String.fromCharCode(c)).join(''))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function request(worker, path, value, signal) {
  const id = crypto.randomUUID();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: utf8.encode(path + ':' + id)
  }, worker.key, utf8.encode(JSON.stringify({ at: Date.now(), value }))));
  const packet = new Uint8Array(12 + encrypted.length);
  packet.set(iv);
  packet.set(encrypted.subarray(-16), 12);
  packet.set(encrypted.subarray(0, -16), 28);
  const response = await fetch(worker.url + path, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, body: encode(packet) })
  });
  if (response.status === 401) throw new Error('Pairing failed. Check the code and both device clocks.');
  const type = response.headers.get('content-type') || '';
  if (!type.startsWith(path === '/info' ? 'text/plain' : 'application/x-ndjson')) throw new Error('The worker is unavailable.');
  let index = 0;
  return { response, async read(line) {
    const bytes = decode(line);
    if (bytes.length < 29) throw new Error('Invalid worker reply.');
    const payload = new Uint8Array(bytes.length - 12);
    payload.set(bytes.subarray(28));
    payload.set(bytes.subarray(12, 28), bytes.length - 28);
    const decoded = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: utf8.encode(id + ':' + index++)
    }, worker.key, payload);
    const reply = JSON.parse(new TextDecoder().decode(decoded));
    if (reply.error) throw new Error(reply.error);
    return reply;
  } };
}
