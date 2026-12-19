const el = id => document.getElementById(id);
const scannedCode = new URLSearchParams(location.hash.slice(1)).get('code');
const hasScannedCode = /^[A-Za-z0-9_-]{22}$/.test(scannedCode ?? '');
if (scannedCode !== null) {
  window.history.replaceState(null, '', location.pathname + location.search);
}
if (hasScannedCode) el('activation-code').value = scannedCode;
const chatView = new URLSearchParams(location.search).get('view') === 'chat';
if (chatView) {
  document.title = 'AI chat · AUIN';
  el('page-title').textContent = 'AI chat';
  el('devices-title').textContent = 'Choose a device';
  el('activate').hidden = true;
}
const status = message => { el('device-status').textContent = message; };
let token = sessionStorage.getItem('auin-session');
let current;
let history = [];
let busy = false;
let activateNotice = '';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function exchange(action, data = {}) {
  const response = await fetch('/api/device', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ action, ...data })
  });
  const reply = await response.json();
  if (response.status === 401) signOut();
  if (!response.ok) throw new Error(reply.error);
  return reply;
}

function resetChat() {
  history = [];
  el('cloud-transcript').replaceChildren();
}
function signOut() {
  token = null;
  current = undefined;
  resetChat();
  sessionStorage.removeItem('auin-session');
  el('manage').hidden = true;
  el('account').hidden = false;
}
function append(label, content) {
  const row = document.createElement('article');
  const title = document.createElement('strong');
  const text = document.createElement('p');
  title.textContent = label;
  text.textContent = content;
  row.append(title, text);
  el('cloud-transcript').append(row);
  return text;
}
async function showDevices() {
  const devices = await exchange('list');
  const expanded = new Set([...el('devices').querySelectorAll('details[open]')].map(item => item.dataset.device));
  const countReady = devices.filter(device => device.ready).length;
  el('device-count').textContent = devices.length + (devices.length === 1 ? ' device' : ' devices') + ' · ' + countReady + ' ready';
  const options = devices.map(device => {
    const row = document.createElement('article');
    row.className = 'owner-device';
    const title = document.createElement('h3');
    const seen = device.lastSeen ? Date.parse(device.lastSeen) : NaN;
    const online = Number.isFinite(seen) && Date.now() - seen <= 50000;
    title.textContent = device.name + ' · ' + (!device.enabled ? 'Paused' : device.ready ? 'Ready' : online ? 'Online, no models' : 'Offline');
    const choose = document.createElement('button');
    choose.textContent = 'Use this device';
    choose.disabled = !device.ready || busy;
    choose.addEventListener('click', () => selectDevice(device));
    const toggle = document.createElement('button');
    toggle.textContent = device.enabled ? 'Disable' : 'Enable';
    toggle.addEventListener('click', async () => {
      try { await exchange('toggle', { device: device.id, enabled: !device.enabled }); await showDevices(); }
      catch (error) { status(error.message); }
    });
    row.append(title, choose);
    const remove = document.createElement('button');
    remove.textContent = 'Remove device';
    remove.disabled = busy;
    remove.addEventListener('click', async () => {
      if (!confirm('Remove ' + device.name + ' from your account? You will need a new activation code to add it again.')) return;
      remove.disabled = true;
      try {
        const reply = await exchange('remove', { device: device.id });
        if (!reply.removed) throw new Error('This device is no longer registered to your account.');
        if (current === device.id) {
          current = undefined;
          resetChat();
          el('device-chat').hidden = true;
        }
        await showDevices();
        status('Device removed. Get a new activation code on your AUIN PC to pair it again.');
      } catch (error) {
        status(error.message);
        remove.disabled = false;
      }
    });
    if (!chatView) {
      const sharing = document.createElement('button');
      sharing.textContent = device.publicChat ? 'Stop public chat' : 'Allow public chat';
      sharing.addEventListener('click', async () => {
        if (!device.publicChat && !confirm('Let signed-out visitors send prompts to models on this device?')) return;
        sharing.disabled = true;
        try {
          const reply = await exchange('sharing', { device: device.id, enabled: !device.publicChat });
          if (reply.unknown) throw new Error('That device is no longer registered to your account.');
          await showDevices();
          status(device.publicChat ? 'Public chat stopped.' : 'Public chat enabled. The device appears when a local model is online.');
        } catch (error) { status(error.message); sharing.disabled = false; }
      });
      const download = document.createElement('button');
      download.textContent = 'Download model';
      download.disabled = !device.canPull || busy;
      download.addEventListener('click', async () => {
        if (busy) return;
        const name = prompt('Ollama model name', 'qwen3:0.6b')?.trim();
        if (!name) return;
        const session = token;
        busy = true;
        download.disabled = true;
        el('cloud-send').disabled = true;
        try {
          const reply = await exchange('model_pull', { device: device.id, model: name });
          if (!reply.job) throw new Error(reply.busy ? 'The device is busy.' : 'The device is offline or Ollama is not running.');
          status('Downloading ' + name + ' on ' + device.name + '…');
          for (let attempt = 0; attempt < 210 && session === token; attempt++) {
            await sleep(10000);
            if (session !== token) return;
            const result = await exchange('result', { device: device.id, job: reply.job });
            if (result.unknown) throw new Error('The download request expired.');
            if (result.answer) {
              if (result.answer.error) throw new Error(result.answer.error);
              status(result.answer.text);
              return;
            }
          }
          if (session === token) throw new Error('The device did not finish the model download in time.');
        } catch (error) { status(error.message); }
        finally { busy = false; el('cloud-send').disabled = false; download.disabled = false; }
      });
      const guestDownloads = document.createElement('button');
      guestDownloads.textContent = device.publicPulls ? 'Stop guest downloads' : 'Allow guest downloads';
      guestDownloads.addEventListener('click', async () => {
        if (!device.publicPulls && !confirm('Let visitors request catalog model downloads on this device? Downloads use your storage and internet connection.')) return;
        guestDownloads.disabled = true;
        try {
          const reply = await exchange('public_pulls', { device: device.id, enabled: !device.publicPulls });
          if (reply.unknown) throw new Error('That device is no longer registered to your account.');
          await showDevices();
          status(device.publicPulls ? 'New guest downloads are disabled.' : 'Guest downloads enabled for public chat.');
        } catch (error) { status(error.message); guestDownloads.disabled = false; }
      });
      const rename = document.createElement('button');
      rename.textContent = 'Rename';
      rename.addEventListener('click', async () => {
        const name = prompt('Device name shown on the website', device.name)?.trim();
        if (!name || name === device.name) return;
        try {
          const reply = await exchange('rename', { device: device.id, name });
          if (!reply.renamed) throw new Error('The device name could not be changed.');
          await showDevices();
          status('Device renamed.');
        } catch (error) { status(error.message); }
      });
      const clear = document.createElement('button');
      clear.textContent = 'Clear waiting jobs';
      clear.disabled = !device.pendingJobs;
      clear.addEventListener('click', async () => {
        try {
          const reply = await exchange('clear_pending', { device: device.id });
          if (typeof reply.cleared !== 'number') throw new Error('The queue could not be cleared.');
          await showDevices();
          status('Cleared ' + reply.cleared + ' waiting jobs. Running jobs can finish.');
        } catch (error) { status(error.message); }
      });
      const details = document.createElement('details');
      details.dataset.device = device.id;
      details.open = expanded.has(device.id);
      const summary = document.createElement('summary');
      summary.textContent = 'Device details and models';
      const facts = document.createElement('dl');
      const entries = [
        ['Last check-in', Number.isFinite(seen) ? new Date(seen).toLocaleString() : 'No check-in'],
        ['Public AI chat', device.publicChat ? 'Allowed' : 'Private'],
        ['Guest downloads', device.publicPulls && device.publicChat ? 'Allowed' : 'Off'],
        ['Jobs', (device.runningJobs || 0) + ' running · ' + (device.pendingJobs || 0) + ' waiting'],
        ['Chat slots', String(device.chatSlots || 1)],
        ['Free NVIDIA VRAM', device.gpuFreeMiB == null ? 'Unavailable' : (device.gpuFreeMiB / 1024).toFixed(1) + ' GiB']
      ];
      for (const [label, value] of entries) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = value;
        facts.append(dt, dd);
      }
      const modelList = document.createElement('p');
      modelList.textContent = device.models.length ? 'Reported models: ' + device.models.join(', ') : 'No models reported.';
      const storage = document.createElement('p');
      storage.textContent = device.modelFreeBytes == null ? 'Model volume free space is unavailable from this relay.' :
        'Model volume: ' + (device.modelFreeBytes / 1e9).toFixed(1) + ' GB free.';
      details.append(summary, facts, modelList, storage);
      if (device.bulk) {
        const progress = document.createElement('p');
        const remaining = Math.max(0, device.bulk.total - device.bulk.done);
        const estimate = device.bulk.etaSeconds == null ? (device.bulk.state === 'running' ? ' · estimating after the first download' : '') :
          ' · about ' + Math.max(1, Math.ceil(device.bulk.etaSeconds / 60)) + ' min left';
        progress.textContent = '3070 plan · ' + (device.bulk.downloading || 0) + ' downloading · ' + remaining +
          ' left' + estimate + ' · ' + device.bulk.message;
        details.append(progress);
      }
      const actions = document.createElement('div');
      actions.className = 'owner-actions';
      const weekly = document.createElement('button');
      weekly.textContent = device.weeklyBench ? 'Stop weekly trials' : 'Run weekly trials';
      weekly.addEventListener('click', async () => {
        if (!device.weeklyBench && !confirm('Run the weekly prompt automatically on installed models when this device is idle and publish the outputs?')) return;
        weekly.disabled = true;
        try {
          const reply = await exchange('weekly_bench', { device: device.id, enabled: !device.weeklyBench });
          if (reply.unknown) throw new Error('That device is no longer registered.');
          await showDevices();
          status(device.weeklyBench ? 'Weekly trials stopped.' : 'Weekly trials enabled. Results appear on the Weekly model trials page.');
        } catch (error) { status(error.message); weekly.disabled = false; }
      });
      const bulk = document.createElement('button');
      const activePlan = device.bulk?.state === 'running';
      bulk.textContent = activePlan ? 'Pause model plan' : 'Install 3070 model plan';
      bulk.disabled = !activePlan && (!device.canPull || busy);
      bulk.addEventListener('click', async () => {
        if (!activePlan && device.modelFreeBytes == null) {
          await runLegacyModelPlan(device, bulk);
          return;
        }
        if (!activePlan && !confirm('Download the approximately 300 GB RTX 3070 model plan one model at a time? AUIN will stop before a download would leave less than 32 GiB free.')) return;
        bulk.disabled = true;
        try {
          const reply = await exchange(activePlan ? 'bulk_stop' : 'bulk_start', { device: device.id });
          if (reply.unknown) throw new Error('The device is no longer registered.');
          if (reply.unavailable) throw new Error('The device must be online and report model storage.');
          if (reply.diskFull) throw new Error('The model volume does not have enough free storage.');
          await showDevices();
          status(activePlan ? 'Plan paused. The current download can finish.' : 'Model downloads are queued.');
        } catch (error) { status(error.message); bulk.disabled = false; }
      });
      actions.append(toggle, sharing, guestDownloads, download, bulk, rename, clear, weekly, remove);
      row.append(details, actions);
    }
    return row;
  });
  el('devices').replaceChildren(...options);
  const selected = devices.find(device => device.id === current);
  if (selected && !selected.ready && !busy) el('device-chat').hidden = true;
  if (!busy && (!selected || !selected.ready)) {
    const ready = devices.find(device => device.ready);
    if (ready) selectDevice(ready);
  }
  if (!busy) status(activateNotice || (devices.some(device => device.ready) ? 'A device is ready.' : (chatView ? 'No device is ready. Open Device settings to activate a PC, then load a model.' : 'No device is ready. Enter the activation code shown on your AUIN PC.')));
}
async function runLegacyModelPlan(device, button) {
  if (busy) return;
  const answer = prompt('Enter the available space on AUINMODELS in GB (not the total drive size). Keep this tab open. AUIN will reserve 32 GiB and stop when the next model exceeds your budget.');
  if (answer === null) return;
  const free = Number(answer);
  if (!Number.isFinite(free) || free <= 34.36) {
    status('Enter the available GB on the model volume. The plan reserves 32 GiB.');
    return;
  }
  const session = token;
  busy = true;
  button.disabled = true;
  try {
    const response = await fetch('/3070-model-plan.json');
    if (!response.ok) throw new Error('Could not load the 3070 model list.');
    const { models } = await response.json();
    let budget = Math.floor(free * 1e9) - 34359738368;
    let installed = 0;
    for (const item of models) {
      if (session !== token) return;
      if (device.models.includes(item.model)) continue;
      if (!Number.isSafeInteger(item.bytes) || item.bytes <= 0) throw new Error('Invalid model download size.');
      if (item.bytes > budget) {
        status('Stopped at the storage budget. Installed ' + installed + ' models.');
        return;
      }
      status('Downloading ' + item.model + ' · ' + installed + ' finished. Keep this tab open.');
      const reply = await exchange('model_pull', { device: device.id, model: item.model });
      if (!reply.job) throw new Error(reply.busy ? 'The PC is busy. Try again after its current job.' : 'The PC cannot start a download right now.');
      let completed = false;
      for (let attempt = 0; attempt < 405 && session === token; attempt++) {
        await sleep(5000);
        if (session !== token) return;
        const result = await exchange('result', { device: device.id, job: reply.job });
        if (result.unknown) throw new Error('The model download request expired.');
        if (!result.answer) continue;
        if (result.answer.error) throw new Error(result.answer.error);
        completed = true;
        break;
      }
      if (!completed) throw new Error('The device did not finish the download in time.');
      budget -= item.bytes;
      installed++;
    }
    status('3070 model plan finished. Installed ' + installed + ' models.');
  } catch (error) {
    status(error.message);
  } finally {
    busy = false;
    button.disabled = false;
  }
}

