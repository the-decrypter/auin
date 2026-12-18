import { randomBytes } from 'node:crypto';
import { hostname, homedir } from 'node:os';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const endpoint = 'https://www.skinteractive.online/api/device';
const ollama = 'http://127.0.0.1:' + Number(process.env.AUIN_OLLAMA_PORT || 11434);
const directory = process.env.AUIN_DATA_DIR || join(homedir(), '.auin');
const identity = join(directory, 'relay-token');
const marker = process.env.AUIN_RELAY_STATUS || join(directory, 'cloud-status.json');
await mkdir(directory, { recursive: true, mode: 0o700 });
const random = length => randomBytes(length).toString('base64url');
let credential;
try { credential = (await readFile(identity, 'utf8')).trim(); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  credential = random(32);
  try { await writeFile(identity, credential, { mode: 0o600, flag: 'wx' }); }
  catch (race) {
    if (race.code !== 'EEXIST') throw race;
    credential = (await readFile(identity, 'utf8')).trim();
  }
}
if (!/^[A-Za-z0-9_-]{43}$/.test(credential)) throw new Error('Invalid local cloud device credential.');

let lastStatus;
async function show(value) {
  const content = JSON.stringify(value);
  if (content === lastStatus) return;
  const temporary = marker + '.' + process.pid;
  await writeFile(temporary, content, { mode: process.env.AUIN_RELAY_STATUS ? 0o644 : 0o600 });
  await rename(temporary, marker);
  lastStatus = content;
}

async function exchange(action, data = {}) {
  const reply = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...data })
  });
  if (!reply.ok) throw new Error('The AUIN device service is unavailable.');
  return reply.json();
}

async function getModels() {
  try {
    const reply = await fetch(ollama + '/api/tags', { signal: AbortSignal.timeout(3000), redirect: 'error' });
    if (!reply.ok) return null;
    return (await reply.json()).models.map(model => model.name)
      .filter(name => /^[A-Za-z0-9_./:-]{1,150}$/.test(name) && !name.endsWith('-cloud')).slice(0, 50);
  } catch { return null; }
}

async function pullModel(name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,59}(:[a-z0-9][a-z0-9._-]{0,59})?$/.test(name) || name.endsWith('-cloud')) {
    return { text: '', error: 'That model name is unavailable for remote downloads.' };
  }
  try {
    const reply = await fetch(ollama + '/api/pull', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30 * 60_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: name, stream: false })
    });
    if (!reply.ok || (await reply.json()).status !== 'success') return { text: '', error: 'Ollama could not download that model.' };
    return { text: 'Installed ' + name + '.' };
  } catch { return { text: '', error: 'Ollama did not complete the model download.' }; }
}

async function run(request, models) {
  if (!request || !models.includes(request.model) || !Array.isArray(request.messages) || request.messages.length > 12) {
    return { text: '', error: 'This model is unavailable on the worker.' };
  }
  try {
    const reply = await fetch(ollama + '/api/chat', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(220000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: request.model, messages: request.messages.map(({ role, content }) => ({ role, content })),
        stream: false, keep_alive: '5m', options: { num_ctx: 2048, num_predict: 768 }
      })
    });
    if (!reply.ok) return { text: '', error: 'The model failed to run.' };
    const answer = await reply.json();
    return { text: String(answer.message?.content ?? '').slice(0, 24000) };
  } catch { return { text: '', error: 'The worker did not complete the reply.' }; }
}

let codeExpires = 0;
let activationCode;
while (true) {
  try {
    const available = await getModels();
    const models = available ?? [];
    const reply = await exchange('poll', { models, modelPull: available !== null });
    if (reply.pending || reply.unknown) {
      if (reply.unknown || Date.now() >= codeExpires) {
        activationCode = random(16);
        await exchange('begin', { name: hostname().slice(0, 80), code: activationCode });
        codeExpires = Date.now() + 14 * 60_000;
      }
      await show({ message: 'Activate this device at skinteractive.online/activate.', code: activationCode });
    } else if (reply.disabled) {
      await show({ message: 'Website access is disabled by the owner.' });
    } else {
      activationCode = undefined;
      codeExpires = 0;
      await show({ message: models.length ? 'Ready in AUIN Online.' : 'Activated. Download a model to become ready.' });
      if (reply.job) {
        const answer = reply.request?.kind === 'model_pull' ? await pullModel(reply.request.model) : await run(reply.request, models);
        await exchange('complete', { job: reply.job, answer });
      }
    }
    await wait(12000);
  } catch {
    await show({ message: 'Waiting for the AUIN device service.' });
    await wait(30000);
  }
}
