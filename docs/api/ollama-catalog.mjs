const family = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const tag = /^[a-z0-9][a-z0-9._-]{0,79}:[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;
const ollama = 'https://ollama.com';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed.' });
  const mode = req.query.mode ?? 'search';
  const query = req.query.q ?? '';
  if (typeof query !== 'string' || query.length > 80) return res.status(400).json({ error: 'Invalid search.' });
  try {
    if (mode === 'size') {
      if (!tag.test(query)) return res.status(400).json({ error: 'Select a model version.' });
      const [name, version] = query.split(':');
      const result = await fetch('https://registry.ollama.ai/v2/library/' + encodeURIComponent(name) + '/manifests/' + encodeURIComponent(version), {
        redirect: 'error', signal: AbortSignal.timeout(6000)
      });
      if (!result.ok) return res.status(404).json({ error: 'No size estimate is available for this model.' });
      const manifest = await result.json();
      const bytes = (manifest.layers || []).reduce((total, layer) => total + (Number.isSafeInteger(layer.size) && layer.size > 0 ? layer.size : 0), 0);
      if (!bytes) return res.status(404).json({ error: 'No size estimate is available for this model.' });
      res.setHeader('Cache-Control', 'public, s-maxage=3600');
      return res.json({ bytes });
    }
    let url;
    if (mode === 'tags' && family.test(query)) url = new URL('/library/' + query + '/tags', ollama);
    else if (mode === 'search') {
      const page = Number(req.query.page ?? '1');
      if (!Number.isInteger(page) || page < 1 || page > 100) return res.status(400).json({ error: 'Invalid page.' });
      url = new URL('/search', ollama);
      url.search = new URLSearchParams({ q: query, c: 'local', page: String(page) });
    } else return res.status(400).json({ error: 'Invalid catalog request.' });
    const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(6000),
      ...(mode === 'search' ? { headers: { 'HX-Request': 'true' } } : {}) });
    if (!result.ok) throw new Error('Catalog unavailable.');
    const html = await result.text();
    const names = [...new Set([...html.matchAll(/href="\/library\/([^"#/?]+)"/g)].map(match => match[1]))];
    const items = mode === 'tags' ? names.filter(name => tag.test(name) && name.startsWith(query + ':')) : names.filter(name => family.test(name));
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=300');
    return res.json({ items });
  } catch {
    return res.status(502).json({ error: 'Ollama’s catalog is unavailable. You can still use the AUIN library.' });
  }
}