function selectDevice(device) {
  if (current !== device.id) resetChat();
  current = device.id;
  el('cloud-model').replaceChildren(...device.models.map(name => new Option(name, name)));
  el('device-chat').hidden = false;
}
function showAccount() {
  el('account').hidden = !!token;
  el('manage').hidden = !token;
  if (token) showDevices().catch(error => status(error.message));
  else status(hasScannedCode ? 'Code scanned. Sign in, then choose Activate device.' : chatView ? 'Sign in to chat with an activated device.' : 'Sign in or create an account to activate your device.');
}

el('account').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const reply = await exchange(event.submitter.value, { email: el('email').value.trim(), password: el('password').value });
    form.reset();
    if (reply.confirmEmail) return status('Check your email, then return here and sign in.');
    token = reply.accessToken;
    sessionStorage.setItem('auin-session', token);
    showAccount();
  } catch (error) { status(error.message); }
});
el('refresh-devices').addEventListener('click', () => showDevices().catch(error => status(error.message)));
el('signout').addEventListener('click', () => { signOut(); showAccount(); });
el('activate').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const reply = await exchange('activate', { code: el('activation-code').value.trim() });
    if (!reply.activated) throw new Error('That code has expired or was already used. Refresh the activation screen on AUIN and scan the current code.');
    el('activation-code').value = '';
    activateNotice = 'Device activated. Waiting for it to check in.';
    await showDevices();
    activateNotice = '';
  } catch (error) { status(error.message); }
});
el('cloud-reset').addEventListener('click', () => { if (!busy) resetChat(); });
el('device-chat').addEventListener('submit', async event => {
  event.preventDefault();
  const text = el('cloud-prompt').value.trim();
  if (!current || busy || !text) return;
  const device = current, session = token;
  const messages = [...history.slice(-10), { role: 'user', content: text }];
  while (messages.reduce((sum, item) => sum + item.content.length, 0) > 27000) messages.splice(0, 2);
  busy = true;
  el('cloud-send').disabled = true;
  status('Waiting for the paired device…');
  try {
    const queued = await exchange('enqueue', { device, request: { model: el('cloud-model').value, messages } });
    if (!queued.job) throw new Error(queued.busy ? 'That device is already generating.' : 'This device went offline.');
    append('You', text);
    el('cloud-prompt').value = '';
    for (let attempt = 0; attempt < 75 && session === token; attempt++) {
      await sleep(4000);
      if (session !== token) return;
      const result = await exchange('result', { device, job: queued.job });
      if (result.unknown) throw new Error('The reply expired or access was disabled.');
      if (result.answer) {
        if (result.answer.error) throw new Error(result.answer.error);
        append('AUIN', result.answer.text);
        history = [...messages, { role: 'assistant', content: result.answer.text }];
        status('Reply received.');
        return;
      }
    }
    if (session === token) throw new Error('The device did not reply in time.');
  } catch (error) { status(error.message); }
  finally { busy = false; el('cloud-send').disabled = false; }
});

try {
  const health = await fetch('/api/device');
  const state = await health.json();
  if (!health.ok || !state.enabled) throw new Error();
  showAccount();
  setInterval(() => { if (token && !busy && !document.hidden) showDevices().catch(error => status(error.message)); }, 15000);
} catch {
  status('Account activation is waiting for setup. Private pairing is available from Online chat.');
}
