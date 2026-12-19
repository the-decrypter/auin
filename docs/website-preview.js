const allowed = new Set('article aside blockquote br caption dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p section small span strong summary table tbody td th thead tr ul'.split(' '));
export function renderPreview(source, target) {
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
  frame.referrerPolicy = 'no-referrer';
  frame.title = 'Generated model preview';
  frame.srcdoc = '<!doctype html>' + sanitized.documentElement.outerHTML;
  target.replaceChildren(frame);
}
