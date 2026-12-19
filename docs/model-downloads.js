window.opener = null;
const el = id => document.getElementById(id);
let token = sessionStorage.getItem('auin-session');
const deviceId = new URLSearchParams(location.search).get('device');
const key = 'auin-download-queue:' + deviceId;
const say = message => { el('status').textContent = message; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const GiB = 1024 ** 3;
let plan, queue, installed, rows, serverState, sending = false;
const included = item => item.bytes <= (queue ? queue.maxBytes ?? Infinity : Number(el('profile').value));
const background = () => !el('background-option').hidden && el('background').checked;

async function refreshSession() {
  const refreshToken = sessionStorage.getItem('auin-refresh');
  if (!refreshToken) throw new Error('Sign in again from Device settings, then reopen the queue.');
  const response = await fetch('/api/device', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'refresh', refreshToken }),
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 401 || response.status === 400) throw new Error('Sign in again from Device settings, then reopen the queue.');
  if (!response.ok) throw new Error('Waiting for the session service…');
  const result = await response.json();
  token = result.accessToken;
  sessionStorage.setItem('auin-session', token);
  sessionStorage.setItem('auin-refresh', result.refreshToken);
}

async function exchange(action, data = {}, allowRefresh = true) {
  const response = await fetch('/api/device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ action, device: deviceId, ...data }),
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 401 && allowRefresh) {
    await refreshSession();
    return exchange(action, data, false);
  }
  if (response.status === 401) throw new Error('Sign in again from Device settings.');
  if (!response.ok) throw new Error('Website connection interrupted');
  return response.json();
}
function save() { localStorage.setItem(key, JSON.stringify(queue)); }
function render() {
  let done = 0;
  let total = 0;
  const search = el('search').value.trim().toLowerCase();
  for (const item of plan) {
    const name = item.model;
    const ready = installed.has(name) || queue?.done.includes(name);
    const selected = included(item);
    if (selected) total++;
    if (selected && ready) done++;
    const row = rows.get(name);
    row.hidden = (!selected && !ready) || ![name, item.company].join(' ').toLowerCase().includes(search);
    const skipped = serverState?.skipped?.includes(name) || Object.hasOwn(queue?.skipped ?? {}, name);
    row.textContent = name + ' · ' + (item.bytes / 1e9).toFixed(2) + ' GB · ' + (ready ? 'Downloaded' :
      queue?.active?.model === name ? 'Downloading' :
      skipped ? 'Skipped' : 'Waiting');
    if (skipped && queue?.skipped?.[name]) row.title = queue.skipped[name];
  }
  const active = queue?.active && !installed.has(queue.active.model) ? 1 : 0;
  const skipped = serverState?.skipped?.length ?? plan.filter(item => included(item) &&
    !installed.has(item.model) && !queue?.done.includes(item.model) && Object.hasOwn(queue?.skipped ?? {}, item.model)).length;
  el('counts').textContent = serverState ?
    (serverState.done - skipped) + ' downloaded · ' + serverState.downloading + ' downloading · ' + (serverState.total - serverState.done - serverState.downloading) + ' remaining · ' + skipped + ' skipped' :
    done + ' downloaded · ' + active + ' downloading · ' + (total - done - active - skipped) + ' remaining · ' + skipped + ' skipped';
  el('pause').hidden = !queue;
  el('pause').textContent = queue?.paused ? 'Resume queue' : 'Pause after current download';
  el('change').hidden = !queue?.ended;
}

