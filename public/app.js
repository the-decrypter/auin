const el = id => document.getElementById(id);
const workers = new Map();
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
    el('connection').textContent = (info ? info.name : 'This computer') + ' · ' + models.length + ' models';
    if (info) el('network').textContent = info.receipts.jobs + ' contributed jobs · ' + info.receipts.tokens + ' generated tokens';
    if (models.length === 0) el('status').textContent = peer ? 'Install a model on the worker.' : 'Download a local model to begin.';
    else el('status').textContent = '';
  } catch (error) {
    if (version !== revision) return;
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
    await events('/api/pull', { model: el('preset').value }, undefined, item => {
      const percent = item.total && Number.isFinite(item.completed) ? ' · ' + Math.floor(item.completed / item.total * 100) + '%' : '';
      el('download').textContent = item.done ? 'Model installed.' : item.status + percent;
    });
    if (!running && el('target').value === 'local') await refresh();
  } catch (error) { el('download').textContent = error.message; }
  finally { el('pull').disabled = false; }
});

function clear() {
  history = [];
  const empty = document.createElement('p');
  empty.id = 'empty';
  empty.textContent = 'Choose a model and start a conversation.';
  el('log').replaceChildren(empty);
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

refresh();
scan();
