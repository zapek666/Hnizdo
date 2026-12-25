/* Hnízdo – vyhledávač realit ČR. Frontend bez frameworku, mapa Leaflet nad vlastními vektorovými daty. */
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const nf = new Intl.NumberFormat('cs-CZ');
const num = v => (v == null || v === '' || isNaN(v)) ? null : +v;
const store = {
  get(k, d) { try { const v = localStorage.getItem('hnizdo.' + k); return v ? JSON.parse(v) : d } catch (e) { return d } },
  set(k, v) { try { localStorage.setItem('hnizdo.' + k, JSON.stringify(v)) } catch (e) { } }
};
const parseNum = s => { const v = String(s || '').replace(/[^\d]/g, ''); return v ? +v : null };
const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600) };

/* ---------- číselníky ---------- */
const T = {
  cat: { dum: 'Domy', pozemek: 'Pozemky', chata: 'Chaty a chalupy', byt: 'Byty' },
  sub: { rodinny: 'Rodinný dům', vila: 'Vila', usedlost: 'Zemědělská usedlost', dvougeneracni: 'Dvougenerační dům', chata: 'Chata', chalupa: 'Chalupa',
    stavebni: 'Stavební', zahrada: 'Zahrada', louka: 'Louka', les: 'Les', pole: 'Pole', sad: 'Sad / vinice', komercni: 'Komerční' },
  subOf: { dum: ['rodinny', 'vila', 'usedlost', 'dvougeneracni'], chata: ['chata', 'chalupa'], pozemek: ['stavebni', 'zahrada', 'louka', 'les', 'pole', 'sad', 'komercni'] },
  gen: { rodinny: 'rodinného domu', vila: 'vily', usedlost: 'zemědělské usedlosti', dvougeneracni: 'dvougeneračního domu', chata: 'chaty', chalupa: 'chalupy',
    stavebni: 'stavebního pozemku', zahrada: 'zahrady', louka: 'louky', les: 'lesa', pole: 'zemědělské půdy', sad: 'sadu', komercni: 'komerčního pozemku' },
  cond: { novostavba: 'Novostavba', ve_vystavbe: 'Ve výstavbě', velmi_dobry: 'Velmi dobrý', dobry: 'Dobrý', po_rekonstrukci: 'Po rekonstrukci', pred_rekonstrukci: 'Před rekonstrukcí', k_demolici: 'K demolici' },
  constr: { cihlova: 'Cihlová', drevostavba: 'Dřevostavba', smisena: 'Smíšená', kamenna: 'Kamenná', panelova: 'Panelová', skeletova: 'Skeletová' },
  pos: { samostatny: 'Samostatný', rohovy: 'Rohový', radovy: 'Řadový', blok: 'V bloku / zástavbě' },
  place: { samota: 'Samota', okraj: 'Okraj obce', klidna: 'Klidná část obce', centrum: 'Centrum obce', rusna: 'Rušná část obce' },
  feat: { zahrada: 'Zahrada', garaz: 'Garáž', parkovani: 'Parkování', sklep: 'Sklep', terasa: 'Terasa', balkon: 'Balkon', bazen: 'Bazén', krb: 'Krb', vytah: 'Výtah' },
  util: { vodovod: 'Vodovod', kanalizace: 'Kanalizace', plyn: 'Plyn', elektro: 'Elektřina' },
  heat: { plyn: 'Plynový kotel', tepelne_cerpadlo: 'Tepelné čerpadlo', tuha_paliva: 'Tuhá paliva', elektrina: 'Elektrické', ustredni_dalkove: 'Ústřední dálkové' },
  voda: { vodovod: 'Vodovod', studna: 'Studna', na_hranici: 'Na hranici pozemku' },
  odpad: { kanalizace: 'Veřejná kanalizace', septik: 'Septik / jímka', cov: 'Domácí ČOV' },
  rooms: { 1: '1+', 2: '2+', 3: '3+', 4: '4+', 5: '5 a více' },
  popB: { a: 'do 1 000', b: '1–5 tis.', c: '5–20 tis.', d: '20–100 tis.', e: 'nad 100 tis.' },
  age: { 0: 'Kdykoliv', 1: 'Dnes', 3: '3 dny', 7: 'Týden', 30: 'Měsíc' },
  src: { sreality: ['Sreality', '#c8102e'], idnes: ['iDNES Reality', '#1f5fae'], bezrealitky: ['Bezrealitky', '#14945a'], ceskereality: ['České reality', '#d76b00'],
    ereality: ['eReality', '#6b46c1'], bazos: ['Bazoš', '#8b5a2b'], realitymix: ['RealityMix', '#0f7c8a'] },
  freq: { daily: 'Denně', weekly: 'Týdně (pondělí)', instant: 'Ihned po nalezení (každé 2 h)' }
};
const CATC = { dum: '--c-dum', pozemek: '--c-pozemek', chata: '--c-chata', byt: '--c-byt' };
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const resolveColor = (() => { const el = document.createElement('i'); el.style.display = 'none'; document.body.appendChild(el); return v => { el.style.color = `var(${v})`; return getComputedStyle(el).color } })();

/* ---------- stav ---------- */
const DEF = () => ({ offer: 'prodej', cats: [], subs: [], pMin: null, pMax: null, aMin: null, aMax: null, lMin: null, lMax: null, m2Max: null,
  rooms: [], cond: [], constr: [], pos: [], place: [], popB: [], feat: [], util: [], energy: [], heat: [], age: 0, src: [], kraj: [],
  townMax: null, qMin: 0, minZ: null, minP: null, minJ: null, minRail: null, minHwy: null, minR1: null, drop: false, multi: false, exact: false, text: '', favOnly: false });
let F = Object.assign(DEF(), store.get('filters', {}));
let polys = store.get('polys', []);           // [[ [lat,lon], ... ], ...]
let favs = new Set(store.get('favs', []));
let hidden = new Set(store.get('hidden', []));
let saved = store.get('saved', []);
let sortBy = store.get('sort', 'new');
let ITEMS = [], RES = [], META = {}, GEO = {}, TOWNS = [], BIG = [];
let HEALTH = null, backend = false, dayShift = 0, page = 1, hlId = null;
const PER = 40, TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);

/* ---------- formátování ---------- */
const CUR = { EUR: '€', USD: '$', GBP: '£', CHF: 'CHF', PLN: 'zł' };
const foreign = it => it.cur && it.cur !== 'CZK' && it.priceOrig;
const fmtP = (it, short) => {
  const p = it.price; if (!p) return 'Cena na dotaz';
  if (foreign(it) && !short) return nf.format(it.priceOrig) + ' ' + (CUR[it.cur] || it.cur) + (it.offer === 'pronajem' ? '/měs.' : '');
  const suf = it.offer === 'pronajem' ? ' Kč/měs.' : ' Kč';
  if (!short) return nf.format(p) + suf;
  if (p >= 1e6) return (p / 1e6).toLocaleString('cs-CZ', { maximumFractionDigits: p >= 1e7 ? 1 : 2 }) + ' mil.';
  if (p >= 1e3) return Math.round(p / 1e3) + ' tis.';
  return nf.format(p);
};
const m2 = v => v ? nf.format(v) + ' m²' : '–';
const daysAgo = it => Math.round((TODAY - new Date(it.added + 'T00:00:00')) / 864e5) - dayShift;
const ageTxt = d => d <= 0 ? 'Dnes' : d === 1 ? 'Včera' : d < 5 ? `Před ${d} dny` : `Před ${d} dny`;
const title = it => {
  if (it.title) return it.title;
  const o = it.offer === 'pronajem' ? 'Pronájem' : 'Prodej';
  if (it.cat === 'byt') return `${o} bytu ${it.rooms || ''} ${it.area ? it.area + ' m²' : ''}`.replace(/\s+/g, ' ');
  if (it.cat === 'pozemek') return `${o} ${T.gen[it.sub] || 'pozemku'} ${nf.format(it.land || 0)} m²`;
  return `${o} ${T.gen[it.sub] || 'domu'} ${it.area || ''} m²${it.land ? ', pozemek ' + nf.format(it.land) + ' m²' : ''}`;
};

/* ---------- výpočty ---------- */
const km = (a, b, c, d) => { const x = (d - b) * Math.cos((a + c) / 2 * Math.PI / 180), y = c - a; return Math.sqrt(x * x + y * y) * 111.2 };
// srážka za rušivé stavby v okolí (km; null = dál než 3 km; undefined = data nejsou) – stejně jako backend/filters.py
const PEN = [['dz', [[.2, 20], [.5, 12], [1, 5]], 'Zemědělský areál'], ['dp', [[.2, 20], [.5, 12], [1, 5]], 'Průmyslový areál'], ['dj', [[.3, 15], [.7, 8]], 'Lom, skládka, ČOV'],
  ['drail', [[.1, 15], [.3, 10], [.6, 4]], 'Železnice'], ['dhwy', [[.3, 20], [.7, 12], [1.5, 5]], 'Dálnice / rychlostní silnice'], ['dr1', [[.1, 10], [.25, 5]], 'Silnice I. třídy']];
function penalties(it) { const out = []; for (const [k, st, n] of PEN) { const d = it[k]; if (d == null) continue; const s = st.find(x => d < x[0]); if (s) out.push([n, s[1], d]) } return out }
function quiet(it) {
  if (it.approx) return null;            // poloha jen podle obce – klid nelze posoudit
  const pen = penalties(it).reduce((a, x) => a + x[1], 0);
  if (it.cat === 'byt') return Math.max(0, Math.round({ samota: 40, okraj: 30, klidna: 26, centrum: 10, rusna: 2 }[it.place] || 15) - pen);
  let s = { samota: 40, okraj: 34, klidna: 28, centrum: 10, rusna: 2 }[it.place] ?? 15;
  s += it.pos ? ({ samostatny: 25, rohovy: 10, radovy: 3, blok: 0 }[it.pos] ?? 10) : 18;
  s += Math.min(20, (it.land || 0) / 150);
  const p = it.pop || 500; s += p < 1000 ? 15 : p < 5000 ? 11 : p < 20000 ? 7 : p < 100000 ? 4 : 1;
  return Math.max(0, Math.min(100, Math.round(s) - pen));
}
const popBand = p => !p || p < 1000 ? 'a' : p < 5000 ? 'b' : p < 20000 ? 'c' : p < 100000 ? 'd' : 'e';
function enrich(it) {
  it.ppm = it.price && (it.area || it.land) ? Math.round(it.price / (it.cat === 'pozemek' ? it.land : it.area)) : null;
  it.q = quiet(it);
  let best = null, bd = 1e9;
  for (const t of BIG) { const d = km(it.lat, it.lon, t[1], t[2]); if (d < bd) { bd = d; best = t } }
  it.near = best ? { n: best[0], d: bd < 1.5 && best[0] === it.town ? 0 : Math.round(bd) } : null;
  const h = it.priceHist || [];
  it.drop = h.length > 1 && h[0][1] > it.price ? Math.round((1 - it.price / h[0][1]) * 100) : 0;
  it.srcN = (it.sources || []).length;
  it._t = norm([title(it), it.town, it.okres, it.desc].join(' '));
  return it;
}

/* ---------- filtrování ---------- */
const DIST = [['minZ', 'Zemědělský areál (JZD, farma)', [.3, .5, 1]], ['minP', 'Průmyslový areál', [.3, .5, 1]], ['minJ', 'Lom, skládka, ČOV', [.5, 1]],
  ['minRail', 'Železnice', [.2, .5, 1]], ['minHwy', 'Dálnice / rychlostní silnice', [.5, 1, 2]], ['minR1', 'Silnice I. třídy', [.1, .25, .5]]];
const inRange = (v, a, b) => (a == null || (v != null && v >= a)) && (b == null || (v != null && v <= b));
function pip(lat, lon, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i], [yj, xj] = poly[j];
    if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function match(it, f = F, pl = polys, opt = {}) {
  if (it.offer !== f.offer) return false;
  if (f.cats.length && !f.cats.includes(it.cat)) return false;
  if (f.subs.length) { const rel = f.subs.filter(s => Object.entries(T.subOf).some(([c, a]) => a.includes(s) && c === it.cat)); if (rel.length && !rel.includes(it.sub)) return false }
  if (!inRange(it.price, f.pMin, f.pMax)) return false;
  if ((f.aMin != null || f.aMax != null) && it.cat !== 'pozemek' && !inRange(it.area, f.aMin, f.aMax)) return false;
  if ((f.lMin != null || f.lMax != null) && it.cat !== 'byt' && !inRange(it.land, f.lMin, f.lMax)) return false;
  if (f.m2Max != null && (!it.ppm || it.ppm > f.m2Max)) return false;
  if (f.rooms.length && it.rooms && !f.rooms.includes(String(Math.min(5, parseInt(it.rooms))))) return false;
  if (f.cond.length && it.cond && !f.cond.includes(it.cond)) return false;
  if (f.constr.length && it.constr && !f.constr.includes(it.constr)) return false;
  if (f.pos.length && it.pos && !f.pos.includes(it.pos)) return false;
  if (f.place.length && !f.place.includes(it.place)) return false;
  if (f.popB.length && !f.popB.includes(popBand(it.pop))) return false;
  if (f.feat.length && !f.feat.every(x => (it.feat || []).includes(x))) return false;
  if (f.util.length) { const u = it.util || {}; for (const x of f.util) { if (x === 'vodovod' && u.voda !== 'vodovod') return false; if (x === 'kanalizace' && u.odpad !== 'kanalizace') return false; if (x === 'plyn' && !u.plyn) return false; if (x === 'elektro' && !u.elektro) return false } }
  if (f.energy.length && it.energy && !f.energy.includes(it.energy)) return false;
  if (f.heat.length && it.heating && !f.heat.includes(it.heating)) return false;
  if (f.age && daysAgo(it) > f.age) return false;
  if (f.src.length && !(it.sources || []).some(s => f.src.includes(s.s))) return false;
  if (f.kraj.length && !f.kraj.includes(it.kraj)) return false;
  if (f.townMax != null && it.near && it.near.d > f.townMax) return false;
  if (f.exact && it.approx) return false;
  if (f.qMin && (it.q == null || it.q < f.qMin)) return false;
  for (const [fk, ik] of [['minZ', 'dz'], ['minP', 'dp'], ['minJ', 'dj'], ['minRail', 'drail'], ['minHwy', 'dhwy'], ['minR1', 'dr1']]) if (f[fk] != null && (it.approx || (it[ik] != null && it[ik] < f[fk]))) return false;
  if (f.drop && !it.drop) return false;
  if (f.multi && it.srcN < 2) return false;
  if (f.text) { const w = norm(f.text).split(/\s+/).filter(Boolean); if (!w.every(x => it._t.includes(x))) return false }
  if (f.favOnly && !favs.has(it.id)) return false;
  if (!opt.ignoreHidden && hidden.has(it.id) && !f.favOnly) return false;
  if (pl.length && !pl.some(p => pip(it.lat, it.lon, p))) return false;
  if (opt.bounds && !opt.bounds.contains([it.lat, it.lon])) return false;
  return true;
}
const SORTS = {
  new: (a, b) => b.added.localeCompare(a.added) || (b.q ?? -1) - (a.q ?? -1),
  cheap: (a, b) => (a.price || 9e12) - (b.price || 9e12),
  exp: (a, b) => (b.price || 0) - (a.price || 0),
  m2: (a, b) => (a.ppm || 9e12) - (b.ppm || 9e12),
  land: (a, b) => (b.land || 0) - (a.land || 0),
  quiet: (a, b) => (b.q ?? -1) - (a.q ?? -1) || (a.price || 9e12) - (b.price || 9e12)
};
const isProfile = () => F.cats.length === 1 && F.cats[0] === 'dum' && F.pos.join() === 'samostatny' && ['okraj', 'klidna', 'samota'].every(x => F.place.includes(x)) && F.place.length === 3;

