import { request } from './worker-protocol.js';

const el = id => document.getElementById(id);
let worker, running, history = [];

function status(text) { el('status').textContent = text; }
function append(label, content) {
  const article = document.createElement('article');
  const title = document.createElement('strong');
  const text = document.createElement('p');
  title.textContent = label;
  text.textContent = content;
  article.append(title, text);
  el('transcript').append(article);
  return text;
}

el('connect').addEventListener('submit', async event => {
  event.preventDefault();
  if (running) return;
  event.submitter.disabled = true;
  el('talk').hidden = true;
  status('Connecting…');
  try {
    const url = new URL(el('worker').value);
    if (!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\.ts\.net\/$/.test(url.href)) throw new Error('Use the HTTPS .ts.net address printed by Tailscale Serve.');
    const code = el('code').value.trim();
    if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new Error('Enter the full pairing code.');
    const key = await crypto.subtle.importKey('raw', decode(code), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const target = { url: url.origin, key };
    const { response, read } = await request(target, '/info', null, AbortSignal.timeout(15000));
    const info = await read((await response.text()).trim());
    el('model').replaceChildren(...info.models.map(model => new Option(model.name, model.name)));
    history = [];
    el('transcript').replaceChildren();
    el('code').value = '';
    worker = target;
    el('talk').hidden = !info.models.length;
    status(info.models.length ? 'Connected to ' + info.name : 'The worker has no models installed.');
  } catch (error) { status(error.message); }
  finally { event.submitter.disabled = false; }
});
el('reset').addEventListener('click', () => { history = []; el('transcript').replaceChildren(); });
el('stop').addEventListener('click', () => running?.abort());
el('talk').addEventListener('submit', async event => {
  event.preventDefault();
  const content = el('prompt').value.trim();
  if (!worker || running || !content) return;
  const messages = [...history.slice(-10), { role: 'user', content }];
  while (messages.reduce((total, item) => total + item.content.length, 0) > 40000) messages.splice(0, 2);
  el('prompt').value = '';
  el('connect').querySelector('button').disabled = el('reset').disabled = el('send').disabled = true;
  el('stop').hidden = false;
  running = new AbortController();
  append('You', content);
  const answer = append('AUIN', '');
  status('Waiting for the worker…');
  try {
    const { response, read } = await request(worker, '/chat', { model: el('model').value, messages }, running.signal);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '', done = false;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        pending += chunk.value;
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines.filter(Boolean)) {
          const frame = await read(line);
          if (frame.text) answer.textContent += frame.text;
          if (frame.done) {
            done = true;
            status(frame.tokens + ' tokens · ' + frame.rate.toFixed(1) + ' tokens/s');
          }
        }
      }
      if (!done) throw new Error('The worker disconnected before finishing.');
      if (answer.textContent) history = [...messages, { role: 'assistant', content: answer.textContent }];
    } finally { await reader.cancel().catch(() => {}); }
  } catch (error) { status(running.signal.aborted ? 'Generation stopped.' : error.message); }
  finally {
    running = undefined;
    el('connect').querySelector('button').disabled = el('reset').disabled = el('send').disabled = false;
    el('stop').hidden = true;
  }
});
