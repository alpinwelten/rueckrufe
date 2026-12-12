// http.js — robuste fetch-Helfer mit Timeout, Retry und Browser-UA.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124 Safari/537.36';

export async function fetchText(url, { timeout = 30000, retries = 2, headers = {} } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': UA, 'Accept-Language': 'de,en;q=0.8', ...headers },
        redirect: 'follow',
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (e) {
      clearTimeout(t);
      lastErr = e;
      if (attempt < retries) await sleep(800 * (attempt + 1));
    }
  }
  throw lastErr;
}

export async function fetchJson(url, opts = {}) {
  const txt = await fetchText(url, { headers: { Accept: 'application/json' }, ...opts });
  return JSON.parse(txt);
}

// Holt eine (oft JS-gerenderte oder bot-geschützte) Seite über den r.jina.ai-
// Lese-Proxy als gerendertes Markdown. Für Hersteller-Hubs, die curl blocken.
const PROXY = 'https://r.jina.ai/';
export async function fetchViaProxy(url, opts = {}) {
  return fetchText(PROXY + url, { timeout: 50000, retries: 1, ...opts });
}

export function sleep(ms) {
  // Tests setzen RUECKRUFE_OHNE_PAUSE=1, damit sie nicht auf Höflichkeitspausen warten.
  return new Promise((r) => setTimeout(r, process.env.RUECKRUFE_OHNE_PAUSE ? 0 : ms));
}
