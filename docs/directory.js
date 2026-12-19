const reload = document.querySelector('#reload');
const output = document.querySelector('#network-status');
const directory = document.querySelector('#directory');
async function refresh() {
  reload.disabled = true;
  try {
    const response = await fetch('/api/device', { method: 'POST', headers: { 'content-type':'application/json' },
      body: JSON.stringify({action:'guest_catalog'}), signal:AbortSignal.timeout(12000) });
    if (!response.ok) throw Error();
    const {models} = await response.json();
    output.textContent = (models.length ? models.length + ' available to guests' : 'No models shared for guest chat') +
      ' · Checked ' + new Date().toLocaleTimeString();
    directory.replaceChildren(...models.sort().map(name => {
      const link = document.createElement('a');
      link.href = '/chat.html?model=' + encodeURIComponent(name);
      const task = document.createElement('span');
      task.textContent = /code|devstral/i.test(name) ? 'Code' : 'Chat';
      link.append(name,task);
      return link;
    }));
  } catch {
    directory.replaceChildren();
    output.textContent = 'Availability could not be checked. Try refreshing.';
  } finally { reload.disabled = false; }
}
reload.onclick = refresh;
refresh();