/* ---------- ilustrace ---------- */
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296 }
function art(it, v = 0) {
  const r = rng((it.seed || 7) * 31 + v * 977), pick = a => a[Math.floor(r() * a.length)];
  const skies = [['#bfe0f2', '#f4f8f6'], ['#cfe4ee', '#fbf6ee'], ['#f6d7c3', '#fbefe2'], ['#d9e7f1', '#eef5f3']];
  const [s1, s2] = pick(skies), uid = 'g' + it.id.replace(/\W/g, '') + v;
  const hill1 = pick(['#a9c9a0', '#b5cf9f', '#9fc2a3']), hill2 = pick(['#8db584', '#86ad7d', '#7fa889']), grass = pick(['#9ccb7e', '#a6cf85', '#93c27a']);
  let g = `<defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/></linearGradient></defs>
  <rect width="400" height="300" fill="url(#${uid})"/>
  <circle cx="${300 + r() * 60}" cy="${50 + r() * 20}" r="${16 + r() * 8}" fill="#fff6d8" opacity=".9"/>
  <path d="M0 175 C 80 ${130 + r() * 20} 160 ${150 + r() * 20} 240 ${140 + r() * 15} S 360 ${135 + r() * 20} 400 150 V300 H0Z" fill="${hill1}"/>
  <path d="M0 200 C 90 ${175 + r() * 15} 200 ${190 + r() * 10} 280 ${180 + r() * 10} S 380 185 400 190 V300 H0Z" fill="${hill2}"/>
  <rect y="215" width="400" height="85" fill="${grass}"/>`;
  const tree = (x, y, s, kind) => kind ? `<path d="M${x} ${y - 46 * s} L${x - 15 * s} ${y - 8 * s} H${x + 15 * s}Z" fill="#3f7a52"/><path d="M${x} ${y - 60 * s} L${x - 11 * s} ${y - 28 * s} H${x + 11 * s}Z" fill="#4a8a5d"/><rect x="${x - 2 * s}" y="${y - 9 * s}" width="${4 * s}" height="${9 * s}" fill="#6b4a32"/>`
    : `<rect x="${x - 2.5 * s}" y="${y - 18 * s}" width="${5 * s}" height="${18 * s}" fill="#6b4a32"/><circle cx="${x}" cy="${y - 30 * s}" r="${16 * s}" fill="#5d9a5e"/><circle cx="${x - 8 * s}" cy="${y - 24 * s}" r="${10 * s}" fill="#4f8a52"/><circle cx="${x + 9 * s}" cy="${y - 36 * s}" r="${8 * s}" fill="#78b06e"/>`;
  const cat = it.cat;
  if (cat === 'pozemek') {
    const many = it.sub === 'les';
    g += `<path d="M60 262 L120 205 L330 205 L370 262Z" fill="${it.sub === 'pole' ? '#d9c27a' : '#b9da8f'}" stroke="#e0532b" stroke-width="2.5" stroke-dasharray="7 6"/>`;
    if (it.sub === 'pole') for (let i = 0; i < 7; i++) g += `<path d="M${125 + i * 32} 207 L${70 + i * 46} 260" stroke="#c4a95c" stroke-width="2"/>`;
    for (const [x, y] of [[60, 262], [120, 205], [330, 205], [370, 262]]) g += `<rect x="${x - 2}" y="${y - 16}" width="4" height="16" fill="#e0532b"/>`;
    const n = many ? 14 : 4 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) g += tree(many ? 110 + r() * 220 : (r() < .5 ? 10 + r() * 60 : 340 + r() * 50), many ? 215 + r() * 40 : 214 + r() * 6, .6 + r() * .5, many || r() < .4);
    if (it.sub === 'stavebni') g += `<rect x="205" y="196" width="3" height="40" fill="#555"/><rect x="180" y="176" width="54" height="24" rx="2" fill="#fff" stroke="#14201b" stroke-width="1.5"/><path d="M188 186h38M188 192h24" stroke="#e0532b" stroke-width="2.5"/>`;
  } else if (cat === 'byt') {
    const col = pick(['#f1ede4', '#e8e2d6', '#dfe5e2', '#efe6da']), fl = 4 + Math.floor(r() * 5), bw = 170, x0 = 115, fh = 18;
    const top = 222 - fl * fh;
    for (let i = 0; i < 3; i++) g += tree(30 + i * 30 + r() * 10, 222, .8, false);
    g += `<rect x="${x0 - 60}" y="${top + 30}" width="60" height="${222 - top - 30}" fill="#d6d1c6"/>`;
    g += `<rect x="${x0}" y="${top}" width="${bw}" height="${222 - top}" fill="${col}"/><rect x="${x0 - 4}" y="${top - 6}" width="${bw + 8}" height="7" fill="#6b6f72"/>`;
    for (let f = 0; f < fl; f++) for (let c = 0; c < 6; c++) g += `<rect x="${x0 + 10 + c * 27}" y="${top + 6 + f * fh}" width="15" height="10" fill="${r() < .2 ? '#ffe6a8' : '#8fb3c9'}"/>${c % 2 && r() < .6 ? `<rect x="${x0 + 6 + c * 27}" y="${top + 15 + f * fh}" width="23" height="3" fill="#7d8285"/>` : ''}`;
    g += `<rect x="${x0 + bw / 2 - 10}" y="206" width="20" height="16" fill="#5b4636"/>`;
    g += tree(330, 224, 1.1, false) + tree(370, 226, .8, true);
  } else {
    const chata = cat === 'chata', vila = it.sub === 'vila', usedl = it.sub === 'usedlost';
    for (let i = 0; i < 3 + Math.floor(r() * 3); i++) g += tree(r() < .5 ? 15 + r() * 70 : 320 + r() * 70, 214 + r() * 6, .7 + r() * .6, chata || r() < .35);
    const wall = chata ? pick(['#8a5a3b', '#9b6a45', '#7d5236']) : pick(['#f4f0e6', '#efe5d0', '#e6e3dc', '#f2dfc4', '#ead7cf', '#dfe6df']);
    const roof = pick(['#a2412b', '#8c3b2a', '#3f4448', '#5a3a2c', '#b24f32']);
    const x = 125, w = vila ? 170 : usedl ? 190 : chata ? 120 : 150, base = 232, h = vila ? 70 : chata ? 46 : 58;
    if (vila) {
      g += `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${wall}"/><rect x="${x + 70}" y="${base - h - 34}" width="${w - 70}" height="36" fill="${wall}"/><rect x="${x - 4}" y="${base - h - 4}" width="${w + 8}" height="6" fill="#3f4448"/><rect x="${x + 66}" y="${base - h - 38}" width="${w - 62}" height="6" fill="#3f4448"/>
      <rect x="${x + 12}" y="${base - h + 14}" width="50" height="40" fill="#8fb3c9"/><rect x="${x + 84}" y="${base - h - 26}" width="60" height="22" fill="#8fb3c9"/><rect x="${x + 80}" y="${base - h + 14}" width="70" height="${h - 14}" fill="#7aa2bb"/><path d="M${x + 115} ${base - h + 14}v${h - 14}" stroke="#e7ecef" stroke-width="2"/>`;
    } else {
      const rh = chata ? 52 : 44;
      g += `<rect x="${x}" y="${base - h}" width="${w}" height="${h}" fill="${wall}"/>`;
      if (chata) for (let i = 1; i < 6; i++) g += `<path d="M${x} ${base - h + i * 8}h${w}" stroke="#6b4429" stroke-width="1.2"/>`;
      g += `<path d="M${x - 10} ${base - h + 2} L${x + w / 2} ${base - h - rh} L${x + w + 10} ${base - h + 2}Z" fill="${roof}"/>`;
      if (!chata && r() < .8) g += `<rect x="${x + w * .7}" y="${base - h - rh + 12}" width="10" height="22" fill="#6b4a3a"/>`;
      g += `<rect x="${x + w / 2 - 9}" y="${base - h - rh * .55}" width="18" height="14" fill="#8fb3c9" stroke="#fff" stroke-width="2"/>`;
      const nw = Math.floor((w - 30) / 34);
      for (let i = 0; i < nw; i++) { const wx = x + 14 + i * 34; if (Math.abs(wx + 9 - (x + w / 2)) < 16) continue; g += `<rect x="${wx}" y="${base - h + 14}" width="20" height="20" fill="${r() < .2 ? '#ffe6a8' : '#8fb3c9'}" stroke="#fff" stroke-width="2.5"/>` }
      g += `<rect x="${x + w / 2 - 10}" y="${base - 30}" width="20" height="30" fill="#5b4636"/>`;
      if (usedl) g += `<rect x="${x + w + 8}" y="${base - 44}" width="70" height="44" fill="#c9b79c"/><path d="M${x + w + 2} ${base - 42} L${x + w + 43} ${base - 74} L${x + w + 84} ${base - 42}Z" fill="#8c3b2a"/><rect x="${x + w + 28}" y="${base - 30}" width="30" height="30" fill="#7a5a40"/>`;
      if ((it.feat || []).includes('garaz') && !usedl) g += `<rect x="${x + w}" y="${base - 34}" width="44" height="34" fill="${wall}"/><rect x="${x + w - 2}" y="${base - 38}" width="48" height="5" fill="${roof}"/><rect x="${x + w + 6}" y="${base - 26}" width="32" height="26" fill="#c9cdd0"/>`;
    }
    if (it.pos === 'radovy' || it.pos === 'blok') g += `<rect x="${x - 70}" y="${base - h}" width="66" height="${h}" fill="#e2ddd2"/><path d="M${x - 78} ${base - h + 2} L${x - 37} ${base - h - 40} L${x - 4} ${base - h + 2}Z" fill="#8c3b2a"/><rect x="${x - 56}" y="${base - h + 14}" width="18" height="18" fill="#8fb3c9"/>`;
    g += `<path d="M0 ${base + 4}h400" stroke="#86b46b" stroke-width="3"/>`;
    if (!chata && it.land > 300) for (let i = 0; i < 26; i++) g += `<rect x="${i * 16}" y="${base + 6}" width="3" height="16" fill="#fff" opacity=".85"/>`;
    if (!chata && it.land > 300) g += `<path d="M0 ${base + 10}h400M0 ${base + 17}h400" stroke="#fff" stroke-width="2" opacity=".85"/>`;
    if ((it.feat || []).includes('bazen')) g += `<ellipse cx="320" cy="270" rx="44" ry="11" fill="#7cc8e8" stroke="#fff" stroke-width="3"/>`;
  }
  return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${g}</svg>`;
}

const pic = it => art(it) + (/^https?:\/\//.test(it.img || '') ? `<img src="${esc(it.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" onerror="this.remove()">` : '');

/* ---------- načtení dat ---------- */
async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json() }
async function load() {
  try { const h = await fetch('api/health'); HEALTH = h.ok ? await h.json() : null; backend = HEALTH?.ok === true } catch (e) { backend = false }
  $('#bSet').style.display = backend ? '' : 'none';
  const [cr, kraje, okresy, obce] = await Promise.all(['cr', 'kraje', 'okresy', 'obce'].map(n => getJSON('data/' + n + '.json')));
  GEO = { cr, kraje, okresy };
  TOWNS = obce.obce.map(t => [t[0], t[1], t[2], t[3], obce.okresy[t[4]], obce.kraje[t[5]], norm(t[0])]);
  BIG = TOWNS.filter(t => t[3] >= 5000);
  initMap(); buildDrawer(); syncUI();
  await loadListings();
}
async function loadListings() {
  $('#rCount').firstChild.nodeValue = 'Načítám inzeráty…';
  try {
    const d = backend ? await getJSON('api/listings?offer=' + F.offer) : await getJSON('data/listings.json');
    META = d;
    if (d.demo && d.generated) dayShift = Math.round((TODAY - new Date(d.generated + 'T00:00:00')) / 864e5);
    ITEMS = d.items.map(enrich);
    addTransportDist();
  } catch (e) { ITEMS = []; META = { error: String(e) } }
  apply();
}

/* ---------- vykreslení seznamu ---------- */
function apply(keepPage) {
  store.set('filters', F); store.set('polys', polys); store.set('sort', sortBy);
  const bounds = $('#vpOnly').checked && map ? map.getBounds() : null;
  RES = ITEMS.filter(it => match(it, F, polys, { bounds })).sort(SORTS[sortBy]);
  if (!keepPage) page = 1;
  renderList(); renderChips(); syncUI(); drawListings();
}
function card(it) {
  const d = daysAgo(it), c = `var(${CATC[it.cat]})`;
  const srcs = it.sources || [], s0 = T.src[srcs[0]?.s] || ['?', '#777'];
  const tags = [];
  if (it.rooms && it.cat !== 'pozemek') tags.push(esc(it.rooms));
  if (it.pos && it.cat !== 'byt') tags.push(`<span class="tag ${it.pos === 'samostatny' ? 'g' : ''}">${T.pos[it.pos]}</span>`);
  if (it.place) tags.push(`<span class="tag ${['okraj', 'samota', 'klidna'].includes(it.place) ? 'g' : ''}">${T.place[it.place]}</span>`);
  if (it.cond) tags.push(T.cond[it.cond]);
  if (it.near && it.cat !== 'byt') tags.push(it.near.d ? `${esc(it.near.n)} ${it.near.d} km` : 'Ve městě');
  return `<article class="card${hlId === it.id ? ' hl' : ''}" data-id="${esc(it.id)}" tabindex="0">
  <div class="pic">${pic(it)}<div class="badges">${d <= 1 ? '<span class="bdg new">Nové</span>' : ''}${it.drop ? `<span class="bdg drop">−${it.drop} %</span>` : ''}<span class="bdg">${esc(ageTxt(d))}</span></div></div>
  <div class="bd">
    <div class="ttl">${esc(title(it))}</div>
    <div class="loc">${esc(it.town)}, okres ${esc(it.okres)}</div>
    <div class="pr"><b>${esc(fmtP(it))}</b>${foreign(it) ? `<span>≈ ${esc(fmtP(it, true))} Kč</span>` : ''}${it.ppm && it.offer === 'prodej' ? `<span>${nf.format(it.ppm)} Kč/m²</span>` : ''}</div>
    <div class="tags">${tags.map(t => t.startsWith('<') ? t : `<span class="tag">${t}</span>`).join('')}</div>
    <div class="src"><span class="sdot" style="background:${s0[1]}">${esc(s0[0])}</span>${srcs.length > 1 ? `<span>+ ${srcs.length - 1} ${srcs.length - 1 === 1 ? 'další server' : 'další servery'}</span>` : ''}</div>
  </div>
  <button class="heart${favs.has(it.id) ? ' on' : ''}" data-fav="${esc(it.id)}" aria-label="Oblíbené"><svg class="ico" viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg></button>
  ${it.cat !== 'byt' ? (it.q == null ? `<div class="qs apx" title="Inzerát uvádí jen obec – klid a okolí nelze posoudit">Poloha jen obec</div>` : `<div class="qs" title="Skóre klidného bydlení">Klid ${it.q}<i><u style="width:${it.q}%"></u></i></div>`) : ''}
  </article>`;
}
function renderList() {
  const n = RES.length, total = ITEMS.filter(i => i.offer === F.offer).length;
  const word = n === 1 ? 'inzerát' : n > 1 && n < 5 ? 'inzeráty' : 'inzerátů';
  $('#rCount').firstChild.nodeValue = `${nf.format(n)} ${word}`;
  const parts = [];
  if (polys.length) parts.push(polys.length === 1 ? 'v zakreslené oblasti' : `v ${polys.length} zakreslených oblastech`);
  if ($('#vpOnly').checked) parts.push('ve výřezu mapy');
  parts.push(`z ${nf.format(total)} k ${F.offer === 'prodej' ? 'prodeji' : 'pronájmu'}`);
  if (F.favOnly) parts.unshift('jen oblíbené');
  $('#rSub').textContent = parts.join(' · ');
  let h = '';
  if (backend && HEALTH && (HEALTH.status?.running || !ITEMS.length)) h += `<div class="demo" style="border-color:var(--pine)"><b>${HEALTH.status?.running ? 'Probíhá stahování inzerátů' : 'Zatím žádné inzeráty'}</b> – ${HEALTH.status?.running ? `servery se stahují souběžně (${esc(actTxt(HEALTH.status))} prošlých inzerátů). Stahují se jen inzeráty z posledního měsíce, nové přibývají průběžně.` : 'spusťte stahování v Nastavení.'} <button class="btn" id="bReload" style="height:32px;margin-left:6px">Obnovit</button></div>`;
  if (META.demo) h += `<div class="demo">Ukázková data – ${nf.format(ITEMS.length)} vymyšlených inzerátů na skutečných místech. Skutečné nabídky ze serverů dodá backend Hnízda.</div>`;
  if (META.error) h += `<div class="empty"><b>Data se nepodařilo načíst</b>${esc(META.error)}</div>`;
  else if (!n) h += `<div class="empty"><b>Nic nevyhovuje</b>Zkuste zmírnit filtry nebo zakreslit větší oblast.<br><br><button class="btn" id="eReset">Zrušit filtry</button></div>`;
  h += RES.slice(0, page * PER).map(card).join('');
  if (n > page * PER) h += `<button class="btn more" id="bMore">Načíst dalších ${Math.min(PER, n - page * PER)}</button>`;
  const c = $('#cards'), st = page > 1 ? c.scrollTop : 0;
  c.innerHTML = h; c.scrollTop = st;
}
function renderChips() {
  const ch = [];
  const add = (label, fn) => ch.push([label, fn]);
  const rng = (a, b, u) => a != null && b != null ? `${nf.format(a)}–${nf.format(b)} ${u}` : a != null ? `od ${nf.format(a)} ${u}` : `do ${nf.format(b)} ${u}`;
  if (F.pMin != null || F.pMax != null) add('Cena ' + rng(F.pMin, F.pMax, 'Kč'), () => { F.pMin = F.pMax = null });
  if (F.aMin != null || F.aMax != null) add('Plocha ' + rng(F.aMin, F.aMax, 'm²'), () => { F.aMin = F.aMax = null });
  if (F.lMin != null || F.lMax != null) add('Pozemek ' + rng(F.lMin, F.lMax, 'm²'), () => { F.lMin = F.lMax = null });
  if (F.m2Max != null) add(`Do ${nf.format(F.m2Max)} Kč/m²`, () => { F.m2Max = null });
  const multi = [['subs', T.sub], ['rooms', T.rooms], ['cond', T.cond], ['constr', T.constr], ['pos', T.pos], ['place', T.place], ['popB', T.popB], ['feat', T.feat], ['util', T.util], ['heat', T.heat]];
  for (const [k, dict] of multi) for (const v of F[k]) add((k === 'popB' ? 'Obec ' : k === 'rooms' ? 'Pokoje ' : '') + dict[v], () => { F[k] = F[k].filter(x => x !== v) });
  for (const v of F.energy) add('Energie ' + v, () => { F.energy = F.energy.filter(x => x !== v) });
  for (const v of F.src) add(T.src[v][0], () => { F.src = F.src.filter(x => x !== v) });
  for (const v of F.kraj) add(v, () => { F.kraj = F.kraj.filter(x => x !== v) });
  if (F.age) add('Stáří: ' + T.age[F.age], () => { F.age = 0 });
  if (F.townMax != null) add(`Město do ${F.townMax} km`, () => { F.townMax = null });
  if (F.qMin) add(`Klid min. ${F.qMin}`, () => { F.qMin = 0 });
  for (const [k, n] of DIST) if (F[k] != null) add(`${n} dál než ${fmtKm(F[k])}`, () => { F[k] = null });
  if (F.drop) add('Se slevou', () => { F.drop = false });
  if (F.multi) add('Na více serverech', () => { F.multi = false });
  if (F.exact) add('Jen přesná poloha', () => { F.exact = false });
  if (F.text) add(`„${F.text}“`, () => { F.text = '' });
  if (F.favOnly) add('Jen oblíbené', () => { F.favOnly = false });
  if (polys.length) add(polys.length === 1 ? 'Zakreslená oblast' : `Oblasti: ${polys.length}`, () => { clearPolys() });
  renderChips.fns = ch.map(c => c[1]);
  $('#achips').innerHTML = ch.map((c, i) => `<button class="achip" data-chip="${i}">${esc(c[0])}<b aria-label="Odebrat">×</b></button>`).join('');
  const nAdv = ch.length;
  $('#nF').textContent = nAdv; $('#nF').style.display = nAdv ? '' : 'none'; $('#nF').className = 'n';
}
function syncUI() {
  $$('#offerSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === F.offer));
  $$('.fbar [data-cat]').forEach(b => b.classList.toggle('on', F.cats.includes(b.dataset.cat)));
  const lab = (el, base, a, b, u, short) => { const on = a != null || b != null; el.classList.toggle('on', on); el.textContent = !on ? base : a != null && b != null ? `${short(a)}–${short(b)}${u}` : a != null ? `od ${short(a)}${u}` : `do ${short(b)}${u}` };
  const sp = v => v >= 1e6 ? (v / 1e6).toLocaleString('cs-CZ') + ' mil.' : v >= 1000 ? Math.round(v / 1000) + ' tis.' : String(v);
  lab($('#cPrice'), 'Cena', F.pMin, F.pMax, '', sp);
  lab($('#cArea'), 'Užitná plocha', F.aMin, F.aMax, ' m²', nf.format);
  lab($('#cLand'), 'Pozemek', F.lMin, F.lMax, ' m²', nf.format);
  $('#cProfile').classList.toggle('on', isProfile());
  $('#sort').value = sortBy;
  $('#nFav').textContent = favs.size; $('#nSaved').textContent = saved.length;
  $('#bFav').classList.toggle('on', F.favOnly);
  for (const [k, a, b] of [['price', 'pMin', 'pMax'], ['area', 'aMin', 'aMax'], ['land', 'lMin', 'lMax']]) {
    const A = $('#dd-' + k + ' input:nth-of-type(1)'), ins = $$('#dd-' + k + ' input');
    if (document.activeElement !== ins[0]) ins[0].value = F[a] != null ? nf.format(F[a]) : '';
    if (document.activeElement !== ins[1]) ins[1].value = F[b] != null ? nf.format(F[b]) : '';
  }
  $$('#fBody [data-k]').forEach(b => { const k = b.dataset.k, v = b.dataset.v; const cur = F[k]; b.classList.toggle('on', Array.isArray(cur) ? cur.includes(v) : String(cur) === v || (cur === true && v === 'true')) });
  $$('#fBody input[data-num]').forEach(i => { if (document.activeElement !== i) i.value = F[i.dataset.num] != null ? nf.format(F[i.dataset.num]) : '' });
  const ft = $('#fText'); if (ft && document.activeElement !== ft) ft.value = F.text;
}

/* ---------- mapa ---------- */
let map, lyr = {}, drawing = false;
const CZB = [[48.52, 12.05], [51.08, 18.9]];
function baseLayers(m, mini) {
  const st = () => ({ land: resolveColor('--map-land'), line: resolveColor('--line'), muted: resolveColor('--muted'), ink: resolveColor('--ink') });
  const s = st();
  const g = {};
  g.cr = L.geoJSON(GEO.cr, { interactive: false, style: { color: s.ink, weight: 1.6, opacity: .55, fillColor: s.land, fillOpacity: 1 } }).addTo(m);
  g.okresy = L.geoJSON(GEO.okresy, { interactive: false, style: { color: s.muted, weight: .7, opacity: .35, fill: false, dashArray: '3 4' } });
  g.kraje = L.geoJSON(GEO.kraje, { interactive: false, style: { color: s.muted, weight: 1.3, opacity: .6, fill: false } }).addTo(m);
  g.restyle = () => { const s = st(); g.cr.setStyle({ color: s.ink, fillColor: s.land }); g.okresy.setStyle({ color: s.muted }); g.kraje.setStyle({ color: s.muted }) };
  g.towns = L.layerGroup().addTo(m);
  const upd = () => {
    const z = m.getZoom(), b = m.getBounds().pad(.1);
    if (z >= 9) g.okresy.addTo(m); else g.okresy.remove();
    const thr = mini ? 0 : z < 7.75 ? 38000 : z < 8.5 ? 15000 : z < 9.25 ? 5000 : z < 10 ? 2000 : z < 10.75 ? 800 : z < 11.5 ? 300 : 0;
    g.towns.clearLayers();
    const occ = [], out = [];
    for (const t of TOWNS) {
      const p = t[3] || 300; if (p < thr) break;
      if (!b.contains([t[1], t[2]])) continue;
      const pt = m.latLngToContainerPoint([t[1], t[2]]);
      const cls = p >= 90000 ? 't1' : p >= 15000 ? 't2' : p >= 2000 ? 't3' : 't4';
      const fs = { t1: 15, t2: 13, t3: 12, t4: 11 }[cls], w = t[0].length * fs * .56 + 6, h = fs + 4;
      const box = [pt.x - w / 2, pt.y - h / 2 - 9, pt.x + w / 2, pt.y + h / 2 - 9];
      if (occ.some(o => !(box[2] < o[0] || box[0] > o[2] || box[3] < o[1] || box[1] > o[3]))) continue;
      occ.push(box); out.push([t, cls]);
      if (out.length > 260) break;
    }
    for (const [t, cls] of out) {
      L.marker([t[1], t[2]], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="tdot" style="transform:translate(-50%,-50%)"></span><span class="tl ${cls}" style="margin-top:-${cls === 't1' ? 12 : 10}px;position:absolute;left:0;top:0;transform:translate(-50%,-100%)">${esc(t[0])}</span>` }) }).addTo(g.towns);
    }
  };
  m.on('zoomend moveend', upd); upd();
  return g;
}
function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: false, minZoom: innerWidth < 700 ? 5.75 : 6.5, maxZoom: 19, zoomSnap: .25, maxBounds: [[47.6, 10.8], [52, 20.2]], maxBoundsViscosity: .8, preferCanvas: true });
  map.fitBounds(CZB, { padding: [10, 10] });
  lyr.base = baseLayers(map);
  lyr.polys = L.layerGroup().addTo(map);
  lyr.items = L.layerGroup().addTo(map);
  lyr.hl = L.layerGroup().addTo(map);
  map.createPane('top').style.zIndex = 450;
  lyr.canvas = L.canvas({ padding: .3, pane: 'top' });
  map.on('zoomend moveend', () => { drawListings(); if ($('#vpOnly').checked) apply() });
  $('#zIn').onclick = () => map.zoomIn(); $('#zOut').onclick = () => map.zoomOut(); $('#zCz').onclick = () => map.fitBounds(CZB);
  renderLegend();
  setupDraw(); renderPolys(); loadDoprava().then(loadSilnice).then(loadVoda).then(loadArealy).then(() => { setBase(baseMode, true); pollData() });
  $('#layers').addEventListener('click', e => { const b = e.target.closest('[data-base]'); if (b) setBase(b.dataset.base); if (e.target.closest('[data-lmin]')) { store.set('layersMin', !store.get('layersMin', innerWidth < 700)); renderLayerCtl() } });
  $('#layers').addEventListener('change', e => { const k = e.target.dataset.dop; if (!k) return; dopOn[k] = e.target.checked; store.set('dop', dopOn); lyr.dop && lyr.dop.restyle(); lyr.wat && lyr.wat.restyle(); lyr.are && lyr.are.restyle(); lyr.roa && lyr.roa.restyle() });
  new ResizeObserver(() => map.invalidateSize()).observe($('#map'));
}
function renderLegend() {
  $('#legend').innerHTML = Object.entries(T.cat).map(([k, v]) => `<span><i style="background:var(${CATC[k]})"></i>${v}</span>`).join('') + `<span><i style="background:var(--pine);width:16px;height:16px;border:3px solid var(--pine-2)"></i>Skupina</span><span style="color:var(--muted);font-weight:500;font-size:11.5px">Hranice © ČÚZK, obce © GeoNames${DOP ? DOP.src === 'ne' ? ', doprava: Natural Earth (přibližně)' : ', doprava ' + esc(DOP.note || '© OpenStreetMap') : ''}${WAT ? ', vodstvo ' + esc(WAT.note || '') : ''}${ARE && ARE.src !== 'none' ? ', areály ' + esc(ARE.note || '') : ''}${ROA && ROA.src !== 'none' ? ', silnice I.–III. tř. ' + esc(ROA.note || '') : ''}${baseMode === 'sat' ? ', letecké snímky © ČÚZK' : ''}</span>`;
}
function drawListings() {
  if (!map) return;
  lyr.items.clearLayers();
  const z = map.getZoom(), b = map.getBounds().pad(.15);
  const vis = RES.filter(it => b.contains([it.lat, it.lon]));
  if (z >= 12 && vis.length <= 350) {
    for (const it of vis) {
      const m = L.marker([it.lat, it.lon], { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="pin${hlId === it.id ? ' hl' : ''}${it.approx ? ' apx' : ''}" title="${it.approx ? 'Přibližně – inzerát uvádí jen obec' : ''}" style="--c:var(${CATC[it.cat]})">${esc(it.price ? fmtP(it, true) : '?')}</span>` }), riseOnHover: true, zIndexOffset: hlId === it.id ? 1000 : 0 });
      m.on('click', () => openDetail(it.id)); m.on('mouseover', () => hlCard(it.id)); m.addTo(lyr.items);
    }
    return;
  }
  const cell = z >= 10 ? 38 : z >= 8.5 ? 52 : 70, grid = new Map();
  for (const it of vis) {
    const p = map.latLngToLayerPoint([it.lat, it.lon]), k = Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell);
    const g = grid.get(k); if (g) { g.push(it) } else grid.set(k, [it]);
  }
  for (const g of grid.values()) {
    if (g.length === 1 || z >= 13) {
      for (const it of g) {
        const m = L.circleMarker([it.lat, it.lon], it.approx ? { renderer: lyr.canvas, pane: 'top', radius: 6.5, color: resolveColor(CATC[it.cat]), weight: 2, dashArray: '3 3', fillColor: '#fff', fillOpacity: .85 } : { renderer: lyr.canvas, pane: 'top', radius: 6.5, color: '#fff', weight: 2, fillColor: resolveColor(CATC[it.cat]), fillOpacity: 1 });
        m.bindTooltip(`${esc(fmtP(it, true))} · ${esc(it.town)}`, { className: 'tt', direction: 'top', offset: [0, -6] });
        m.on('click', () => openDetail(it.id)); m.on('mouseover', () => hlCard(it.id)); m.addTo(lyr.items);
      }
      continue;
    }
    let la = 0, lo = 0; for (const it of g) { la += it.lat; lo += it.lon } la /= g.length; lo /= g.length;
    const s = g.length < 10 ? 32 : g.length < 50 ? 38 : g.length < 200 ? 46 : 54;
    const m = L.marker([la, lo], { icon: L.divIcon({ className: '', iconSize: [s, s], iconAnchor: [s / 2, s / 2], html: `<div class="clu" style="width:${s}px;height:${s}px">${g.length}</div>` }) });
    m.on('click', () => { const bb = L.latLngBounds(g.map(i => [i.lat, i.lon])); bb.isValid() && bb.getNorthEast().equals(bb.getSouthWest()) ? map.setView(bb.getCenter(), z + 2) : map.fitBounds(bb.pad(.25), { maxZoom: Math.max(z + 1.5, 12) }) });
    m.addTo(lyr.items);
  }
}
function hlMarker(it) {
  lyr.hl.clearLayers(); if (!it) return;
  L.circleMarker([it.lat, it.lon], { radius: 13, color: resolveColor('--coral'), weight: 3, fill: false, interactive: false, pane: 'top', renderer: lyr.canvas }).addTo(lyr.hl);
}
function hlCard(id) {
  $$('.card.hl').forEach(c => c.classList.remove('hl'));
  const c = $(`.card[data-id="${CSS.escape(id)}"]`); if (c) { c.classList.add('hl'); c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
}

/* ---------- doprava: dálnice, rychlostní silnice, železnice ---------- */
let DOP = null;
const DOPS = { motorway: { n: 'Dálnice', c: '#f08c00', k: '#8a4b00', w: [2.2, 3.6, 5.5] }, trunk: { n: 'Rychlostní silnice', c: '#ffd43b', k: '#a07800', w: [1.6, 2.8, 4.2] }, rail: { n: 'Železnice', c: '#3b4248', k: null, w: [1.1, 1.8, 2.6] } };
let dopOn = Object.assign({ motorway: true, trunk: true, rail: true }, store.get('dop', {}));
async function loadDoprava() {
  try {
    const d = await getJSON('data/doprava.json');
    DOP = { src: d.src, railSrc: d.railSrc || d.src, note: d.note, date: d.date, mRef: d.motorwayRef || [], tRef: d.trunkRef || [] };
    for (const k in DOPS) DOP[k] = (d[k] || []).map(f => { const ll = []; let a = 90, b = 180, c = -90, e = -180; for (let i = 0; i < f.length; i += 2) { ll.push([f[i], f[i + 1]]); a = Math.min(a, f[i]); c = Math.max(c, f[i]); b = Math.min(b, f[i + 1]); e = Math.max(e, f[i + 1]) } return { ll, bb: [a, b, c, e] } });
  } catch (e) { DOP = null; return }
  lyr.dop = dopLayers(map); renderLegend(); renderLayerCtl();
  addTransportDist();
}
function addTransportDist() {
  // bez serveru (náhled) dopočítat vzdálenost k železnici a dálnici v prohlížeči – kvůli skóre klidu a filtrům
  if (!DOP) return;
  let ch = false;
  for (const it of ITEMS) {
    if (it.approx) continue;
    if (it.drail === undefined && DOP.rail.length) { const d = distTo(it, 'rail'); it.drail = d != null && d <= 3 ? Math.round(d * 100) / 100 : null; ch = true }
    if (it.dhwy === undefined && (DOP.motorway.length || DOP.trunk.length)) { const d = Math.min(distTo(it, 'motorway') ?? 99, distTo(it, 'trunk') ?? 99); it.dhwy = d <= 3 ? Math.round(d * 100) / 100 : null; ch = true }
    if (ch) it.q = quiet(it);
  }
  if (ch) apply(true);
}
function dopLayers(m) {
  if (!DOP) return null;
  if (!m.getPane('dop')) { m.createPane('dop').style.zIndex = 405; m.getPane('dop').style.pointerEvents = 'none' }
  const r = L.canvas({ pane: 'dop', padding: .3 }), g = {};
  const wi = () => { const z = m.getZoom(); return z < 9 ? 0 : z < 12 ? 1 : 2 };
  for (const k in DOPS) {
    const s = DOPS[k], lines = DOP[k].map(x => x.ll), grp = L.layerGroup();
    if (!lines.length) { g[k] = grp; continue }
    if (s.k) grp.addLayer(L.polyline(lines, { renderer: r, pane: 'dop', color: s.k, weight: s.w[1] + 2, opacity: .85, interactive: false, lineCap: 'round' }));
    grp.addLayer(L.polyline(lines, { renderer: r, pane: 'dop', color: s.c, weight: s.w[1], interactive: false, lineCap: 'round' }));
    if (k === 'rail') grp.addLayer(L.polyline(lines, { renderer: r, pane: 'dop', color: '#ffffff', weight: 1, dashArray: '6 6', interactive: false }));
    g[k] = grp;
  }
  // označení dálnic (D1, D11 …) uprostřed nejdelšího úseku každé dálnice
  g.labels = L.layerGroup();
  if (!m._mini) {
    const best = {};
    DOP.motorway.forEach((x, i) => { const r = DOP.mRef[i]; if (r && (!best[r] || x.ll.length > best[r].ll.length)) best[r] = x });
    for (const [r, x] of Object.entries(best)) {
      const p = x.ll[Math.floor(x.ll.length / 2)];
      g.labels.addLayer(L.marker(p, { interactive: false, keyboard: false, pane: 'markerPane', zIndexOffset: 2000, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="dref">${esc(r)}</span>` }) }));
    }
  }
  const restyle = () => {
    const i = wi();
    if (dopOn.motorway && m.getZoom() >= 7.75 && !m._mini) g.labels.addTo(m); else g.labels.remove();
    for (const k in DOPS) {
      const ls = g[k].getLayers(), s = DOPS[k];
      ls.forEach((l, j) => { const casing = s.k && j === 0, dash = k === 'rail' && j === ls.length - 1; l.setStyle({ weight: dash ? (i ? 1 : .01) : s.w[i] + (casing ? 2 : 0), opacity: dash ? (i ? .9 : 0) : casing ? .85 : 1 }) });
      if (dopOn[k] && !(k === 'rail' && m.getZoom() < 7.5 && !m._mini)) g[k].addTo(m); else g[k].remove();
    }
  };
  m.on('zoomend', restyle); restyle(); g.restyle = restyle; g._m = m;
  return g;
}
function renderLayerCtl() {
  if (!DOP) return;
  const busy = backend && HEALTH ? [['transport', 'dálnice a železnice'], ['roads', 'silnice'], ['water', 'vodstvo'], ['landuse', 'areály']].filter(([k]) => HEALTH[k]?.running).map(([k, n]) => n + (HEALTH[k].msg ? ` (${HEALTH[k].msg})` : '')) : [];
  $('#layers').classList.toggle('min', !!store.get('layersMin', innerWidth < 700));
  $('#layers').innerHTML = `<button type="button" class="lyrhead" data-lmin>Vrstvy mapy<span style="margin-left:10px">${store.get('layersMin', innerWidth < 700) ? '▸' : '▾'}</span></button><div class="seg" id="baseSeg" style="margin:2px 0 4px"><button type="button" data-base="vec" class="${baseMode === 'vec' ? 'on' : ''}">Mapa</button><button type="button" data-base="sat" class="${baseMode === 'sat' ? 'on' : ''}">Letecká</button></div>` +
    (busy.length ? `<span class="lnote" style="color:var(--pine)">Stahuje se z ČÚZK: ${esc(busy.join(', '))}… vrstvy se doplní samy</span>` : '') + (DOP.src === 'ne' ? '<span class="lnote">Přibližná data – přesná data ČÚZK stáhne aplikace na PC</span>' : DOP.railSrc === 'ne' ? '<span class="lnote">Silnice ČÚZK; železnice zde jen přibližně – přesné stáhne aplikace na PC</span>' : '') + Object.entries(DOPS).filter(([k]) => DOP[k].length).map(([k, s]) => `<label><input type="checkbox" data-dop="${k}"${dopOn[k] ? ' checked' : ''}><i style="background:${s.c};${s.k ? `box-shadow:0 0 0 1.5px ${s.k}` : 'background:repeating-linear-gradient(90deg,#3b4248 0 5px,#fff 5px 9px);box-shadow:0 0 0 1px #3b4248'}"></i>${s.n}</label>`).join('');
  if (ROA) $('#layers').innerHTML += ROA.src === 'none' ? (backend ? '' : '<span class="lnote">Silnice I.–III. třídy stáhne aplikace na PC z ČÚZK</span>')
    : `<label><input type="checkbox" data-dop="roads"${dopOn.roads ? ' checked' : ''}><i style="background:${RS[1].c};box-shadow:0 0 0 1px ${RS[1].k}"></i>Ostatní silnice (I.–III. tř.)</label>`;
  if (WAT) $('#layers').innerHTML += (WAT.src === 'ne' ? '<span class="lnote">Vodstvo zde jen přibližně – přesné (řeky, potoky, rybníky) stáhne aplikace na PC</span>' : '') +
    `<label><input type="checkbox" data-dop="tok"${dopOn.tok ? ' checked' : ''}><i style="background:${WS.line}"></i>Řeky a potoky</label><label><input type="checkbox" data-dop="plocha"${dopOn.plocha ? ' checked' : ''}><i style="background:${WS.fill};box-shadow:0 0 0 1px ${WS.edge};height:9px"></i>Rybníky a jezera</label>`;
  if (ARE) $('#layers').innerHTML += ARE.src === 'none' ? '<span class="lnote">Průmyslové a zemědělské areály (JZD, farmy, lomy, skládky) stáhne aplikace na PC z ČÚZK</span>'
    : Object.entries(AGS).map(([k, s]) => `<label><input type="checkbox" data-dop="ar${k}"${dopOn['ar' + k] ? ' checked' : ''}><i style="background:${s.f};box-shadow:0 0 0 1.5px ${s.c};height:9px"></i>${s.n}</label>`).join('');
  $('#layers').style.display = '';
}

