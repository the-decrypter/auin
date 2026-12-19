window.opener = null;
const el = id => document.getElementById(id);
const token = sessionStorage.getItem('auin-session');
const deviceId = new URLSearchParams(location.search).get('device');
const key = 'auin-download-queue:' + deviceId;
const say = message => { el('status').textContent = message; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const reserve = 34359738368;
let plan, queue, installed, rows;

async function exchange(action, data = {}) {
  const response = await fetch('/api/device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ action, device: deviceId, ...data }),
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 401) throw new Error('Sign in again from Device settings.');
  if (!response.ok) throw new Error('Website connection interrupted');
  return response.json();
}
function save() { localStorage.setItem(key, JSON.stringify(queue)); }
function render() {
  let done = 0;
  for (const item of plan) {
    const name = item.model;
    const ready = installed.has(name) || queue?.done.includes(name);
    if (ready) done++;
    rows.get(name).textContent = name + ' · ' + (ready ? 'Downloaded' :
      queue?.active?.model === name ? 'Downloading' :
      queue?.failure?.model === name ? 'Needs retry' : 'Waiting');
  }
  el('counts').textContent = done + ' downloaded · ' + (queue?.active ? 1 : 0) + ' downloading · ' + (plan.length - done - (queue?.active ? 1 : 0)) + ' remaining';
  el('pause').hidden = !queue;
  el('pause').textContent = queue?.paused ? 'Resume queue' : 'Pause after current download';
  el('retry').hidden = !queue?.failure;
}

async function advance() {
  if (queue.active) {
    const { job, model, bytes } = queue.active;
    const result = await exchange('result', { job });
    if (!result.unknown && !result.answer) {
      say('Downloading ' + model);
      return;
    }
    queue.active = null;
    if (result.answer && !result.answer.error) {
      queue.done.push(model);
      queue.remaining -= bytes;
      queue.retries = 0;
    } else if (queue.retries < 2) {
      queue.retries++;
      say('Retrying ' + model + ' after the download was interrupted.');
    } else {
      queue.failure = { model, message: result.answer?.error || 'The download expired.' };
    }
    save();
    render();
    return;
  }
  if (queue.failure) { say(queue.failure.model + ' · ' + queue.failure.message); return; }
  if (queue.paused) { say('Queue paused.'); return; }
  const next = plan.find(item => !installed.has(item.model) && !queue.done.includes(item.model));
  if (!next) { say('All models in the plan are downloaded.'); return; }
  if (next.bytes > queue.remaining) { say('Storage budget reached. Completed downloads are listed below.'); return; }
  const result = await exchange('model_pull', { model: next.model });
  if (!result.job) {
    say(result.busy ? 'Waiting for the PC to finish its current job…' :
      result.unknown ? 'This device is no longer registered.' : 'Waiting for the PC and Ollama to come online…');
    return;
  }
  queue.active = { ...next, job: result.job };
  save();
  render();
  say('Downloading ' + next.model);
}

async function openQueue() {
  if (!token) throw new Error('Sign in from Device settings, then open the download page there.');
  if (!deviceId) throw new Error('Open Model downloads from a device in Device settings.');
  const [devices, response] = await Promise.all([exchange('list'), fetch('/3070-model-plan.json')]);
  const device = devices.find(item => item.id === deviceId);
  if (!device || !response.ok) throw new Error('Could not load this device and its model plan.');
  const data = await response.json();
  plan = data.models;
  installed = new Set(device.models);
  el('device').textContent = device.name;
  rows = new Map(plan.map(item => [item.model, document.createElement('li')]));
  el('models').replaceChildren(...rows.values());
  queue = JSON.parse(localStorage.getItem(key) || 'null');
  if (!queue) {
    el('start').hidden = false;
    if (device.modelFreeBytes != null) el('space').value = (device.modelFreeBytes / 1e9).toFixed(1);
    say('Ready to start.');
  }
  render();
  el('start').addEventListener('submit', event => {
    event.preventDefault();
    queue = { remaining: Math.floor(Number(el('space').value) * 1e9) - reserve, done: [], active: null, retries: 0, paused: false, failure: null };
    save();
    el('start').hidden = true;
    render();
  });
  el('pause').onclick = () => { queue.paused = !queue.paused; save(); render(); };
  el('retry').onclick = () => { queue.failure = null; queue.retries = 0; save(); render(); };
  while (true) {
    if (queue) {
      try { await advance(); }
      catch (error) {
        say(error.message);
        if (error.message.startsWith('Sign in')) break;
      }
    }
    await sleep(6000);
  }
}

if (navigator.locks && deviceId) {
  navigator.locks.request(key, { ifAvailable: true }, lock => {
    if (lock) return openQueue();
    say('The queue is already open in another tab. Use that tab, or close it and reload this page.');
  }).catch(error => say(error.message));
} else {
  say('Open this page in a current version of Edge, Chrome, or Firefox to run the saved queue.');
}
