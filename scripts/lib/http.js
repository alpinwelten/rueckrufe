// http.js — robuste fetch-Helfer mit Timeout, Retry und Browser-UA.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124 Safari/537.36';

const MAX_BYTES = 5e6; // größte echte Seite liegt weit darunter

// Liest den Inhalt stückweise und bricht bei Übergröße ab.
async function liesText(res) {
  if (!res.body) return res.text();
  const dec = new TextDecoder();
  let out = '';
  let n = 0;
  for await (const teil of res.body) {
    n += teil.byteLength;
    if (n > MAX_BYTES) throw new Error(`Antwort zu groß (über ${MAX_BYTES / 1e6} MB)`);
    out += dec.decode(teil, { stream: true });
  }
  return out + dec.decode();
}

export async function fetchText(url, { timeout = 30000, retries = 2, headers = {} } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    // Das Zeitlimit gilt bis zum letzten Byte, nicht nur bis zu den Kopfzeilen.
    let t;
    const limit = new Promise((_, nein) => {
      t = setTimeout(() => { nein(new Error(`Zeitlimit ${timeout} ms für ${url}`)); ctrl.abort(); }, timeout);
    });
    try {
      const abruf = (async () => {
        const res = await fetch(url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': UA, 'Accept-Language': 'de,en;q=0.8', ...headers },
          redirect: 'follow',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return liesText(res);
      })();
      return await Promise.race([abruf, limit]);
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(t);
    }
    if (attempt < retries) await sleep(800 * (attempt + 1));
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
