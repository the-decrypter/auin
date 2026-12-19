import './navigation.js';
import { setupStudio, offerOutput } from './studio.js';
const space = document.body.dataset.space || 'chat';
const savedKey = space === 'chat' ? 'auin-saved-chat' : 'auin-saved-' + space;
setupStudio(space);
import { renderPreview } from './website-preview.js';
import { catalog, guestDownloadable } from './model-catalog.mjs';
const el = id => document.getElementById(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const status = value => { el('status').textContent = value; };
let ready = [];
let downloads = false;
let approved = [];
const known = new Set(catalog.flatMap(([, ...names]) => names));
function recommend(mode) {
  const score = name => {
    const coding = /coder|codellama|codestral|devstral|granite-code/i.test(name);
    const size = Number(name.match(/:(\d+(?:\.\d+)?)b/i)?.[1] || 4);
    return (coding === (mode === 'code') ? 100 : 0) - Math.abs(6-size) - (/deepseek-r1|think/i.test(name) ? 12 : 0);
  };
  return ready.slice().sort((a,b) => score(b) - score(a))[0] || '';
}
function route() {
  const mode = chooseMode(el('prompt').value);
  const name = mode === 'image' ? el('image-model').value : el('model').value || recommend(mode);
  el('route').textContent = name ? (el('model').value && mode !== 'image' ? 'Selected' : 'Automatic') + ' · ' + name : 'No available model';
  return name;
}
let requestedModel = new URLSearchParams(location.search).get('model');
if (['#image','#code','#audio'].includes(location.hash)) location.replace('/' + location.hash.slice(1) + '.html');
const transfer = el('transfer');
el('prompt').addEventListener('input', () => {
  availability();
  const target = suggestMode(el('prompt').value);
  transfer.hidden = space !== 'chat' || target === 'chat';
  transfer.textContent = 'Move prompt to ' + ({image:'Images',code:'Code',audio:'Voice'})[target];
  transfer.onclick = () => {
    if (busy) return;
    sessionStorage.setItem('auin-transfer-' + target,el('prompt').value);
    location.assign('/'+target+'.html');
  };
});
const incoming = sessionStorage.getItem('auin-transfer-'+space);
if (incoming) {
  el('prompt').value = incoming;
  sessionStorage.removeItem('auin-transfer-'+space);
}
el('prompt').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!el('send').disabled) el('chat').requestSubmit();
  }
});
el('reuse').onclick = () => {
  el('prompt').value = transcript.findLast(entry => entry.label === 'You')?.value || '';
  el('prompt').focus();
  availability();
};
el('use-model').onclick = () => {
  el('model').value = el('catalog').value;
  el('model-library').open = false;
  el('prompt').focus();
  availability();
};
let busy = false;
let history = [];
let transcript = [];
let archives = [];
let operation = null;
let activeTicket = null;
const imageUrls = new Set();
let refreshId = 0;
const account = () => sessionStorage.getItem('auin-session');
const modeHelp = {
  auto: 'AUIN picks a workspace from your prompt when you are signed in.',
  chat: 'Ask questions or work through an idea with a shared model.',
  code: 'Write code and preview self-contained HTML pages.',
  image: 'An opted-in AUIN PC renders your image. Signed-in accounts can submit five requests per day.',
  audio: 'Write narration and play it with a voice on this browser.'
};

