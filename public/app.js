const el = id => document.getElementById(id);
const workers = new Map();
const emptyState = el('empty').cloneNode(true);
const reasoningPresets = new Set(['qwen3:0.6b', 'qwen3:1.7b', 'qwen3:8b', 'qwen3:14b']);
let history = [];
let running;
let revision = 0;

async function request(url, data, signal) {
  return fetch(url, data === undefined ? { signal } : {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data), signal
  });
}

async function json(url, data) {
  const response = await request(url, data);
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}

async function events(url, data, signal, handle) {
  const response = await request(url, data, signal);
  if (!response.headers.get('content-type')?.includes('ndjson')) {
    throw new Error((await response.json()).error || 'Unexpected server reply.');
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.error) throw new Error(event.error);
        handle(event);
        if (event.done) finished = true;
      }
    }
    if (!finished) throw new Error('Connection ended before completion.');
  } finally { await reader.cancel().catch(() => {}); }
}

function controls() {
  el('send').disabled = !!running || !el('model').value;
  el('stop').hidden = !running;
  el('clear').disabled = !!running;
  el('target').disabled = !!running;
  el('model').disabled = !!running || !el('model').value;
  el('context').disabled = !!running;
  el('refresh').disabled = !!running;
  el('reasoning').disabled = !!running;
  el('reasoning-option').hidden = !reasoningPresets.has(el('model').value);
}

async function refresh() {
  const version = ++revision;
  el('connection').dataset.state = 'checking';
  el('connection').textContent = 'Checking models…';
  const target = el('target').value;
  const peer = workers.get(target);
  const selected = el('model').value;
  el('model').replaceChildren();
  controls();
  try {
    const info = peer && await json('/api/peer', peer);
    const models = info ? info.models : await json('/api/models');
    if (version !== revision) return;
    for (const model of models) el('model').add(new Option(model.name, model.name));
    if (models.some(model => model.name === selected)) el('model').value = selected;
    el('connection').dataset.state = 'ready';
    el('connection').textContent = (info ? info.name : 'This computer') + ' · ' + models.length + ' models';
    if (info) el('network').textContent = info.receipts.jobs + ' contributed jobs · ' + info.receipts.tokens + ' generated tokens';
    if (models.length === 0) el('status').textContent = peer ? 'Install a model on the worker.' : 'Download a local model to begin.';
    else el('status').textContent = '';
  } catch (error) {
    if (version !== revision) return;
    el('connection').dataset.state = 'offline';
    el('connection').textContent = peer ? 'Worker unavailable' : 'Ollama unavailable';
    el('status').textContent = error.message;
  } finally {
    if (version === revision) controls();
  }
}

async function scan() {
  if (el('scan').disabled) return;
  el('scan').disabled = true;
  el('network').textContent = 'Looking for workers…';
  el('peers').replaceChildren();
  try {
    const peers = await json('/api/discover');
    for (const peer of peers) {
      const button = document.createElement('button');
      button.className = 'secondary';
      button.textContent = peer.name + ' · ' + peer.address;
      button.addEventListener('click', () => { el('address').value = peer.address; el('code').focus(); });
      el('peers').append(button);
    }
    el('network').textContent = peers.length ? 'Select a worker and enter its pairing code.' : 'No workers found. You can enter an address manually.';
  } catch (error) { el('network').textContent = error.message; }
  finally { el('scan').disabled = false; }
}

el('pair').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  const peer = { address: el('address').value.trim(), code: el('code').value.trim() };
  try {
    const info = await json('/api/peer', peer);
    if (!workers.has(peer.address)) el('target').add(new Option(info.name + ' · ' + peer.address, peer.address));
    workers.set(peer.address, peer);
    el('code').value = '';
    el('network').textContent = 'Paired with ' + info.name;
    if (!running) {
      if (el('target').value !== peer.address && history.length) {
        el('network').textContent += '. Select it and start a new chat to send prompts there.';
      } else {
        el('target').value = peer.address;
        await refresh();
      }
    }
  } catch (error) { el('network').textContent = error.message; }
  finally { button.disabled = false; }
});

