const catalog = [["Alibaba","qwen3:0.6b","qwen3:1.7b","qwen3:4b","qwen3:8b","qwen3:14b","qwen3.5:4b","qwen3.5:9b","qwen2.5-coder:1.5b","qwen2.5-coder:7b"],["Google","gemma3:270m","gemma3:1b","gemma3:4b","gemma3:12b","gemma3:27b"],["Meta","llama3.2:1b","llama3.2:3b","llama3.1:8b"],["Mistral AI","mistral:7b","mistral-nemo:12b","ministral-3:3b","ministral-3:8b"],["DeepSeek","deepseek-r1:1.5b","deepseek-r1:7b","deepseek-r1:8b","deepseek-r1:14b"],["Microsoft","phi4-mini:3.8b","phi4:14b"],["IBM","granite3.3:2b","granite3.3:8b"],["Hugging Face","smollm2:135m","smollm2:360m","smollm2:1.7b"]];
const el = id => document.getElementById(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const status = value => { el('status').textContent = value; };
let ready = [];
let downloads = false;
let busy = false;
let history = [];
let refreshId = 0;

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
function availability() {
  const item = el('catalog').value;
  const installed = ready.includes(item);
  el('model-status').textContent = !item ? 'Choose a model to see its status.' : installed ? 'Ready on a public host.' :
    downloads ? 'A host is accepting model download requests.' : 'No host is accepting download requests.';
  el('download').disabled = !item || installed || !downloads || busy;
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
    renderCatalog();
    if (announce && !busy) status(ready.length ? 'Choose a model and send a message.' : 'No public models are online right now.');
  } catch (error) { if (announce && !busy) status(error.message); }
}
function append(label, value) {
  const row = document.createElement('article');
  const title = document.createElement('h2');
  const content = document.createElement('p');
  title.textContent = label;
  content.textContent = value;
  row.append(title, content);
  el('transcript').append(row);
  row.scrollIntoView({ block: 'nearest' });
}
async function waitForJob(queued, seconds) {
  if (!queued.job) throw new Error('No host is available for this request right now.');
  for (let elapsed = 0; elapsed < seconds; elapsed += 5) {
    await pause(5000);
    const result = await exchange('guest_result', { job: queued.job }, queued.guestToken);
    if (result.unknown) throw new Error('The request expired or the host stopped sharing.');
    if (result.answer) {
      if (result.answer.error) throw new Error(result.answer.error);
      return result.answer.text;
    }
  }
  throw new Error('The host did not respond in time.');
}
el('refresh').addEventListener('click', () => refresh());
el('catalog').addEventListener('change', availability);
el('search').addEventListener('input', renderCatalog);
el('model').addEventListener('change', availability);
el('reset').addEventListener('click', () => {
  history = [];
  el('transcript').replaceChildren();
  el('prompt').value = '';
  el('prompt').focus();
});
el('download').addEventListener('click', async () => {
  if (busy || !downloads) return;
  const model = el('catalog').value;
  if (!model || ready.includes(model)) return;
  busy = true;
  availability();
  status('Requesting ' + model + ' from an opted-in host…');
  try {
    const queued = await exchange('guest_pull', { model });
    if (queued.job) status('The host is downloading ' + model + '. This can take several minutes.');
    const result = await waitForJob(queued, 2100);
    status(result);
    await refresh(false);
  } catch (error) { status(error.message); }
  finally { busy = false; availability(); }
});
el('chat').addEventListener('submit', async event => {
  event.preventDefault();
  const prompt = el('prompt').value.trim(), model = el('model').value;
  if (!prompt || !model || busy) return;
  busy = true;
  availability();
  status('Waiting for ' + model + '…');
  try {
    const queued = await exchange('guest_enqueue', { model, prompt, language: el('language').value, history: history.slice(-6) });
    if (queued.job) {
      append('You', prompt);
      el('prompt').value = '';
    }
    const answer = await waitForJob(queued, 300);
    append(model, answer);
    history = [...history, { role: 'user', content: prompt }, { role: 'assistant', content: answer.slice(0, 3000) }].slice(-6);
    status('Reply received.');
  } catch (error) { status(error.message); }
  finally { busy = false; availability(); }
});
renderCatalog();
refresh();
