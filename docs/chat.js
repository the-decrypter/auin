import { catalog, guestDownloadable } from './model-catalog.mjs';
const el = id => document.getElementById(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const status = value => { el('status').textContent = value; };
let ready = [];
let downloads = false;
let busy = false;
let history = [];
let transcript = [];
let operation = null;
let refreshId = 0;

if (location.hash === '#library') el('model-library').open = true;
if (location.hash === '#preferences') el('preferences').open = true;
try {
  const saved = localStorage.getItem('auin-chat-language');
  if ([...el('language').options].some(option => option.value === saved)) {
    el('language').value = saved;
    el('remember').value = 'yes';
  }
} catch {}
function saveSettings() {
  try {
    if (el('remember').value === 'yes') localStorage.setItem('auin-chat-language', el('language').value);
    else localStorage.removeItem('auin-chat-language');
  } catch {}
}
el('language').addEventListener('change', saveSettings);
el('remember').addEventListener('change', saveSettings);

async function exchange(action, data = {}, token) {
  const response = await fetch('/api/device', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ action, ...data })
  });
  const reply = await response.json();
  if (!response.ok) throw new Error(reply.error || 'The chat service could not respond.');
  return reply;
}
function persistTranscript() {
  try {
    if (el('save-chat').checked) localStorage.setItem('auin-saved-chat', JSON.stringify({ history, transcript: transcript.slice(-80) }));
    else localStorage.removeItem('auin-saved-chat');
  } catch {}
}
function availability() {
  const item = el('catalog').value;
  const installed = ready.includes(item);
  el('model-status').textContent = !item ? 'Choose a model to see its status.' : installed ? 'Ready on a public host.' :
    downloads ? 'A host is accepting model download requests.' : 'No host is accepting download requests.';
  el('download').disabled = !item || installed || !downloads || busy || !guestDownloadable(item);
  el('compare').disabled = ready.length < 2 || busy;
  el('second-model').disabled = !el('compare').checked || busy || ready.length < 2;
  el('stop-waiting').hidden = !busy;
  el('export-chat').disabled = !transcript.length;
  if (item && !installed && !guestDownloadable(item))
    el('model-status').textContent = 'An owner can install this larger model from Device settings.';
  el('send').disabled = !el('model').value || busy;
  el('reset').disabled = busy;
}
function renderCatalog() {
  const selected = el('catalog').value;
  const term = el('search').value.trim().toLowerCase();
  const groups = catalog.flatMap(([company, ...models]) => {
    const filtered = models.filter(model => (company + ' ' + model).toLowerCase().includes(term));
    if (!filtered.length) return [];
    const group = document.createElement('optgroup');
    group.label = company;
    group.append(...filtered.map(model => new Option(model + (ready.includes(model) ? ' · Ready' : ' · Download'), model)));
    return [group];
  });
  el('catalog').replaceChildren(...groups);
  if ([...el('catalog').options].some(option => option.value === selected)) el('catalog').value = selected;
  availability();
}
async function refresh(announce = true) {
  const id = ++refreshId;
  try {
    const result = await exchange('guest_catalog');
    if (id !== refreshId) return;
    ready = result.models.sort();
    downloads = result.downloads;
    const selected = el('model').value;
    el('model').replaceChildren(...ready.map(model => new Option(model, model)));
    if (ready.includes(selected)) el('model').value = selected;
    el('model').disabled = !ready.length;
    const second = el('second-model').value;
    el('second-model').replaceChildren(...ready.map(model => new Option(model, model)));
    if (ready.includes(second)) el('second-model').value = second;
    else if (ready.length > 1) el('second-model').selectedIndex = 1;
    renderCatalog();
    if (announce && !busy) status(ready.length ? 'Choose a model and send a message.' : 'No public models are online right now.');
  } catch (error) { if (announce && !busy) status(error.message); }
}
function append(label, value, remember = true) {
  const row = document.createElement('article');
  const title = document.createElement('h2');
  const content = document.createElement('p');
  title.textContent = label;
  content.textContent = value;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy';
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(value); copy.textContent = 'Copied'; }
    catch { status('Clipboard unavailable. Select the text to copy.'); }
  });
  row.append(title, copy, content);
  el('transcript').append(row);
  if (remember) { transcript.push({ label, value }); persistTranscript(); row.scrollIntoView({ block: 'nearest' }); }
  availability();
}
async function waitForJob(queued, seconds, signal) {
  if (!queued.job) throw new Error('No host is available for this request right now.');
  for (let elapsed = 0; elapsed < seconds; elapsed += 5) {
    await pause(5000);
    signal?.throwIfAborted();
    const result = await exchange('guest_result', { job: queued.job }, queued.guestToken);
    signal?.throwIfAborted();
    if (result.unknown) throw new Error('The request expired or the host stopped sharing.');
    if (result.answer) {
      if (result.answer.error) throw new Error(result.answer.error);
      return result.answer.text;
    }
  }
  throw new Error('The host did not respond in time.');
}
el('compare').addEventListener('change', availability);
el('stop-waiting').addEventListener('click', () => operation?.abort());
el('save-chat').addEventListener('change', persistTranscript);
el('export-chat').addEventListener('click', () => {
  const blob = new Blob([transcript.map(({ label, value }) => label + '\n' + value).join('\n\n')], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'auin-conversation.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
try {
  const saved = JSON.parse(localStorage.getItem('auin-saved-chat'));
  if (Array.isArray(saved?.history) && Array.isArray(saved.transcript)) {
    el('save-chat').checked = true;
    history = saved.history.slice(-6);
    transcript = saved.transcript.slice(-80);
    for (const { label, value } of transcript) append(label, value, false);
  }
} catch {}
el('refresh').addEventListener('click', () => refresh());
el('catalog').addEventListener('change', availability);
el('search').addEventListener('input', renderCatalog);
el('model').addEventListener('change', availability);
el('reset').addEventListener('click', () => {
  history = [];
  transcript = [];
  persistTranscript();
  availability();
  el('transcript').replaceChildren();
  el('prompt').value = '';
  el('prompt').focus();
});
el('download').addEventListener('click', async () => {
  if (busy || !downloads) return;
  const model = el('catalog').value;
  if (!model || ready.includes(model) || !guestDownloadable(model)) return;
  operation = new AbortController();
  busy = true;
  availability();
  status('Requesting ' + model + ' from an opted-in host…');
  try {
    const queued = await exchange('guest_pull', { model });
    if (queued.job) status('The host is downloading ' + model + '. This can take several minutes.');
    const result = await waitForJob(queued, 2100, operation.signal);
    status(result);
    await refresh(false);
  } catch (error) { status(error.name === 'AbortError' ? 'Stopped waiting. The host may still finish downloading.' : error.message); }
  finally { operation = null; busy = false; availability(); }
});
el('chat').addEventListener('submit', async event => {
  event.preventDefault();
  const prompt = el('prompt').value.trim(), model = el('model').value;
  if (!prompt || !model || busy) return;
  const second = el('compare').checked && ready.length > 1 ? el('second-model').value : null;
  if (second === model) { status('Choose a different comparison model.'); return; }
  const models = second ? [model, second] : [model];
  operation = new AbortController();
  const signal = operation.signal;
  busy = true;
  availability();
  status(second ? 'Sending the prompt to both models…' : 'Waiting for ' + model + '…');
  append('You', prompt);
  el('prompt').value = '';
  try {
    const results = await Promise.allSettled(models.map(async name => {
      const queued = await exchange('guest_enqueue', { model: name, prompt, language: el('language').value, web: el('web-context').checked, history: second ? [] : history.slice(-6) });
      signal.throwIfAborted();
      if (!queued.job) throw new Error(name + ' has no free public host.');
      const answer = await waitForJob(queued, 300, signal);
      append(name, answer);
      if (Array.isArray(queued.sources) && queued.sources.length) {
        const row = document.createElement('p');
        row.append('Wikipedia sources: ');
        queued.sources.forEach((source, index) => {
          if (index) row.append(' · ');
          const link = document.createElement('a');
          link.href = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(source.key);
          link.textContent = source.title;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          row.append(link);
        });
        el('transcript').append(row);
      }
      return answer;
    }));
    signal.throwIfAborted();
    if (!second && results[0].status === 'fulfilled') {
      history = [...history, { role: 'user', content: prompt }, { role: 'assistant', content: results[0].value.slice(0, 3000) }].slice(-6);
      persistTranscript();
    }
    const failures = results.filter(result => result.status === 'rejected');
    status(failures.length ? failures.map(result => result.reason.message).join(' ') : 'Reply received.');
  } catch (error) {
    status(error.name === 'AbortError' ? 'Stopped waiting. Hosts may still finish their current replies.' : error.message);
  }
  finally { operation = null; busy = false; availability(); }
});
renderCatalog();
refresh();
setInterval(() => { if (!document.hidden && !busy) refresh(false); }, 20000);

let registryPage = 1;
let registryTerm = '';
let registryRevision = 0;
async function registry(mode, q, page) {
  const parameters = new URLSearchParams({ mode, q, ...(page ? { page } : {}) });
  const response = await fetch('/api/ollama-catalog?' + parameters);
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}
const registryStatus = message => { el('registry-status').textContent = message; };
async function showFamilies() {
  const id = ++registryRevision;
  registryStatus('Searching the Ollama library…');
  el('registry-tag').replaceChildren();
  try {
    const result = await registry('search', registryTerm, registryPage);
    if (id !== registryRevision) return;
    el('registry-family').replaceChildren(...result.items.map(name => new Option(name, name)));
    el('registry-more').disabled = !result.items.length;
    if (result.items.length) await showTags();
    else registryStatus('No more results. Search a different model name.');
  } catch (error) { if (id === registryRevision) registryStatus(error.message); }
}
async function showTags() {
  const name = el('registry-family').value;
  if (!name) return;
  const id = ++registryRevision;
  registryStatus('Loading published versions…');
  try {
    const result = await registry('tags', name);
    if (id !== registryRevision) return;
    el('registry-tag').replaceChildren(...result.items.map(model => new Option(model, model)));
    registryStatus(result.items.length ? 'Copy a version name to use in Device settings. Ready versions also appear in chat.' : 'No versions found.');
  } catch (error) { if (id === registryRevision) registryStatus(error.message); }
}
el('community-catalog').addEventListener('click', () => {
  el('registry').hidden = false;
  registryPage = 1;
  registryTerm = el('search').value.trim();
  showFamilies();
});
el('registry-more').addEventListener('click', () => { registryPage++; showFamilies(); });
el('registry-family').addEventListener('change', showTags);
el('estimate').addEventListener('click', async () => {
  const model = el('registry-tag').value;
  if (!model) return;
  registryStatus('Checking download size and public GPU availability…');
  try {
    const [{ bytes }, { maxGpuFreeMiB }] = await Promise.all([registry('size', model), exchange('guest_catalog')]);
    const gib = bytes / 1073741824;
    const size = gib.toFixed(1) + ' GiB download. ';
    if (!maxGpuFreeMiB) registryStatus(size + 'No public host has reported free NVIDIA GPU memory.');
    else if (bytes / 1048576 + 1024 <= maxGpuFreeMiB) registryStatus(size + 'Likely fits the best reported GPU with a modest context. This is an estimate.');
    else registryStatus(size + 'The reported GPUs are unlikely to fit it fully. Choose a smaller version or expect CPU offload.');
  } catch (error) { registryStatus(error.message); }
});