el('target').addEventListener('change', () => {
  clear();
  refresh();
});
el('refresh').addEventListener('click', refresh);
el('model').addEventListener('change', controls);
el('scan').addEventListener('click', scan);
el('pull').addEventListener('click', async () => {
  el('pull').disabled = true;
  el('download').textContent = 'Starting download…';
  try {
    await events('/api/pull', { model: el('custom-model').value.trim() || el('preset').value }, undefined, item => {
      const percent = item.total && Number.isFinite(item.completed) ? ' · ' + Math.floor(item.completed / item.total * 100) + '%' : '';
      el('download').textContent = item.done ? 'Model installed.' : item.status + percent;
    });
    if (!running && el('target').value === 'local') await refresh();
  } catch (error) { el('download').textContent = error.message; }
  finally { el('pull').disabled = false; }
});

function clear() {
  history = [];
  el('log').replaceChildren(emptyState.cloneNode(true));
  el('status').textContent = '';
}
el('clear').addEventListener('click', clear);
el('stop').addEventListener('click', () => running?.abort());
el('prompt').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !el('send').disabled) {
    event.preventDefault();
    el('chat').requestSubmit();
  }
});

function message(role, content) {
  el('empty')?.remove();
  const article = document.createElement('article');
  article.className = 'message ' + role.toLowerCase();
  const title = document.createElement('strong');
  title.textContent = role;
  const text = document.createElement('span');
  text.textContent = content;
  article.append(title, text);
  el('log').append(article);
  el('log').scrollTop = el('log').scrollHeight;
  return text;
}

el('chat').addEventListener('submit', async event => {
  event.preventDefault();
  const prompt = el('prompt').value.trim();
  if (running || !prompt || !el('model').value) return;
  el('prompt').value = '';
  const prior = [...history.slice(-38), { role: 'user', content: prompt }];
  while (prior.reduce((total, item) => total + item.content.length, 0) > 60000) prior.splice(0, 2);
  const peer = workers.get(el('target').value);
  const payload = { ...peer, model: el('model').value, context: Number(el('context').value), messages: prior, reasoning: el('reasoning').checked };
  running = new AbortController();
  controls();
  message('User', prompt);
  const answer = message('AUIN', '');
  el('status').textContent = 'Loading model…';
  try {
    await events('/api/chat', payload, running.signal, item => {
      if (item.text) {
        const log = el('log');
        const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
        answer.textContent += item.text;
        if (atBottom) log.scrollTop = log.scrollHeight;
        el('status').textContent = 'Generating…';
      } else if (item.thinking) el('status').textContent = 'Model is reasoning…';
      if (item.done) el('status').textContent = item.tokens + ' tokens · ' + item.rate.toFixed(1) + ' tokens/s' + (item.receiptWarning ? ' · ' + item.receiptWarning : '');
    });
    if (answer.textContent) history = [...prior, { role: 'assistant', content: answer.textContent }];
  } catch (error) {
    el('status').textContent = running.signal.aborted ? 'Generation stopped.' : error.message;
    if (!answer.textContent) answer.closest('article').remove();
  } finally { running = undefined; controls(); el('prompt').focus(); }
});

const settings = el('settings');
let sharingState = 'off';
let sharingPoll;
let registry;
let publicAction = false;

function registryControls() {
  el('join-chain').disabled = !registry?.registry || !window.ethereum || publicAction;
  el('leave-chain').disabled = el('join-chain').disabled;
  el('verify-chain').disabled = !registry?.registry || sharingState !== 'off' || publicAction;
}

async function loadRegistry() {
  try {
    registry = await json('/api/sharing', { action: 'registry' });
    el('worker-id').value = registry.id;
    el('registry-link').hidden = !registry.explorer;
    if (registry.explorer) el('registry-link').href = registry.explorer;
    el('registry-status').textContent = registry.registry ?
      registry.label + (window.ethereum ? ' · Connect a wallet to join.' : ' · Use a wallet browser to join, then enter its address here to verify.') :
      'The public Base Sepolia registry is awaiting deployment.';
  } catch { el('registry-status').textContent = 'Unable to load this worker identity.'; }
  registryControls();
}

