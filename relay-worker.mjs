import { request as httpRequest } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { hostname, homedir } from 'node:os';
import { mkdir, readFile, rename, writeFile, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const appliance = process.platform==='linux' && process.env.AUIN_MANAGED==='1'
  ? await import('./manage.mjs') : null;
const endpoint = 'https://www.skinteractive.online/api/device';
const ollama = 'http://127.0.0.1:' + Number(process.env.AUIN_OLLAMA_PORT || 11434);
const directory = process.env.AUIN_DATA_DIR || join(homedir(), '.auin');
const identity = join(directory, 'relay-token');
const marker = process.env.AUIN_RELAY_STATUS || join(directory, 'cloud-status.json');
const imageEndpoint = 'http://127.0.0.1:7861';
const imageName = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/;
const imageSizes = process.env.AUIN_IMAGE_RESOLUTION === 'full'
  ? { '1:1': '768x768', '3:2': '768x512', '2:3': '512x768' }
  : { '1:1': '512x512', '3:2': '576x384', '2:3': '384x576' };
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
      .filter(name => /^[A-Za-z0-9_./:-]{1,150}$/.test(name) && !name.endsWith('-cloud')).slice(0, 256);
  } catch { return null; }
}

async function pullModel(name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}(:[A-Za-z0-9][A-Za-z0-9._-]{0,99})?$/.test(name) || name.endsWith('-cloud')) {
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

async function getImageModel() {
  try {
    if (appliance && appliance.info().backend !== 'CUDA') return null;
    const name = (process.env.AUIN_IMAGE_MODEL || await readFile(join(directory, 'image-model'), 'utf8')).trim();
    if (!imageName.test(name)) return null;
    const reply = await fetch(imageEndpoint + '/v1/models', { signal: AbortSignal.timeout(2500), redirect: 'error' });
    if (reply.ok && (await reply.json()).data?.some(model => model.id === 'sd-cpp-local')) return name;
  } catch {}
  return null;
}

// sd-server sends its headers only after inference. Use a single absolute
// deadline instead of fetch's shorter header timeout on this loopback call.
function renderLocalImage(prompt, size) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(imageEndpoint + '/v1/images/generations', {
      method: 'POST', agent: false, signal: AbortSignal.timeout(600000),
      headers: { 'content-type': 'application/json' }
    }, res => {
      res.on('error', reject);
      if (res.statusCode !== 200) {
        reject(new Error('HTTP ' + res.statusCode));
        res.destroy();
        return;
      }
      const chunks = [];
      let bytes = 0;
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 1100000) res.destroy(new Error('oversize'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ model: 'sd-cpp-local', prompt, size, n: 1, output_format: 'jpeg', output_compression: 90 }));
  });
}

async function runImage(request, model) {
  const { prompt, ratio } = request;
  if (!model || request.model !== model || typeof prompt !== 'string' || /<sd_cpp_extra_args/i.test(prompt) || !prompt.trim() || prompt.length > 1500 ||
      !Object.hasOwn(imageSizes, ratio)) return { text: '', error: 'This image model is unavailable on the peer.' };
  const started = Date.now();
  try {
    const result = await renderLocalImage(prompt, imageSizes[ratio]);
    const image = JSON.parse(result)?.data?.[0]?.b64_json;
    if (typeof image !== 'string' || image.length > 1000000 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(image))
      return { text: '', error: 'The peer returned an invalid or oversized image.' };
    return { text: '', image };
  } catch (error) {
    const reason = error.code === 'ABORT_ERR' ? 'render exceeded ten minutes' :
      error.code === 'ECONNREFUSED' ? 'engine is offline' :
      error instanceof SyntaxError ? 'invalid engine response' :
      error.message === 'oversize' ? 'engine response too large' :
      /^HTTP [0-9]{3}$/.test(error.message) ? error.message : 'engine connection interrupted';
    return { text: '', error: 'Image failed after ' + Math.round((Date.now()-started)/1000) + ' s (' + reason + ').' };
  }
}

