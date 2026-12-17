const SUGGESTIONS = [
  'simple-icons:whatsapp',
  'simple-icons:gmail',
  'simple-icons:telegram',
  'simple-icons:discord',
  'simple-icons:slack',
  'simple-icons:notion',
  'simple-icons:github',
  'simple-icons:googlecalendar',
  'simple-icons:googledrive',
  'simple-icons:spotify',
  'simple-icons:linkedin',
  'mdi:email-outline',
  'mdi:chat',
  'mdi:calendar',
  'mdi:web',
];

const svgCache = new Map();

function parseIconId(iconId) {
  const raw = String(iconId || '').trim();
  const idx = raw.indexOf(':');
  if (idx <= 0) return null;
  const prefix = raw.slice(0, idx);
  const name = raw.slice(idx + 1);
  if (!prefix || !name) return null;
  return { prefix, name, id: `${prefix}:${name}` };
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSvg(body, width = 24, height = 24) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;
}

async function fetchJson(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.status === 429 || res.status === 503) {
      if (attempt === retries) throw new Error(`Iconify rate limit (${res.status})`);
      await sleep(400 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`Iconify request failed (${res.status})`);
    return res.json();
  }
  throw new Error('Iconify request failed');
}

async function searchIcons(query, limit = 48) {
  const q = String(query || '').trim();
  if (!q) return SUGGESTIONS.slice(0, limit);

  const url = new URL('https://api.iconify.design/search');
  url.searchParams.set('query', q);
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 64)));
  const data = await fetchJson(url);
  return Array.isArray(data.icons) ? data.icons : [];
}

async function fetchIconsSvg(iconIds) {
  const wanted = [...new Set((iconIds || []).map(String).filter(Boolean))];
  const result = {};
  const missingByPrefix = new Map();

  for (const id of wanted) {
    if (svgCache.has(id)) {
      result[id] = svgCache.get(id);
      continue;
    }
    const parsed = parseIconId(id);
    if (!parsed) continue;
    if (!missingByPrefix.has(parsed.prefix)) missingByPrefix.set(parsed.prefix, []);
    missingByPrefix.get(parsed.prefix).push(parsed.name);
  }

  for (const [prefix, names] of missingByPrefix) {
    for (const nameChunk of chunk([...new Set(names)], 40)) {
      const url =
        `https://api.iconify.design/${encodeURIComponent(prefix)}.json` +
        `?icons=${nameChunk.map(encodeURIComponent).join(',')}`;
      try {
        const data = await fetchJson(url);
        const fallbackW = data.width || 24;
        const fallbackH = data.height || 24;
        for (const name of nameChunk) {
          const icon = data.icons?.[name];
          if (!icon?.body) continue;
          const id = `${prefix}:${name}`;
          const svg = buildSvg(icon.body, icon.width || fallbackW, icon.height || fallbackH);
          svgCache.set(id, svg);
          result[id] = svg;
        }
      } catch {
        /* skip */
      }
    }
  }

  return result;
}

module.exports = { searchIcons, fetchIconsSvg };