async function advance() {
  if (queue.server) {
    const devices = await exchange('list');
    const device = devices.find(item => item.id === deviceId);
    if (!device?.bulk) { say('The background queue is unavailable.'); return; }
    installed = new Set(device.models);
    serverState = device.bulk;
    const activeName = serverState.downloading ? serverState.message.replace(/^Downloading /, '') : '';
    queue.active = activeName ? { model: activeName } : null;
    queue.paused = serverState.state === 'paused';
    queue.ended = serverState.state === 'done' ? serverState.message : null;
    say(serverState.message + (serverState.etaSeconds == null ? '' : ' · about ' + Math.ceil(serverState.etaSeconds / 60) + ' min remaining'));
    render();
    return;
  }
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
      queue.skipped = { ...queue.skipped, [model]: result.answer?.error || 'The download expired.' };
      queue.retries = 0;
      say('Skipped ' + model + '. Continuing with the next model.');
    }
    save();
    render();
    return;
  }
  if (queue.failure) {
    queue.skipped = { ...queue.skipped, [queue.failure.model]: queue.failure.message };
    queue.failure = null;
    queue.retries = 0;
    save();
  }
  if (queue.ended) { say(queue.ended); return; }
  if (queue.paused) { say('Queue paused.'); return; }
  const devices = await exchange('list');
  const device = devices.find(item => item.id === deviceId);
  if (!device) { say('This device is no longer registered.'); return; }
  installed = new Set(device.models);
  render();
  const next = plan.find(item => included(item) && !installed.has(item.model) && !queue.done.includes(item.model) &&
    !Object.hasOwn(queue.skipped ?? {}, item.model));
  if (!next) {
    queue.ended = 'The queue finished. Review downloaded and skipped models below.';
    save();
    render();
    return;
  }
  const reserve = queue.reserve ?? 32 * GiB;
  if (next.bytes > queue.remaining || (device.modelFreeBytes != null && next.bytes + reserve > device.modelFreeBytes)) {
    queue.ended = 'Storage budget reached. Completed downloads are listed below.';
    save();
    render();
    return;
  }
  const result = await exchange('model_pull', { model: next.model });
  if (!result.job) {
    say(result.busy ? 'Waiting for the PC to finish its current job…' :
      result.unknown ? 'This device is no longer registered.' : 'Waiting for the PC and Ollama to come online…');
    return;
  }
  queue.active = { ...next, job: result.job };
  save();
  render();
  el('profile').onchange = render;
  el('search').oninput = render;
  say('Downloading ' + next.model);
}

async function openQueue() {
  if (!token) throw new Error('Sign in from Device settings, then open the download page there.');
  if (!deviceId) throw new Error('Open Model downloads from a device in Device settings.');
  const [devices, response] = await Promise.all([exchange('list'), fetch('/model-plan.json')]);
  const device = devices.find(item => item.id === deviceId);
  if (!device || !response.ok) throw new Error('Could not load this device and its model plan.');
  const data = await response.json();
  plan = data.models;
  installed = new Set(device.models);
  el('device').textContent = device.name;
  rows = new Map(plan.map(item => [item.model, document.createElement('li')]));
  el('models').replaceChildren(...rows.values());
  queue = JSON.parse(localStorage.getItem(key) || 'null');
  if (!queue && device.bulk?.state === 'running') queue = { server: true, done: [] };
  el('background-option').hidden = !(device.modelFreeBytes >= 36507222016);
  const updateStorageField = () => {
    el('space-label').hidden = background();
    el('space').disabled = background();
    el('storage-help').textContent = background() ? 'AUIN checks the model volume before each download and keeps 32 GiB free.' :
      'Enter free space on AUINMODELS. AUIN reserves 10%, between 4 and 32 GiB. Keep this page open to send the next download.';
  };
  el('background').onchange = updateStorageField;
  updateStorageField();
  if (!queue) {
    el('start').hidden = false;
    if (device.modelFreeBytes != null) el('space').value = (device.modelFreeBytes / 1e9).toFixed(1);
    say('Ready to start.');
  }
  render();
  el('start').addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    const maxBytes = Number(el('profile').value);
    if (background()) {
      sending = true;
      try {
        const profile = ['light', 'balanced', 'larger'][el('profile').selectedIndex];
        const result = await exchange('bulk_start', { profile });
        if (!result.started) throw new Error('Background downloads are unavailable. Check the PC and its free model storage.');
        queue = { server: true, profile, maxBytes, done: [] };
        save();
        el('start').hidden = true;
        say('Background queue started.');
        render();
      } catch (error) { say(error.message); }
      finally { sending = false; }
      return;
    }
    const free = Math.floor(Number(el('space').value) * 1e9);
    const reserve = Math.min(32 * GiB, Math.max(4 * GiB, Math.ceil(free / 10)));
    serverState = null;
    queue = { remaining: free - reserve, reserve, maxBytes, done: queue?.done ?? [], active: null, retries: 0, paused: false, failure: null };
    save();
    el('start').hidden = true;
    render();
  });
  el('pause').onclick = async () => {
    if (queue.server) {
      if (queue.paused && !queue.profile) {
        el('start').hidden = false;
        return;
      }
      try {
        const result = queue.paused ? await exchange('bulk_start', { profile: queue.profile }) : await exchange('bulk_stop');
        if (result.unknown || result.unavailable || result.diskFull) throw new Error('Could not change the background queue.');
        await advance();
      } catch (error) { say(error.message); }
      return;
    }
    queue.paused = !queue.paused;
    save();
    render();
  };
  el('change').onclick = () => {
    el('start').hidden = false;
    el('space').value = '';
    el('profile').focus();
  };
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