async function run(request, models, job) {
  if (!request || !models.includes(request.model) || !Array.isArray(request.messages) || request.messages.length > 12) {
    return { text: '', error: 'This model is unavailable on the worker.' };
  }
  try {
    const reply = await fetch(ollama + '/api/chat', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(220000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: request.model, messages: request.messages.map(({ role, content }) => ({ role, content })),
        stream: true, keep_alive: '5m', options: { num_ctx: 2048, num_predict: 768 }
      })
    });
    if (!reply.ok) return { text: '', error: 'The model failed to run.' };
    let text='',thinking='',buffer='',done=false,last=0,upload=null;
    const decoder=new TextDecoder();
    const parseLine=line=>{
      if(!line.trim())return;
      const data=JSON.parse(line);
      if(data.error)throw Error();
      text=(text+(data.message?.content||'')).slice(0,24000);
      thinking=(thinking+(data.message?.thinking||'')).slice(0,12000);
      done=!!data.done;
      if(!done && !upload && Date.now()-last>=850 && (text||thinking)){
        last=Date.now();
        upload=exchange('progress',{job,text,thinking}).catch(()=>{}).finally(()=>{upload=null;});
      }
    };
    for await (const chunk of reply.body){
      buffer+=decoder.decode(chunk,{stream:true});
      const lines=buffer.split('\n');
      buffer=lines.pop();
      for(const line of lines)parseLine(line);
    }
    parseLine(buffer+decoder.decode());
    if(!done)throw Error();
    return {text,...(thinking?{thinking}:{})};
  } catch { return { text: '', error: 'The worker did not complete the reply.' }; }
}

const exec = promisify(execFile);
const wantedSlots = Number(process.env.AUIN_CHAT_SLOTS || 1);
const active = new Map();
let gpuFreeMiB = null;
let lastGpuCheck = 0;
async function checkGpu() {
  if (Date.now() - lastGpuCheck < 30000) return gpuFreeMiB;
  lastGpuCheck = Date.now();
  try {
    const { stdout } = await exec('nvidia-smi', ['--query-gpu=memory.free', '--format=csv,noheader,nounits'], { timeout: 2500 });
    const values = stdout.trim().split(/\r?\n/).filter(line => /^\d+$/.test(line.trim())).map(Number);
    gpuFreeMiB = values.length ? Math.max(...values) : null;
  } catch { gpuFreeMiB = null; }
  return gpuFreeMiB;
}

async function modelVolumeFree() {
  try {
    let path = process.env.OLLAMA_MODELS;
    if (!path && process.platform === 'linux') {
      path = '/var/lib/auin-model-store';
      const mounts = await readFile('/proc/self/mountinfo', 'utf8');
      if (!mounts.split('\n').some(line => line.split(' ')[4] === path)) return null;
    }
    if (!path && process.platform === 'win32') path = join(homedir(), '.ollama', 'models');
    if (!path) return null;
    const space = await statfs(path, { bigint: true });
    const free = Number(space.bavail * space.bsize);
    return Number.isSafeInteger(free) && free >= 0 ? free : null;
  } catch { return null; }
}

async function reportResult(job, answer) {
  // Completion is idempotent. Retry a lost image upload without rendering twice.
  for (let attempt = 0; ; attempt++) {
    try { return await exchange('complete', { job, answer }); }
    catch (error) {
      if (!answer.image || attempt >= 2) throw error;
      await wait(1000 * (attempt + 1));
    }
  }
}

let codeExpires = 0;
let activationCode;
while (true) {
  try {
    const available = await getModels();
    const models = available ?? [];
    const imageModel = await getImageModel();
    if(appliance?.due() && !active.size && !await statfs('/run/auin-image-install').then(()=>true,()=>false)){
      const update=await appliance.manage({command:'install'});
      if(update.restart){appliance.reboot();await wait(60000);continue;}
    }
    const gpu = await checkGpu();
    const chatSlots = gpu !== null && [2, 3].includes(wantedSlots) ? wantedSlots : 1;
    const exclusive = [...active.values()].some(kind => kind === 'model_pull' || kind === 'image' || kind === 'maintenance');
    const modelFreeBytes = await modelVolumeFree();
    const reply = await exchange('poll', { management:appliance?.info(), models, modelFreeBytes, imageModel, modelPull: available !== null, gpuFreeMiB: gpu, chatSlots,
      claim: !exclusive && active.size < chatSlots });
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
      appliance?.healthy();
      activationCode = undefined;
      codeExpires = 0;
      await show({ message: imageModel ? 'Ready for image generation in AUIN Online.' :
        models.length ? 'Ready in AUIN Online.' : 'Activated. Download a model to become ready.' });
      if (reply.job) {
        const kind = reply.request?.kind ?? 'chat';
        active.set(reply.job, kind);
        const work = kind === 'maintenance' && appliance ?
          (active.size===1 ? appliance.manage(reply.request) : Promise.resolve({text:'',error:'Device busy.'})) :
          kind === 'model_pull' ? pullModel(reply.request.model) :
          kind === 'image' ? runImage(reply.request, imageModel) : run(reply.request, models, reply.job);
        work.then(async ({restart,...answer}) => {
          try { await reportResult(reply.job,answer); }
          finally { if(restart) appliance?.reboot(); }
        })
          .catch(error => console.error('AUIN could not report a device job:', error.message))
          .finally(() => active.delete(reply.job));
      }
    }
    await wait(active.size ? 3000 : 5000);
  } catch {
    await show({ message: 'Waiting for the AUIN device service.' });
    await wait(30000);
  }
}
