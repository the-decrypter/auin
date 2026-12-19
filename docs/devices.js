import { catalog, guestDownloadable } from './model-catalog.mjs';
const imageCatalog = await fetch('/image-models.json').then(r=>r.json()).catch(()=>[]);
const candidates = catalog.flatMap(([, ...models]) => models);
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
  el('devices').replaceChildren();
  el('device-chat').hidden = true;
  sessionStorage.removeItem('auin-session');
  sessionStorage.removeItem('auin-refresh');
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
  const session = token;
  const devices = await exchange('list');
  if (!session || token !== session) return;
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
    choose.addEventListener('click', () => { selectDevice(device); el('cloud-prompt').focus(); });
    const toggle = document.createElement('button');
    toggle.textContent = device.enabled ? 'Disable' : 'Enable';
    toggle.addEventListener('click', async () => {
      if (device.enabled && !confirm('Disable this device and discard all queued jobs and outstanding replies?')) return;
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
      const panel = el('policy').content.cloneNode(true);
      const policy = panel.querySelector('.policy'), installer = panel.querySelector('.installer');
      for (const section of [policy, installer]) {
        section.dataset.device = device.id + '-' + section.className;
        section.open = expanded.has(section.dataset.device);
      }
      const form = policy.querySelector('form'), fields = form.elements;
      const selected = new Set(device.sharedModels || []);
      fields.enabled.checked = device.publicChat;
      fields.slots.value = String(device.visitorSlots || 1);
      form.querySelector('.slots-note').textContent = 'This PC reports ' + (device.chatSlots || 1) + ' total chat slots. The lower limit applies.';
      fields.images.checked = device.publicImages;
      fields.downloads.checked = device.publicPulls;
      const filter = form.querySelector('[type=search]');
      const report = () => {
        const count = device.models.filter(name => selected.has(name)).length;
        form.querySelector('output').textContent = !fields.enabled.checked ? 'Private access only' :
          count + ' of ' + device.models.length + ' installed models shared when online' +
          (fields.images.checked ? ' · Images enabled' : '') + (fields.downloads.checked ? ' · Approved downloads enabled' : '');
      };
      function rows() {
        const names = [...new Set([...device.models, ...(device.sharedModels || []), ...selected])].sort();
        const list = form.querySelector('.model-rows');
        list.replaceChildren();
        for (const name of names.filter(n => n.toLowerCase().includes(filter.value.toLowerCase()))) {
          const label = document.createElement('label'), check = document.createElement('input');
          check.type = 'checkbox';
          check.checked = selected.has(name);
          check.onchange = () => { if (check.checked) selected.add(name); else selected.delete(name); report(); };
          label.append(check, name + (device.models.includes(name) ? '' : ' · Not installed'));
          list.append(label);
        }
        if (!list.children.length) list.textContent = 'No matching models';
        fields.future.replaceChildren(new Option('Choose a catalog model…',''), ...candidates.filter(n => guestDownloadable(n) && !names.includes(n)).map(n => new Option(n,n)));
        report();
      }
      rows();
      filter.oninput = rows;
      fields.future.onchange = () => { if (fields.future.value) selected.add(fields.future.value); filter.value = ''; rows(); };
      form.onchange = report;
      form.querySelector('[data-all]').onclick = () => { device.models.forEach(n => selected.add(n)); rows(); };
      form.querySelector('[data-none]').onclick = () => { selected.clear(); rows(); };
      form.querySelector('[data-discard]').onclick = () => showDevices().catch(e => status(e.message));
      form.onsubmit = async event => {
        event.preventDefault();
        const output = form.querySelector('output');
        if (selected.size > 256) { output.textContent = 'Select at most 256 models.'; return; }
        try {
          output.textContent = 'Saving…';
          const result = await exchange('set_sharing',{device:device.id, enabled:fields.enabled.checked,
            slots:Number(fields.slots.value), images:fields.images.checked, downloads:fields.downloads.checked, models:[...selected]});
          if (!result.saved) throw Error('Access could not be saved.');
          await showDevices();
          status('Access saved for ' + device.name + '.');
        } catch (error) { output.textContent = error.message; }
      };
      const task = installer.querySelector('[name=task]'), pick = installer.querySelector('[name=pick]');
      const custom = installer.querySelector('[name=custom]');
      installer.querySelector('.image-install p').textContent = device.imageModel ?
        device.imageModel + (online && device.enabled ? ' is online.' : ' was last reported by this PC.') : 'No image engine reported.';
      installer.querySelector('.capacity').textContent = !device.canPull ? 'Online Ollama access is required for installation.' :
        device.modelFreeBytes == null ? 'Disk space unavailable.' : (device.modelFreeBytes/1e9).toFixed(1) + ' GB free';
      const control = document.createElement('details');
      control.dataset.device = device.id+'-maintenance';
      control.open = expanded.has(control.dataset.device);
      const label = document.createElement('summary');
      label.textContent = 'Software updates and diagnostics';
      const hint = document.createElement('p');
      const tools = document.createElement('div');
      tools.className = 'owner-actions';
      const mg = device.management;
      hint.textContent = mg ? 'AUIN '+mg.version+' · '+(mg.automatic?'Automatic every 6 hours':'Manual updates')+
        ' · Image backend '+mg.backend+(mg.imageState?' · '+mg.imageState:'')+(mg.last?' · '+mg.last:'') :
        'Requires a check-in from AUIN 0.3.8 or newer. Use the model-preserving USB upgrade once to enable remote updates.';
      control.append(label,hint,tools);
      function command(parent,title,action,warning,model){
        const button=document.createElement('button'), message=document.createElement('output');
        button.textContent=title;
        button.type='button';
        button.disabled=!online||!device.enabled;
        button.onclick=async()=>{
          if(warning && !confirm(warning))return;
          const session=token;
          button.disabled=true;
          message.textContent='Connecting…';
          try{
            const job=await exchange('maintenance',{device:device.id,command:action,model:model?.value});
            if(!job.job)throw Error(job.busy?'Wait for current work to finish.':'Reconnect the device to continue.');
            message.textContent=action==='image_install'?'Downloading and verifying files. You can leave this page.':'Waiting for the PC…';
            const deadline=Date.now()+(['image_install','image_start','driver'].includes(action)?7200000:180000);
            while(token===session && Date.now()<deadline && message.isConnected){
              await sleep(action==='image_install'?9000:2500);
              if(token!==session)return;
              const result=await exchange('result',{device:device.id,job:job.job});
              if(result.unknown) throw Error('Job expired. Refresh the device status.');
              if(result.answer){
                message.textContent=result.answer.error||result.answer.text;
                if(!result.answer.error)status(result.answer.text+' · Refresh to see the latest device state.');
                return;
              }
            }
          }catch(error){message.textContent=error.message;}
          finally{button.disabled=false;}
        };
        parent.append(button,message);
      }
      if(mg){
        command(tools,'Check GitHub','check');
        command(tools,'Update now','install','Install a verified AUIN release if available and automatically reboot?');
        command(tools,mg.automatic?'Switch to manual':'Enable automatic updates',mg.automatic?'auto_off':'auto_on','Change automatic updates? Automatic installation reboots this PC after updating.');
        command(tools,'Diagnostics','diagnose');
        command(tools,'Prepare NVIDIA driver','driver','Download the NVIDIA driver for a supported 3070 and restart this computer?');
        command(tools,'Restart PC','reboot','Restart this PC now?');
        const images=installer.querySelector('.image-install');
        images.replaceChildren();
        const intro=document.createElement('p');
        intro.textContent='CUDA required. First setup downloads about 940 MB of NVIDIA libraries. Active model · '+(device.imageModel||'None')+'. Switching keeps the existing files. FLUX variants share about 3.3 GB of additional components.';
        const select=document.createElement('select');
        select.setAttribute('aria-label','Image checkpoint');
        for(const item of imageCatalog)select.add(new Option(item.name+' · '+(mg.installed.includes(item.id)?'On disk':(item.bytes/1e9).toFixed(1)+' GB'),item.id));
        const source=document.createElement('a');
        source.textContent='Model details and license';
        source.target='_blank';source.rel='noopener noreferrer';
        select.onchange=()=>{source.href='https://huggingface.co/'+imageCatalog.find(m=>m.id===select.value).repo;};
        images.append(intro,select,source);
        if(imageCatalog.length){
          select.onchange();
          command(images,'Install and activate','image_install','Download or verify this model and switch the active image engine? Check the model license before sharing.',select);
        }
        if(mg.backend!=='CUDA')command(images,'Start configured model on CUDA','image_start','Start the selected model? First use downloads about 940 MB of NVIDIA libraries.');
        command(images,'Stop image service','image_disable','Stop serving images? Downloaded files will be kept.');
      }
      const download = document.createElement('button');
      download.textContent = 'Install on this PC';
      installer.querySelector('.text-install').append(download);
      const fit = installer.querySelector('.fit-result');
      const chosen = () => task.value === 'custom' ? custom.value.trim() : pick.value;
      pick.onchange = custom.oninput = () => { fit.textContent = ''; };
      installer.querySelector('.fit').onclick = async () => {
        const name = chosen();
        if (!name) { fit.textContent = 'Choose a model first.'; return; }
        fit.textContent = 'Checking the registry…';
        try {
          const response = await fetch('/api/ollama-catalog?mode=size&q=' + encodeURIComponent(name.includes(':') ? name : name + ':latest'));
          const {bytes} = await response.json();
          if (!response.ok || !bytes) throw Error();
          if (chosen() !== name) return;
          const disk = device.modelFreeBytes == null ? 'Storage unknown.' : bytes > device.modelFreeBytes ?
            'Full download exceeds reported free space.' : 'Fits reported free space.';
          const gpu = device.gpuFreeMiB == null ? 'GPU memory unknown.' :
            bytes/1048576 + 1024 > device.gpuFreeMiB ? 'May need CPU offload.' : 'Likely fits GPU memory with a short context.';
          fit.textContent = 'Estimated ' + (bytes/1e9).toFixed(2) + ' GB. ' + disk + ' ' + gpu;
        } catch { if (chosen() === name) fit.textContent = 'Size unavailable for this version.'; }
      };
      task.onchange = () => {
        fit.textContent = '';
        installer.querySelector('.image-install').hidden = task.value !== 'image';
        installer.querySelector('.text-install').hidden = task.value === 'image';
        custom.parentElement.hidden = task.value !== 'custom';
        pick.parentElement.hidden = !custom.parentElement.hidden;
        const names = candidates.filter(n => /code|devstral/i.test(n) === (task.value === 'code') && !device.models.includes(n));
        pick.replaceChildren(...names.map(n => new Option(n,n)));
      };
      task.onchange();
      download.disabled = !device.canPull || busy;
      download.addEventListener('click', async () => {
        if (busy) return;
        const name = chosen();
        if (!name) return;
        const session = token;
        download.disabled = true;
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
        finally { download.disabled = false; }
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
      clear.textContent = 'Offload device';
      clear.disabled = !device.enabled;
      clear.addEventListener('click', async () => {
        if (!confirm('Pause this device, clear waiting requests, and stop scheduled downloads and trials? Work already running on the PC can finish.')) return;
        try {
          const reply = await exchange('offload_device', { device: device.id });
          if (typeof reply.cleared !== 'number') throw new Error('The queue could not be cleared.');
          await showDevices();
          status('Device paused. Cleared ' + reply.cleared + ' waiting jobs. Choose Enable to accept new requests.');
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
        ['Image model', online && device.imageModel ? device.imageModel : 'Unavailable'],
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
        progress.textContent = 'Model plan · ' + (device.bulk.downloading || 0) + ' downloading · ' + remaining +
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
      bulk.textContent = activePlan ? 'Pause model plan' : 'Install model plan';
      bulk.addEventListener('click', async () => {
        if (!activePlan) {
          const page = '/model-downloads.html?device=' + encodeURIComponent(device.id);
          if (!window.open(page, '_blank')) location.assign(page);
          return;
        }
        bulk.disabled = true;
        try {
          const reply = await exchange('bulk_stop', { device: device.id });
          if (reply.unknown) throw new Error('The device is no longer registered.');
          if (reply.unavailable) throw new Error('The device must be online and report model storage.');
          if (reply.diskFull) throw new Error('The model volume does not have enough free storage.');
          await showDevices();
          status('Plan paused. The current download can finish.');
        } catch (error) { status(error.message); bulk.disabled = false; }
      });
      const drain = document.createElement('button');
      drain.textContent = 'Clear waiting jobs';
      drain.disabled = !device.pendingJobs;
      drain.onclick = async () => {
        if (!confirm('Cancel waiting jobs on this PC? Running jobs will finish.')) return;
        try {
          const result = await exchange('clear_pending',{device:device.id});
          await showDevices();
          status(result.cleared + ' waiting jobs cleared.');
        } catch (error) { status(error.message); }
      };
      const line = document.createElement('p');
      line.className = 'telemetry';
      line.textContent = device.models.length + ' installed · ' +
        (device.publicChat ? device.models.filter(n => selected.has(n)).length + ' shared' : 'Private') +
        ' · ' + device.runningJobs + ' running · ' + device.pendingJobs + ' waiting';
      const schedule = document.createElement('div');
      schedule.className = 'owner-actions';
      schedule.append(bulk, weekly);
      actions.append(rename, drain, toggle, clear, remove);
      if (activePlan) {
        const monitor = document.createElement('button');
        monitor.textContent = 'Open download status';
        monitor.addEventListener('click', () => {
          const page = '/model-downloads.html?device=' + encodeURIComponent(device.id);
          if (!window.open(page, '_blank')) location.assign(page);
        });
        schedule.append(monitor);
      }
      row.append(line, panel, control, details, schedule, actions);
    }
    return row;
  });
  el('devices').replaceChildren(...options);
  const selected = devices.find(device => device.id === current);
  if (selected && !selected.ready && !busy) el('device-chat').hidden = true;
  if (!busy && (!selected || !selected.ready)) {
    const ready = devices.find(device => device.ready);
    if (ready && chatView) selectDevice(ready);
  }
  if (!busy) status(activateNotice || (devices.some(device => device.ready) ? 'A device is ready.' : (chatView ? 'No device is ready. Open Device settings to activate a PC, then load a model.' : 'No device is ready. Enter the activation code shown on your AUIN PC.')));
}
function selectDevice(device) {
  if (current !== device.id) resetChat();
  current = device.id;
  el('direct-name').textContent = 'Private chat · ' + device.name;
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
    if (reply.refreshToken) sessionStorage.setItem('auin-refresh', reply.refreshToken);
    const next = new URLSearchParams(location.search).get('next');
    if (['code','image','audio','chat'].includes(next)) { location.assign('/'+next+'.html'); return; }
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
    const started = Date.now();
    while (Date.now() - started < 300000 && session === token) {
      await sleep(1000);
      if (session !== token) return;
      const result = await exchange('result', { device, job: queued.job });
      status((result.claimed ? 'Generating' : 'Queued') + ' · ' + Math.round((Date.now()-started)/1000) + ' s');
      if (result.partial) {
        let live=el('device-live');
        if(!live){live=document.createElement('article');live.id='device-live';el('cloud-transcript').append(live);}
        live.textContent=(result.partial.thinking?'Model reasoning\n'+result.partial.thinking+'\n\n':'')+result.partial.text;
      }
      if (result.unknown) throw new Error('The reply expired or access was disabled.');
      if (result.answer) {
        if (result.answer.error) throw new Error(result.answer.error);
        el('device-live')?.remove();
        if(result.answer.thinking)append('Model reasoning',result.answer.thinking);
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
  setInterval(() => { if (token && !busy && !document.hidden && !document.querySelector('#devices details[open], #devices :focus')) showDevices().catch(error => status(error.message)); }, 15000);
} catch {
  status('Account activation is waiting for setup. Private pairing is available from Online chat.');
}