/* ---------- silnice I.–III. třídy ---------- */
let ROA = null, roaReq = null;
const RS = { 1: { c: '#eaa43c', k: '#9a6514', w: [1.1, 2, 3.2] }, 2: { c: '#f7dc85', k: '#a88a2c', w: [.7, 1.5, 2.5] }, 3: { c: '#ffffff', k: '#8f9a96', w: [.5, 1.1, 2] } };
dopOn = Object.assign({ roads: true }, dopOn);
async function loadSilnice() {
  try { const d = await getJSON('data/silnice-hlavni.json'); ROA = { src: d.src, note: d.note, lines: d.lines || [] } } catch (e) { return }
  if (ROA.src !== 'none') { lyr.roa = roaLayers(map); map.off('moveend', loadSilniceDetail); map.on('moveend', loadSilniceDetail); loadSilniceDetail() }
  renderLegend(); renderLayerCtl();
}
function roaLayers(m) {
  if (!ROA || ROA.src === 'none') return null;
  if (!m.getPane('roa')) { m.createPane('roa').style.zIndex = 404; m.getPane('roa').style.pointerEvents = 'none' }
  const r = L.canvas({ pane: 'roa', padding: .3 }), g = { r, det: L.layerGroup(), _m: m };
  const mk = (lines, t) => [L.polyline(lines, { renderer: r, pane: 'roa', color: RS[t].k, weight: 2, interactive: false, lineCap: 'round' }), L.polyline(lines, { renderer: r, pane: 'roa', color: RS[t].c, weight: 1, interactive: false, lineCap: 'round' })];
  g.mk = mk;
  g.main = mk(ROA.lines.map(x => flat2ll(x.c)), 1);
  g.restyle = () => {
    const z = m.getZoom(), i = z < 10 ? 0 : z < 13 ? 1 : 2;
    const style = (pair, t) => { pair[0].setStyle({ weight: RS[t].w[i] + (i ? 2 : 1.2), opacity: i ? 1 : .8 }); pair[1].setStyle({ weight: RS[t].w[i] }) };
    style(g.main, 1);
    g.det.eachLayer(l => l._pair && style(l._pair, l._t));
    const on = dopOn.roads && z >= 8;
    g.main.forEach(l => on ? l.addTo(m) : l.remove());
    dopOn.roads ? g.det.addTo(m) : g.det.remove();
  };
  m.on('zoomend', g.restyle); g.restyle();
  return g;
}
function loadSilniceDetail() {
  if (!backend || !lyr.roa) return;
  clearTimeout(loadSilniceDetail.t);
  loadSilniceDetail.t = setTimeout(async () => {
    const z = map.getZoom(), g = lyr.roa;
    if (z < 10) { g.det.clearLayers(); return }
    const b = map.getBounds().pad(.15), t = '2' + (z >= 11.5 ? '3' : '');
    if ((b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest()) > 1.4) return;
    try { roaReq && roaReq.abort() } catch (e) { }
    roaReq = new AbortController();
    try {
      const d = await (await fetch(`api/silnice?b=${[b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(v => v.toFixed(3)).join(',')}&t=${t}`, { signal: roaReq.signal })).json();
      g.det.clearLayers();
      for (const k of ['3', '2']) {
        const ls = d.lines.filter(x => x.t === k).map(x => flat2ll(x.c)); if (!ls.length) continue;
        const pair = g.mk(ls, k), grp = L.layerGroup(pair); grp._pair = pair; grp._t = k; g.det.addLayer(grp);
      }
      g.restyle();
    } catch (e) { }
  }, 300);
}

