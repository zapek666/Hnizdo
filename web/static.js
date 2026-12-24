/* Hnízdo na GitHub Pages: bez serveru. Dotazy aplikace na api/… se obslouží ze souborů, které vyrobí
   GitHub Actions (python -m hnizdo export), a změny (hledání, nastavení, „stáhnout teď“) se zapíšou
   do repozitáře přes GitHub API s osobním klíčem uloženým jen v tomto prohlížeči.
   Lokálně (aplikace na PC) ani v náhledu se nic nemění – data/site.json tam neexistuje. */
(() => {
  const realFetch = window.fetch.bind(window);
  let SITE;                                   // undefined = ještě nevíme, null = není statický web
  const site = async () => {
    if (SITE !== undefined) return SITE;
    try { const r = await realFetch('data/site.json', { cache: 'no-cache' }); SITE = r.ok ? await r.json() : null } catch (e) { SITE = null }
    if (SITE && !SITE.static) SITE = null;
    return SITE;
  };
  const TOKEN_KEY = 'hnizdo-gh-token';
  const GH = window.HNIZDO_GH = {
    site, token: () => { try { return localStorage.getItem(TOKEN_KEY) || '' } catch (e) { return '' } },
    setToken: t => { try { t ? localStorage.setItem(TOKEN_KEY, t.trim()) : localStorage.removeItem(TOKEN_KEY) } catch (e) { } },
    async call(method, path, body) {
      const s = await site(), t = GH.token();
      if (!t) throw new Error('Pro ukládání zadejte v Nastavení přístupový klíč GitHubu');
      const r = await realFetch(`https://api.github.com/repos/${s.repo}${path}`, {
        method, headers: { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined
      });
      if (r.status === 401) throw new Error('Klíč GitHubu je neplatný nebo vypršel');
      if (r.status === 403 || r.status === 404 && method !== 'GET') throw new Error('Klíč nemá oprávnění k repozitáři ' + s.repo);
      return r;
    },
    async getFile(path) {
      const r = await GH.call('GET', `/contents/${path}?ref=main&t=${Date.now()}`);
      if (r.status === 404) return { text: null, sha: null };
      const j = await r.json();
      const bin = atob(j.content.replace(/\n/g, ''));
      return { text: new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))), sha: j.sha };
    },
    async putFile(path, text, message) {
      for (let i = 0; i < 3; i++) {
        const { sha } = await GH.getFile(path);
        const bytes = new TextEncoder().encode(text); let bin = '';
        for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
        const r = await GH.call('PUT', `/contents/${path}`, { message, content: btoa(bin), branch: 'main', ...(sha ? { sha } : {}) });
        if (r.ok) return r.json();
        if (r.status !== 409) throw new Error('GitHub odmítl uložení (' + r.status + ')');
      }
      throw new Error('Soubor se mezitím změnil, zkuste to znovu');
    },
    async dispatch(mode, extra) {
      const r = await GH.call('POST', '/actions/workflows/hnizdo.yml/dispatches', { ref: 'main', inputs: { mode, ...(extra || {}) } });
      if (!r.ok) throw new Error('Akci na GitHubu se nepodařilo spustit (' + r.status + ')');
      return true;
    },
    async check() {
      const r = await GH.call('GET', '');
      if (!r.ok) throw new Error('Repozitář nenalezen nebo klíč nemá přístup');
      return r.json();
    }
  };

  const J = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  const file = async (p, fallback) => {
    const r = await realFetch(p);
    if (r.ok) return r.json();
    if (fallback !== undefined) return fallback;
    throw new Error(p + ' ' + r.status);
  };
  const email = () => { try { return JSON.parse(localStorage.getItem('hnizdo.email') || '""') || '' } catch (e) { return '' } };

  // ---- mapové dlaždice ----
  const tileCache = new Map();
  async function tiles(layer, keys, b) {
    const s = await site(), [S, W, N, E] = b.split(',').map(Number);
    const out = new Map(), jobs = [];
    for (const k of keys) for (let y = Math.floor(S / s.tlat); y <= Math.floor(N / s.tlat); y++) for (let x = Math.floor(W / s.tlon); x <= Math.floor(E / s.tlon); x++) {
      const u = `data/t/${layer}/${k}/${y}_${x}.json`;
      if (!tileCache.has(u)) tileCache.set(u, realFetch(u).then(r => r.ok ? r.json() : []).catch(() => []));
      jobs.push(tileCache.get(u).then(list => list.forEach(f => out.set(k + f.i, f))));
    }
    await Promise.all(jobs);
    return [...out.values()];
  }

  // ---- hledání v repozitáři (config/hledani.json, bez e-mailu) ----
  async function searchesRemote() {
    if (!GH.token()) return file('data/api/searches.json', []);
    const { text } = await GH.getFile('config/hledani.json');
    return text ? JSON.parse(text) : file('data/api/searches.json', []);
  }
  async function saveSearches(list, msg) {
    const clean = list.map(({ email, lastSent, ...s }) => s);
    await GH.putFile('config/hledani.json', JSON.stringify(clean, null, 2) + '\n', msg);
  }

  async function handle(url, opt) {
    const u = new URL(url, location.href), p = u.pathname.replace(/^.*?\/api\//, ''), q = u.searchParams;
    const m = (opt?.method || 'GET').toUpperCase(), body = opt?.body ? JSON.parse(opt.body) : null;
    if (p === 'health') return J(await file('data/api/health.json'));
    if (p === 'listings') return J(await file(`data/api/listings-${q.get('offer') || 'prodej'}.json`));
    if (p.startsWith('listing/')) {
      const id = decodeURIComponent(p.slice(8)), d = await file(`data/api/listing/${id.slice(0, 2)}.json`, {});
      return d[id] ? J(d[id]) : J({ detail: 'Inzerát už není v nabídce' }, 404);
    }
    if (p === 'voda') { const all = await tiles('voda', (q.get('t') || 'sa').split(''), q.get('b')); return J({ lines: all.filter(f => f.t), areas: all.filter(f => !f.t) }) }
    if (p === 'arealy') return J({ areas: await tiles('arealy', ['x'], q.get('b')) });
    if (p === 'silnice') return J({ lines: await tiles('silnice', (q.get('t') || '23').split(''), q.get('b')) });
    if (p === 'settings' && m === 'GET') {
      const base = await file('data/api/settings.json', {});
      if (GH.token()) { try { const { text } = await GH.getFile('config/settings.json'); if (text) Object.assign(base, JSON.parse(text)) } catch (e) { } }
      return J(base);
    }
    if (p === 'settings' && m === 'POST') {
      const keep = ['categories', 'offers', 'sources', 'max_age', 'regions'];
      const st = Object.fromEntries(keep.filter(k => body[k] !== undefined).map(k => [k, body[k]]));
      await GH.putFile('config/settings.json', JSON.stringify(st, null, 2) + '\n', 'Nastavení z aplikace');
      return J(st);
    }
    if (p === 'searches' && m === 'GET') return J((await searchesRemote()).map(s => ({ ...s, email: s.email || email() || 'adresa z GitHubu (MAIL_TO)' })));
    if (p === 'searches' && m === 'POST') {
      const list = await searchesRemote(), s = { ...body, id: body.id || 's' + Date.now() };
      await saveSearches([...list.filter(x => x.id !== s.id), s], 'Nové hledání: ' + (s.name || s.id));
      return J(s);
    }
    const sm = p.match(/^searches\/([^/]+)(\/send)?$/);
    if (sm && sm[2]) { await GH.dispatch('report'); return J({ sent: 1 }) }
    if (sm && m === 'PUT') {
      const list = await searchesRemote(), s = { ...body, id: sm[1] };
      await saveSearches(list.map(x => x.id === s.id ? s : x).concat(list.some(x => x.id === s.id) ? [] : [s]), 'Úprava hledání: ' + (s.name || s.id));
      return J(s);
    }
    if (sm && m === 'DELETE') {
      const list = await searchesRemote();
      await saveSearches(list.filter(x => x.id !== sm[1]), 'Smazané hledání');
      return new Response(null, { status: 204 });
    }
    if (p === 'scrape') { await GH.dispatch('full'); return J({ started: true }) }
    if (p === 'test-email') { await GH.dispatch('test-email'); return J({ ok: true }) }
    if (p === 'import-page' && m === 'POST') {
      if (!/^https:\/\/(www\.)?(reality\.idnes\.cz|ereality\.cz|realitymix\.cz|ceskereality\.cz)\//.test(body.url || '')) throw new Error('Tuto stránku Hnízdo nezná');
      await GH.putFile(`inbox/${new Date().toISOString().replace(/[:.]/g, '-')}.json`, JSON.stringify({ url: body.url, html: body.html }), 'Ruční import: ' + body.url.slice(0, 120));
      return J({ queued: true });
    }
    if (p === 'import-searches') return J({ ok: false }, 400);
    return J({ detail: 'Na webu na GitHubu tato funkce není' }, 400);
  }

  window.fetch = async (input, opt) => {
    const url = typeof input === 'string' ? input : input?.url;
    if (typeof url === 'string' && /^(\.\/)?api\//.test(url) && await site()) {
      try { return await handle(url, opt) } catch (e) { return J({ detail: e.message, error: e.message }, 400) }
    }
    return realFetch(input, opt);
  };
})();
