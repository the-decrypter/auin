const el = id => document.getElementById(id);
const renderText = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
const allowed = new Set('article aside blockquote br caption dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p section small span strong summary table tbody td th thead tr ul'.split(' '));
function preview(source, target) {
  const content = source.replace(/^\s*\x60{3}(?:html)?\s*|\x60{3}\s*$/gi, '');
  const template = document.createElement('template');
  template.innerHTML = content;
  const parsed = template.content;
  const sanitized = document.implementation.createHTMLDocument('AUIN model preview');
  const policy = sanitized.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'";
  sanitized.head.prepend(policy);
  const css = sanitized.createElement('style');
  css.textContent = [...parsed.querySelectorAll('style')].map(node => node.textContent).join('\n').slice(0, 6000).replace(/<\/style/gi, '');
  sanitized.head.append(css);
  function copy(node, parent) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(sanitized.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || !allowed.has(node.localName)) return;
    const child = sanitized.createElement(node.localName);
    for (const attribute of ['id', 'class', 'style', 'aria-label']) {
      const value = node.getAttribute(attribute);
      if (value) child.setAttribute(attribute, value.slice(0, 300));
    }
    parent.append(child);
    for (const item of node.childNodes) copy(item, child);
  }
  for (const child of parsed.childNodes) copy(child, sanitized.body);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', '');
  frame.title = 'Generated model preview';
  frame.srcdoc = '<!doctype html>' + sanitized.documentElement.outerHTML;
  target.replaceChildren(frame);
}
async function loadTrials() {
  const response = await fetch('/api/device', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'weekly_results' }) });
  if (!response.ok) throw new Error('Weekly results are temporarily unavailable.');
  const { entries, votes } = await response.json();
  const weeks = [...new Set(entries.map(entry => entry.week))];
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  el('trial-status').textContent = weeks.length ? 'Model judges see anonymized submissions from other model families. Votes are opinions, and only cover the listed matchup.' :
    'No completed trials yet. When a device owner enables weekly trials, its models start the next time the device is idle.';
  for (const week of weeks) {
    const section = document.createElement('section');
    section.append(renderText('h2', 'Week of ' + week));
    const weekEntries = entries.filter(entry => entry.week === week);
    section.append(renderText('p', weekEntries[0].prompt));
    for (const entry of weekEntries) {
      const row = document.createElement('article');
      row.append(renderText('h3', entry.model));
      const timing = entry.seconds == null ? 'Running' : entry.seconds + ' s elapsed';
      row.append(renderText('p', entry.error ? timing + ' · ' + entry.error : timing));
      if (entry.answer && !entry.error) {
        const button = renderText('button', 'Show preview');
        button.type = 'button';
        const frame = document.createElement('div');
        button.addEventListener('click', () => preview(entry.answer, frame));
        const source = document.createElement('details');
        source.append(renderText('summary', 'Generated HTML and rationale'), renderText('pre', entry.answer));
        row.append(button, frame, source);
      }
      section.append(row);
    }
    const ballots = votes.filter(vote => byId.get(vote.left_id)?.week === week && byId.has(vote.right_id));
    if (ballots.length) {
      section.append(renderText('h3', 'Blind model votes'));
      const totals = new Map();
      for (const ballot of ballots) {
        const a = byId.get(ballot.left_id).model, b = byId.get(ballot.right_id).model;
        const winner = ballot.winner === 'A' ? a : b;
        totals.set(winner, (totals.get(winner) || 0) + 1);
        section.append(renderText('p', ballot.judge + ' chose ' + winner + ' in ' + a + ' vs ' + b + '. ' + ballot.rationale));
      }
      const summary = [...totals].sort((a,b) => b[1] - a[1]).map(([model, count]) => model + ' ' + count).join(' · ');
      section.append(renderText('p', 'Votes received: ' + summary));
    }
    el('trials').append(section);
  }
}
async function loadPlan() {
  const response = await fetch('/3070-model-plan.json');
  const plan = await response.json();
  el('plan-status').textContent = plan.models.length + ' model variants · ' + (plan.estimatedUniqueBytes / 1e9).toFixed(1) +
    ' GB estimated after deduplication. This is a storage plan. No models are downloaded by opening this page.';
  function render() {
    const term = el('plan-search').value.toLowerCase().trim();
    el('plan').replaceChildren(...plan.models
      .filter(item => (item.company + ' ' + item.model).toLowerCase().includes(term))
      .map(item => renderText('li', item.company + ' · ' + item.model + ' · ' + (item.bytes / 1e9).toFixed(2) + ' GB')));
  }
  el('plan-search').addEventListener('input', render);
  render();
}
loadTrials().catch(error => { el('trial-status').textContent = error.message; });
loadPlan().catch(() => { el('plan-status').textContent = 'Model storage plan unavailable.'; });