async function submitMembership(action) {
  if (publicAction) return;
  publicAction = true;
  registryControls();
  try {
    if (action === 'verify') {
      const owner = el('registry-wallet').value.trim();
      if (!/^0x[a-f0-9]{40}$/i.test(owner)) throw new Error('Enter the registered wallet address.');
      await json('/api/sharing', { action: 'start-public', owner });
      el('registry-status').textContent = 'Public membership verified. Starting worker.';
      await sharing('status');
    } else {
      const ethereum = window.ethereum;
      const [owner] = await ethereum.request({ method: 'eth_requestAccounts' });
      if (!owner) throw new Error('Connect a wallet first.');
      if (await ethereum.request({ method: 'eth_chainId' }) !== registry.chainId) {
        await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: registry.chainId }] });
      }
      await ethereum.request({ method: 'eth_sendTransaction', params: [{
        from: owner, to: registry.registry, data: action === 'join' ? registry.joinData : registry.leaveData, value: '0x0'
      }] });
      el('registry-wallet').value = owner;
      el('registry-status').textContent = action === 'join' ?
        'Join transaction submitted. Wait for a safe block, then verify membership.' :
        'Leave transaction submitted. Stop sharing now if you want the worker to go offline immediately.';
    }
  } catch (error) { el('registry-status').textContent = error.message; }
  finally { publicAction = false; registryControls(); }
}
el('join-chain').addEventListener('click', () => submitMembership('join'));
el('verify-chain').addEventListener('click', () => submitMembership('verify'));
el('leave-chain').addEventListener('click', () => submitMembership('leave'));

async function sharing(action) {
  try {
    const state = await json('/api/sharing', { action });
    sharingState = state.state;
    el('share').disabled = state.state === 'starting' || state.state === 'stopping';
    el('share').textContent = state.state === 'off' ? 'Start private sharing' : state.state === 'ready' ? 'Stop sharing' : 'Please wait…';
    el('reveal').hidden = state.state !== 'ready';
    registryControls();
    el('sharing-state').textContent = state.error || (state.state === 'ready' ? (state.mode === 'public' ? 'Public membership confirmed. Serving paired computers.' : 'Sharing privately with paired computers.') : 'Sharing is ' + state.state + '.');
    if (state.code && settings.open) {
      el('share-secret').textContent = (state.addresses.join(' · ') || 'No LAN address') + ' | Pairing code: ' + state.code;
      el('share-secret').hidden = false;
      el('reveal').textContent = 'Hide pairing code';
    } else if (state.state !== 'ready' || !settings.open) hideSecret();
  } catch (error) { el('sharing-state').textContent = error.message; }
}

function hideSecret() {
  el('share-secret').hidden = true;
  el('share-secret').textContent = '';
  el('reveal').textContent = 'Reveal pairing code';
}

async function showActivation() {
  try {
    const value = await json('/api/cloud-status');
    el('activation-panel').hidden = false;
    el('activation-state').textContent = value.message;
    el('activation-code').textContent = value.code || '';
  } catch { /* The Linux device session has not initialized yet. */ }
}

function openSettings(fromButton = false) {
  if (settings.open) return;
  settings.classList.toggle('from-settings', fromButton);
  settings.showModal();
  loadRegistry();
  sharing('status');
  if (document.body.dataset.kiosk === 'true') showActivation();
  sharingPoll = setInterval(() => {
    sharing('status');
    if (document.body.dataset.kiosk === 'true') showActivation();
  }, 2500);
}
el('preferences').addEventListener('click', () => openSettings(true));
settings.addEventListener('close', () => { clearInterval(sharingPoll); hideSecret(); });
el('client-mode').addEventListener('click', () => { settings.close(); el('prompt').focus(); });
el('share').addEventListener('click', () => sharing(sharingState === 'ready' ? 'stop' : 'start'));
el('reveal').addEventListener('click', () => {
  if (el('share-secret').hidden) sharing('reveal');
  else hideSecret();
});
if (document.body.dataset.kiosk === 'true') {
  el('kiosk-footer').hidden = false;
  const curtain = el('curtain');
  const revealConsole = event => {
    if (!document.body.classList.contains('kiosk')) return;
    event.preventDefault();
    document.body.classList.remove('kiosk');
    openSettings();
  };
  document.addEventListener('keydown', revealConsole);
  curtain.addEventListener('click', revealConsole);
  el('lock-screen').addEventListener('click', () => {
    settings.close();
    document.body.classList.add('kiosk');
    curtain.focus();
  });
  curtain.focus();
} else if (!sessionStorage.getItem('auin-mode-chosen')) {
  openSettings();
  settings.addEventListener('close', () => sessionStorage.setItem('auin-mode-chosen', '1'), { once: true });
}

refresh();
scan();