function workspace() {
  const mode = el('mode').value;
  el('account-link').textContent = account() ? 'Manage account' : 'Sign in';
  if (!account()) {
    el('account-link').href = '/activate?next='+space;
    for (const link of [el('account-link'),el('signin-workspace')]) link.addEventListener('click',()=>{
      if (el('prompt').value) sessionStorage.setItem('auin-transfer-'+space,el('prompt').value);
    },{once:true});
  }
  let help = modeHelp[mode];
  if (!account() && mode !== 'chat') help = 'Sign in to send a request to a model.';
  el('workspace-help').textContent = help + ' Prompts are sent to the model host.';
  el('signin-workspace').hidden = !!account() || ['auto','chat'].includes(mode);
  el('image-settings').hidden = mode !== 'image';
  if (mode === 'image') status('');
  el('chat-model-choice').hidden = mode === 'image';
  el('compare-choice').hidden = mode === 'image';
  el('prompt').placeholder = mode === 'image' ? 'Describe the image you want…' :
    mode === 'code' ? 'Describe a website or ask a coding question…' : mode === 'audio' ? 'Describe your audience, topic and tone…' : 'Ask the model a question…';
  el('send').textContent = mode === 'image' ? 'Generate image' : 'Send';
  availability();
}
function chooseMode(prompt) {
  const selected = el('mode').value;
  return selected;
}
function suggestMode(prompt) {
  if (/\b(?:debug|refactor|javascript|python|typescript|css|sql|html)\b/i.test(prompt)) return 'code';
  if (/\b(?:build|make|create|design|write|fix)\b[\s\S]{0,60}\b(?:website|web page|html|code|script|app)\b/i.test(prompt)) return 'code';
  if (/\b(?:draw|illustrate|generate|make|create)\b[\s\S]{0,60}\b(?:image|illustration|icon|picture|photo|portrait|logo)\b/i.test(prompt)) return 'image';
  if (/\b(?:read aloud|voice narration|text to speech|write a narration)\b/i.test(prompt)) return 'audio';
  return 'chat';
}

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
    body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(25000)
  });
  const reply = await response.json();
  if (!response.ok) throw new Error(reply.error || 'The chat service could not respond.');
  return reply;
}
function persistTranscript() {
  try {
    if (el('save-chat').checked) localStorage.setItem(savedKey, JSON.stringify({ history, transcript: transcript.slice(-80), archives }));
    else localStorage.removeItem(savedKey);
  } catch {}
}
function renderSaved() {
  const label = entry => entry.transcript.find(message => message.label === 'You')?.value.slice(0, 56) || 'Conversation';
  el('saved-list').replaceChildren(new Option('Open a saved conversation', ''),
    ...archives.map((entry, index) => new Option(label(entry), String(index))));
  el('saved-conversations').hidden = !el('save-chat').checked || archives.length === 0;
}
function archiveConversation() {
  if (el('save-chat').checked && transcript.length) {
    archives = [{ history, transcript: transcript.slice(-40) }, ...archives].slice(0, 7);
  }
}
function availability() {
  const item = el('catalog').value;
  const installed = ready.includes(item);
  el('model-status').textContent = !item ? 'Choose a model to see its status.' : installed ? 'Available now.' :
    downloads ? 'A host is accepting model download requests.' : 'No host is accepting download requests.';
  el('download').disabled = !item || installed || !downloads || busy || !guestDownloadable(item);
  el('compare').disabled = ready.length < 2 || busy;
  const imageMode = el('mode').value === 'image';
  el('second-choice').hidden = imageMode || !el('compare').checked || ready.length < 2;
  el('second-model').disabled = !el('compare').checked || busy || ready.length < 2;
  el('stop-waiting').hidden = !busy;
  el('export-chat').disabled = !transcript.length;
  if (item && !installed && !guestDownloadable(item))
    el('model-status').textContent = 'An owner can install this larger model from Device settings.';
  el('reuse').hidden = busy || imageMode || !transcript.some(entry => entry.label === 'You');
  el('use-model').disabled = busy || !installed || imageMode;
  el('community-catalog').hidden = !account();
  el('download').hidden = installed || !approved.includes(item);
  el('send').disabled = !route() || busy ||
    (!account() && !['auto', 'chat'].includes(el('mode').value));
  el('mode').disabled = busy;
  el('model').disabled = busy || !ready.length;
  el('image-model').disabled = busy || !el('image-model').value;
  el('send').textContent = ({image:'Generate image',audio:'Draft script',code:'Ask model',chat:'Send'})[space];
  el('reset').disabled = busy;
  el('saved-list').disabled = busy;
}
async function refreshImagePeers() {
  try {
    const models = await exchange('image_catalog', {}, account());
    const select = el('image-model');
    const previous = select.value;
    select.replaceChildren(...models.map(name => new Option(name, name)));
    if (models.includes(previous)) select.value = previous;
    select.disabled = models.length === 0;
    el('image-availability').textContent = models.length ? 'Image peer online.' :
      'No CUDA image host is available. Owners can check the NVIDIA driver and active model in My devices.';
    availability();
  } catch (error) { el('image-availability').textContent = error.message; }
}
function renderCatalog() {
  const selected = el('catalog').value;
  const term = el('search').value.trim().toLowerCase();
  const groups = [...catalog, ['Other', ...ready.filter(n => !known.has(n))]].flatMap(([company, ...models]) => {
    const filtered = models.filter(model => (ready.includes(model) || approved.includes(model)) && (company + ' ' + model).toLowerCase().includes(term));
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
    const result = await exchange('guest_catalog', {}, account());
    if (id !== refreshId) return;
    ready = result.models.sort();
    approved = (result.downloadModels || []).filter(n => known.has(n) && guestDownloadable(n));
    downloads = approved.length > 0;
    const selected = requestedModel || el('model').value;
    requestedModel = null;
    el('model').replaceChildren(new Option('Automatic', ''), ...ready.map(model => new Option(model, model)));
    if (ready.includes(selected)) el('model').value = selected;
    el('model').disabled = !ready.length;
    const second = el('second-model').value;
    el('second-model').replaceChildren(...ready.map(model => new Option(model, model)));
    if (ready.includes(second)) el('second-model').value = second;
    else if (ready.length > 1) el('second-model').selectedIndex = 1;
    renderCatalog();
    if (announce && !busy && space !== 'image') status(ready.length ? 'Ready. Press Enter to send or Shift + Enter for a new line.' : 'No text models available. Check My devices or refresh the model library.');
  } catch (error) { if (announce && !busy) status(error.message); }
}
function addWebsitePreview(row, value) {
  const source = value.match(/\x60{3}html\s*\n([\s\S]*?)(?:\x60{3}|$)/i)?.[1] ??
    (/^\s*<(?:!doctype html|html\b)/i.test(value) ? value : null);
  if (!source || space === 'code') return;
  const pane = document.createElement('section');
  const toggle = document.createElement('button');
  const target = document.createElement('div');
  pane.className = 'chat-preview';
  toggle.type = 'button';
  toggle.textContent = 'Show preview';
  toggle.setAttribute('aria-expanded', 'false');
  target.hidden = true;
  toggle.onclick = () => {
    target.hidden = !target.hidden;
    toggle.textContent = target.hidden ? 'Show preview' : 'Hide preview';
    toggle.setAttribute('aria-expanded', String(!target.hidden));
    if (!target.hidden && !target.firstChild) renderPreview(source, target);
  };
  pane.append(toggle, target);
  row.append(pane);
  return pane;
}
function append(label, value, remember = true, mode = 'chat') {
  const row = document.createElement('article');
  const title = document.createElement('h2');
  const content = document.createElement('p');
  const original = value;
  title.textContent = label;
  content.textContent = value;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy';
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(value); copy.textContent = 'Copied'; }
    catch { status('Clipboard unavailable. Select the text to copy.'); }
  });
  row.append(title, copy);
  const reasoning = label !== 'You' && value.match(/^\s*<think>([\s\S]*?)<\/think>\s*/i);
  if (reasoning) {
    const notes = document.createElement('details');
    const heading = document.createElement('summary');
    const body = document.createElement('p');
    heading.textContent = 'Model notes';
    body.textContent = reasoning[1].trim();
    notes.className = 'chat-source';
    notes.append(heading,body);
    row.append(notes);
    value = value.slice(reasoning[0].length);
    content.textContent = value;
  }
  if (label !== 'You') offerOutput(space,value,row);
  const preview = label === 'You' ? null : addWebsitePreview(row, value);
  if (preview) {
    const source = document.createElement('details');
    source.className = 'chat-source';
    const summary = document.createElement('summary');
    summary.textContent = 'Generated HTML and response';
    source.append(summary, content);
    row.append(source);
  } else row.append(content);
  el('transcript').append(row);
  if (remember) { transcript.push({ label, value: original, mode }); persistTranscript(); row.scrollIntoView({ block: 'nearest' }); }
  availability();
}
async function createImage(prompt) {
  if (prompt.length > 1500) { status('Use 1,500 characters or fewer for the image description.'); return; }
  const model = el('image-model').value;
  if (!model) { status('No image peer is online.'); return; }
  operation = new AbortController();
  const signal = operation.signal;
  busy = true;
  availability();
  status('Requesting an image from an AUIN peer…');
  try {
    const job = await exchange('generate_image', { prompt, model, ratio: el('image-ratio').value }, account());
    activeTicket = job;
    if (signal.aborted) { await offload(job); return; }
    if (!job.job) throw new Error('All peers for this model are busy or offline. Try again shortly.');
    const began = Date.now();
    status('Waiting for the image host to accept the job…');
    let encoded;
    for (let attempt = 0; attempt < 138; attempt++) {
      await pause(5000);
      signal.throwIfAborted();
      let result;
      try { result = await exchange('guest_result', { job: job.job }, job.guestToken); }
      catch { continue; }
      signal.throwIfAborted();
      status((result.claimed ? 'Rendering with ' + model : 'Queued for the image host') + ' · ' + Math.round((Date.now()-began)/1000) + ' s');
      if (result.unknown) throw new Error('The image request expired or the peer stopped sharing.');
      if (result.answer?.error) throw new Error(result.answer.error);
      if (result.answer?.image) { encoded = result.answer.image; break; }
    }
    if (!encoded) throw new Error('The peer did not finish the image in time.');
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    imageUrls.add(url);
    const card = document.createElement('article');
    const label = document.createElement('h2');
    const picture = document.createElement('img');
    const download = document.createElement('a');
    card.className = 'generated-image';
    label.textContent = prompt;
    picture.src = url;
    picture.alt = prompt;
    download.href = url;
    download.download = 'auin-image.jpg';
    download.textContent = 'Download image';
    card.append(label, download, picture);
    const gallery = el('gallery');
    if (gallery) {
      const again = document.createElement('button');
      again.textContent = 'Reuse prompt';
      again.onclick = () => { el('prompt').value = prompt; el('prompt').focus(); };
      card.append(again);
      gallery.insertBefore(card,el('canvas'));
      el('canvas').hidden = true;
    } else el('transcript').append(card);
    card.scrollIntoView({ block: 'nearest' });
    el('prompt').value = '';
    status('Image ready. ' + job.remaining + ' image requests left today.');
  } catch (error) {
    if (!signal.aborted) status(error.message);
  } finally {
    busy = false;
    operation = null;
    activeTicket = null;
    availability();
  }
}
async function waitForJob(queued, seconds, signal, live) {
  if (!queued.job) throw new Error('No host is available for this request right now.');
  const start = Date.now();
  let failures = 0;
  while (Date.now() - start < seconds * 1000) {
    const elapsed = Date.now() - start;
    await pause(seconds > 300 ? 5000 : elapsed < 120000 ? 900 : 1800);
    signal?.throwIfAborted();
    let result;
    try {
      result = await exchange('guest_result', { job: queued.job }, queued.guestToken);
      failures = 0;
    } catch (error) {
      if (++failures >= 3) throw error;
      continue;
    }
    if (!signal?.aborted && seconds <= 300) status(result.claimed ? 'Generating reply' : 'Queued for pickup');
    signal?.throwIfAborted();
    if (result.partial && live) live(result.partial);
    if (result.unknown) throw new Error('The request expired or the host stopped sharing.');
    if (result.answer) {
      if (result.answer.error) throw new Error(result.answer.error);
      if(live)live(result.answer);
      return result.answer.text;
    }
  }
  throw new Error('The host did not respond in time.');
}
el('compare').addEventListener('change', () => {
  if (el('compare').checked && el('second-model').value === route()) el('second-model').value = ready.find(n => n !== route());
  availability();
});
async function offload(ticket) {
  if (!ticket?.job) return;
  try {
    const result = await exchange('guest_offload', { job: ticket.job }, ticket.guestToken);
    status(result.cleared ? 'Your waiting request was removed.' : 'Stopped waiting. A request already running can finish on the host.');
  } catch { status('Stopped waiting. The host could not confirm removal.'); }
}
el('stop-waiting').addEventListener('click', () => {
  operation?.abort();
  status('Stopping this request…');
  void offload(activeTicket);
});
el('mode').addEventListener('change', () => {
  el('model').value = '';
  workspace();
  if (el('mode').value === 'image') void refreshImagePeers();
});
el('clear-saved').addEventListener('click', () => {
  el('save-chat').checked = false;
  archives = [];
  persistTranscript();
  renderSaved();
  status('Saved chat removed from this browser.');
});
el('save-chat').addEventListener('change', () => {
  if (!el('save-chat').checked) archives = [];
  persistTranscript();
  renderSaved();
});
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
  const saved = JSON.parse(localStorage.getItem(savedKey));
  if (Array.isArray(saved?.history) && Array.isArray(saved.transcript)) {
    el('save-chat').checked = true;
    history = saved.history.slice(-6);
    transcript = saved.transcript.slice(-80);
    if (Array.isArray(saved.archives)) archives = saved.archives.filter(entry => Array.isArray(entry?.history) && Array.isArray(entry.transcript)).slice(0, 7);
    for (const { label, value, mode } of transcript) append(label, value, false, mode);
  }
} catch {}
renderSaved();
el('saved-list').addEventListener('change', event => {
  if (busy || event.target.value === '') return;
  const [entry] = archives.splice(Number(event.target.value), 1);
  if (!entry) return;
  archiveConversation();
  history = entry.history;
  transcript = entry.transcript;
  el('transcript').replaceChildren();
  for (const url of imageUrls) URL.revokeObjectURL(url);
  imageUrls.clear();
  for (const { label, value, mode } of transcript) append(label, value, false, mode);
  persistTranscript();
  renderSaved();
});
el('refresh').addEventListener('click', () => refresh());
el('catalog').addEventListener('change', availability);
el('search').addEventListener('input', renderCatalog);
el('model').addEventListener('change', availability);
el('reset').addEventListener('click', () => {
  if (space === 'image') {
    if (imageUrls.size && !confirm('Clear generated images from this page? Save any images you want to keep first.')) return;
    document.querySelectorAll('.generated-image').forEach(node => node.remove());
    el('canvas').hidden = false;
  }
  archiveConversation();
  history = [];
  transcript = [];
  persistTranscript();
  renderSaved();
  availability();
  el('transcript').replaceChildren();
  for (const url of imageUrls) URL.revokeObjectURL(url);
  imageUrls.clear();
  el('prompt').value = '';
  transfer.hidden = true;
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
    activeTicket = queued;
    if (operation.signal.aborted) { await offload(queued); return; }
    if (queued.job) status('The host is downloading ' + model + '. This can take several minutes.');
    const result = await waitForJob(queued, 2100, operation.signal);
    status(result);
    await refresh(false);
  } catch (error) { if (error.name !== 'AbortError') status(error.message); }
  finally { operation = null; activeTicket = null; busy = false; availability(); }
});
el('chat').addEventListener('submit', async event => {
  event.preventDefault();
  const prompt = el('prompt').value.trim(), model = route();
  if (!prompt || busy) return;
  const mode = chooseMode(prompt);
  if (mode === 'image') {
    if (!account()) { status('Sign in to generate images.'); return; }
    await createImage(prompt);
    return;
  }
  if (!model) return;
  let second = el('compare').checked && ready.length > 1 ? el('second-model').value : null;
  if (second === model && !el('model').value) {
    second = ready.find(n => n !== model);
    el('second-model').value = second;
  }
  if (second === model) { status('Choose a different comparison model.'); el('second-model').focus(); return; }
  const models = second ? [model, second] : [model];
  operation = new AbortController();
  const signal = operation.signal;
  busy = true;
  availability();
  const started = Date.now();
  const clock = setInterval(() => { el('elapsed').textContent = Math.floor((Date.now()-started)/1000) + ' s'; }, 1000);
  status(second ? 'Running ' + model + ' first…' : 'Waiting for ' + model + '…');
  transfer.hidden = true;
  append('You', prompt);
  el('prompt').value = '';
  try {
    for (const name of models) {
      signal.throwIfAborted();
      status('Waiting for ' + name + '…');
      const queued = await exchange('guest_enqueue', { model: name, prompt, mode, language: el('language').value, web: el('web-context').checked, history: second || !el('keep-context').checked ? [] : history.slice(-6) }, account());
      activeTicket = queued;
      if (signal.aborted) { await offload(queued); return; }
      if (!queued.job) throw new Error(name + ' has no free public host.');
      if (Number.isFinite(queued.remainingTokens)) {
        el('usage').textContent = queued.remainingTokens.toLocaleString() + ' estimated guest tokens left today';
        el('usage').hidden = false;
      }
      const live = document.createElement('article');
      const heading = document.createElement('h2');
      heading.textContent = name;
      const notes = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Model reasoning';
      const thinking = document.createElement('p'), response = document.createElement('p');
      notes.append(summary,thinking);
      notes.className='chat-source';
      notes.open = true;
      live.append(heading,notes,response);
      let answer;
      try {
        answer = await waitForJob(queued, 300, signal, partial => {
          notes.hidden=!partial.thinking;
          thinking.textContent=partial.thinking || '';
          response.textContent=partial.text || '';
          if(!live.isConnected) el('transcript').append(live);
        });
      } finally {live.remove();}
      append(name, answer, true, mode);
      if (thinking.textContent) el('transcript').lastElementChild.append(notes);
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
      if (!second) {
        history = [...history, { role: 'user', content: prompt }, { role: 'assistant', content: answer.slice(0, 3000) }].slice(-6);
        persistTranscript();
      }
      activeTicket = null;
    }
    status((second ? 'Comparison complete' : 'Reply received') + ' · ' + ((Date.now()-started)/1000).toFixed(1) + ' s');
  } catch (error) {
    if (error.name !== 'AbortError') status(error.message);
  }
  finally {
    clearInterval(clock);
    el('elapsed').textContent = '';
    operation = null; activeTicket = null; busy = false; availability();
  }
});
workspace();
if (space === 'image') refreshImagePeers();
renderCatalog();
refresh();
setInterval(() => { if (!document.hidden && !busy) { refresh(false); if (['auto','image'].includes(el('mode').value)) refreshImagePeers(); } }, 20000);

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