/* ---------- podklad: vektorová mapa / letecké snímky ČÚZK ---------- */
let baseMode = store.get('base', 'vec');
const satLayer = () => L.tileLayer('https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 20, minZoom: 6 });
function setBase(mode, initial) {
  baseMode = mode; store.set('base', mode);
  if (!lyr.base) return;
  if (mode === 'sat') {
    if (!lyr.sat) {
      lyr.sat = satLayer(); let ok = 0, bad = 0;
      lyr.sat.on('tileload', () => ok++);
      lyr.sat.on('tileerror', () => { bad++; if (bad >= 4 && !ok) { toast(backend ? 'Letecké snímky ČÚZK se nepodařilo načíst – zkontrolujte připojení k internetu' : 'Letecké snímky fungují jen v aplikaci na PC – náhled nesmí načítat obrázky z jiných serverů'); setBase('vec') } });
    }
    lyr.sat.addTo(map);
    lyr.base.cr.setStyle({ fillOpacity: 0 }); lyr.base.kraje.setStyle({ color: '#ffffff', opacity: .7 }); lyr.base.okresy.setStyle({ color: '#ffffff', opacity: .45 });
  } else {
    lyr.sat && lyr.sat.remove();
    lyr.base.restyle(); lyr.base.cr.setStyle({ fillOpacity: 1 }); lyr.base.kraje.setStyle({ opacity: .6 }); lyr.base.okresy.setStyle({ opacity: .35 });
  }
  document.documentElement.classList.toggle('sat', mode === 'sat');
  if (!initial) { renderLayerCtl(); renderLegend() }
}

/* ---------- průběžné doplnění vrstev, když se data ČÚZK dostáhnou (bez obnovení stránky) ---------- */
function dropLayers(g) {
  if (!g) return;
  if (g._m && g.restyle) g._m.off('zoomend', g.restyle);
  const walk = v => { if (!v) return; if (v instanceof L.Layer) { if (!(v instanceof L.Renderer)) v.remove() } else if (Array.isArray(v)) v.forEach(walk); else if (typeof v === 'object' && v.constructor === Object) Object.values(v).forEach(walk) };
  Object.entries(g).forEach(([k, v]) => k !== '_m' && k !== 'r' && walk(v));
}
const DATASETS = { transport: async () => { dropLayers(lyr.dop); lyr.dop = null; await loadDoprava() }, roads: async () => { dropLayers(lyr.roa); lyr.roa = null; await loadSilnice() },
  water: async () => { dropLayers(lyr.wat); lyr.wat = null; await loadVoda() }, landuse: async () => { dropLayers(lyr.are); lyr.are = null; await loadArealy() } };
const DSN = { transport: 'dálnice a železnice', roads: 'silnice I.–III. třídy', water: 'řeky, potoky a rybníky', landuse: 'průmyslové a zemědělské areály' };
let dataSig = {};
async function pollData() {
  if (!backend) return;
  let h; try { h = await api('GET', 'health') } catch (e) { return setTimeout(pollData, 60000) }
  HEALTH = h; let changed = false;
  for (const k in DATASETS) {
    const s = JSON.stringify([h[k]?.available, h[k]?.src, h[k]?.date]);
    if (!h[k]?.running) {
      if (dataSig[k] !== undefined && dataSig[k] !== s) { await DATASETS[k](); changed = true; toast('Mapa doplněna: ' + DSN[k]) }
      dataSig[k] = s;
    } else if (dataSig[k] === undefined) dataSig[k] = 'running';
  }
  if (changed) { setBase(baseMode, true); await loadListings() }
  renderLayerCtl();
  setTimeout(pollData, Object.keys(DATASETS).some(k => h[k]?.running) ? 20000 : 180000);
}

/* ---------- areály: průmysl, zemědělství (JZD, družstva, farmy), lomy, skládky, ČOV ---------- */
let ARE = null, areReq = null;
const AGS = { p: { n: 'Průmyslové areály', c: '#7b4fa8', f: 'rgba(123,79,168,.28)' }, z: { n: 'Zemědělské areály (JZD, farmy)', c: '#7d8a2e', f: 'rgba(125,138,46,.3)' }, j: { n: 'Lomy, skládky, čistírny', c: '#5f6670', f: 'rgba(95,102,112,.3)' } };
dopOn = Object.assign({ arp: true, arz: true, arj: true }, dopOn);
async function loadArealy() {
  try { const d = await getJSON('data/arealy-hlavni.json'); ARE = { src: d.src, note: d.note, areas: d.areas || [] } } catch (e) { return }
  if (ARE.src !== 'none') { lyr.are = areLayers(map); map.off('moveend', loadArealyDetail); map.on('moveend', loadArealyDetail); loadArealyDetail() }
  renderLegend(); renderLayerCtl();
}
function areLayers(m) {
  if (!ARE || ARE.src === 'none') return null;
  if (!m.getPane('are')) { m.createPane('are').style.zIndex = 403; m.getPane('are').style.pointerEvents = 'none' }
  const r = L.canvas({ pane: 'are', padding: .3 }), g = { r, main: {}, det: {} };
  const mk = (list, k) => L.polygon(list.map(x => flat2ll(x.c)), { renderer: r, pane: 'are', color: AGS[k].c, weight: 1.2, fillColor: AGS[k].f, fillOpacity: 1, interactive: false });
  for (const k in AGS) { g.main[k] = mk(ARE.areas.filter(x => x.g === k), k); g.det[k] = L.layerGroup() }
  g.mk = mk;
  g.restyle = () => { for (const k in AGS) { if (dopOn['ar' + k]) { g.main[k].addTo(m); g.det[k].addTo(m) } else { g.main[k].remove(); g.det[k].remove() } } };
  g.restyle(); g._m = m;
  return g;
}
function loadArealyDetail() {
  if (!backend || !lyr.are) return;
  clearTimeout(loadArealyDetail.t);
  loadArealyDetail.t = setTimeout(async () => {
    const g = lyr.are;
    if (map.getZoom() < 9.5) { for (const k in AGS) g.det[k].clearLayers(); return }
    const b = map.getBounds().pad(.15);
    if ((b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest()) > 1.4) return;
    try { areReq && areReq.abort() } catch (e) { }
    areReq = new AbortController();
    try {
      const d = await (await fetch(`api/arealy?b=${[b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(v => v.toFixed(3)).join(',')}`, { signal: areReq.signal })).json();
      for (const k in AGS) { g.det[k].clearLayers(); const ls = d.areas.filter(x => x.g === k && !(x.ha >= 5)); if (ls.length) g.det[k].addLayer(g.mk(ls, k)) }
      g.restyle();
    } catch (e) { }
  }, 300);
}
async function arealyNear(it) {
  let list = ARE?.areas || [];
  if (backend && ARE && ARE.src !== 'none') {
    const d = .035, k = Math.cos(it.lat * Math.PI / 180);
    try { const r = await (await fetch(`api/arealy?b=${(it.lat - d).toFixed(4)},${(it.lon - d / k).toFixed(4)},${(it.lat + d).toFixed(4)},${(it.lon + d / k).toFixed(4)}`)).json(); list = list.concat(r.areas) } catch (e) { }
  }
  const res = {};
  for (const x of list) { const dd = pip(it.lat, it.lon, flat2ll(x.c)) ? 0 : segDist(it.lat, it.lon, x.c); if (!res[x.g] || dd < res[x.g].d) res[x.g] = { d: dd, k: x.k, n: x.n } }
  // malé areály v okolí domalovat i do mapky v detailu
  if (mini && mini._are) for (const k in AGS) { const ls = list.filter(x => x.g === k && !(x.ha >= 5)); if (ls.length) mini._are.mk(ls, k).addTo(mini) }
  return res;
}

/* ---------- vodstvo: řeky, potoky, rybníky, jezera ---------- */
let WAT = null, watReq = null;
const WS = { line: '#3b8ed0', fill: '#a8d1f0', edge: '#5ea3dc' };
dopOn = Object.assign({ tok: true, plocha: true }, dopOn);
const flat2ll = c => { const r = []; for (let i = 0; i < c.length; i += 2) r.push([c[i], c[i + 1]]); return r };
async function loadVoda() {
  try { const d = await getJSON('data/voda-hlavni.json'); WAT = { src: d.src, note: d.note, lines: d.lines || [], areas: d.areas || [] } } catch (e) { return }
  lyr.wat = watLayers(map); renderLegend(); renderLayerCtl();
  map.off('moveend', loadVodaDetail); map.on('moveend', loadVodaDetail); loadVodaDetail();
}
function watLayers(m) {
  if (!WAT) return null;
  if (!m.getPane('voda')) { m.createPane('voda').style.zIndex = 402; m.getPane('voda').style.pointerEvents = 'none' }
  const r = L.canvas({ pane: 'voda', padding: .3 }), g = { r };
  g.areas = L.polygon(WAT.areas.map(x => flat2ll(x.c)), { renderer: r, pane: 'voda', color: WS.edge, weight: .7, fillColor: WS.fill, fillOpacity: .9, interactive: false });
  g.lines = L.polyline(WAT.lines.map(x => flat2ll(x.c)), { renderer: r, pane: 'voda', color: WS.line, weight: 1.2, interactive: false, lineCap: 'round' });
  g.detail = L.layerGroup();
  g.restyle = () => {
    const z = m.getZoom();
    g.lines.setStyle({ weight: z < 9 ? 1.4 : z < 12 ? 1.9 : 2.6, opacity: .95 });
    dopOn.plocha ? g.areas.addTo(m) : g.areas.remove();
    dopOn.tok ? g.lines.addTo(m) : g.lines.remove();
    g.detail.addTo(m);
    g.detail.eachLayer(l => { if (l._kind === 'a') dopOn.plocha ? l.setStyle({ opacity: 1, fillOpacity: .9 }) : l.setStyle({ opacity: 0, fillOpacity: 0 }); else l.setStyle({ opacity: dopOn.tok ? 1 : 0, weight: l._kind === 'o' ? 1 : z < 12 ? 1 : 1.5 }) });
  };
  m.on('zoomend', g.restyle); g.restyle(); g._m = m;
  return g;
}
function loadVodaDetail() {
  // podrobné potoky a malé rybníky ze serveru podle výřezu (jen na PC, kde jsou data ČÚZK)
  if (!backend || !WAT || WAT.src === 'ne' || !lyr.wat) return;
  clearTimeout(loadVodaDetail.t);
  loadVodaDetail.t = setTimeout(async () => {
    const z = map.getZoom(), g = lyr.wat;
    if (z < 9.5) { g.detail.clearLayers(); return }
    const b = map.getBounds().pad(.15), t = 'a' + (z >= 10 ? 's' : '') + (z >= 12 ? 'o' : '');
    if ((b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest()) > 1.4) return;
    const key = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(v => v.toFixed(3)).join(',');
    try { watReq && watReq.abort() } catch (e) { }
    watReq = new AbortController();
    try {
      const d = await (await fetch(`api/voda?b=${key}&t=${t}`, { signal: watReq.signal })).json();
      g.detail.clearLayers();
      const small = d.areas.filter(x => !(x.ha >= 5));
      if (small.length) { const p = L.polygon(small.map(x => flat2ll(x.c)), { renderer: g.r, pane: 'voda', color: WS.edge, weight: .6, fillColor: WS.fill, fillOpacity: .9, interactive: false }); p._kind = 'a'; g.detail.addLayer(p) }
      for (const k of ['s', 'o']) {
        const ls = d.lines.filter(x => x.t === k);
        if (ls.length) { const p = L.polyline(ls.map(x => flat2ll(x.c)), { renderer: g.r, pane: 'voda', color: WS.line, weight: 1, dashArray: k === 'o' ? '3 4' : null, interactive: false }); p._kind = k; g.detail.addLayer(p) }
      }
      g.restyle();
    } catch (e) { }
  }, 250);
}
function segDist(lat, lon, c) {
  const cos = Math.cos(lat * Math.PI / 180); let best = 1e9;
  for (let i = 2; i < c.length; i += 2) {
    const ax = (c[i - 1] - lon) * cos, ay = c[i - 2] - lat, bx = (c[i + 1] - lon) * cos, by = c[i] - lat;
    const dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0;
    const x = ax + t * dx, y = ay + t * dy, d = x * x + y * y; if (d < best) best = d;
  }
  return Math.sqrt(best) * 111.2;
}
async function waterNear(it) {
  // nejbližší vodní tok a vodní plocha (s názvem, pokud ho ČÚZK uvádí)
  let lines = WAT?.lines || [], areas = WAT?.areas || [];
  if (backend && WAT && WAT.src !== 'ne') {
    const d = .035, k = Math.cos(it.lat * Math.PI / 180);
    try { const r = await (await fetch(`api/voda?b=${(it.lat - d).toFixed(4)},${(it.lon - d / k).toFixed(4)},${(it.lat + d).toFixed(4)},${(it.lon + d / k).toFixed(4)}&t=rsoa`)).json(); lines = lines.concat(r.lines); areas = areas.concat(r.areas) } catch (e) { }
  }
  const best = (arr, area) => { let b = null; for (const x of arr) { let dd = area && pip(it.lat, it.lon, flat2ll(x.c)) ? 0 : segDist(it.lat, it.lon, x.c); if (!b || dd < b.d) b = { d: dd, n: x.n } } return b };
  return { tok: best(lines), plocha: best(areas, true) };
}
function distTo(it, k) {
  if (!DOP || !DOP[k]?.length) return null;
  const pad = .25, cos = Math.cos(it.lat * Math.PI / 180); let best = 1e9;
  for (const { ll, bb } of DOP[k]) {
    if (it.lat < bb[0] - pad || it.lat > bb[2] + pad || it.lon < bb[1] - pad / cos || it.lon > bb[3] + pad / cos) continue;
    for (let i = 1; i < ll.length; i++) {
      const ax = (ll[i - 1][1] - it.lon) * cos, ay = ll[i - 1][0] - it.lat, bx = (ll[i][1] - it.lon) * cos, by = ll[i][0] - it.lat;
      const dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0;
      const x = ax + t * dx, y = ay + t * dy, d = x * x + y * y; if (d < best) best = d;
    }
  }
  return best < 1e9 ? Math.sqrt(best) * 111.2 : null;
}
const fmtKm = d => d == null ? 'více než 25 km' : d < 1 ? Math.round(d * 1000 / 10) * 10 + ' m' : d.toLocaleString('cs-CZ', { maximumFractionDigits: d < 10 ? 1 : 0 }) + ' km';

/* ---------- kreslení oblasti ---------- */
function setupDraw() {
  const el = map.getContainer(); let pts = null, line = null;
  const setMode = on => {
    drawing = on; $('#bDraw').classList.toggle('on', on); $('#hint').classList.toggle('on', on);
    $('#drawLbl').textContent = on ? 'Zrušit kreslení' : polys.length ? 'Přidat další oblast' : 'Zakreslit oblast';
    el.style.cursor = on ? 'crosshair' : ''; el.style.touchAction = on ? 'none' : '';
    if (on) { map.dragging.disable(); map.doubleClickZoom.disable(); map.boxZoom.disable() } else { map.dragging.enable(); map.doubleClickZoom.enable(); map.boxZoom.enable() }
  };
  setupDraw.setMode = setMode;
  $('#bDraw').onclick = () => setMode(!drawing);
  el.addEventListener('pointerdown', e => {
    if (!drawing || e.button > 0) return;
    e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
    pts = [map.mouseEventToLatLng(e)];
    line = L.polyline(pts, { color: resolveColor('--coral'), weight: 3, interactive: false, pane: 'top', renderer: lyr.canvas }).addTo(map);
  }, true);
  el.addEventListener('pointermove', e => {
    if (!pts) return; e.preventDefault();
    const ll = map.mouseEventToLatLng(e), last = map.latLngToContainerPoint(pts[pts.length - 1]), cur = map.latLngToContainerPoint(ll);
    if (last.distanceTo(cur) > 3) { pts.push(ll); line.setLatLngs(pts) }
  }, true);
  const end = e => {
    if (!pts) return;
    const lp = pts.map(p => map.latLngToLayerPoint(p)), simp = L.LineUtil.simplify(lp, 2.2);
    line.remove(); line = null;
    if (simp.length >= 3) {
      const ring = simp.map(p => map.layerPointToLatLng(p)).map(p => [+p.lat.toFixed(5), +p.lng.toFixed(5)]);
      const bb = L.latLngBounds(ring), a = map.latLngToContainerPoint(bb.getNorthWest()).distanceTo(map.latLngToContainerPoint(bb.getSouthEast()));
      if (a > 18) { polys.push(ring); renderPolys(); apply(); toast(`Oblast zakreslena – ${nf.format(RES.length)} inzerátů uvnitř`) }
    }
    pts = null; setMode(false);
  };
  el.addEventListener('pointerup', end, true); el.addEventListener('pointercancel', end, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drawing) { pts = null; line && line.remove(); setMode(false) } });
}
function renderPolys() {
  lyr.polys.clearLayers();
  const c = resolveColor('--coral');
  polys.forEach((p, i) => {
    L.polygon(p, { color: c, weight: 2.5, fillColor: c, fillOpacity: .09, interactive: false, smoothFactor: 1, pane: 'top', renderer: lyr.canvas }).addTo(lyr.polys);
    const top = p.reduce((a, b) => b[0] > a[0] ? b : a);
    L.marker(top, { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="pdel" title="Smazat tuto oblast">×</span>` }) }).on('click', () => { polys.splice(i, 1); renderPolys(); apply() }).addTo(lyr.polys);
  });
  $('#bClear').style.display = polys.length ? '' : 'none';
  setupDraw.setMode && setupDraw.setMode(false);
}
function clearPolys() { polys = []; renderPolys() }

/* ---------- hledání obce ---------- */
function setupSearch() {
  const q = $('#q'), ac = $('#ac'); let sel = 0, hits = [];
  const show = () => {
    const s = norm(q.value.trim()); if (s.length < 2) { ac.classList.remove('open'); return }
    hits = [];
    for (const t of TOWNS) { if (t[6].startsWith(s)) hits.push([0, t]); else if (t[6].includes(s)) hits.push([1, t]); if (hits.length > 60) break }
    const okr = [...new Set(TOWNS.map(t => t[4]))].filter(o => norm(o).startsWith(s)).slice(0, 2);
    hits.sort((a, b) => a[0] - b[0] || (b[1][3] - a[1][3]));
    hits = [...hits.slice(0, 6), ...okr.map(o => ['okres', o])];
    sel = 0;
    ac.innerHTML = hits.map((h, i) => h[0] === 'okres' ? `<button data-i="${i}" class="${i === sel ? 'on' : ''}"><span>Okres ${esc(h[1])}</span><small>okres</small></button>`
      : `<button data-i="${i}" class="${i === sel ? 'on' : ''}"><span>${esc(h[1][0])}</span><small>${esc(h[1][4])}${h[1][3] ? ' · ' + nf.format(h[1][3]) + ' obyv.' : ''}</small></button>`).join('') || '<button disabled><span>Nic nenalezeno</span></button>';
    ac.classList.add('open');
  };
  const go = i => {
    const h = hits[i]; if (!h) return; ac.classList.remove('open');
    if (h[0] === 'okres') {
      const f = GEO.okresy.features.find(x => x.properties.name === h[1]);
      if (f) { map.fitBounds(L.geoJSON(f).getBounds(), { padding: [20, 20] }); flash(L.geoJSON(f).getLayers()[0].getLatLngs()) }
      q.value = 'Okres ' + h[1];
    } else {
      const t = h[1]; q.value = t[0];
      map.setView([t[1], t[2]], t[3] > 300000 ? 11 : t[3] > 50000 ? 12 : t[3] > 5000 ? 13 : 13.5);
      const pulse = L.circleMarker([t[1], t[2]], { radius: 28, color: resolveColor('--pine'), weight: 3, fillOpacity: .08, interactive: false }).addTo(map);
      setTimeout(() => pulse.remove(), 2600);
    }
    if (innerWidth <= 900) $('#main').classList.add('showmap'), syncMob();
  };
  const flash = ll => { const p = L.polygon(ll, { color: resolveColor('--pine'), weight: 3, fill: false, interactive: false }).addTo(map); setTimeout(() => p.remove(), 2600) };
  q.addEventListener('input', show); q.addEventListener('focus', show);
  q.addEventListener('keydown', e => {
    if (!ac.classList.contains('open')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; $$('button', ac).forEach((b, i) => b.classList.toggle('on', i === sel)) }
    if (e.key === 'Enter') { e.preventDefault(); go(sel) }
    if (e.key === 'Escape') ac.classList.remove('open');
  });
  ac.addEventListener('mousedown', e => { const b = e.target.closest('button[data-i]'); if (b) { e.preventDefault(); go(+b.dataset.i) } });
  q.addEventListener('blur', () => setTimeout(() => ac.classList.remove('open'), 150));
}

/* ---------- rozbalovací filtry a šuplík ---------- */
function setupDropdowns() {
  const pre = { price: [[null, 2e6, 'do 2 mil.'], [null, 4e6, 'do 4 mil.'], [null, 6e6, 'do 6 mil.'], [null, 8e6, 'do 8 mil.'], [null, 12e6, 'do 12 mil.'], [5e6, 10e6, '5–10 mil.']],
    area: [[null, 80, 'do 80 m²'], [80, 150, '80–150 m²'], [120, null, 'od 120 m²'], [150, null, 'od 150 m²'], [200, null, 'od 200 m²']],
    land: [[500, null, 'od 500 m²'], [800, null, 'od 800 m²'], [1000, null, 'od 1 000 m²'], [1500, null, 'od 1 500 m²'], [3000, null, 'od 3 000 m²']] };
  const keys = { price: ['pMin', 'pMax'], area: ['aMin', 'aMax'], land: ['lMin', 'lMax'] };
  for (const k in pre) {
    const box = $('#dd-' + k), [a, b] = keys[k];
    $('.presets', box).innerHTML = pre[k].map((p, i) => `<button data-i="${i}">${p[2]}</button>`).join('') + '<button data-i="x">Zrušit</button>';
    $('.presets', box).onclick = e => { const bt = e.target.closest('button'); if (!bt) return; const p = bt.dataset.i === 'x' ? [null, null] : pre[k][bt.dataset.i]; F[a] = p[0]; F[b] = p[1]; apply(); closeDD() };
    $$('input', box).forEach((inp, i) => {
      inp.addEventListener('input', () => { F[i ? b : a] = parseNum(inp.value); clearTimeout(inp.t); inp.t = setTimeout(() => apply(), 350) });
      inp.addEventListener('blur', () => { inp.value = F[i ? b : a] != null ? nf.format(F[i ? b : a]) : '' });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { apply(); closeDD() } });
    });
  }
  let open = null;
  const closeDD = () => { $$('.dd').forEach(d => d.classList.remove('open')); open = null };
  $$('[data-dd]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); const d = $('#dd-' + b.dataset.dd);
    if (open === d) return closeDD(); closeDD();
    const r = b.getBoundingClientRect(); d.style.top = (r.bottom + 8) + 'px'; d.style.left = Math.max(8, Math.min(r.left, innerWidth - 316)) + 'px';
    d.classList.add('open'); open = d; $('input', d).focus();
  }));
  document.addEventListener('click', e => { if (open && !open.contains(e.target)) closeDD() });
  $('#fbar').addEventListener('scroll', closeDD);
}
function buildDrawer() {
  const sec = (t, p, html) => `<div class="fs"><h3>${t}</h3>${p ? `<p>${p}</p>` : ''}${html}</div>`;
  const opts = (k, dict) => `<div class="opts">${Object.entries(dict).map(([v, l]) => `<button class="opt" data-k="${k}" data-v="${esc(v)}">${esc(Array.isArray(l) ? l[0] : l)}</button>`).join('')}</div>`;
  const kraje = [...new Set(TOWNS.map(t => t[5]))].sort((a, b) => a.localeCompare(b, 'cs'));
  const subs = {}; for (const c of ['dum', 'chata', 'pozemek']) for (const s of T.subOf[c]) subs[s] = (c === 'pozemek' ? 'Pozemek: ' : '') + T.sub[s];
  $('#fBody').innerHTML =
    sec('Hledaný výraz', '', `<input class="fld" id="fText" placeholder="např. studna, krb, výhled, les…">`) +
    sec('Druh nemovitosti', '', opts('cats', T.cat)) +
    sec('Typ', 'Upřesnění pro domy, chaty a pozemky', opts('subs', subs)) +
    sec('Umístění v obci', 'Jak klidné je okolí – údaj z inzerátu', opts('place', T.place)) +
    sec('Poloha domu', 'Samostatný = bez sousedního domu na zdi', opts('pos', T.pos)) +
    sec('Rušivé stavby v okolí', 'Minimální vzdálenost domu od… (inzeráty, u kterých data chybí, se nevyřazují)', DIST.map(([k, n, vals]) => `<div style="margin:8px 0 4px;font-weight:600;font-size:13.5px">${n}</div><div class="opts">${[null, ...vals].map(v => `<button class="opt" data-k="${k}" data-v="${v}">${v == null ? 'Libovolně' : 'dál než ' + fmtKm(v)}</button>`).join('')}</div>`).join('')) +
    sec('Skóre klidného bydlení', 'Počítá se z umístění, polohy domu, velikosti pozemku a obce, odečítá se blízkost zemědělských a průmyslových areálů, lomů, skládek, železnice a dálnic', `<div class="opts">${[0, 50, 60, 70, 80].map(v => `<button class="opt" data-k="qMin" data-v="${v}">${v ? 'min. ' + v : 'Libovolné'}</button>`).join('')}</div>`) +
    sec('Velikost obce', 'Počet obyvatel', opts('popB', T.popB)) +
    sec('Dojezd do města', 'Vzdušná vzdálenost k nejbližšímu městu nad 5 000 obyvatel', `<div class="opts">${[null, 5, 10, 15, 20, 30].map(v => `<button class="opt" data-k="townMax" data-v="${v}">${v ? 'do ' + v + ' km' : 'Libovolně'}</button>`).join('')}</div>`) +
    sec('Kraj', '', opts('kraj', Object.fromEntries(kraje.map(k => [k, k])))) +
    sec('Počet pokojů', '', opts('rooms', T.rooms)) +
    sec('Stav objektu', '', opts('cond', T.cond)) +
    sec('Konstrukce', '', opts('constr', T.constr)) +
    sec('Vybavení', 'Musí mít vše vybrané', opts('feat', T.feat)) +
    sec('Inženýrské sítě', 'Musí mít vše vybrané', opts('util', T.util)) +
    sec('Vytápění', '', opts('heat', T.heat)) +
    sec('Energetická náročnost', '', opts('energy', Object.fromEntries('ABCDEFG'.split('').map(x => [x, x])))) +
    sec('Cena za m²', '', `<div class="rng" style="grid-template-columns:minmax(0,1fr)"><input data-num="m2Max" inputmode="numeric" placeholder="max. Kč/m²"></div>`) +
    sec('Stáří inzerátu', '', opts('age', T.age)) +
    sec('Ostatní', '', `<div class="opts"><button class="opt" data-k="drop" data-v="true">Jen se slevou</button><button class="opt" data-k="multi" data-v="true">Nabízeno na více serverech</button></div>`) +
    sec('Poloha na mapě', 'Část inzerátů (hlavně Bazoš) uvádí jen obec – ty jsou na mapě čárkovaně uprostřed obce a klid ani okolí u nich nejde posoudit', `<div class="opts"><button class="opt" data-k="exact" data-v="true">Jen s přesnou polohou</button></div>`) +
    sec('Zdrojové servery', '', opts('src', T.src));
  $('#fBody').addEventListener('click', e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const k = b.dataset.k, v = b.dataset.v;
    if (Array.isArray(F[k])) F[k] = F[k].includes(v) ? F[k].filter(x => x !== v) : [...F[k], v];
    else if (k === 'drop' || k === 'multi' || k === 'exact') F[k] = !F[k];
    else if (k === 'townMax' || DIST.some(d => d[0] === k)) F[k] = v === 'null' ? null : +v;
    else F[k] = +v;
    apply();
  });
  $('#fText').addEventListener('input', e => { F.text = e.target.value.trim(); clearTimeout(e.target.t); e.target.t = setTimeout(() => apply(), 300) });
  $$('#fBody input[data-num]').forEach(i => i.addEventListener('input', () => { F[i.dataset.num] = parseNum(i.value); clearTimeout(i.t); i.t = setTimeout(() => apply(), 350) }));
}
const openDrawer = () => { $('#drawer').classList.add('open'); $('#ovl').classList.add('open') };
const closeAll = () => { $('#drawer').classList.remove('open'); $('#ovl').classList.remove('open'); $$('.modal').forEach(m => m.classList.remove('open')); if (mini) { mini.remove(); mini = null } };

/* ---------- detail ---------- */
let mini = null;
function openDetail(id) {
  const it = ITEMS.find(i => i.id === id); if (!it) return;
  hlId = id; hlMarker(it); hlCard(id);
  const row = (k, v) => v ? `<tr><td>${k}</td><td>${v}</td></tr>` : '';
  const u = it.util || {};
  const params = [
    row('Cena', esc(fmtP(it)) + (foreign(it) ? ` ≈ ${nf.format(it.price)} Kč <small style="color:var(--muted)">(kurz ČNB)</small>` : '') + (it.ppm && it.offer === 'prodej' ? ` (${nf.format(it.ppm)} Kč/m²)` : '')),
    row('Typ', esc(T.sub[it.sub] || it.sub || T.cat[it.cat])),
    row('Užitná plocha', it.area ? m2(it.area) : ''), row('Plocha pozemku', it.land ? m2(it.land) : ''),
    row('Dispozice', esc(it.rooms || '')), row('Stav', T.cond[it.cond] || ''), row('Konstrukce', T.constr[it.constr] || ''),
    row('Poloha domu', T.pos[it.pos] || ''), row('Umístění', (T.place[it.place] || '') + (it.place && it.placeSrc ? ' <small style="color:var(--muted)">(' + (it.placeSrc === 'odhad' ? 'odhad podle polohy' : 'z popisu') + ')</small>' : '')),
    row('Poloha na mapě', it.approx ? '<b style="color:var(--coral)">Přibližná – inzerát uvádí jen obec, bod je ve středu obce</b>' : ''),
    row('Vytápění', T.heat[it.heating] || ''), row('Energetická třída', it.energy ? esc(it.energy) : ''),
    row('Voda', T.voda[u.voda] || ''), row('Odpad', T.odpad[u.odpad] || ''),
    row('Plyn', it.cat === 'byt' ? '' : u.plyn === true ? 'Ano' : u.plyn === false ? 'Ne' : ''), row('Elektřina', it.cat === 'byt' ? '' : u.elektro === true ? 'Ano' : u.elektro === false ? 'Ne' : ''),
    row('Vybavení', (it.feat || []).map(f => T.feat[f] || esc(f)).join(', ')),
    row('Obec', `${esc(it.town)} (${it.pop ? nf.format(it.pop) + ' obyv.' : 'malá obec'})`), row('Okres / kraj', `${esc(it.okres)}, ${esc(it.kraj)}`),
    row('Nejbližší město', it.near ? (it.near.d ? `${esc(it.near.n)}, ${it.near.d} km vzdušně` : esc(it.near.n)) : ''),
    it.approx ? row('Okolí', 'Nelze posoudit – vzdálenosti k železnici, silnicím, vodě a areálům by se měřily od středu obce, ne od nemovitosti. Přesnou polohu zjistěte u inzerenta.') : '',
    it.approx ? '' : DOP ? row('Železnice', fmtKm(distTo(it, 'rail'))) + row('Dálnice', fmtKm(distTo(it, 'motorway'))) + (DOP.trunk.length ? row('Rychlostní silnice', fmtKm(distTo(it, 'trunk'))) : '') : '',
    !it.approx && it.dr1 !== undefined ? row('Silnice I. třídy', it.dr1 == null ? 'více než 3 km' : fmtKm(it.dr1)) : '',
    WAT && !it.approx ? '<tr id="wRow1"><td>Vodní tok</td><td>…</td></tr><tr id="wRow2"><td>Rybník / jezero</td><td>…</td></tr>' : '',
    ARE && ARE.src !== 'none' && !it.approx ? '<tr id="aRowz"><td>Zemědělský areál</td><td>…</td></tr><tr id="aRowp"><td>Průmyslový areál</td><td>…</td></tr><tr id="aRowj"><td>Lom, skládka, ČOV</td><td>…</td></tr>' : '',
    row('Vloženo', new Date(TODAY - daysAgo(it) * 864e5).toLocaleDateString('cs-CZ'))
  ].join('');
  const qParts = it.cat === 'byt' ? '' : it.q == null ? `<div class="qbox"><div class="row"><b>Skóre klidného bydlení</b><b>nelze určit</b></div><div class="row"><span>Inzerát neuvádí přesnou polohu, jen obec – umístění v obci ani okolí (areály, železnice, silnice) se nedají posoudit.</span></div></div>` : `<div class="qbox"><div class="row"><b>Skóre klidného bydlení</b><b>${it.q} / 100</b></div><div class="qbar"><u style="width:${it.q}%"></u></div>
    <div class="row"><span>Umístění</span><span>${T.place[it.place] || '–'}</span></div><div class="row"><span>Poloha domu</span><span>${T.pos[it.pos] || '–'}</span></div>
    <div class="row"><span>Pozemek</span><span>${m2(it.land)}</span></div><div class="row"><span>Velikost obce</span><span>${it.pop ? nf.format(it.pop) + ' obyv.' : 'do 1 000 obyv.'}</span></div>
    ${penalties(it).map(([n, p, d]) => `<div class="row" style="color:var(--coral)"><span>${n} ${fmtKm(d)}</span><span>−${p}</span></div>`).join('')}</div>`;
  const srcs = (it.sources || []).map(s => { const S = T.src[s.s] || [s.s, '#777']; const inner = `<span><span class="sdot" style="background:${S[1]}">${esc(S[0])}</span></span><span>${s.price ? nf.format(s.price) + ' Kč' : 'na dotaz'}</span>`; return /^https?:\/\//.test(s.url || '') ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${inner}</a>` : `<div>${inner}</div>` }).join('');
  const hist = (it.priceHist || []).length > 1 ? `<div class="hist">Vývoj ceny: ${it.priceHist.map(h => `${new Date(h[0]).toLocaleDateString('cs-CZ')} – ${nf.format(h[1])} Kč`).join(' → ')}</div>` : '';
  const desc = (it.desc || demoDesc(it)) + (it.descMore ? '…' : '');
  $('#detBox').innerHTML = `<button class="x" data-close aria-label="Zavřít">×</button>
  <div class="det"><div class="gal">${pic(it)}</div>
  <div class="side"><h2>${esc(title(it))}</h2><div class="sub">${esc(it.town)}, okres ${esc(it.okres)}</div>
  <div class="big">${esc(fmtP(it))}</div>${foreign(it) ? `<div class="sub">≈ ${nf.format(it.price)} Kč podle aktuálního kurzu ČNB</div>` : ''}${it.drop ? `<div><span class="tag c">Zlevněno o ${it.drop} %</span></div>` : ''}
  ${qParts}
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto"><button class="btn${favs.has(it.id) ? ' pri' : ''}" data-fav="${esc(it.id)}">${favs.has(it.id) ? 'V oblíbených' : 'Přidat do oblíbených'}</button>
  <button class="btn" data-hide="${esc(it.id)}">${hidden.has(it.id) ? 'Zobrazovat' : 'Skrýt inzerát'}</button>
  <a class="btn" href="https://mapy.cz/zakladni?x=${it.lon}&y=${it.lat}&z=17&source=coor&id=${it.lon}%2C${it.lat}" target="_blank" rel="noopener">Otevřít na Mapy.cz</a></div>
  </div></div>
  <div class="dgrid"><div><h3 style="margin:0 0 6px">Parametry</h3><table class="params">${params}</table><div class="desc">${esc(desc)}</div></div>
  <div><h3 style="margin:0 0 8px">Nabízí ${it.srcN > 1 ? it.srcN + ' servery' : 'server'}</h3><div class="srcs">${srcs}</div>${hist}
  ${META.demo ? '<p class="hist">Ukázkový inzerát – odkaz na původní nabídku doplní backend.</p>' : ''}
  <h3 style="margin:18px 0 0">Poloha</h3><div id="mini"></div></div></div>`;
  $('#mDet').classList.add('open'); $('#mDet').scrollTop = 0;
  if (WAT && !it.approx) waterNear(it).then(w => {
    const f = x => !x || x.d > 3.4 ? 'více než 3 km' + (WAT.src === 'ne' ? ' (přibližně)' : '') : (x.d < .02 ? 'přímo u pozemku' : fmtKm(x.d)) + (x.n ? ' – ' + esc(x.n) : '');
    const r1 = $('#wRow1 td:last-child'), r2 = $('#wRow2 td:last-child');
    if (r1) r1.innerHTML = f(w.tok); if (r2) r2.innerHTML = f(w.plocha);
  });
  if (ARE && ARE.src !== 'none' && !it.approx) arealyNear(it).then(r => {
    for (const k of ['z', 'p', 'j']) { const x = r[k], td = $(`#aRow${k} td:last-child`); if (!td) continue; td.innerHTML = !x || x.d > 3.4 ? 'více než 3 km' : `<b style="color:${x.d < .5 ? 'var(--coral)' : 'inherit'}">${x.d < .02 ? 'sousedí s pozemkem' : fmtKm(x.d)}</b> – ${esc(x.k)}${x.n ? ', ' + esc(x.n) : ''}` }
  });
  if (backend && it.descMore) fetch('api/listing/' + encodeURIComponent(it.id)).then(r => r.ok ? r.json() : null).then(full => { if (full?.desc) { it.desc = full.desc; delete it.descMore; const d = $('#detBox .desc'); if (d) d.textContent = full.desc } }).catch(() => { });
  setTimeout(() => {
    if (mini) mini.remove();
    mini = L.map('mini', { zoomControl: true, attributionControl: false, minZoom: 7, maxZoom: 19 }).setView([it.lat, it.lon], 14);
    if (baseMode === 'sat') satLayer().addTo(mini);
    baseLayers(mini, true); mini._mini = true; watLayers(mini); mini._are = areLayers(mini); roaLayers(mini); dopLayers(mini);
    polys.forEach(p => L.polygon(p, { color: resolveColor('--coral'), weight: 2, fillOpacity: .06, interactive: false }).addTo(mini));
    if (it.approx) { L.circle([it.lat, it.lon], { radius: 900, color: resolveColor(CATC[it.cat]), weight: 2, dashArray: '6 5', fillOpacity: .08 }).addTo(mini); mini.setZoom(13) }
    L.circleMarker([it.lat, it.lon], { radius: 9, color: '#fff', weight: 3, fillColor: resolveColor(CATC[it.cat]), fillOpacity: it.approx ? .4 : 1, pane: 'markerPane' }).addTo(mini);
  }, 30);
  drawListings();
}
function demoDesc(it) {
  const r = rng(it.seed * 7), p = a => a[Math.floor(r() * a.length)];
  const place = { samota: 'na samotě s výhledem do krajiny', okraj: 'na okraji obce v sousedství polí a luk', klidna: 'v klidné ulici s minimem provozu', centrum: 'v centru obce s dostupnou občanskou vybaveností', rusna: 'u frekventovanější silnice v dosahu služeb' }[it.place] || '';
  if (it.cat === 'pozemek') return `Nabízíme ${T.gen[it.sub] || 'pozemek'} o výměře ${nf.format(it.land)} m² v obci ${it.town}, ${place}. ${it.sub === 'stavebni' ? `Pozemek je dle územního plánu určen k výstavbě rodinného domu. ${it.util?.elektro ? 'Elektřina je na hranici pozemku.' : 'Přípojky budou nutné zřídit.'} ${it.util?.voda === 'vodovod' ? 'Obecní vodovod v ulici.' : 'Voda je možná ze studny.'}` : 'Vhodné jako investice nebo k rekreačnímu využití.'}\n\n${p(['Příjezd po zpevněné komunikaci.', 'Rovinatý terén, oslunění z jihu.', 'Mírně svažitý pozemek s výhledem.'])}`;
  return `Nabízíme ${(T.sub[it.sub] || '').toLowerCase() || 'nemovitost'} ${it.rooms ? 'o dispozici ' + it.rooms + ' ' : ''}s užitnou plochou ${it.area} m²${it.land ? ' na pozemku ' + nf.format(it.land) + ' m²' : ''}, který se nachází ${place}. ${T.cond[it.cond] ? 'Stav: ' + T.cond[it.cond].toLowerCase() + '.' : ''}\n\n${p(['Dům je podsklepený, s půdou využitelnou k dalšímu bydlení.', 'Světlé místnosti s okny do zahrady, kuchyně propojená s obývacím pokojem.', 'Prostorná zahrada s ovocnými stromy a místem na posezení.', 'Kvalitní okna, zateplená fasáda a nová střešní krytina.'])} ${(it.feat || []).includes('garaz') ? 'K domu patří garáž.' : ''} ${T.heat[it.heating] ? 'Vytápění: ' + T.heat[it.heating].toLowerCase() + '.' : ''}\n\n${p(['Prohlídky možné po dohodě.', 'V docházkové vzdálenosti škola, obchod a autobusová zastávka.', 'Okolí nabízí lesy a cyklostezky.'])}`;
}

/* ---------- oblíbené, skryté ---------- */
function toggleFav(id) { favs.has(id) ? favs.delete(id) : favs.add(id); store.set('favs', [...favs]); syncUI(); $$(`[data-fav="${CSS.escape(id)}"]`).forEach(b => { const on = favs.has(id); b.classList.toggle('on', on); if (!b.classList.contains('heart')) { b.classList.toggle('pri', on); b.textContent = on ? 'V oblíbených' : 'Přidat do oblíbených' } }); if (F.favOnly) apply(true) }
function toggleHide(id) { hidden.has(id) ? hidden.delete(id) : hidden.add(id); store.set('hidden', [...hidden]); closeAll(); apply(true); toast(hidden.has(id) ? 'Inzerát skryt – už se nebude zobrazovat' : 'Inzerát se opět zobrazuje') }

/* ---------- uložená hledání a reporty ---------- */
const api = async (method, path, body) => { const r = await fetch('api/' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); if (!r.ok) { const t = await r.text(); let m = t; try { m = JSON.parse(t).detail || t } catch (e) { } throw new Error(m) } return r.status === 204 ? null : r.json() };
async function loadSaved() { if (backend) { try { saved = await api('GET', 'searches') } catch (e) { } } saved.forEach(s => { s.filters = Object.assign(DEF(), s.filters || {}); s.polys = s.polys || []; s.active = s.active ?? true }); syncUI() }
async function persistSaved(item, del) {
  if (backend) {
    if (del) await api('DELETE', 'searches/' + item.id);
    else { const r = await api(item._new ? 'POST' : 'PUT', item._new ? 'searches' : 'searches/' + item.id, item); Object.assign(item, r) }
  }
  delete item._new; store.set('saved', saved); syncUI();
}
function filterSummary(f, pl) {
  const out = [];
  out.push(f.offer === 'prodej' ? 'Prodej' : 'Pronájem');
  out.push(f.cats.length ? f.cats.map(c => T.cat[c]).join(', ') : 'Vše');
  const r = (a, b, u) => a != null || b != null ? `${a != null ? 'od ' + nf.format(a) : ''} ${b != null ? 'do ' + nf.format(b) : ''} ${u}`.trim() : null;
  [r(f.pMin, f.pMax, 'Kč'), r(f.aMin, f.aMax, 'm²'), r(f.lMin, f.lMax, 'm² pozemku')].forEach(x => x && out.push(x));
  for (const [k, d] of [['subs', T.sub], ['place', T.place], ['pos', T.pos], ['cond', T.cond], ['feat', T.feat], ['util', T.util], ['popB', T.popB]]) if (f[k]?.length) out.push(f[k].map(v => d[v]).join(' / '));
  if (f.kraj?.length) out.push(f.kraj.join(', '));
  if (f.townMax) out.push(`město do ${f.townMax} km`);
  if (f.qMin) out.push(`klid min. ${f.qMin}`);
  if (f.exact) out.push('jen přesná poloha');
  if (pl?.length) out.push(pl.length === 1 ? 'zakreslená oblast' : pl.length + ' zakreslené oblasti');
  return out;
}
function openSave(edit) {
  const s = edit || { name: autoName(), email: store.get('email', ''), freq: 'daily', time: '07:00', onlyNew: true, drops: true, active: true };
  $('#saveBox').innerHTML = `<button class="x" data-close aria-label="Zavřít">×</button><form class="form" id="saveForm">
  <h2>${edit ? 'Upravit hledání' : 'Uložit hledání a posílat report'}</h2>
  <div class="fsum">${filterSummary(edit ? edit.filters : F, edit ? edit.polys : polys).map(x => `<span class="tag g">${esc(x)}</span>`).join('')}</div>
  <label>Název hledání<input class="fld" name="name" required value="${esc(s.name)}"></label>
  <label>E-mail pro report<input class="fld" name="email" type="email" required placeholder="vas@email.cz" value="${esc(s.email)}"></label>
  <label>Jak často<select class="fld" name="freq">${Object.entries(T.freq).map(([k, v]) => `<option value="${k}"${s.freq === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
  <label>Čas odeslání<input class="fld" name="time" type="time" value="${esc(s.time)}"><span class="hint2">Pro denní a týdenní report</span></label>
  <label class="chk"><input type="checkbox" name="onlyNew"${s.onlyNew ? ' checked' : ''}> Posílat jen nové inzeráty od posledního reportu</label>
  <label class="chk"><input type="checkbox" name="drops"${s.drops ? ' checked' : ''}> Upozornit i na zlevněné inzeráty</label>
  <div class="note">${backend ? 'Report odešle backend Hnízda podle nastavené frekvence.' : 'Hledání se uloží v tomto prohlížeči. E-maily odesílá backend Hnízda – po jeho spuštění hledání přenesete tlačítkem „Kopírovat pro backend“ v seznamu uložených hledání.'}</div>
  <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn pri" type="submit" style="flex:1;justify-content:center;height:46px">${edit ? 'Uložit změny' : 'Uložit hledání'}</button><button class="btn" type="button" id="bPrev" style="height:46px">Náhled e-mailu</button></div>
  <div id="prev"></div></form>`;
  $('#mSave').classList.add('open');
  $('#bPrev').onclick = () => { const fd = new FormData($('#saveForm')); $('#prev').innerHTML = mailPreview(fd.get('name'), edit ? edit.filters : F, edit ? edit.polys : polys) };
  $('#saveForm').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const o = edit || { id: 's' + Date.now().toString(36), filters: JSON.parse(JSON.stringify(F)), polys: JSON.parse(JSON.stringify(polys)), created: new Date().toISOString(), lastSent: null, _new: true };
    Object.assign(o, { name: fd.get('name'), email: fd.get('email'), freq: fd.get('freq'), time: fd.get('time'), onlyNew: !!fd.get('onlyNew'), drops: !!fd.get('drops'), active: o.active ?? true });
    store.set('email', o.email);
    if (!edit) saved.push(o);
    try { await persistSaved(o); closeAll(); toast(edit ? 'Hledání upraveno' : `Uloženo – report ${T.freq[o.freq].toLowerCase()} na ${o.email}`) } catch (err) { toast('Uložení se nepovedlo: ' + err.message) }
  };
}
function autoName() {
  const c = F.cats.length ? F.cats.map(c => T.cat[c]).join(' + ') : 'Nemovitosti';
  return `${c}${polys.length ? ' – vlastní oblast' : F.kraj.length ? ' – ' + F.kraj[0] : ''}${F.pMax ? ' do ' + (F.pMax / 1e6).toLocaleString('cs-CZ') + ' mil.' : ''}`;
}
function mailPreview(name, f, pl) {
  const items = ITEMS.filter(it => match(it, f, pl)).sort(SORTS.new).slice(0, 5);
  const total = ITEMS.filter(it => match(it, f, pl) && daysAgo(it) <= 1).length;
  return `<div class="mail" style="margin-top:6px"><div class="inner"><div class="mh"><b>Hnízdo · ${esc(name)}</b>${total} nových inzerátů za posledních 24 hodin</div>
  ${items.map(it => `<div class="mi">${art(it)}<div><b>${esc(title(it))}</b><br>${esc(it.town)}, okres ${esc(it.okres)}<br><b style="color:#0d5a49">${esc(fmtP(it))}</b>${it.drop ? ` <span style="color:#e0532b">−${it.drop} %</span>` : ''}<br><span style="color:#5a6862;font-size:12px">${(it.sources || []).map(s => T.src[s.s]?.[0]).join(', ')}</span></div></div>`).join('')}
  <div class="mf">Report podle uloženého hledání „${esc(name)}“. Odhlásit odběr nebo změnit frekvenci lze v aplikaci Hnízdo.</div></div></div>`;
}
function openSavedList() {
  const next = s => { if (!s.active) return 'Pozastaveno'; const [h, m] = (s.time || '07:00').split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); if (s.freq === 'instant') return 'Kontrola každé 2 hodiny'; if (d < new Date()) d.setDate(d.getDate() + 1); if (s.freq === 'weekly') while (d.getDay() !== 1) d.setDate(d.getDate() + 1); return 'Další report ' + d.toLocaleString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) };
  $('#listBox').innerHTML = `<button class="x" data-close aria-label="Zavřít">×</button><div class="form"><h2>Uložená hledání</h2>
  ${saved.length ? `<div class="slist">${saved.map((s, i) => `<div class="sitem"><div class="r1"><b>${esc(s.name)}</b><span class="tag ${s.active ? 'g' : ''}">${s.active ? T.freq[s.freq] : 'Vypnuto'}</span></div>
    <div class="fsum">${filterSummary(s.filters, s.polys).map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
    <div class="hint2" style="color:var(--muted);font-size:13px">${esc(s.email)} · ${esc(next(s))} · aktuálně ${ITEMS.filter(it => match(it, s.filters, s.polys || [])).length} inzerátů</div>
    <div class="acts"><button class="btn pri" data-run="${i}">Zobrazit výsledky</button><button class="btn" data-edit="${i}">Upravit</button><button class="btn" data-tog="${i}">${s.active ? 'Pozastavit' : 'Zapnout'}</button>${backend ? `<button class="btn" data-send="${i}">Poslat teď</button>` : ''}<button class="btn" data-del="${i}">Smazat</button></div></div>`).join('')}</div>
    ${backend ? '' : `<button class="btn" id="bCopy" style="justify-content:center">Kopírovat pro backend (JSON)</button>`}`
    : `<div class="empty"><b>Zatím žádné uložené hledání</b>Nastavte filtry nebo zakreslete oblast a klikněte na „Uložit hledání“.</div>`}</div>`;
  $('#mList').classList.add('open');
}

/* ---------- události ---------- */
function events() {
  $('#offerSeg').onclick = async e => { const b = e.target.closest('button'); if (!b || b.dataset.v === F.offer) return; F.offer = b.dataset.v; if (backend) await loadListings(); else apply() };
  $$('.fbar [data-cat]').forEach(b => b.onclick = () => { const c = b.dataset.cat; F.cats = F.cats.includes(c) ? F.cats.filter(x => x !== c) : [...F.cats, c]; apply() });
  $('#cProfile').onclick = () => {
    if (isProfile()) { F.cats = []; F.pos = []; F.place = []; F.qMin = 0 } else { F.cats = ['dum']; F.pos = ['samostatny']; F.place = ['okraj', 'klidna', 'samota']; sortBy = 'quiet' }
    apply(); toast(isProfile() ? 'Jen samostatné domy na okraji obce, v klidné části nebo na samotě' : 'Profil vypnut');
  };
  $('#cAll').onclick = openDrawer;
  const reset = () => { const o = F.offer; F = DEF(); F.offer = o; clearPolys(); $('#vpOnly').checked = false; apply() };
  $('#bReset').onclick = reset; $('#dReset').onclick = reset;
  $('#sort').onchange = e => { sortBy = e.target.value; apply() };
  $('#vpOnly').onchange = () => apply();
  $('#bClear').onclick = () => { clearPolys(); apply() };
  $('#bSave').onclick = () => openSave();
  $('#bSaved').onclick = openSavedList;
  $('#bSet').onclick = openSettings;
  $('#bFav').onclick = () => { F.favOnly = !F.favOnly; apply(); if (F.favOnly && !favs.size) toast('Zatím nemáte žádné oblíbené inzeráty – přidáte je srdíčkem') };
  $('#bMob').onclick = () => { $('#main').classList.toggle('showmap'); syncMob() };
  $('#ovl').onclick = closeAll;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawing) closeAll() });
  $$('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeAll() }));
  document.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-close]')) return closeAll();
    const fav = t.closest('[data-fav]'); if (fav) { e.stopPropagation(); return toggleFav(fav.dataset.fav) }
    const hid = t.closest('[data-hide]'); if (hid) return toggleHide(hid.dataset.hide);
    const chip = t.closest('[data-chip]'); if (chip) { renderChips.fns[+chip.dataset.chip](); return apply() }
    if (t.closest('#bMore')) { page++; return renderList() }
    if (t.closest('#eReset')) return $('#bReset').click();
    if (t.closest('#bReload')) { try { HEALTH = await (await fetch('api/health')).json() } catch (err) { } return loadListings() }
    const card = t.closest('.card'); if (card) return openDetail(card.dataset.id);
    const run = t.closest('[data-run]'); if (run) { const s = saved[+run.dataset.run]; F = Object.assign(DEF(), JSON.parse(JSON.stringify(s.filters))); polys = JSON.parse(JSON.stringify(s.polys || [])); renderPolys(); closeAll(); if (backend) await loadListings(); else apply(); if (polys.length) map.fitBounds(L.latLngBounds(polys.flat()).pad(.2)); return }
    const ed = t.closest('[data-edit]'); if (ed) { const s = saved[+ed.dataset.edit]; closeAll(); return openSave(s) }
    const tg = t.closest('[data-tog]'); if (tg) { const s = saved[+tg.dataset.tog]; s.active = !s.active; await persistSaved(s); return openSavedList() }
    const dl = t.closest('[data-del]'); if (dl) { const i = +dl.dataset.del, s = saved[i]; if (dl.dataset.sure) { saved.splice(i, 1); await persistSaved(s, true); return openSavedList() } dl.dataset.sure = 1; dl.textContent = 'Opravdu smazat?'; return }
    const sn = t.closest('[data-send]'); if (sn) { try { const r = await api('POST', 'searches/' + saved[+sn.dataset.send].id + '/send'); toast(r.sent ? 'Report odeslán' : 'Žádné nové inzeráty nebo chyba SMTP – viz log serveru') } catch (err) { toast('Odeslání selhalo') } return }
    if (t.closest('#bCopy')) { try { await navigator.clipboard.writeText(JSON.stringify(saved.map(({ _new, ...s }) => s), null, 2)); toast('Zkopírováno – vložte do backendu (soubor searches.json)') } catch (err) { toast('Kopírování prohlížeč nepovolil') } }
  });
  $('#cards').addEventListener('mouseover', e => { const c = e.target.closest('.card'); if (c && c.dataset.id !== hlMarker.last) { hlMarker.last = c.dataset.id; hlMarker(ITEMS.find(i => i.id === c.dataset.id)) } });
  $('#cards').addEventListener('mouseleave', () => { hlMarker.last = null; lyr.hl && lyr.hl.clearLayers() });
  $('#cards').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('card')) openDetail(e.target.dataset.id) });
  const themeObs = () => { if (!map) return; lyr.base.restyle(); renderPolys(); drawListings() };
  new MutationObserver(themeObs).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeObs);
}
function syncMob() { $('#bMob').textContent = $('#main').classList.contains('showmap') ? `Seznam (${nf.format(RES.length)})` : 'Zobrazit mapu'; map && map.invalidateSize() }

const dataTxt = (x, src) => !x?.available ? null : `${src}, ${x.kind === 'rucne' ? 'ručně aktualizováno' : 'výchozí data programu, stav k'} ${x.date ? new Date(x.date).toLocaleDateString('cs-CZ') : '?'}`;
const actTxt = st => Object.entries(st?.active || {}).map(([k, n]) => `${T.src[k]?.[0] || k} ${nf.format(n)}`).join(', ');
/* ---------- nastavení (jen při běhu se serverem) ---------- */
const SMTP_PRE = { seznam: ['smtp.seznam.cz', 465, 'ssl'], gmail: ['smtp.gmail.com', 587, 'starttls'], outlook: ['smtp-mail.outlook.com', 587, 'starttls'] };
function ghBox(site, h) {
  const tok = HNIZDO_GH.token(), r = site?.repo || '';
  return `<h3 style="margin:8px 0 0">Web na GitHubu</h3>
  <div class="note">Data aktualizovaná <b style="color:var(--ink)">${site?.built ? new Date(site.built).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '?'}</b>. Inzeráty stahuje GitHub sám každé 4 hodiny, pak se web obnoví.
    E-mailové reporty posílá GitHub po každém stažení na adresu z nastavení repozitáře (Secrets).
    <a href="https://github.com/${esc(r)}/actions" target="_blank" rel="noopener" style="color:var(--pine);font-weight:600">Průběh na GitHubu</a> ·
    <a href="https://github.com/${esc(r)}/settings/secrets/actions" target="_blank" rel="noopener" style="color:var(--pine);font-weight:600">E-mail (Secrets)</a></div>
  <label>Přístupový klíč GitHubu (pro ukládání z tohoto zařízení)<div style="display:flex;gap:8px"><input class="fld" id="ghTok" type="password" autocomplete="off" placeholder="${tok ? '•••••••• uložen v tomto prohlížeči' : 'github_pat_…'}"><button class="btn" type="button" id="bTok" style="height:42px">${tok ? 'Změnit' : 'Uložit'}</button></div>
  <span class="hint2">Bez klíče web jen zobrazuje. S klíčem z něj můžete ukládat hledání, měnit nastavení a spouštět stahování. Klíč zůstává jen v tomto prohlížeči.
  Vytvoříte ho na <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener" style="color:var(--pine)">github.com → Fine-grained token</a>: Repository access <b>Only select repositories → ${esc(r.split('/')[1] || 'hnizdo')}</b>, oprávnění <b>Contents</b> a <b>Actions</b>: Read and write.</span></label>
  ${tok ? '<button class="btn" type="button" id="bTokDel" style="justify-content:center">Odebrat klíč z tohoto prohlížeče</button>' : ''}
  <button class="btn" type="button" id="bTestGh" style="justify-content:center"${tok ? '' : ' disabled'}>Poslat zkušební e-mail (přes GitHub)</button>`;
}
function ghEvents(f) {
  $('#bTok').onclick = async () => {
    const v = $('#ghTok').value.trim(); if (!v) return toast('Vložte klíč');
    HNIZDO_GH.setToken(v);
    try { await HNIZDO_GH.check(); toast('Klíč ověřen a uložen v tomto prohlížeči'); openSettings() } catch (e) { HNIZDO_GH.setToken(''); toast(e.message) }
  };
  if ($('#bTokDel')) $('#bTokDel').onclick = () => { HNIZDO_GH.setToken(''); toast('Klíč odebrán'); openSettings() };
  $('#bTestGh').onclick = async () => { try { await HNIZDO_GH.dispatch('test-email'); toast('Spuštěno – e-mail přijde za 1–3 minuty') } catch (e) { toast(e.message) } };
}
function dogBox(m, ago) {
  const lnk = (u, t) => `<a href="https://reality.idnes.cz/s/${u}" target="_blank" rel="noopener" style="color:var(--pine);font-weight:600">${t}</a>`;
  const st = !m ? 'Schránka se zatím nekontrolovala.' : !m.on ? 'Schránka není nastavená – vyplňte odchozí e-mail (SMTP) nebo IMAP_HOST, IMAP_USER, IMAP_PASS.'
    : m.error ? `<span style="color:var(--coral)">${esc(m.error)}</span>`
    : `<b style="color:var(--ink)">Zapnuto</b> – schránka zkontrolována ${ago(m.last)}. ${m.lastMail ? `Poslední e-mail zpracován ${ago(m.lastMail)}, celkem uloženo ${nf.format(m.total || 0)} inzerátů.` : 'Zatím nepřišel žádný e-mail z iDNES.'}${m.lastMail && !m.total ? ' (Zatím přišlo jen potvrzení, čeká se na první nabídky.)' : ''}`;
  return `<div class="note">${st}${m?.unread ? ` <span style="color:var(--coral)">Z ${m.unread} zpráv se nepodařilo přečíst inzeráty.</span>` : ''}
    <ol style="margin:6px 0 0;padding-left:18px;line-height:1.55">
      <li>Otevřete výpis iDNES: ${lnk('prodej/domy/', 'domy a chaty')}, ${lnk('prodej/pozemky/', 'pozemky')}, a zužte hledání (kraj, cena).</li>
      <li>Nahoře u výsledků zapněte hlídacího psa a zadejte e-mail schránky, ze které Hnízdo posílá reporty. Pro domy a pozemky je potřeba každý zvlášť.</li>
      <li>Hnízdo schránku kontroluje při každém stahování, čte jen zprávy od idnes.cz a nic v ní nemění.</li>
    </ol>
    Poloha je u těchto inzerátů podle obce. Přesnou doplníte záložkou „Do Hnízda“ na detailu inzerátu.</div>`;
}
function bookmarklet() {
  const O = location.origin, U = new URL('import.html', location.href).href;
  return `javascript:(function(){var O='${O}',w=window.open('${U}','hnizdo','width=480,height=440');if(!w){alert('Povolte vyskakovací okna pro tuto stránku');return}var d={type:'hnizdo-import',url:location.href,html:document.documentElement.outerHTML},n=0,t=setInterval(function(){try{w.postMessage(d,O)}catch(e){}if(++n>60)clearInterval(t)},300);window.addEventListener('message',function(e){if(e.origin===O&&e.data==='hnizdo-ok')clearInterval(t)})})()`;
}
async function openSettings() {
  let st, h;
  try { [st, h] = await Promise.all([api('GET', 'settings'), api('GET', 'health')]); HEALTH = h } catch (e) { return toast('Nastavení se nepodařilo načíst') }
  const ago = t => t ? new Date(t).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
  const S = !!h.static, site = S ? await HNIZDO_GH.site() : null;
  const runs = Object.fromEntries((h.sources || []).map(r => [r.source, r]));
  const chk = (name, dict, cur) => Object.entries(dict).map(([k, v]) => `<label class="chk"><input type="checkbox" name="${name}" value="${k}"${cur.includes(k) ? ' checked' : ''}> ${esc(Array.isArray(v) ? v[0] : v)}</label>`).join('');
  $('#listBox').innerHTML = `<button class="x" data-close aria-label="Zavřít">×</button><form class="form" id="setForm">
  <h2>Nastavení</h2>
  <div class="note"><b style="color:var(--ink)">${nf.format(h.count || 0)} nemovitostí v databázi.</b> ${h.status?.running ? `Právě se stahuje: ${esc(actTxt(h.status))}.` : 'Stahování neběží – spustí se samo podle intervalu.'}</div>
  <table class="params"><tr><td>Server</td><td>Poslední běh · nalezeno / nových</td></tr>${Object.keys(T.src).map(k => { const r = runs[k]; return `<tr><td>${T.src[k][0]}</td><td>${r ? `${ago(r.finished)} · ${nf.format(r.found)} / ${nf.format(r.new)}${r.error ? (r.error.startsWith('zablokováno') ? ` <span style="color:var(--muted)" title="${esc(r.error)}">pozastaveno – server blokuje automatické stahování, další pokus za 6 h</span>` : ` <span style="color:var(--coral)" title="${esc(r.error)}">chyba: ${esc(r.error.slice(0, 160))}</span>`) : ''}` : 'zatím neběželo'}</td></tr>` }).join('')}</table>
  <button class="btn" type="button" id="bScrape" style="justify-content:center"${h.status?.running ? ' disabled' : ''}>${h.status?.running ? 'Stahování běží…' : 'Stáhnout nové inzeráty teď'}</button>
  <div class="note">Mapa dopravy: ${h.transport?.running ? `stahuje se – ${esc(h.transport.msg || 'OpenStreetMap')}…` : h.transport?.src && h.transport.src !== 'ne' ? `${esc(h.transport.note || h.transport.src)}${h.transport.src === 'osm-zenodo' ? ' (záloha Zenodo)' : ''}, ${h.transport.kind === 'rucne' ? 'ručně aktualizováno' : 'výchozí data programu, stav k'} ${h.transport.date ? new Date(h.transport.date).toLocaleDateString('cs-CZ') : '?'}` : 'zatím přibližná data'}${h.transport?.error && !h.transport?.running ? ` <span style="color:var(--coral)">– ${esc(h.transport.error.slice(0, 160))}</span>` : ''}
  ${h.transport?.check ? `<br>Kontrola dálnic podle seznamu ŘSD: ${Object.entries(h.transport.check).map(([r, k]) => `<span style="white-space:nowrap;${k < 1 ? 'color:var(--coral);font-weight:700' : ''}">${esc(r)} ${k < 1 ? 'chybí' : Math.round(k) + ' km'}</span>`).join(' · ')}` : ''} <button class="btn" type="button" id="bDop" style="height:32px;margin-left:6px"${h.transport?.running ? ' disabled' : ''}>Stáhnout aktuální</button></div>
  <div class="note">Vodstvo (řeky, potoky, rybníky): ${h.water?.running ? `stahuje se z ČÚZK – ${esc(h.water.msg || '')}…` : h.water?.available ? dataTxt(h.water, 'ČÚZK Data50') : 'zatím jen přibližně'}${h.water?.error && !h.water?.running ? ` <span style="color:var(--coral)">– ${esc(h.water.error.slice(0, 160))}</span>` : ''} <button class="btn" type="button" id="bVoda" style="height:32px;margin-left:6px"${h.water?.running ? ' disabled' : ''}>Stáhnout aktuální</button></div>
  <div class="note">Silnice I.–III. třídy: ${h.roads?.running ? `stahují se z ČÚZK – ${esc(h.roads.msg || '')}…` : h.roads?.available ? dataTxt(h.roads, 'ČÚZK Data50') : 'zatím nestaženo'}${h.roads?.error && !h.roads?.running ? ` <span style="color:var(--coral)">– ${esc(h.roads.error.slice(0, 160))}</span>` : ''} <button class="btn" type="button" id="bRoa" style="height:32px;margin-left:6px"${h.roads?.running ? ' disabled' : ''}>Stáhnout aktuální</button></div>
  <div class="note">Průmyslové a zemědělské areály, lomy, skládky: ${h.landuse?.running ? `stahují se z ČÚZK – ${esc(h.landuse.msg || '')}…` : h.landuse?.available ? dataTxt(h.landuse, 'ČÚZK ZABAGED') : 'zatím nestaženo'}${h.landuse?.error && !h.landuse?.running ? ` <span style="color:var(--coral)">– ${esc(h.landuse.error.slice(0, 160))}</span>` : ''} <button class="btn" type="button" id="bAre" style="height:32px;margin-left:6px"${h.landuse?.running ? ' disabled' : ''}>Stáhnout aktuální</button></div>
  <h3 style="margin:8px 0 0">Hlídací pes iDNES Reality</h3>
  ${dogBox(h.mail, ago)}
  <h3 style="margin:8px 0 0">Ruční import z iDNES Reality</h3>
  <div class="note">iDNES blokuje automatické stahování. Inzeráty, které si sami otevřete v prohlížeči, ale můžete do Hnízda poslat jedním klepnutím:
    <ol style="margin:6px 0 0;padding-left:18px;line-height:1.55">
      <li>Přetáhněte tlačítko <a class="btn" id="bmk" href="${esc(bookmarklet())}" style="display:inline-flex;padding:3px 10px;margin:0 2px;cursor:grab" title="Přetáhněte myší na lištu záložek">⤓ Do Hnízda</a> myší na lištu záložek prohlížeče (Ctrl+Shift+B ji zobrazí). Na telefonu: <button class="btn" type="button" id="bmkCopy" style="display:inline-flex;padding:3px 10px">Zkopírovat adresu záložky</button>, uložte si libovolnou stránku do záložek a v úpravě záložky vložte tuto adresu místo původní.</li>
      <li>Na <a href="https://reality.idnes.cz/s/prodej/domy/" target="_blank" rel="noopener" style="color:var(--pine);font-weight:600">reality.idnes.cz</a> si nastavte hledání (kraj, cena, typ) a seřaďte od nejnovějších.</li>
      <li>Na výpisu klikněte na záložku – uloží se všechny inzeráty ze stránky (poloha podle obce). Na detailu inzerátu se uloží úplné údaje i s přesnou polohou.</li>
    </ol>
    Funguje i pro eReality, RealityMix a České reality. Ze serveru se nic dalšího nestahuje – Hnízdo zpracuje jen stránku, kterou máte otevřenou.</div>
  ${S ? ghBox(site, h) : `
  <h3 style="margin:8px 0 0">Odchozí e-mail pro reporty</h3>
  <div class="presets" style="margin:0">${Object.keys(SMTP_PRE).map(k => `<button type="button" data-pre="${k}">${{ seznam: 'Seznam.cz', gmail: 'Gmail', outlook: 'Outlook.com' }[k]}</button>`).join('')}</div>
  <label>Server SMTP<input class="fld" name="smtp_host" value="${esc(st.smtp_host || '')}" placeholder="smtp.seznam.cz"></label>
  <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px"><label>Port<input class="fld" name="smtp_port" inputmode="numeric" value="${esc(st.smtp_port || 465)}"></label>
  <label>Zabezpečení<select class="fld" name="smtp_tls">${[['ssl', 'SSL'], ['starttls', 'STARTTLS'], ['none', 'Žádné']].map(([v, l]) => `<option value="${v}"${st.smtp_tls === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
  <label>Přihlašovací e-mail<input class="fld" name="smtp_user" type="email" value="${esc(st.smtp_user || '')}" placeholder="vas.email@seznam.cz"></label>
  <label>Heslo<input class="fld" name="smtp_pass" type="password" autocomplete="new-password" placeholder="${st.has_pass ? '•••••••• (uloženo – vyplňte jen při změně)' : 'heslo nebo heslo aplikace'}"><span class="hint2">U Gmailu a Seznamu s dvoufázovým ověřením použijte heslo pro aplikace. Ukládá se jen na tomto počítači.</span></label>
  <label>Zkušební e-mail poslat na<div style="display:flex;gap:8px"><input class="fld" id="testTo" type="email" value="${esc(store.get('email', '') || st.smtp_user || '')}"><button class="btn" type="button" id="bTest" style="height:42px">Odeslat</button></div></label>
`}
  <h3 style="margin:8px 0 0">Co stahovat</h3>
  <div class="opts" style="display:grid;gap:4px">${chk('categories', T.cat, st.categories || [])}</div>
  <div class="opts" style="display:grid;gap:4px">${chk('offers', { prodej: 'Prodej', pronajem: 'Pronájem' }, st.offers || [])}</div>
  <div class="opts" style="display:grid;gap:4px">${chk('sources', T.src, st.sources || [])}</div>
  <span class="hint2">České reality chrání web proti robotům, automatické stahování odmítají.</span>
  <h3 style="margin:8px 0 0">Kraje ke stahování</h3><span class="hint2" style="margin-top:-8px">Nic nezaškrtnuto = celá ČR. Méně krajů = mnohem rychlejší stahování.</span>
  <div class="opts" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:4px">${chk('regions', Object.fromEntries([...new Set(TOWNS.map(t => t[5]))].sort((x, y) => x.localeCompare(y, 'cs')).map(k => [k, k])), st.regions || [])}</div>
  <label>Stahovat inzeráty ne starší než<select class="fld" name="max_age">${[[7, 'týden'], [14, '2 týdny'], [30, 'měsíc'], [60, '2 měsíce'], [90, '3 měsíce']].map(([d, l]) => `<option value="${d}"${+st.max_age === d ? ' selected' : ''}>${l}</option>`).join('')}</select><span class="hint2">Kratší doba = rychlejší stahování. Starší inzeráty se ani nezobrazují.</span></label>
  <label>Stahovat každých<select class="fld" name="interval">${[60, 120, 240, 480, 1440].map(m => `<option value="${m}"${+st.interval === m ? ' selected' : ''}>${m < 1440 ? m / 60 + ' h' : '24 h'}</option>`).join('')}</select></label>
  <button class="btn pri" type="submit" style="justify-content:center;height:46px">Uložit nastavení</button></form>`;
  $('#mList').classList.add('open');
  const f = $('#setForm');
  if (S) { $$('#bRoa,#bAre,#bVoda,#bDop', f).forEach(b => b.remove()); f.interval?.closest('label')?.remove(); ghEvents(f) }
  $$('[data-pre]', f).forEach(b => b.onclick = () => { const [hst, p, t] = SMTP_PRE[b.dataset.pre]; f.smtp_host.value = hst; f.smtp_port.value = p; f.smtp_tls.value = t });
  const collect = () => { const fd = new FormData(f); return { ...(S ? {} : { smtp_host: fd.get('smtp_host').trim(), smtp_port: +fd.get('smtp_port') || 465, smtp_tls: fd.get('smtp_tls'), smtp_user: fd.get('smtp_user').trim(), smtp_pass: fd.get('smtp_pass'), smtp_from: fd.get('smtp_user').trim() }), categories: fd.getAll('categories'), offers: fd.getAll('offers'), sources: fd.getAll('sources'), interval: +fd.get('interval'), max_age: +fd.get('max_age'), regions: fd.getAll('regions') } };
  f.onsubmit = async e => { e.preventDefault(); try { await api('POST', 'settings', collect()); toast(S ? 'Nastavení uloženo na GitHub – projeví se při dalším stahování' : 'Nastavení uloženo'); closeAll() } catch (err) { toast('Uložení selhalo: ' + err.message) } };
  if ($('#bTest')) $('#bTest').onclick = async () => {
    const b = $('#bTest'); b.disabled = true; b.textContent = 'Odesílám…';
    try { await api('POST', 'settings', collect()); const r = await fetch('api/test-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: $('#testTo').value }) }); const j = await r.json(); toast(j.ok ? 'Zkušební e-mail odeslán – zkontrolujte schránku' : 'Nepodařilo se: ' + j.error) } catch (err) { toast('Odeslání selhalo') }
    b.disabled = false; b.textContent = 'Odeslat';
  };
  ($('#bRoa') || {}).onclick = async () => { await api('POST', 'silnice/refresh'); toast('Stahuji silnice I.–III. třídy z ČÚZK – trvá to několik minut'); closeAll() };
  ($('#bAre') || {}).onclick = async () => { await api('POST', 'arealy/refresh'); toast('Stahuji průmyslové a zemědělské areály z ČÚZK – trvá to několik minut'); closeAll() };
  ($('#bVoda') || {}).onclick = async () => { await api('POST', 'voda/refresh'); toast('Stahuji řeky, potoky a rybníky z ČÚZK – trvá to 5–15 minut'); closeAll() };
  ($('#bDop') || {}).onclick = async () => { await api('POST', 'doprava/refresh'); toast('Stahuji dálnice a železnice z OpenStreetMap – trvá to pár minut, pak obnovte stránku'); closeAll() };
  $('#bmkCopy').onclick = async () => { try { await navigator.clipboard.writeText(bookmarklet()); toast('Adresa záložky zkopírována') } catch (e) { toast('Kopírování prohlížeč nepovolil') } };
  $('#bmk').onclick = e => { e.preventDefault(); toast('Tlačítko přetáhněte myší na lištu záložek – použijete ho pak na stránce iDNES') };
  $('#bScrape').onclick = async () => { try { await api('POST', 'scrape') } catch (err) { return toast(err.message) } toast(S ? 'Stahování spuštěno na GitHubu – nové inzeráty se na webu objeví za 15–60 minut' : 'Stahování spuštěno – inzeráty budou přibývat'); closeAll(); HEALTH = await api('GET', 'health'); renderList() };
}

events(); setupDropdowns();
load().then(() => { setupSearch(); loadSaved(); syncMob() }).catch(e => { $('#cards').innerHTML = `<div class="empty"><b>Aplikaci se nepodařilo spustit</b>${esc(e.message)}</div>` });
}
