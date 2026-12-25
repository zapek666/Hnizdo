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
const ic = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const bz = c => `<i class="bz ${c}"></i>`;
const plur = (n, a, b, c) => `${nf.format(n)} ${n === 1 ? a : n > 1 && n < 5 ? b : c}`;
const inz = n => plur(n, 'inzerát', 'inzeráty', 'inzerátů');
const isMob = () => innerWidth < 960;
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
  freq: { daily: 'Každý den', weekly: 'Každé pondělí', instant: 'Hned po nalezení' }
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
let ITEMS = [], RES = [], META = {}, GEO = {}, TOWNS = [], BIG = [], PLACES = [];
let PLACE = null, view = store.get('view', 'split'), detId = null, vpB = null;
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
  $('#bSet').hidden = $('#tSet').hidden = !backend;
  const [cr, kraje, okresy, obce] = await Promise.all(['cr', 'kraje', 'okresy', 'obce'].map(n => getJSON('data/' + n + '.json')));
  GEO = { cr, kraje, okresy };
  TOWNS = obce.obce.map(t => [t[0], t[1], t[2], t[3], obce.okresy[t[4]], obce.kraje[t[5]], norm(t[0])]);
  BIG = TOWNS.filter(t => t[3] >= 5000);
  PLACES = TOWNS;
  // vesnice a osady (části obcí) – načtou se na pozadí a doplní do mapy i hledání; t[7] = obec, ke které patří
  getJSON('data/sidla.json').then(d => {
    const v = d.sidla.map(x => { const o = TOWNS[x[4]]; return [x[0], x[1], x[2], x[3], o[4], o[5], norm(x[0]), o[0]] });
    PLACES = [...TOWNS, ...v].sort((a, b) => b[3] * (b[7] ? 1 : 4) - a[3] * (a[7] ? 1 : 4));
    lyr.base?.upd();
  }).catch(() => { });
  setView(); initMap(); buildDrawer(); syncUI();
  await loadListings();
  openFromHash();
}
async function loadListings() {
  $('#rCount').textContent = 'Načítám inzeráty'; $('#rSub').innerHTML = '&nbsp;';
  $('#cards').innerHTML = Array(6).fill('<div class="sk" aria-hidden="true"><div></div><section><span></span><span></span><span></span></section></div>').join('');
  try {
    const d = backend ? await getJSON('api/listings?offer=' + F.offer) : await getJSON('data/listings.json');
    META = d; META._offer = F.offer;
    if (d.demo && d.generated) dayShift = Math.round((TODAY - new Date(d.generated + 'T00:00:00')) / 864e5);
    ITEMS = d.items.map(enrich);
    addTransportDist();
  } catch (e) { ITEMS = []; META = { error: String(e) } }
  apply();
}

/* ---------- vykreslení seznamu ---------- */
function apply(keepPage) {
  store.set('filters', F); store.set('polys', polys); store.set('sort', sortBy);
  if (map && !detId) vpB = map.getBounds();
  const bounds = $('#vpOnly').checked && vpB ? vpB : null;
  RES = ITEMS.filter(it => match(it, F, polys, { bounds })).sort(SORTS[sortBy]);
  if (!keepPage) page = 1;
  renderList(keepPage); renderChips(); syncUI(); drawListings();
}
const calmCls = q => q >= 75 ? 'hi' : q >= 50 ? 'md' : '';
const calmB = it => it.cat === 'byt' ? '' : it.q == null ? '<span title="Inzerát uvádí jen obec, okolí nejde posoudit">Poloha jen podle obce</span>'
  : `<span class="calm ${calmCls(it.q)}" title="Skóre klidného bydlení ze 100">${ic('tree')}Klid ${it.q}</span>`;
const heartB = it => `<button class="heart${favs.has(it.id) ? ' on' : ''}" data-fav="${esc(it.id)}" aria-pressed="${favs.has(it.id)}" aria-label="Oblíbené">${ic('heart')}</button>`;
const locTxt = it => esc(it.town) + (it.okres && it.okres !== it.town ? ', okres ' + esc(it.okres) : '');
const nb = t => t.replace(/(\d) (?=\d{3}|m²|m2|Kč|km)/g, '$1\u00a0');
const upTitle = it => { const t = title(it); return esc(nb(t.charAt(0).toUpperCase() + t.slice(1))) };
// obecný nadpis („Prodej rodinného domu 119 m²“) jen opakuje údaje pod ním → stačí druh; vlastní nadpis inzerenta zůstává
const ONE = { dum: 'Dům', pozemek: 'Pozemek', chata: 'Chata nebo chalupa', byt: 'Byt' };
const shortTitle = it => /^(prodej|pronájem|pronajem)\b.*\d\s*(m²|m2)/i.test(title(it)) || !it.title ? esc(it.cat === 'pozemek' && it.sub === 'stavebni' ? 'Stavební pozemek' : it.cat === 'pozemek' && it.sub === 'komercni' ? 'Komerční pozemek' : T.sub[it.sub] || ONE[it.cat]) : upTitle(it);
function card(it) {
  const d = daysAgo(it), srcs = it.sources || [], facts = [];
  if (it.area && it.cat !== 'pozemek') facts.push(`<b>${m2(it.area)}</b>`);
  if (it.land && it.cat !== 'byt') facts.push(it.cat === 'pozemek' ? `<b>${m2(it.land)}</b>` : `<span><b>${m2(it.land)}</b> pozemek</span>`);
  if (it.rooms && it.cat !== 'pozemek') facts.push(`<b>${esc(it.rooms)}</b>`);
  if (it.place) facts.push(`<span>${T.place[it.place]}</span>`);
  if (it.pos === 'radovy' || it.pos === 'blok') facts.push(`<span>${T.pos[it.pos]}</span>`);
  if (it.near && it.near.d && it.cat !== 'byt') facts.push(`<span>${esc(it.near.n)} ${it.near.d} km</span>`);
  return `<article class="card${hlId === it.id ? ' hl' : ''}" data-id="${esc(it.id)}" tabindex="0" aria-label="${esc(fmtP(it))}, ${upTitle(it)}, ${esc(it.town)}">
  <div class="pic">${pic(it)}<div class="badges"><span class="bdg${d <= 1 ? ' new' : ''}">${esc(ageTxt(d))}</span>${it.drop ? `<span class="bdg drop">−${it.drop} %</span>` : ''}</div>${heartB(it)}</div>
  <div class="bd">
    <div class="pr"><b>${esc(fmtP(it))}</b>${foreign(it) ? `<span>≈ ${esc(fmtP(it, true))} Kč</span>` : ''}${it.ppm && it.offer === 'prodej' ? `<span>${nf.format(it.ppm)} Kč/m²</span>` : ''}</div>
    <div class="ttl">${bz(it.cat)}<span>${shortTitle(it)}</span></div>
    <div class="loc">${locTxt(it)}</div>
    <div class="facts">${facts.join('')}</div>
    <div class="cf">${calmB(it)}<span>${esc((T.src[srcs[0]?.s] || ['?'])[0])}${srcs.length > 1 ? ` a ${plur(srcs.length - 1, 'další server', 'další servery', 'dalších serverů')}` : ''}</span></div>
  </div></article>`;
}
function renderList(keepScroll) {
  const n = RES.length, total = ITEMS.filter(i => i.offer === F.offer).length;
  $('#rCount').textContent = F.favOnly ? plur(n, 'oblíbený inzerát', 'oblíbené inzeráty', 'oblíbených inzerátů') : inz(n);
  const parts = [];
  if (polys.length) parts.push(polys.length === 1 ? 'V zakreslené oblasti' : `V ${polys.length} zakreslených oblastech`);
  if ($('#vpOnly').checked) parts.push(PLACE ? `${PLACE} a okolí` : 'Ve výřezu mapy');
  $('#rSub').textContent = parts.length ? parts.join(', ') : n < total ? `z ${nf.format(total)} k ${F.offer === 'prodej' ? 'prodeji' : 'pronájmu'}` : `k ${F.offer === 'prodej' ? 'prodeji' : 'pronájmu'} v celé republice`;
  let h = '';
  if (backend && HEALTH && !HEALTH.static && (HEALTH.status?.running || !ITEMS.length)) h += `<div class="info"><b>${HEALTH.status?.running ? 'Probíhá stahování inzerátů.' : 'Zatím tu nejsou žádné inzeráty.'}</b> ${HEALTH.status?.running ? `Zatím prošlo: ${esc(actTxt(HEALTH.status))}. Nové přibývají průběžně.` : 'Spusťte stahování v Nastavení.'} <button class="lk" id="bReload">Obnovit seznam</button></div>`;
  if (META.demo) h += `<div class="info"><b>Ukázková data.</b> ${nf.format(ITEMS.length)} vymyšlených inzerátů na skutečných místech, skutečné nabídky ukazuje spuštěná aplikace.</div>`;
  if (META.error) h += `<div class="empty"><b>Inzeráty se nepodařilo načíst</b>Zkontrolujte připojení k internetu a načtěte stránku znovu.<br><button class="btn" id="bReload">Načíst znovu</button></div>`;
  else if (!n) h += F.favOnly ? `<div class="empty"><b>Zatím nic oblíbeného</b>Klepněte na srdíčko u inzerátu, který vás zaujme. Najdete ho pak tady.<br><button class="btn" id="eFav">Zpět na všechny inzeráty</button></div>`
    : `<div class="empty"><b>Těmto filtrům nic neodpovídá</b>Uberte některý z filtrů nahoře, nebo zakreslete větší oblast.<br><button class="btn" id="eReset">Zrušit filtry</button></div>`;
  h += RES.slice(0, page * PER).map(card).join('');
  if (n > page * PER) h += `<button class="btn more" id="bMore">Zobrazit dalších ${Math.min(PER, n - page * PER)}</button>`;
  const c = $('#cards'), st = keepScroll || page > 1 ? c.scrollTop : 0;
  c.innerHTML = h; c.scrollTop = st;
  $('#dShow').textContent = n ? `Zobrazit ${inz(n)}` : 'Nic neodpovídá, uberte filtry';
  $('#mapCount').textContent = `Seznam (${nf.format(n)})`;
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
  if (polys.length) add(polys.length === 1 ? 'Zakreslená oblast' : `Oblasti: ${polys.length}`, () => { clearPolys() });
  const nAdv = ch.length;
  if ($('#vpOnly').checked) add(PLACE ? `${PLACE} a okolí` : 'Jen výřez mapy', () => { clearPlace() });
  renderChips.fns = ch.map(c => c[1]);
  $('#achips').innerHTML = ch.map((c, i) => `<button class="achip" data-chip="${i}" aria-label="Odebrat filtr ${esc(c[0])}">${esc(c[0])}${ic('x')}</button>`).join('') + (ch.length > 1 ? '<button class="achip all" id="cReset">Zrušit vše</button>' : '');
  $$('.nF').forEach(e => { e.textContent = nAdv; e.hidden = !nAdv });
}
function clearPlace() { PLACE = null; $('#vpOnly').checked = false; $('#q').value = '' }
const GROUPS = { g1: ['cats', 'subs', 'pMin', 'pMax', 'aMin', 'aMax', 'lMin', 'lMax', 'm2Max', 'rooms'], g2: ['place', 'pos', 'qMin', 'minZ', 'minP', 'minJ', 'minRail', 'minHwy', 'minR1'], g3: ['kraj', 'popB', 'townMax', 'exact'], g4: ['cond', 'constr', 'feat', 'util', 'heat', 'energy'], g5: ['text', 'age', 'drop', 'multi', 'src'] };
function syncUI() {
  const cnt = (el, n) => { el.textContent = n; el.hidden = !n };
  $$('#offerSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === F.offer); b.setAttribute('aria-pressed', b.dataset.v === F.offer) });
  $$('.fbar [data-cat]').forEach(b => { b.classList.toggle('on', F.cats.includes(b.dataset.cat)); b.setAttribute('aria-pressed', F.cats.includes(b.dataset.cat)) });
  const lab = (el, base, a, b, u, short) => { const on = a != null || b != null; el.classList.toggle('on', on); el.textContent = !on ? base : a != null && b != null ? `${short(a)}–${short(b)}${u}` : a != null ? `od ${short(a)}${u}` : `do ${short(b)}${u}` };
  const sp = v => v >= 1e6 ? (v / 1e6).toLocaleString('cs-CZ') + ' mil.' : v >= 1000 ? Math.round(v / 1000) + ' tis.' : String(v);
  lab($('#cPrice'), 'Cena', F.pMin, F.pMax, '', sp);
  lab($('#cArea'), 'Plocha domu', F.aMin, F.aMax, ' m²', nf.format);
  lab($('#cLand'), 'Pozemek', F.lMin, F.lMax, ' m²', nf.format);
  $('#cKraj').textContent = !F.kraj.length ? 'Kraj' : F.kraj.length === 1 ? F.kraj[0] : `Kraje: ${F.kraj.length}`; $('#cKraj').classList.toggle('on', !!F.kraj.length);
  $('#cProfile').classList.toggle('on', isProfile());
  $('#sort').value = sortBy;
  cnt($('#nFav'), favs.size); cnt($('#nFavM'), favs.size); cnt($('#nSaved'), saved.length); cnt($('#nSavedM'), saved.length);
  $('#bFav').classList.toggle('on', F.favOnly);
  for (const [k, a, b] of [['price', 'pMin', 'pMax'], ['area', 'aMin', 'aMax'], ['land', 'lMin', 'lMax']]) {
    const ins = $$('#dd-' + k + ' input');
    if (document.activeElement !== ins[0]) ins[0].value = F[a] != null ? nf.format(F[a]) : '';
    if (document.activeElement !== ins[1]) ins[1].value = F[b] != null ? nf.format(F[b]) : '';
  }
  $$('.opt[data-k]').forEach(b => { const k = b.dataset.k, v = b.dataset.v, cur = F[k], on = Array.isArray(cur) ? cur.includes(v) : String(cur) === v || (cur === true && v === 'true'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on) });
  $$('#fBody input[data-num]').forEach(i => { if (document.activeElement !== i) i.value = F[i.dataset.num] != null ? nf.format(F[i.dataset.num]) : '' });
  const ft = $('#fText'); if (ft && document.activeElement !== ft) ft.value = F.text;
  for (const g in GROUPS) { const e = $('#n-' + g); if (e) cnt(e, GROUPS[g].reduce((n, k) => { const v = F[k]; return n + (Array.isArray(v) ? v.length : v ? 1 : 0) }, 0)) }
  syncTabs();
}
/* zobrazení: seznam + mapa / jen seznam / jen mapa; na telefonu záložky dole */
function setView(v) {
  if (v) { view = v; store.set('view', v) }
  $('#main').dataset.view = isMob() && view === 'list' ? 'split' : view;
  $$('#viewSeg button').forEach(b => { b.classList.toggle('on', b.dataset.view === view); b.setAttribute('aria-pressed', b.dataset.view === view) });
  syncTabs(); map && map.invalidateSize();
}
function syncTabs() {
  const cur = $('#main').dataset.view === 'map' ? 'map' : F.favOnly ? 'fav' : 'list';
  $$('#tabs button').forEach(b => { const on = b.dataset.tab === cur; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current') });
}

/* ---------- mapa ---------- */
const OKRAJ = Math.min(screen.width, screen.height) < 600 ? .12 : .3; // přesah pláten za okraj mapy, na telefonu menší kvůli paměti
let map, lyr = {}, drawing = false, UR = null;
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
    const thr = mini ? 0 : z < 7.75 ? 38000 : z < 8.5 ? 15000 : z < 9.25 ? 5000 : z < 9.75 ? 2000 : z < 10.25 ? 700 : z < 10.75 ? 250 : 0;
    const thrV = z < 11 ? Infinity : z < 11.5 ? 150 : z < 12 ? 40 : 0;          // vesnice a osady, které jsou částí obce
    const sz = m.getSize(), max = sz.x < 700 ? 140 : 320, S = b.getSouth(), N = b.getNorth(), W = b.getWest(), E = b.getEast();
    g.towns.clearLayers();
    const occ = [], out = [], free = q => !occ.some(o => !(q[2] < o[0] || q[0] > o[2] || q[3] < o[1] || q[1] > o[3]));
    for (const t of PLACES) {
      if (t[1] < S || t[1] > N || t[2] < W || t[2] > E) continue;
      const p = t[3]; if (p < (t[7] ? thrV : thr)) continue;
      const pt = m.latLngToContainerPoint([t[1], t[2]]);
      const cls = t[7] ? 't5' : p >= 90000 ? 't1' : p >= 15000 ? 't2' : p >= 2000 ? 't3' : 't4';
      const fs = { t1: 15, t2: 13, t3: 12, t4: 11.5, t5: 11 }[cls], w = t[0].length * fs * .56 + 4, h = fs + 1;
      // popisek nad bodem; když tam není místo, zkusí se pod ním, vpravo a vlevo
      const pos = [['n', -w / 2, -h - 4], ['s', -w / 2, 4], ['e', 6, -h / 2], ['w', -w - 6, -h / 2]]
        .find(o => free([pt.x + o[1], pt.y + o[2], pt.x + o[1] + w, pt.y + o[2] + h]));
      if (!pos) continue;
      occ.push([pt.x + pos[1], pt.y + pos[2], pt.x + pos[1] + w, pt.y + pos[2] + h], [pt.x - 3, pt.y - 3, pt.x + 3, pt.y + 3]);
      out.push([t, cls, pos[0]]);
      if (out.length >= max) break;
    }
    for (const [t, cls, o] of out) {
      L.marker([t[1], t[2]], { interactive: false, keyboard: false, zIndexOffset: -9000, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="tdot"></span><span class="tl ${cls} o${o}">${esc(t[0])}</span>` }) }).addTo(g.towns);
    }
  };
  g.upd = upd;
  m.on('zoomend moveend', upd); upd();
  return g;
}
function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: false, minZoom: innerWidth < 700 ? 5.75 : 6.5, maxZoom: 19, zoomSnap: .25, maxBounds: [[47.6, 10.8], [52, 20.2]], maxBoundsViscosity: .8, preferCanvas: true });
  map.fitBounds(CZB, { padding: [10, 10] });
  // po novém načtení stránky se mapa vrátí tam, kde byla (do 2 hodin)
  const po = store.get('poloha', null); if (po && Date.now() - po[3] < 72e5) map.setView([po[0], po[1]], po[2], { animate: false });
  const uloz = () => { const c = map.getCenter(); store.set('poloha', [+c.lat.toFixed(5), +c.lng.toFixed(5), map.getZoom(), Date.now()]) }; map.on('moveend', () => { clearTimeout(uloz.t); uloz.t = setTimeout(uloz, 300) });
  lyr.base = baseLayers(map);
  lyr.polys = L.layerGroup().addTo(map);
  lyr.items = L.layerGroup().addTo(map);
  lyr.hl = L.layerGroup().addTo(map);
  map.createPane('top').style.zIndex = 450;
  lyr.canvas = L.canvas({ padding: OKRAJ, pane: 'top' });
  let pt; map.on('moveend', () => { cancelAnimationFrame(pt); pt = requestAnimationFrame(() => { if ($('#vpOnly').checked && !detId) apply(); else drawListings() }) });
  map.on('click', () => { hidePeek(); $('#layers').classList.remove('open') }); map.on('dragstart', () => { if (PLACE) { PLACE = null; $('#q').value = '' } });
  $('#zIn').onclick = () => map.zoomIn(); $('#zOut').onclick = () => map.zoomOut(); $('#zCz').onclick = () => map.fitBounds(CZB);
  renderLegend();
  try {
    UR = window.Urad && Urad({ map, esc, nf, ic, store, norm, toast, plur, dop: () => DOP, TOWNS: () => TOWNS, sat: () => baseMode === 'sat', panel: renderLayerCtl, busy: () => probing || drawing || Date.now() - drawEnd < 400, probe: (la, lo) => openProbe(la, lo), stop: () => { if (drawing) setupDraw.setMode(false); if (probing) setupProbe.mode(false); hidePeek(); $('#layers').classList.remove('open') }, toMap: (la, lo, z) => {
      closeAll(); if (!docked()) { closeDetail(); setTimeout(() => { setView('map'); go() }, 80) } else go();
      function go() { const over = detId && $('#main').dataset.view === 'map' && docked() ? $('#listPane').offsetWidth : 0; map.setView([la, lo], z, { animate: false }); if (over) map.panBy([-over / 2, 0], { animate: false }); markProbe(la, lo) }
    } });
  } catch (e) { console.error(e) }
  setupProbe(); setupDraw(); renderPolys(); loadDoprava().then(loadSilnice).then(loadVoda).then(loadArealy).then(() => { setBase(baseMode, true); pollData() });
  $('#layers').addEventListener('click', e => { const b = e.target.closest('[data-base]'); if (b) setBase(b.dataset.base) });
  $('#bLayers').onclick = () => { const o = $('#layers').classList.toggle('open'); $('#bLayers').setAttribute('aria-expanded', o); hidePeek() };
  $('#layers').addEventListener('change', e => { if (e.target.dataset.ur) { UR.set(e.target.dataset.ur, e.target.checked); return renderLayerCtl() } const k = e.target.dataset.dop; if (!k) return; dopOn[k] = e.target.checked; store.set('dop', dopOn); lyr.dop && lyr.dop.restyle(); lyr.wat && lyr.wat.restyle(); lyr.are && lyr.are.restyle(); lyr.roa && lyr.roa.restyle() });
  new ResizeObserver(() => map.invalidateSize()).observe($('#map'));
}
function renderLegend() {
  $('#legend').textContent = `Hranice © ČÚZK, obce a vesnice © ČÚZK, GeoNames${DOP ? DOP.src === 'ne' ? ', doprava Natural Earth (přibližně)' : ', doprava ' + (DOP.note || '© OpenStreetMap') : ''}${WAT ? ', vodstvo ' + (WAT.note || '') : ''}${ARE && ARE.src !== 'none' ? ', areály ' + (ARE.note || '') : ''}${ROA && ROA.src !== 'none' ? ', silnice ' + (ROA.note || '') : ''}${baseMode === 'sat' ? ', letecké snímky © ČÚZK' : ''}`;
}
const onPin = it => isMob() ? showPeek(nearest(it), it.id) : openDetail(it.id, 'map');
function clusterMarker(g) {
  let la = 0, lo = 0; for (const it of g) { la += it.lat; lo += it.lon } la /= g.length; lo /= g.length;
  const s = g.length < 10 ? 30 : g.length < 100 ? 36 : g.length < 1000 ? 44 : 52, hl = hlId && g.some(i => i.id === hlId);
  const m = L.marker([la, lo], { zIndexOffset: hl ? 900 : 0, icon: L.divIcon({ className: '', iconSize: [s, s], iconAnchor: [s / 2, s / 2], html: `<div class="clu${hl ? ' hl' : ''}" style="width:${s}px;height:${s}px">${nf.format(g.length)}</div>` }) });
  m.on('click', () => {
    const bb = L.latLngBounds(g.map(i => [i.lat, i.lon]));
    // víc inzerátů na stejném místě (typicky střed obce) → nabídnout je kartami, dál přibližovat nemá smysl
    if (map.distance(bb.getNorthEast(), bb.getSouthWest()) < 40) return showPeek(g.slice(0, 40));
    map.fitBounds(bb.pad(.25), { maxZoom: Math.max(map.getZoom() + 1.5, 12) });
  });
  m.addTo(lyr.items);
}
function drawListings() {
  if (!map) return;
  lyr.items.clearLayers();
  const z = map.getZoom(), b = map.getBounds().pad(.15);
  const vis = RES.filter(it => b.contains([it.lat, it.lon])), grid = new Map(), pins = z >= 12 && vis.length <= 350;
  const cell = z >= 10 ? 40 : z >= 8.5 ? 54 : 72;
  for (const it of vis) {
    const p = pins ? null : map.latLngToLayerPoint([it.lat, it.lon]), k = pins ? it.lat.toFixed(4) + ':' + it.lon.toFixed(4) : Math.floor(p.x / cell) + ':' + Math.floor(p.y / cell);
    const g = grid.get(k); if (g) { g.push(it) } else grid.set(k, [it]);
  }
  for (const g of grid.values()) {
    if (g.length > 1) { clusterMarker(g); continue }
    const it = g[0];
    if (pins) {
      const m = L.marker([it.lat, it.lon], { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="pin${hlId === it.id ? ' hl' : ''}${it.approx ? ' apx' : ''}"${it.approx ? ' title="Přibližně, inzerát uvádí jen obec"' : ''}>${bz(it.cat)}${esc(it.price ? fmtP(it, true) : 'na dotaz')}</span>` }), riseOnHover: true, zIndexOffset: hlId === it.id ? 1000 : 0 });
      m.on('click', () => onPin(it)); m.on('mouseover', () => hlCard(it.id)); m.addTo(lyr.items);
    } else {
      const c = resolveColor(CATC[it.cat]), m = L.circleMarker([it.lat, it.lon], { renderer: lyr.canvas, pane: 'top', radius: isMob() ? 8 : 6.5, ...(it.approx ? { color: c, weight: 2.5, fillColor: '#fff', fillOpacity: 1 } : { color: '#fff', weight: 2, fillColor: c, fillOpacity: 1 }) });
      m.bindTooltip(`${esc(fmtP(it, true))}, ${esc(it.town)}`, { className: 'tt', direction: 'top', offset: [0, -6] });
      m.on('click', () => onPin(it)); m.on('mouseover', () => hlCard(it.id)); m.addTo(lyr.items);
    }
  }
}
/* náhledové karty nad mapou */
const nearest = it => { const b = map.getBounds(); return [it, ...RES.filter(x => x !== it && b.contains([x.lat, x.lon])).map(x => [km(it.lat, it.lon, x.lat, x.lon), x]).sort((a, c) => a[0] - c[0]).slice(0, 11).map(x => x[1])] };
function showPeek(list, id) {
  const p = $('#peek'); $('#layers').classList.remove('open');
  p.innerHTML = list.map(it => `<article class="pk" data-pk="${esc(it.id)}" tabindex="0"><div class="pic">${pic(it)}</div><div><b>${esc(fmtP(it))}</b><div class="ttl">${bz(it.cat)}<span>${shortTitle(it)}${it.cat !== 'pozemek' && it.area ? ' ' + nb(m2(it.area)) : it.land ? ' ' + nb(m2(it.land)) : ''}</span></div><div class="loc">${locTxt(it)}</div></div><button class="ib pkx" data-pkx aria-label="Zavřít náhled">${ic('x')}</button></article>`).join('');
  p.classList.add('on'); p.scrollLeft = 0; hlId = id || list[0].id; drawListings(); peekPos(true);
}
function hidePeek() { const p = $('#peek'); if (!p.classList.contains('on')) return; p.classList.remove('on'); p.innerHTML = ''; if (!detId) hlId = null; drawListings() }
function peekPos() {
  // karta uprostřed = zvýrazněný bod
  const p = $('#peek'); if (!p.classList.contains('on')) return;
  const mid = p.getBoundingClientRect().left + p.clientWidth / 2; let best = null, bd = 1e9;
  $$('.pk', p).forEach(c => { const r = c.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - mid); if (d < bd) { bd = d; best = c } });
  if (p.scrollLeft < 20) best = $('.pk', p);
  if (best && best.dataset.pk !== hlId) { hlId = best.dataset.pk; drawListings() }
}
function hlMarker(it) {
  lyr.hl.clearLayers(); if (!it) return;
  L.circleMarker([it.lat, it.lon], { radius: 13, color: resolveColor('--red'), weight: 3, fill: false, interactive: false, pane: 'top', renderer: lyr.canvas }).addTo(lyr.hl);
}
function hlCard(id) {
  $$('.card.hl').forEach(c => c.classList.remove('hl'));
  const c = $(`.card[data-id="${CSS.escape(id)}"]`); if (c) { c.classList.add('hl'); if (!isMob()) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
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
  const r = L.canvas({ pane: 'dop', padding: OKRAJ }), g = {};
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
  const lr = (k, on, sty, n, a) => `<label class="lr"><input type="checkbox" data-dop="${k}"${on ? ' checked' : ''}><i class="${a ? 'a' : ''}" style="${sty}"></i>${n}</label>`;
  let h = `<h4>Mapa</h4><div class="seg" id="baseSeg"><button type="button" data-base="vec" class="${baseMode === 'vec' ? 'on' : ''}">Kreslená</button><button type="button" data-base="sat" class="${baseMode === 'sat' ? 'on' : ''}">Letecká</button></div>`;
  if (busy.length) h += `<span class="lnote">Stahuje se z ČÚZK: ${esc(busy.join(', '))}. Vrstvy se doplní samy.</span>`;
  h += '<h5>Doprava</h5>' + Object.entries(DOPS).filter(([k]) => DOP[k].length).map(([k, s]) => lr(k, dopOn[k], `background:${s.c};${s.k ? `box-shadow:0 0 0 1.5px ${s.k}` : 'background:repeating-linear-gradient(90deg,#3b4248 0 5px,#fff 5px 9px);box-shadow:0 0 0 1px #3b4248'}`, s.n)).join('');
  if (ROA && ROA.src !== 'none') h += lr('roads', dopOn.roads, `background:${RS[1].c};box-shadow:0 0 0 1px ${RS[1].k}`, 'Silnice I. až III. třídy');
  if (WAT) h += '<h5>Voda</h5>' + lr('tok', dopOn.tok, `background:${WS.line}`, 'Řeky a potoky') + lr('plocha', dopOn.plocha, `background:${WS.fill};box-shadow:0 0 0 1px ${WS.edge}`, 'Rybníky a jezera', 1);
  if (ARE && ARE.src !== 'none') h += '<h5>Rušivé stavby</h5>' + Object.entries(AGS).map(([k, s]) => lr('ar' + k, dopOn['ar' + k], `background:${s.f};box-shadow:0 0 0 1.5px ${s.c}`, s.n, 1)).join('') + '<span class="lnote">Areály, potoky a menší silnice se ukážou po přiblížení.</span>';
  if (DOP.src === 'ne' || DOP.railSrc === 'ne' || WAT?.src === 'ne' || ARE?.src === 'none') h += '<span class="lnote">Náhled má jen přibližnou mapu. Přesná data ČÚZK jsou ve spuštěné aplikaci.</span>';
  if (UR) h += '<h4 class="uh">Úřední mapy</h4>' + UR.panel();
  const top = $('#layers').scrollTop; $('#layers').innerHTML = h; $('#layers').scrollTop = top;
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
  const r = L.canvas({ pane: 'roa', padding: OKRAJ }), g = { r, det: L.layerGroup(), _m: m };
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
      lyr.sat.on('tileerror', () => { bad++; if (bad >= 4 && !ok) { toast(backend ? 'Letecké snímky se nepodařilo načíst, zkontrolujte připojení' : 'Letecké snímky fungují jen ve spuštěné aplikaci'); setBase('vec') } });
    }
    lyr.sat.addTo(map);
    lyr.base.cr.setStyle({ fillOpacity: 0 }); lyr.base.kraje.setStyle({ color: '#ffffff', opacity: .7 }); lyr.base.okresy.setStyle({ color: '#ffffff', opacity: .45 });
  } else {
    lyr.sat && lyr.sat.remove();
    lyr.base.restyle(); lyr.base.cr.setStyle({ fillOpacity: 1 }); lyr.base.kraje.setStyle({ opacity: .6 }); lyr.base.okresy.setStyle({ opacity: .35 });
  }
  document.documentElement.classList.toggle('sat', mode === 'sat'); UR && UR.refresh();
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
  const r = L.canvas({ pane: 'are', padding: OKRAJ }), g = { r, main: {}, det: {} };
  const mk = (list, k) => L.polygon(list.map(x => flat2ll(x.c)), { renderer: r, pane: 'are', color: AGS[k].c, weight: 1.2, fillColor: AGS[k].f, fillOpacity: 1, interactive: false });
  for (const k in AGS) { g.main[k] = mk(ARE.areas.filter(x => x.g === k), k); g.det[k] = L.layerGroup() }
  g.mk = mk;
  g.restyle = () => { for (const k in AGS) { if (dopOn['ar' + k] && m.getZoom() >= 9.5) { g.main[k].addTo(m); g.det[k].addTo(m) } else { g.main[k].remove(); g.det[k].remove() } } };
  m.on('zoomend', g.restyle); g.restyle(); g._m = m;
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
  const r = L.canvas({ pane: 'voda', padding: OKRAJ }), g = { r };
  const wp = l => L.polygon(l.map(x => flat2ll(x.c)), { renderer: r, pane: 'voda', color: WS.edge, weight: .7, fillColor: WS.fill, fillOpacity: .9, interactive: false });
  g.areas = wp(WAT.areas.filter(x => !(x.ha < 150))); g.areas2 = wp(WAT.areas.filter(x => x.ha < 150));
  // na mapě celé republiky jen velké řeky, ostatní toky po přiblížení
  const BIGR = /^(Labe|Vltava|Morava|Ohře|Berounka|Sázava|Dyje|Svratka|Jihlava|Odra|Lužnice|Otava|Jizera|Orlice|Tichá Orlice|Divoká Orlice|Opava|Bečva|Ostravice|Olše|Mže|Úhlava|Svitava|Chrudimka|Ploučnice|Želivka|Malše|Moravice)$/;
  g.big = L.polyline(WAT.lines.filter(x => WAT.src === 'ne' || BIGR.test(x.n || '')).map(x => flat2ll(x.c)), { renderer: r, pane: 'voda', color: WS.line, weight: 1.2, opacity: .8, interactive: false, lineCap: 'round' });
  g.lines = L.polyline(WAT.lines.map(x => flat2ll(x.c)), { renderer: r, pane: 'voda', color: WS.line, weight: 1.2, interactive: false, lineCap: 'round' });
  g.detail = L.layerGroup();
  g.restyle = () => {
    const z = m.getZoom();
    g.lines.setStyle({ weight: z < 12 ? 1.6 : 2.6, opacity: .95 }); g.big.setStyle({ weight: z < 7.5 ? 1.2 : 1.8 });
    dopOn.plocha ? g.areas.addTo(m) : g.areas.remove();
    dopOn.plocha && z >= 9 ? g.areas2.addTo(m) : g.areas2.remove();
    dopOn.tok && z >= 9 ? g.lines.addTo(m) : g.lines.remove(); dopOn.tok && z < 9 ? g.big.addTo(m) : g.big.remove();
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
/* „Prověřit místo“: klepnutí kamkoli do mapy ukáže, co o něm vědí úřední mapy */
let probing = false, probeMk = null, drawEnd = 0;
function markProbe(la, lo) { probeMk && probeMk.remove(); probeMk = L.circleMarker([la, lo], { pane: 'markerPane', radius: 9, color: '#fff', weight: 3, fillColor: '#16232e', fillOpacity: 1, interactive: false }).addTo(map) }
function openProbe(lat, lng) { markProbe(lat, lng); $('#listBox').className = 'mbox'; $('#listBox').innerHTML = `${mhead('Prověrka místa')}<div class="mbody"><div id="urBox"></div></div>`; openModal('#mList'); UR.mount($('#urBox'), lat, lng) }
function setupProbe() {
  const h = $('#hint'), txt = h.textContent;
  const mode = on => { probing = on; $('#bProbe').classList.toggle('on', on); $('#bProbe').setAttribute('aria-pressed', on); h.textContent = on ? 'Klepněte na místo, které chcete prověřit' : txt; h.classList.toggle('on', on); map.getContainer().style.cursor = on ? 'crosshair' : ''; if (on) { hidePeek(); $('#layers').classList.remove('open') } };
  setupProbe.mode = mode;
  if (!UR) { $('#bProbe').hidden = $('#bParc').hidden = true; return }
  $('#bProbe').onclick = () => { if (drawing) setupDraw.setMode(false); if (probeMk) { probeMk.remove(); probeMk = null } mode(!probing) };
  map.on('click', e => { if (!probing) return; drawEnd = Date.now(); mode(false); openProbe(e.latlng.lat, e.latlng.lng) });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && probing) mode(false) });
}
function setupDraw() {
  const el = map.getContainer(); let pts = null, line = null;
  const setMode = on => {
    if (drawing && !on) drawEnd = Date.now(); drawing = on; $('#bDraw').classList.toggle('on', on); $('#hint').classList.toggle('on', on);
    $('#drawLbl').textContent = on ? 'Zrušit' : polys.length ? 'Přidat oblast' : isMob() ? 'Zakreslit' : 'Zakreslit oblast'; if (on) { hidePeek(); $('#layers').classList.remove('open') }
    el.style.cursor = on ? 'crosshair' : ''; el.style.touchAction = on ? 'none' : '';
    if (on) { map.dragging.disable(); map.doubleClickZoom.disable(); map.boxZoom.disable() } else { map.dragging.enable(); map.doubleClickZoom.enable(); map.boxZoom.enable() }
  };
  setupDraw.setMode = setMode;
  $('#bDraw').onclick = () => { if (probing) setupProbe.mode(false); setMode(!drawing) };
  el.addEventListener('pointerdown', e => {
    if (!drawing || e.button > 0) return;
    e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
    pts = [map.mouseEventToLatLng(e)];
    line = L.polyline(pts, { color: resolveColor('--red'), weight: 3, interactive: false, pane: 'top', renderer: lyr.canvas }).addTo(map);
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
      if (a > 18) { polys.push(ring); renderPolys(); apply(); toast(`Oblast zakreslena, uvnitř ${RES.length === 1 ? 'je' : 'je'} ${inz(RES.length)}`) }
    }
    pts = null; setMode(false);
  };
  el.addEventListener('pointerup', end, true); el.addEventListener('pointercancel', end, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drawing) { pts = null; line && line.remove(); setMode(false) } });
}
function renderPolys() {
  lyr.polys.clearLayers();
  const c = resolveColor('--red');
  polys.forEach((p, i) => {
    L.polygon(p, { color: c, weight: 2.5, fillColor: c, fillOpacity: .09, interactive: false, smoothFactor: 1, pane: 'top', renderer: lyr.canvas }).addTo(lyr.polys);
    const top = p.reduce((a, b) => b[0] > a[0] ? b : a);
    L.marker(top, { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<span class="pdel" title="Smazat tuto oblast">×</span>` }) }).on('click', () => { polys.splice(i, 1); renderPolys(); apply() }).addTo(lyr.polys);
  });
  $('#bClear').hidden = !polys.length;
  setupDraw.setMode && setupDraw.setMode(false);
}
function clearPolys() { polys = []; renderPolys() }

/* ---------- hledání obce ---------- */
function setupSearch() {
  const q = $('#q'), ac = $('#ac'); let sel = 0, hits = [];
  const show = () => {
    const s = norm(q.value.trim()); if (s.length < 2) { ac.classList.remove('open'); return }
    hits = [];
    // přesný název, pak začátek názvu, pak kdekoli uvnitř; obce mají přednost před vesnicemi stejného jména
    for (const t of PLACES) { const k = t[6] === s ? 0 : t[6].startsWith(s) ? 1 : t[6].includes(s) ? 2 : 3; if (k < 3) hits.push([k, t]) }
    const okr = [...new Set(TOWNS.map(t => t[4]))].filter(o => norm(o).startsWith(s)).slice(0, 2);
    hits.sort((a, b) => a[0] - b[0]);
    hits = [...hits.slice(0, 8), ...okr.map(o => ['okres', o])];
    sel = 0;
    ac.innerHTML = hits.map((h, i) => h[0] === 'okres' ? `<button data-i="${i}" class="${i === sel ? 'on' : ''}"><span>Okres ${esc(h[1])}</span><small>celý okres</small></button>`
      : `<button data-i="${i}" class="${i === sel ? 'on' : ''}"><span>${esc(h[1][0])}</span><small>${h[1][7] ? `část obce ${esc(h[1][7])}, okres ${esc(h[1][4])}` : h[1][4] !== h[1][0] ? 'okres ' + esc(h[1][4]) : nf.format(h[1][3]) + ' obyvatel'}</small></button>`).join('') || '<button disabled><span>Takové místo neznáme</span><small>zkuste jiný název</small></button>';
    ac.classList.add('open');
  };
  const go = i => {
    const h = hits[i]; if (!h) return; ac.classList.remove('open');
    if (h[0] === 'okres') {
      const f = GEO.okresy.features.find(x => x.properties.name === h[1]);
      if (f) { map.fitBounds(L.geoJSON(f).getBounds(), { padding: [20, 20], animate: false }); flash(L.geoJSON(f).getLayers()[0].getLatLngs()) }
      q.value = 'Okres ' + h[1];
    } else {
      const t = h[1]; q.value = t[0];
      map.setView([t[1], t[2]], t[3] > 300000 ? 11 : t[3] > 50000 ? 11.5 : t[7] ? 12.75 : 12, { animate: false });
      const pulse = L.circleMarker([t[1], t[2]], { radius: 28, color: resolveColor('--link'), weight: 3, fillOpacity: .08, interactive: false }).addTo(map);
      setTimeout(() => pulse.remove(), 2600);
    }
    PLACE = q.value; $('#vpOnly').checked = true; q.blur(); closeDetail(); apply();
  };
  const flash = ll => { const p = L.polygon(ll, { color: resolveColor('--link'), weight: 3, fill: false, interactive: false }).addTo(map); setTimeout(() => p.remove(), 2600) };
  q.addEventListener('input', () => { if (!q.value && PLACE) { clearPlace(); map.fitBounds(CZB); apply() } show() }); q.addEventListener('focus', () => { q.select(); show() });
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
    $('.presets', box).innerHTML = pre[k].map((p, i) => `<button data-i="${i}">${p[2]}</button>`).join('') + '<button data-i="x">Bez omezení</button>';
    $('.presets', box).onclick = e => { const bt = e.target.closest('button'); if (!bt) return; const p = bt.dataset.i === 'x' ? [null, null] : pre[k][bt.dataset.i]; F[a] = p[0]; F[b] = p[1]; apply(); closeDD() };
    $$('input', box).forEach((inp, i) => {
      inp.addEventListener('input', () => { F[i ? b : a] = parseNum(inp.value); clearTimeout(inp.t); inp.t = setTimeout(() => apply(), 350) });
      inp.addEventListener('blur', () => { inp.value = F[i ? b : a] != null ? nf.format(F[i ? b : a]) : '' });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { apply(); closeDD() } });
    });
  }
  let open = null;
  const priceHist = () => {
    // rozložení cen nabídek, které vyhovují ostatním filtrům
    const f = { ...F, pMin: null, pMax: null }, pr = ITEMS.filter(it => it.price && match(it, f)).map(it => it.price), top = F.offer === 'prodej' ? 16e6 : 6e4, N = 32, b = Array(N).fill(0);
    pr.forEach(v => b[Math.min(N - 1, Math.floor(v / top * N))]++);
    const mx = Math.max(1, ...b); $('#pHist').innerHTML = b.map((n, i) => `<i style="height:${Math.max(3, n / mx * 100)}%" class="${(F.pMin == null || (i + 1) * top / N > F.pMin) && (F.pMax == null || i * top / N < F.pMax) ? 'in' : ''}"></i>`).join('');
  };
  setupDropdowns.hist = () => open && open.id === 'dd-price' && priceHist();
  const closeDD = setupDropdowns.close = () => { $$('.dd').forEach(d => d.classList.remove('open')); open = null };
  $$('[data-dd]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); const d = $('#dd-' + b.dataset.dd);
    if (open === d) return closeDD(); closeDD();
    const r = b.getBoundingClientRect(); d.style.top = (r.bottom + 8) + 'px'; d.classList.add('open'); open = d; if (b.dataset.dd === 'price') priceHist();
    d.style.left = Math.max(8, Math.min(r.left, innerWidth - d.offsetWidth - 8)) + 'px'; if (!isMob()) $('input', d)?.focus();
  }));
  document.addEventListener('click', e => { if (open && !open.contains(e.target)) closeDD() });
  $('#fbar').addEventListener('scroll', closeDD);
}
function buildDrawer() {
  const sec = (t, p, html) => `<div class="fs"><h4>${t}</h4>${p ? `<p>${p}</p>` : ''}${html}</div>`;
  const opts = (k, dict, mark) => `<div class="opts">${Object.entries(dict).map(([v, l]) => `<button class="opt" data-k="${k}" data-v="${esc(v)}">${mark ? bz(v) : ''}${esc(Array.isArray(l) ? l[0] : l)}</button>`).join('')}</div>`;
  const one = (k, vals, fn) => `<div class="opts">${vals.map(v => `<button class="opt" data-k="${k}" data-v="${v}">${fn(v)}</button>`).join('')}</div>`;
  const rng = (a, b, u) => `<div class="rng"><input data-num="${a}" inputmode="numeric" placeholder="od ${u}" aria-label="od ${u}"><input data-num="${b}" inputmode="numeric" placeholder="do ${u}" aria-label="do ${u}"></div>`;
  const grp = (id, t, open, html) => `<details class="fg"${open ? ' open' : ''}><summary>${t}<span class="n" id="n-${id}" hidden></span>${ic('down')}</summary>${html}</details>`;
  const kraje = [...new Set(TOWNS.map(t => t[5]))].sort((a, b) => a.localeCompare(b, 'cs')), kd = Object.fromEntries(kraje.map(k => [k, k]));
  const pick = l => Object.fromEntries(l.map(x => [x, T.sub[x]]));
  $('#krajOpts').innerHTML = opts('kraj', kd).replace(/^<div class="opts">|<\/div>$/g, '');
  $('#fBody').innerHTML =
    grp('g1', 'Nemovitost a cena', true,
      sec('Druh', '', opts('cats', T.cat, true)) +
      sec('Cena', '', rng('pMin', 'pMax', 'Kč')) +
      sec('Užitná plocha', '', rng('aMin', 'aMax', 'm²')) +
      sec('Plocha pozemku', '', rng('lMin', 'lMax', 'm²')) +
      sec('Dům nebo chata', '', opts('subs', pick([...T.subOf.dum, ...T.subOf.chata]))) +
      sec('Pozemek', '', opts('subs', pick(T.subOf.pozemek))) +
      sec('Počet pokojů', '', opts('rooms', T.rooms)) +
      sec('Cena za m²', '', '<input class="fld" data-num="m2Max" inputmode="numeric" placeholder="nejvýš Kč/m²" aria-label="nejvýš Kč/m²">')) +
    grp('g2', 'Klid a okolí', true,
      sec('Umístění v obci', '', opts('place', T.place)) +
      sec('Poloha domu', 'Samostatný dům nemá souseda za společnou zdí.', opts('pos', T.pos)) +
      sec('Skóre klidu', 'Vychází z umístění, polohy domu, velikosti pozemku a obce. Blízké areály, tratě a velké silnice ho snižují.', one('qMin', [0, 50, 60, 70, 80], v => v ? `od ${v}` : 'Libovolné')) +
      sec('Dál od rušivých staveb', 'Inzeráty s polohou jen podle obce se při výběru vynechají.', DIST.map(([k, n, vals]) => `<h5>${n}</h5>` + one(k, [null, ...vals], v => v == null ? 'Nevadí' : 'aspoň ' + fmtKm(v))).join(''))) +
    grp('g3', 'Místo', false,
      sec('Kraj', '', opts('kraj', kd)) +
      sec('Velikost obce', 'Počet obyvatel', opts('popB', T.popB)) +
      sec('Vzdálenost do města', 'Vzdušnou čarou k nejbližšímu městu nad 5 000 obyvatel', one('townMax', [null, 5, 10, 15, 20, 30], v => v ? 'do ' + v + ' km' : 'Nevadí')) +
      sec('Přesnost polohy', 'Část inzerátů uvádí jen obec. Na mapě jsou pak bílé a jejich okolí nejde posoudit.', '<div class="opts"><button class="opt" data-k="exact" data-v="true">Jen s přesnou polohou</button></div>')) +
    grp('g4', 'Stav a vybavení', false,
      sec('Stav', '', opts('cond', T.cond)) + sec('Konstrukce', '', opts('constr', T.constr)) +
      sec('Vybavení', 'Nemovitost musí mít vše, co vyberete.', opts('feat', T.feat)) +
      sec('Sítě', 'Nemovitost musí mít vše, co vyberete.', opts('util', T.util)) +
      sec('Vytápění', '', opts('heat', T.heat)) + sec('Energetická třída', '', opts('energy', Object.fromEntries('ABCDEFG'.split('').map(x => [x, x]))))) +
    grp('g5', 'Inzerát', false,
      sec('Slova v inzerátu', '', '<input class="fld" id="fText" placeholder="např. studna, výhled, les" aria-label="Slova v inzerátu">') +
      sec('Vloženo', '', opts('age', T.age)) +
      sec('Nabídka', '', '<div class="opts"><button class="opt" data-k="drop" data-v="true">Jen zlevněné</button><button class="opt" data-k="multi" data-v="true">Na více serverech</button></div>') +
      sec('Server', '', opts('src', T.src)));
  document.addEventListener('click', e => {
    const b = e.target.closest('.opt[data-k]'); if (!b) return;
    const k = b.dataset.k, v = b.dataset.v;
    if (Array.isArray(F[k])) F[k] = F[k].includes(v) ? F[k].filter(x => x !== v) : [...F[k], v];
    else if (k === 'drop' || k === 'multi' || k === 'exact') F[k] = !F[k];
    else if (k === 'townMax' || DIST.some(d => d[0] === k)) F[k] = v === 'null' ? null : +v;
    else F[k] = +v;
    apply();
  });
  $('#fText').addEventListener('input', e => { F.text = e.target.value.trim(); clearTimeout(e.target.t); e.target.t = setTimeout(() => apply(), 300) });
  $$('#fBody input[data-num]').forEach(i => {
    i.addEventListener('input', () => { F[i.dataset.num] = parseNum(i.value); clearTimeout(i.t); i.t = setTimeout(() => apply(), 350) });
    i.addEventListener('blur', () => { i.value = F[i.dataset.num] != null ? nf.format(F[i.dataset.num]) : '' });
  });
}
let lastFocus = null;
const openDrawer = () => { lastFocus = document.activeElement; $('#drawer').classList.add('open'); $('#ovl').classList.add('open'); $('#drawer [data-close]').focus({ preventScroll: true }) };
const openModal = id => { if (!$('.modal.open')) lastFocus = document.activeElement; $$('.modal').forEach(m => m.classList.remove('open')); $(id).classList.add('open'); $(id + ' [data-close]')?.focus({ preventScroll: true }) };
const closeAll = () => { const was = $('.modal.open,.drawer.open'); $('#drawer').classList.remove('open'); $('#ovl').classList.remove('open'); $$('.modal').forEach(m => m.classList.remove('open')); setupDropdowns.close(); if (was && lastFocus) { lastFocus.focus?.({ preventScroll: true }); lastFocus = null } };
const mhead = (t, extra = '') => `<div class="dh"><h2>${t}</h2>${extra}<button type="button" class="ib" data-close aria-label="Zavřít">${ic('x')}</button></div>`;

/* ---------- detail ---------- */
let mini = null, prevMap = null, prevView = null, prevScroll = 0;
const docked = () => !isMob();
/* detail má vlastní adresu (#i=…), takže funguje tlačítko Zpět i sdílení odkazu */
function openDetail(id, from) {
  if (!ITEMS.some(i => i.id === id)) return;
  const url = '#i=' + encodeURIComponent(id);
  try { detId ? history.replaceState({ d: 1 }, '', url) : history.pushState({ d: 1 }, '', url) } catch (e) { }
  showDetail(id, from);
}
function closeDetail() { if (!detId) return; try { if (history.state?.d) return history.back() } catch (e) { } try { history.replaceState(null, '', location.pathname + location.search) } catch (e) { } hideDetail() }
function openFromHash() { const m = location.hash.match(/^#i=(.+)/); if (!m) return; const id = decodeURIComponent(m[1]); if (ITEMS.some(i => i.id === id)) showDetail(id, 'link'); else toast('Tento inzerát už v nabídce není') }
window.addEventListener('popstate', () => { const m = location.hash.match(/^#i=(.+)/); if (m && ITEMS.some(i => i.id === decodeURIComponent(m[1]))) showDetail(decodeURIComponent(m[1])); else if (detId) hideDetail() });
function hideDetail() {
  const last = detId; detId = null; hlId = null; $('#detail').classList.remove('open'); $('#detail').innerHTML = '';
  if (mini) { mini.remove(); mini = null }
  if (prevView) { $('#main').dataset.view = prevView; prevView = null; map.invalidateSize(); $('#cards').scrollTop = prevScroll }
  if (prevMap) { map.setView(prevMap.c, prevMap.z, { animate: false }); prevMap = null }
  hlMarker(null); drawListings(); syncTabs();
  const c = $(`.card[data-id="${CSS.escape(last)}"]`); if (c) c.focus({ preventScroll: true });
}
function showDetail(id, from) {
  const it = ITEMS.find(i => i.id === id); if (!it) return;
  const first = !detId; detId = id; hlId = id; hlCard(id); hidePeek();
  if (docked()) {
    if (first && $('#main').dataset.view === 'list') { prevView = 'list'; prevScroll = $('#cards').scrollTop; $('#main').dataset.view = 'map'; map.invalidateSize() }
    const over = $('#main').dataset.view === 'map' ? $('#listPane').offsetWidth : 0;
    if (from !== 'map') {
      if (first) prevMap = { c: map.getCenter(), z: map.getZoom() };
      map.setView([it.lat, it.lon], Math.max(it.approx ? 12.5 : 14, first ? 0 : map.getZoom()), { animate: false }); if (over) map.panBy([-over / 2, 0], { animate: false });
    } else { const x = map.latLngToContainerPoint([it.lat, it.lon]).x; if (x < over + 60) map.panBy([x - over - 160, 0], { animate: false }) }
  }
  const row = (k, v) => v ? `<tr><td>${k}</td><td>${v}</td></tr>` : '';
  const u = it.util || {}, S0 = (it.sources || []).filter(s => /^https?:\/\//.test(s.url || '')), sn = s => (T.src[s] || [s])[0];
  const i = RES.findIndex(x => x.id === id), kf = [];
  if (it.area) kf.push(['Užitná plocha', m2(it.area)]); if (it.land) kf.push(['Pozemek', m2(it.land)]);
  if (it.rooms) kf.push(['Dispozice', esc(it.rooms)]); if (it.cond) kf.push(['Stav', T.cond[it.cond]]);
  if (it.pos && kf.length < 4) kf.push(['Poloha domu', T.pos[it.pos]]);
  const params = [
    row('Druh', esc(T.sub[it.sub] || it.sub || T.cat[it.cat])), row('Konstrukce', T.constr[it.constr] || ''), row('Poloha domu', T.pos[it.pos] || ''),
    row('Umístění v obci', (T.place[it.place] || '') + (it.place && it.placeSrc ? ` <span class="h2n">${it.placeSrc === 'odhad' ? 'odhad podle polohy' : 'z popisu'}</span>` : '')),
    row('Vytápění', T.heat[it.heating] || ''), row('Energetická třída', it.energy ? esc(it.energy) : ''),
    row('Voda', T.voda[u.voda] || ''), row('Odpad', T.odpad[u.odpad] || ''),
    row('Plyn', it.cat === 'byt' ? '' : u.plyn === true ? 'Ano' : u.plyn === false ? 'Ne' : ''), row('Elektřina', it.cat === 'byt' ? '' : u.elektro === true ? 'Ano' : u.elektro === false ? 'Ne' : ''),
    row('Vybavení', (it.feat || []).map(f => T.feat[f] || esc(f)).join(', ')),
    row('Vloženo', new Date(TODAY - daysAgo(it) * 864e5).toLocaleDateString('cs-CZ'))
  ].join('');
  const okoli = [
    row('Obec', `${esc(it.town)}${it.pop ? `, ${nf.format(it.pop)} obyvatel` : ''}`), row('Kraj', esc(it.kraj)),
    row('Nejbližší město', it.near ? (it.near.d ? `${esc(it.near.n)}, ${it.near.d} km` : esc(it.near.n)) : ''),
    it.approx ? '' : DOP ? row('Železnice', fmtKm(distTo(it, 'rail'))) + row('Dálnice', fmtKm(distTo(it, 'motorway'))) + (DOP.trunk.length ? row('Rychlostní silnice', fmtKm(distTo(it, 'trunk'))) : '') : '',
    !it.approx && it.dr1 !== undefined ? row('Silnice I. třídy', it.dr1 == null ? 'více než 3 km' : fmtKm(it.dr1)) : '',
    WAT && !it.approx ? '<tr id="wRow1"><td>Řeka nebo potok</td><td>…</td></tr><tr id="wRow2"><td>Rybník nebo jezero</td><td>…</td></tr>' : '',
    ARE && ARE.src !== 'none' && !it.approx ? '<tr id="aRowz"><td>Zemědělský areál</td><td>…</td></tr><tr id="aRowp"><td>Průmyslový areál</td><td>…</td></tr><tr id="aRowj"><td>Lom, skládka, čistírna</td><td>…</td></tr>' : ''
  ].join('');
  const quietSec = it.cat === 'byt' || it.approx ? '' : `<section class="sec"><div class="qhead"><span class="num">${it.q}</span><p><b>${it.q >= 75 ? 'Velmi klidné místo' : it.q >= 50 ? 'Celkem klidné místo' : 'Rušnější místo'}</b>Skóre klidu ze 100 bodů</p></div><div class="qbar ${it.q >= 75 ? '' : it.q >= 50 ? 'md' : 'lo'}"><u style="width:${it.q}%"></u></div>
    <table class="kv">${row('Umístění', T.place[it.place] || 'Neuvedeno')}${row('Dům', T.pos[it.pos] || 'Neuvedeno')}${penalties(it).map(([n, p, d]) => `<tr><td>${n}, ${fmtKm(d)}</td><td class="warn">−${p} bodů</td></tr>`).join('')}</table></section>`;
  const offers = (it.sources || []).map(s => { const inner = `<span>${esc(sn(s.s))}</span><span>${s.price ? nf.format(s.price) + ' Kč' : 'cena na dotaz'}${/^https?:/.test(s.url || '') ? ic('out') : ''}</span>`; return /^https?:\/\//.test(s.url || '') ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${inner}</a>` : `<div>${inner}</div>` }).join('');
  const hist = (it.priceHist || []).length > 1 ? `<section class="sec"><h3>Vývoj ceny</h3><table class="kv">${it.priceHist.map(h => row(new Date(h[0]).toLocaleDateString('cs-CZ'), nf.format(h[1]) + ' Kč')).join('')}</table></section>` : '';
  const desc = (it.desc || (META.demo ? demoDesc(it) : '')) + (it.descMore ? '…' : '');
  const cta = S0.length ? `<a class="btn pri big" href="${esc(S0[0].url)}" target="_blank" rel="noopener">Otevřít na ${esc(sn(S0[0].s))}${ic('out')}</a>` : '';
  $('#detail').innerHTML = `<div class="dtop"><button class="back" data-dclose>${ic('left')}Zpět</button>
    <span class="pos">${i >= 0 ? `${nf.format(i + 1)} z ${nf.format(RES.length)}` : ''}</span>
    <button class="ib" data-nav="-1" aria-label="Předchozí inzerát"${i > 0 ? '' : ' disabled'}>${ic('left')}</button><button class="ib" data-nav="1" aria-label="Další inzerát"${i >= 0 && i < RES.length - 1 ? '' : ' disabled'}>${ic('right')}</button>
    <button class="ib" data-share aria-label="Sdílet odkaz">${ic('share')}</button></div>
  <div class="dscr"><div class="pic">${pic(it)}${heartB(it)}</div>
  <div class="dmain"><div class="cprice">${esc(fmtP(it))}</div>
    <div class="sub">${foreign(it) ? `≈ ${nf.format(it.price)} Kč podle kurzu ČNB. ` : ''}${it.ppm && it.offer === 'prodej' ? `${nf.format(it.ppm)} Kč za m²` : ''}${it.drop ? ` <span class="drop">zlevněno o ${it.drop} %</span>` : ''}</div>
    <h2>${bz(it.cat)}<span>${upTitle(it)}</span></h2><div class="sub">${locTxt(it)}</div>
    ${kf.length ? `<div class="kf">${kf.slice(0, 4).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>` : ''}
    ${cta ? `<div class="cta">${cta}</div>` : ''}</div>
  ${it.approx ? '<section class="sec"><div class="note"><b>Přesnou polohu inzerát neuvádí.</b> Bod na mapě je ve středu obce, proto nejde posoudit klid, okolí ani úřední omezení. Zeptejte se inzerenta na parcelní číslo a místo pak prověřte v mapě.</div></section>' : quietSec}
  ${UR && !it.approx ? '<section class="sec"><h3>Prověrka místa</h3><div id="urDet"></div></section>' : ''}
  ${docked() ? '' : '<section class="sec"><h3>Na mapě</h3><div id="mini"></div></section>'}
  ${desc ? `<section class="sec"><h3>Popis</h3><div class="desc${desc.length > 520 ? ' cut' : ''}">${esc(desc)}</div>${desc.length > 520 ? '<button class="lk" data-more>Celý popis</button>' : ''}</section>` : ''}
  <section class="sec"><h3>Okolí</h3><table class="kv">${okoli}</table></section>
  <section class="sec"><h3>Podrobnosti</h3><table class="kv">${params}</table></section>
  <section class="sec"><h3>${it.srcN > 1 ? `Nabízí ${plur(it.srcN, 'server', 'servery', 'serverů')}` : 'Zdroj inzerátu'}</h3><div class="offers">${offers}</div>${META.demo ? '<p class="h2n">Ukázkový inzerát, odkaz na skutečnou nabídku tu není.</p>' : ''}</section>
  ${hist}
  <div class="dend"><a class="btn" href="https://mapy.cz/zakladni?x=${it.lon}&y=${it.lat}&z=17&source=coor&id=${it.lon}%2C${it.lat}" target="_blank" rel="noopener">Otevřít na Mapy.cz</a>
    <button class="btn" data-hide="${esc(it.id)}">${ic('hide')}${hidden.has(it.id) ? 'Znovu zobrazovat' : 'Skrýt inzerát'}</button></div></div>
  <div class="dcta"><button class="ib${favs.has(it.id) ? ' on' : ''}" data-fav="${esc(it.id)}" aria-label="Oblíbené">${ic('heart')}</button>${cta || `<a class="btn pri" href="https://mapy.cz/zakladni?x=${it.lon}&y=${it.lat}&z=17&source=coor&id=${it.lon}%2C${it.lat}" target="_blank" rel="noopener">Otevřít na Mapy.cz</a>`}</div>`;
  $('#detail').classList.add('open'); if (first) $('#detail').focus({ preventScroll: true });
  if ($('#urDet')) { $('#urDet').innerHTML = '<p class="usum busy">Prověřuji úřední mapy</p>'; setTimeout(() => { if (detId === id && $('#urDet')) UR.mount($('#urDet'), it.lat, it.lon) }, 600) }
  if (WAT && !it.approx) waterNear(it).then(w => {
    const f = x => !x || x.d > 3.4 ? 'více než 3 km' + (WAT.src === 'ne' ? ' (přibližně)' : '') : (x.d < .02 ? 'přímo u pozemku' : fmtKm(x.d)) + (x.n ? ', ' + esc(x.n) : '');
    const r1 = $('#wRow1 td:last-child'), r2 = $('#wRow2 td:last-child');
    if (detId === id && r1) { r1.innerHTML = f(w.tok); r2.innerHTML = f(w.plocha) }
  });
  if (ARE && ARE.src !== 'none' && !it.approx) arealyNear(it).then(r => {
    if (detId === id) for (const k of ['z', 'p', 'j']) { const x = r[k], td = $(`#aRow${k} td:last-child`); if (td) td.innerHTML = !x || x.d > 3.4 ? 'více než 3 km' : `<span class="${x.d < .5 ? 'warn' : ''}">${x.d < .02 ? 'sousedí s pozemkem' : fmtKm(x.d)}</span>, ${esc(x.k)}${x.n ? ', ' + esc(x.n) : ''}` }
  });
  if (backend && it.descMore) fetch('api/listing/' + encodeURIComponent(it.id)).then(r => r.ok ? r.json() : null).then(full => { if (full?.desc) { it.desc = full.desc; delete it.descMore; const d = $('#detail .desc'); if (d && detId === id) d.textContent = full.desc } }).catch(() => { });
  if (mini) { mini.remove(); mini = null }
  if ($('#mini')) setTimeout(() => {
    if (detId !== id || !$('#mini')) return;
    mini = L.map('mini', { zoomControl: false, attributionControl: false, minZoom: 7, maxZoom: 19, scrollWheelZoom: false, dragging: false, touchZoom: true }).setView([it.lat, it.lon], 14);
    if (baseMode === 'sat') satLayer().addTo(mini);
    baseLayers(mini, true); mini._mini = true; watLayers(mini); mini._are = areLayers(mini); roaLayers(mini); dopLayers(mini);
    polys.forEach(p => L.polygon(p, { color: resolveColor('--red'), weight: 2, fillOpacity: .06, interactive: false }).addTo(mini));
    if (it.approx) { L.circle([it.lat, it.lon], { radius: 900, color: resolveColor(CATC[it.cat]), weight: 2, dashArray: '6 5', fillOpacity: .08 }).addTo(mini); mini.setZoom(13) }
    L.circleMarker([it.lat, it.lon], { radius: 9, color: '#fff', weight: 3, fillColor: resolveColor(CATC[it.cat]), fillOpacity: it.approx ? .4 : 1, pane: 'markerPane' }).addTo(mini);
    mini.on('click', () => { closeDetail(); setTimeout(() => { setView('map'); map.setView([it.lat, it.lon], 14, { animate: false }); showPeek(nearest(it), it.id) }, 60) });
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
function toggleFav(id) { favs.has(id) ? favs.delete(id) : favs.add(id); store.set('favs', [...favs]); syncUI(); $$(`[data-fav="${CSS.escape(id)}"]`).forEach(b => { const on = favs.has(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on) }); if (F.favOnly) apply(true) }
function toggleHide(id) { hidden.has(id) ? hidden.delete(id) : hidden.add(id); store.set('hidden', [...hidden]); closeDetail(); setTimeout(() => apply(true), 80); toast(hidden.has(id) ? 'Inzerát je skrytý' : 'Inzerát se zase zobrazuje') }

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
  $('#saveBox').innerHTML = `<form class="mform" id="saveForm">${mhead(edit ? 'Upravit hledání' : 'Uložit hledání')}<div class="mbody">
  <p class="h2n">Nové inzeráty, které odpovídají těmto filtrům, vám budou chodit e-mailem.</p>
  <div class="tagl">${filterSummary(edit ? edit.filters : F, edit ? edit.polys : polys).map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
  <label class="fl">Název<input class="fld" name="name" required value="${esc(s.name)}"></label>
  <label class="fl">Posílat na e-mail<input class="fld" name="email" type="${HEALTH?.static ? 'text' : 'email'}" required placeholder="vas@email.cz" value="${esc(s.email)}"></label>
  <div class="two"><label class="fl">Jak často<select class="fld" name="freq">${Object.entries(T.freq).map(([k, v]) => `<option value="${k}"${s.freq === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
  <label class="fl">V kolik hodin<input class="fld" name="time" type="time" value="${esc(s.time)}"></label></div>
  <div><label class="chk"><input type="checkbox" name="onlyNew"${s.onlyNew ? ' checked' : ''}>Jen nové inzeráty od posledního e-mailu</label>
  <label class="chk"><input type="checkbox" name="drops"${s.drops ? ' checked' : ''}>Upozornit i na zlevněné</label></div>
  ${backend ? '' : '<div class="note">Hledání se uloží jen v tomto prohlížeči. E-maily posílá až spuštěná aplikace.</div>'}
  <div id="prev"></div></div><div class="mfoot"><button class="btn" type="button" id="bPrev">Ukázka e-mailu</button><button class="btn pri" type="submit">${edit ? 'Uložit změny' : 'Uložit hledání'}</button></div></form>`;
  openModal('#mSave');
  $('#bPrev').onclick = () => { const fd = new FormData($('#saveForm')); $('#prev').innerHTML = mailPreview(fd.get('name'), edit ? edit.filters : F, edit ? edit.polys : polys); $('#prev').scrollIntoView({ block: 'start' }) };
  $('#saveForm').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const o = edit || { id: 's' + Date.now().toString(36), filters: JSON.parse(JSON.stringify(F)), polys: JSON.parse(JSON.stringify(polys)), created: new Date().toISOString(), lastSent: null, _new: true };
    Object.assign(o, { name: fd.get('name'), email: fd.get('email'), freq: fd.get('freq'), time: fd.get('time'), onlyNew: !!fd.get('onlyNew'), drops: !!fd.get('drops'), active: o.active ?? true });
    store.set('email', o.email);
    if (!edit) saved.push(o);
    try { await persistSaved(o); closeAll(); toast(edit ? 'Změny jsou uložené' : 'Hledání je uložené') } catch (err) { toast('Uložení se nepovedlo: ' + err.message) }
  };
}
function autoName() {
  const c = F.cats.length ? F.cats.map(c => T.cat[c]).join(' + ') : 'Nemovitosti';
  return `${c}${polys.length ? ' – vlastní oblast' : F.kraj.length ? ' – ' + F.kraj[0] : ''}${F.pMax ? ' do ' + (F.pMax / 1e6).toLocaleString('cs-CZ') + ' mil.' : ''}`;
}
function mailPreview(name, f, pl) {
  const items = ITEMS.filter(it => match(it, f, pl)).sort(SORTS.new).slice(0, 5);
  const total = ITEMS.filter(it => match(it, f, pl) && daysAgo(it) <= 1).length;
  return `<div class="mail"><div class="inner"><div class="mh"><b>${esc(name)}</b>${plur(total, 'nový inzerát', 'nové inzeráty', 'nových inzerátů')} za posledních 24 hodin</div>
  ${items.map(it => `<div class="mi">${art(it)}<div><b>${esc(title(it))}</b><br>${esc(it.town)}, okres ${esc(it.okres)}<br><b>${esc(fmtP(it))}</b>${it.drop ? ` <span style="color:#d3232f">−${it.drop} %</span>` : ''}<br><span style="color:#5a6862;font-size:12px">${(it.sources || []).map(s => T.src[s.s]?.[0]).join(', ')}</span></div></div>`).join('')}
  </div></div>`;
}
function openSavedList() {
  const next = s => { if (!s.active) return 'Pozastaveno'; const [h, m] = (s.time || '07:00').split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); if (s.freq === 'instant') return 'E-mail přijde hned po nalezení'; if (d < new Date()) d.setDate(d.getDate() + 1); if (s.freq === 'weekly') while (d.getDay() !== 1) d.setDate(d.getDate() + 1); return 'Další e-mail přijde ' + d.toLocaleString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) };
  $('#listBox').className = 'mbox sm';
  $('#listBox').innerHTML = `${mhead('Uložená hledání')}<div class="mbody">${saved.length ? `<div>${saved.map((s, i) => `<div class="sitem"><div class="r1"><h3>${esc(s.name)}</h3><span class="state${s.active ? ' on' : ''}">${s.active ? 'Zapnuto' : 'Pozastaveno'}</span></div>
    <div class="tagl">${filterSummary(s.filters, s.polys).map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>
    <p class="h2n">Teď odpovídá ${inz(ITEMS.filter(it => match(it, s.filters, s.polys || [])).length)}. ${s.active ? esc(next(s)) + ' na ' + esc(s.email) + '.' : 'E-maily se neposílají.'}</p>
    <div class="opts"><button class="btn pri s" data-run="${i}">Zobrazit inzeráty</button><button class="btn s" data-edit="${i}">Upravit</button><button class="btn s" data-tog="${i}">${s.active ? 'Pozastavit' : 'Zapnout'}</button>${backend ? `<button class="btn s" data-send="${i}">Poslat teď</button>` : ''}<button class="btn s" data-del="${i}">Smazat</button></div></div>`).join('')}</div>
    ${backend ? '' : '<button class="btn" id="bCopy">Zkopírovat hledání pro aplikaci</button>'}`
    : `<div class="empty"><b>Nechte hledat Hnízdo</b>Nastavte filtry nebo zakreslete oblast a uložte hledání. Nové inzeráty vám pak přijdou e-mailem.<br><button class="btn pri" id="bSaveNow">Uložit současné hledání</button></div>`}</div>`;
  openModal('#mList');
}

/* ---------- události ---------- */
function events() {
  $('#offerSeg').onclick = async e => { const b = e.target.closest('button'); if (!b || b.dataset.v === F.offer) return; F.offer = b.dataset.v; if (backend) await loadListings(); else apply() };
  $$('.fbar [data-cat]').forEach(b => b.onclick = () => { const c = b.dataset.cat; F.cats = F.cats.includes(c) ? F.cats.filter(x => x !== c) : [...F.cats, c]; apply() });
  $('#cProfile').onclick = () => {
    if (isProfile()) { F.cats = []; F.pos = []; F.place = []; F.qMin = 0 } else { F.cats = ['dum']; F.pos = ['samostatny']; F.place = ['okraj', 'klidna', 'samota']; sortBy = 'quiet' }
    apply(); if (isProfile()) toast('Jen samostatné domy na okraji obce, v klidné části nebo na samotě');
  };
  $('#cAll').onclick = openDrawer; $('#cAllM').onclick = openDrawer;
  const reset = () => { const o = F.offer; F = DEF(); F.offer = o; clearPolys(); clearPlace(); apply() };
  $('#dReset').onclick = reset;
  $('#sort').onchange = e => { sortBy = e.target.value; apply() };
  $('#vpOnly').onchange = () => { PLACE = null; apply() };
  $('#bClear').onclick = () => { clearPolys(); apply() };
  $('#bSave').onclick = $('#bSaveM').onclick = () => openSave();
  $('#bSaved').onclick = openSavedList;
  $('#bSet').onclick = openSettings;
  const fav = on => { F.favOnly = on; closeDetail(); if (on && view === 'map') setView('split'); apply() };
  $('#bFav').onclick = () => fav(!F.favOnly);
  $('#brand').onclick = e => { e.preventDefault(); closeAll(); closeDetail(); if (F.favOnly) fav(false); setView('split'); $('#cards').scrollTop = 0 };
  $('#viewSeg').onclick = e => { const b = e.target.closest('button'); if (b) setView(b.dataset.view) };
  $('#bBackSplit').onclick = () => { closeDetail(); setView('split') };
  $('#tabs').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const t = b.dataset.tab; hidePeek();
    if (t === 'saved') return openSavedList(); if (t === 'set') return openSettings();
    if (t === 'map') return setView('map');
    const same = $('#main').dataset.view !== 'map' && F.favOnly === (t === 'fav'); setView('split');
    if (same) $('#cards').scrollTo({ top: 0, behavior: 'smooth' }); else if (F.favOnly !== (t === 'fav')) fav(t === 'fav');
  };
  $('#peek').addEventListener('scroll', () => { clearTimeout(peekPos.t); peekPos.t = setTimeout(peekPos, 90) });
  let wasMob = isMob(); addEventListener('resize', () => { if (wasMob !== isMob()) { wasMob = isMob(); setView(); if (detId) showDetail(detId, 'map') } setupDropdowns.close() });
  $('#ovl').onclick = closeAll;
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || drawing) return; if ($('.modal.open,.drawer.open,.dd.open')) closeAll(); else if ($('#layers').classList.contains('open')) $('#layers').classList.remove('open'); else if (detId) closeDetail() });
  document.addEventListener('keydown', e => { if (detId && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && !$('.modal.open,.drawer.open') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest('#map')) $(`[data-nav="${e.key === 'ArrowLeft' ? -1 : 1}"]`)?.click() });
  $$('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeAll() }));
  document.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-close]')) return closeAll();
    if (t.closest('[data-dclose]')) return closeDetail();
    const nv = t.closest('[data-nav]'); if (nv) { const x = RES[RES.findIndex(r => r.id === detId) + +nv.dataset.nav]; if (x) openDetail(x.id); return }
    if (t.closest('[data-share]')) { const it = ITEMS.find(x => x.id === detId), url = location.href; try { if (navigator.share && isMob()) await navigator.share({ title: title(it), url }); else { await navigator.clipboard.writeText(url); toast('Odkaz je zkopírovaný') } } catch (err) { } return }
    if (t.closest('[data-more]')) { $('#detail .desc').classList.remove('cut'); return t.closest('[data-more]').remove() }
    if (t.closest('[data-pkx]')) return hidePeek();
    const pk = t.closest('[data-pk]'); if (pk) return openDetail(pk.dataset.pk, 'map');
    if (t.closest('#eFav')) return $('#bFav').click();
    if (t.closest('#bSaveNow')) { closeAll(); return openSave() }
    const fav = t.closest('[data-fav]'); if (fav) { e.stopPropagation(); return toggleFav(fav.dataset.fav) }
    const hid = t.closest('[data-hide]'); if (hid) return toggleHide(hid.dataset.hide);
    const chip = t.closest('[data-chip]'); if (chip) { renderChips.fns[+chip.dataset.chip](); return apply() }
    if (t.closest('#bMore')) { page++; return renderList() }
    if (t.closest('#eReset,#cReset')) return reset();
    if (t.closest('#bReload')) { try { HEALTH = await (await fetch('api/health')).json() } catch (err) { } return loadListings() }
    const card = t.closest('.card'); if (card) return openDetail(card.dataset.id);
    const run = t.closest('[data-run]'); if (run) { const s = saved[+run.dataset.run]; F = Object.assign(DEF(), JSON.parse(JSON.stringify(s.filters))); polys = JSON.parse(JSON.stringify(s.polys || [])); renderPolys(); closeAll(); clearPlace(); if (backend && s.filters.offer !== META._offer) await loadListings(); else apply(); setView(isMob() ? 'split' : view); if (polys.length) map.fitBounds(L.latLngBounds(polys.flat()).pad(.2)); return }
    const ed = t.closest('[data-edit]'); if (ed) { const s = saved[+ed.dataset.edit]; closeAll(); return openSave(s) }
    const tg = t.closest('[data-tog]'); if (tg) { const s = saved[+tg.dataset.tog]; s.active = !s.active; await persistSaved(s); return openSavedList() }
    const dl = t.closest('[data-del]'); if (dl) { const i = +dl.dataset.del, s = saved[i]; if (dl.dataset.sure) { saved.splice(i, 1); await persistSaved(s, true); return openSavedList() } dl.dataset.sure = 1; dl.textContent = 'Opravdu smazat?'; return }
    const sn = t.closest('[data-send]'); if (sn) { try { const r = await api('POST', 'searches/' + saved[+sn.dataset.send].id + '/send'); toast(r.sent ? 'E-mail se odesílá' : 'Nic nového k odeslání, nebo se e-mail nepodařilo odeslat') } catch (err) { toast('Odeslání selhalo') } return }
    if (t.closest('#bCopy')) { try { await navigator.clipboard.writeText(JSON.stringify(saved.map(({ _new, ...s }) => s), null, 2)); toast('Zkopírováno – vložte do backendu (soubor searches.json)') } catch (err) { toast('Kopírování prohlížeč nepovolil') } }
  });
  $('#cards').addEventListener('mouseover', e => { const c = e.target.closest('.card'); if (c && c.dataset.id !== hlMarker.last) { hlMarker.last = c.dataset.id; hlMarker(ITEMS.find(i => i.id === c.dataset.id)) } });
  $('#cards').addEventListener('mouseleave', () => { hlMarker.last = null; lyr.hl && lyr.hl.clearLayers() });
  $('#cards').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('card')) openDetail(e.target.dataset.id) });
  const themeObs = () => { if (!map) return; lyr.base.restyle(); renderPolys(); drawListings() };
  new MutationObserver(themeObs).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeObs);
}

const actTxt = st => Object.entries(st?.active || {}).map(([k, n]) => k === 'github' ? 'hotová databáze z GitHubu' : `${T.src[k]?.[0] || k} ${nf.format(n)}`).join(', ');
/* ---------- nastavení (jen při běhu se serverem) ---------- */
const SMTP_PRE = { seznam: ['smtp.seznam.cz', 465, 'ssl'], gmail: ['smtp.gmail.com', 587, 'starttls'], outlook: ['smtp-mail.outlook.com', 587, 'starttls'] };
function ghBox(site) {
  const tok = HNIZDO_GH.token(), r = site?.repo || '';
  return `<div class="note">Web běží na GitHubu a obnoví se po každém stažení, zhruba každé 4 hodiny. Naposledy <b>${site?.built ? new Date(site.built).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'neznámo kdy'}</b>.
    <a href="https://github.com/${esc(r)}/actions" target="_blank" rel="noopener">Průběh stahování</a></div>
  <h3>Ukládání z tohoto zařízení</h3>
  <p class="h2n">Bez klíče web jen zobrazuje. S klíčem z něj můžete ukládat hledání, měnit nastavení a spouštět stahování. Klíč zůstává jen v tomto prohlížeči.</p>
  <label class="fl">Přístupový klíč GitHubu<div class="row"><input class="fld" id="ghTok" type="password" autocomplete="off" placeholder="${tok ? 'Klíč je uložený' : 'github_pat_…'}"><button class="btn" type="button" id="bTok" style="min-height:46px">${tok ? 'Změnit' : 'Uložit'}</button></div></label>
  ${tok ? '<div><button class="lk red" type="button" id="bTokDel">Odebrat klíč z tohoto prohlížeče</button></div>' : ''}
  <div class="note"><b>Jak klíč získat</b><ol><li>Otevřete <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">nový klíč na GitHubu</a>.</li><li>Repository access: Only select repositories, vyberte ${esc(r.split('/')[1] || 'hnizdo')}.</li><li>Permissions: Contents a Actions nastavte na Read and write.</li></ol></div>`;
}
function ghMail(site) {
  const r = site?.repo || '';
  return `<div class="note">E-maily s novými inzeráty posílá GitHub po každém stažení. Adresu a schránku měníte v <a href="https://github.com/${esc(r)}/settings/secrets/actions" target="_blank" rel="noopener">nastavení repozitáře</a>.</div>
  <div><button class="btn" type="button" id="bTestGh"${HNIZDO_GH.token() ? '' : ' disabled'}>Poslat zkušební e-mail</button></div>${HNIZDO_GH.token() ? '' : '<p class="h2n">Nejdřív uložte klíč v záložce Web a klíč.</p>'}`;
}
function ghEvents(f) {
  $('#bTok').onclick = async () => {
    const v = $('#ghTok').value.trim(); if (!v) return toast('Vložte klíč');
    HNIZDO_GH.setToken(v);
    try { await HNIZDO_GH.check(); toast('Klíč funguje a je uložený'); openSettings('web') } catch (e) { HNIZDO_GH.setToken(''); toast(e.message) }
  };
  if ($('#bTokDel')) $('#bTokDel').onclick = () => { HNIZDO_GH.setToken(''); toast('Klíč je odebraný'); openSettings('web') };
  if ($('#bTestGh')) $('#bTestGh').onclick = async () => { try { await HNIZDO_GH.dispatch('test-email'); toast('Spuštěno – e-mail přijde za 1–3 minuty') } catch (e) { toast(e.message) } };
}
function dogBox(m, ago) {
  const lnk = (u, t) => `<a href="https://reality.idnes.cz/s/${u}" target="_blank" rel="noopener">${t}</a>`;
  const st = !m ? 'Schránka se zatím nekontrolovala.' : !m.on ? '<b>Vypnuto.</b> Nejdřív nastavte schránku pro e-maily.'
    : m.error ? `<span class="warn">${esc(m.error)}</span>`
    : `<b>Zapnuto.</b> Schránka zkontrolovaná ${ago(m.last)}. ${m.total ? `Uloženo ${inz(m.total)}, poslední e-mail ${ago(m.lastMail)}.` : m.lastMail ? 'Zatím přišlo jen potvrzení, čeká se na první nabídky.' : 'Z iDNES zatím nic nepřišlo.'}`;
  return `<div class="note">${st}${m?.unread ? ` <span class="warn">Z ${m.unread} e-mailů se nepodařilo přečíst inzeráty.</span>` : ''}</div>
    <div class="note"><b>Jak přidat hlídacího psa</b><ol>
      <li>Na iDNES otevřete ${lnk('prodej/domy/', 'domy a chaty')} nebo ${lnk('prodej/pozemky/', 'pozemky')} a zužte hledání.</li>
      <li>Nahoře u výsledků zapněte hlídacího psa na schránku, ze které Hnízdo posílá e-maily.</li>
      <li>Nové inzeráty se objeví po dalším stahování. Hnízdo čte jen zprávy od iDNES a nic ve schránce nemění.</li></ol></div>`;
}
function bookmarklet() {
  const O = location.origin, U = new URL('import.html', location.href).href;
  return `javascript:(function(){var O='${O}',w=window.open('${U}','hnizdo','width=480,height=440');if(!w){alert('Povolte vyskakovací okna pro tuto stránku');return}var d={type:'hnizdo-import',url:location.href,html:document.documentElement.outerHTML},n=0,t=setInterval(function(){try{w.postMessage(d,O)}catch(e){}if(++n>60)clearInterval(t)},300);window.addEventListener('message',function(e){if(e.origin===O&&e.data==='hnizdo-ok')clearInterval(t)})})()`;
}
async function openSettings(tab) {
  tab = typeof tab === 'string' ? tab : 'stav';
  let st, h;
  try { [st, h] = await Promise.all([api('GET', 'settings'), api('GET', 'health')]); HEALTH = h } catch (e) { return toast('Nastavení se nepodařilo načíst') }
  const ago = t => t ? new Date(t).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
  const S = !!h.static, site = S ? await HNIZDO_GH.site() : null;
  const runs = Object.fromEntries((h.sources || []).map(r => [r.source, r]));
  const chk = (name, dict, cur) => Object.entries(dict).map(([k, v]) => `<label class="chk"><input type="checkbox" name="${name}" value="${k}"${cur.includes(k) ? ' checked' : ''}>${esc(Array.isArray(v) ? v[0] : v)}</label>`).join('');
  const mapRow = (k, n, x, src, id) => `<div><b>${n}</b><span>${x?.running ? 'stahuje se' : x?.date ? 'stav k ' + new Date(x.date).toLocaleDateString('cs-CZ') : 'zatím není'}</span>${S ? '<span></span>' : `<button class="btn s" type="button" id="${id}"${x?.running ? ' disabled' : ''}>Aktualizovat</button>`}<em class="${x?.error && !x.running ? 'err' : ''}">${x?.error && !x.running ? esc(x.error.slice(0, 160)) : x?.running && x.msg ? esc(x.msg) : src}</em></div>`;
  const srvRow = k => { const r = runs[k], on = (st.sources || []).includes(k), blocked = r?.error && /^zablokováno|chráněný proti robotům/.test(r.error);
    return `<div><b>${T.src[k][0]}</b><span>${r ? ago(r.finished) : ''}</span><span>${r && r.found ? `${nf.format(r.found)} prošlo, ${nf.format(r.new)} nových` : ''}</span>${!on && k !== 'idnes' ? '<em>Vypnutý</em>' : k === 'idnes' && !on ? '<em>Inzeráty chodí přes hlídacího psa</em>' : blocked ? '<em>Automatické stahování odmítá, můžete ho vypnout</em>' : r?.error ? `<em class="err">${esc(r.error.slice(0, 170))}</em>` : !r ? '<em>Ještě se nestahoval</em>' : ''}</div>` };
  const regs = Object.fromEntries([...new Set(TOWNS.map(t => t[5]))].sort((x, y) => x.localeCompare(y, 'cs')).map(k => [k, k]));
  const theme = store.get('theme', '');
  const TABS = [['stav', 'Přehled'], ['co', 'Co stahovat'], ['mail', 'E-maily'], ['idnes', 'iDNES'], ['mapa', 'Mapa'], ...(S ? [['web', 'Web a klíč']] : []), ['vzhled', 'Vzhled']];
  $('#listBox').className = 'mbox set';
  $('#listBox').innerHTML = `<form class="mform" id="setForm">${mhead('Nastavení')}<div class="setw">
  <nav class="snav" aria-label="Části nastavení">${TABS.map(([k, n]) => `<button type="button" data-st="${k}">${n}</button>`).join('')}</nav>
  <div class="mbody">
  <div class="spane" data-p="stav"><div class="note"><b>${plur(h.count || 0, 'nemovitost', 'nemovitosti', 'nemovitostí')} v databázi.</b> ${h.status?.running ? `Právě se stahuje: ${esc(actTxt(h.status))}.` : S ? 'Stahuje GitHub sám každé 4 hodiny.' : 'Stahování se spustí samo podle intervalu.'}${h.version ? ` Verze aplikace ${esc(h.version)}.` : ''}</div>
    <div class="srv">${Object.keys(T.src).map(srvRow).join('')}</div>
    <div><button class="btn" type="button" id="bScrape"${h.status?.running ? ' disabled' : ''}>${h.status?.running ? 'Stahování běží' : 'Stáhnout nové inzeráty teď'}</button></div></div>
  <div class="spane" data-p="co"><h3>Nemovitosti</h3><div class="cgrid">${chk('categories', T.cat, st.categories || [])}${chk('offers', { prodej: 'Prodej', pronajem: 'Pronájem' }, st.offers || [])}</div>
    <h3>Servery</h3><div class="cgrid">${chk('sources', T.src, st.sources || [])}</div><p class="h2n">České reality a iDNES automatické stahování odmítají.</p>
    <h3>Kraje</h3><p class="h2n">Když nevyberete žádný, stahuje se celá republika.</p><div class="cgrid">${chk('regions', regs, st.regions || [])}</div>
    <div class="two"><label class="fl">Nejstarší inzerát<select class="fld" name="max_age">${[[7, 'týden'], [14, '2 týdny'], [30, 'měsíc'], [60, '2 měsíce'], [90, '3 měsíce']].map(([d, l]) => `<option value="${d}"${+st.max_age === d ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="fl">Stahovat každých<select class="fld" name="interval">${[60, 120, 240, 480, 1440].map(m => `<option value="${m}"${+st.interval === m ? ' selected' : ''}>${m / 60} h</option>`).join('')}</select></label></div></div>
  <div class="spane" data-p="mail">${S ? ghMail(site) : `<h3>Schránka pro odesílání</h3><div class="presets" style="margin:0">${Object.keys(SMTP_PRE).map(k => `<button type="button" data-pre="${k}">${{ seznam: 'Seznam.cz', gmail: 'Gmail', outlook: 'Outlook.com' }[k]}</button>`).join('')}</div>
    <label class="fl">Server<input class="fld" name="smtp_host" value="${esc(st.smtp_host || '')}" placeholder="smtp.seznam.cz"></label>
    <div class="two"><label class="fl">Port<input class="fld" name="smtp_port" inputmode="numeric" value="${esc(st.smtp_port || 465)}"></label>
    <label class="fl">Zabezpečení<select class="fld" name="smtp_tls">${[['ssl', 'SSL'], ['starttls', 'STARTTLS'], ['none', 'Žádné']].map(([v, l]) => `<option value="${v}"${st.smtp_tls === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label class="fl">E-mail<input class="fld" name="smtp_user" type="email" value="${esc(st.smtp_user || '')}" placeholder="vas.email@seznam.cz"></label>
    <label class="fl">Heslo<input class="fld" name="smtp_pass" type="password" autocomplete="new-password" placeholder="${st.has_pass ? 'Heslo je uložené, vyplňte jen při změně' : ''}"><span class="h2n">S dvoufázovým ověřením použijte heslo pro aplikace. Ukládá se jen v tomto počítači.</span></label>
    <label class="fl">Zkušební e-mail poslat na<div class="row"><input class="fld" id="testTo" type="email" value="${esc(store.get('email', '') || st.smtp_user || '')}"><button class="btn" type="button" id="bTest" style="min-height:46px">Odeslat</button></div></label>`}</div>
  <div class="spane" data-p="idnes"><h3>Hlídací pes</h3>${dogBox(h.mail, ago)}
    <h3>Uložit inzerát z prohlížeče</h3><p class="h2n">Záložkou „Do Hnízda“ uložíte stránku, kterou máte právě otevřenou. Z detailu inzerátu se uloží i přesná poloha. Funguje na iDNES, eReality, RealityMix a Českých realitách.</p>
    <div class="row" style="flex-wrap:wrap"><a class="btn" id="bmk" href="${esc(bookmarklet())}" style="cursor:grab">Do Hnízda</a><button class="btn" type="button" id="bmkCopy">Zkopírovat adresu záložky</button></div>
    <div class="note"><ol style="margin-top:0"><li><b>Na počítači:</b> přetáhněte tlačítko Do Hnízda na lištu záložek (zobrazí ji Ctrl+Shift+B).</li><li><b>Na telefonu:</b> uložte libovolnou stránku do záložek a její adresu nahraďte zkopírovanou.</li><li>Na výpisu nebo detailu inzerátu pak na záložku klepněte.</li></ol></div></div>
  <div class="spane" data-p="mapa"><p class="h2n">Mapa je součástí aplikace a mění se jen zřídka.${S ? '' : ' Čerstvá data stáhnete tlačítkem Aktualizovat.'}</p><div class="srv">${mapRow('transport', 'Dálnice a železnice', h.transport, 'ČÚZK a OpenStreetMap', 'bDop')}${mapRow('roads', 'Silnice I. až III. třídy', h.roads, 'ČÚZK Data50', 'bRoa')}${mapRow('water', 'Řeky, potoky a rybníky', h.water, 'ČÚZK Data50', 'bVoda')}${mapRow('landuse', 'Průmysl, zemědělství, lomy', h.landuse, 'ČÚZK ZABAGED', 'bAre')}</div>
    ${h.transport?.check ? `<p class="h2n">Kontrola dálnic podle seznamu ŘSD: ${Object.entries(h.transport.check).map(([r, k]) => `<span${k < 1 ? ' class="warn"' : ''} style="white-space:nowrap">${esc(r)} ${k < 1 ? 'chybí' : Math.round(k) + ' km'}</span>`).join(', ')}</p>` : ''}</div>
  ${S ? `<div class="spane" data-p="web">${ghBox(site)}</div>` : ''}
  <div class="spane" data-p="vzhled"><h3>Barvy</h3><div class="seg" id="themeSeg" style="justify-self:start">${[['', 'Podle zařízení'], ['light', 'Světlé'], ['dark', 'Tmavé']].map(([v, l]) => `<button type="button" data-theme-v="${v}" class="${theme === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <h3>Skryté inzeráty</h3><p class="h2n">${hidden.size ? `Skryli jste ${inz(hidden.size)}.` : 'Žádný inzerát nemáte skrytý.'}</p>${hidden.size ? '<div><button class="btn" type="button" id="bUnhide">Zobrazit všechny skryté</button></div>' : ''}</div>
  </div></div><div class="mfoot" id="setFoot"><button class="btn pri" type="submit">Uložit nastavení</button></div></form>`;
  openModal('#mList');
  const pane = t => { $$('[data-st]').forEach(b => b.classList.toggle('on', b.dataset.st === t)); $$('.spane').forEach(x => x.classList.toggle('on', x.dataset.p === t)); $('#setFoot').hidden = !(t === 'co' || t === 'mail' && !S); $('#setForm .mbody').scrollTop = 0; $(`[data-st="${t}"]`).scrollIntoView({ block: 'nearest', inline: 'nearest' }) };
  $('.snav').onclick = e => { const b = e.target.closest('button'); if (b) pane(b.dataset.st) };
  pane(TABS.some(t => t[0] === tab) ? tab : 'stav');
  $('#themeSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; const v = b.dataset.themeV; store.set('theme', v); v ? document.documentElement.dataset.theme = v : delete document.documentElement.dataset.theme; $$('#themeSeg button').forEach(x => x.classList.toggle('on', x === b)) };
  if ($('#bUnhide')) $('#bUnhide').onclick = () => { hidden.clear(); store.set('hidden', []); apply(true); toast('Skryté inzeráty se zase zobrazují'); openSettings('vzhled') };
  const f = $('#setForm');
  if (S) { f.interval?.closest('label')?.remove(); ghEvents(f) }
  $$('[data-pre]', f).forEach(b => b.onclick = () => { const [hst, p, t] = SMTP_PRE[b.dataset.pre]; f.smtp_host.value = hst; f.smtp_port.value = p; f.smtp_tls.value = t });
  const collect = () => { const fd = new FormData(f); return { ...(S ? {} : { smtp_host: fd.get('smtp_host').trim(), smtp_port: +fd.get('smtp_port') || 465, smtp_tls: fd.get('smtp_tls'), smtp_user: fd.get('smtp_user').trim(), smtp_pass: fd.get('smtp_pass'), smtp_from: fd.get('smtp_user').trim() }), categories: fd.getAll('categories'), offers: fd.getAll('offers'), sources: fd.getAll('sources'), interval: +fd.get('interval'), max_age: +fd.get('max_age'), regions: fd.getAll('regions') } };
  f.onsubmit = async e => { e.preventDefault(); try { await api('POST', 'settings', collect()); toast(S ? 'Nastavení je uložené, projeví se při dalším stahování' : 'Nastavení je uložené'); closeAll() } catch (err) { toast('Uložení selhalo: ' + err.message) } };
  if ($('#bTest')) $('#bTest').onclick = async () => {
    const b = $('#bTest'); b.disabled = true; b.textContent = 'Odesílám…';
    try { await api('POST', 'settings', collect()); const r = await fetch('api/test-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: $('#testTo').value }) }); const j = await r.json(); toast(j.ok ? 'Zkušební e-mail odeslán – zkontrolujte schránku' : 'Nepodařilo se: ' + j.error) } catch (err) { toast('Odeslání selhalo') }
    b.disabled = false; b.textContent = 'Odeslat';
  };
  ($('#bRoa') || {}).onclick = async () => { await api('POST', 'silnice/refresh'); toast('Silnice se stahují, trvá to několik minut'); closeAll() };
  ($('#bAre') || {}).onclick = async () => { await api('POST', 'arealy/refresh'); toast('Areály se stahují, trvá to několik minut'); closeAll() };
  ($('#bVoda') || {}).onclick = async () => { await api('POST', 'voda/refresh'); toast('Vodstvo se stahuje, trvá to 5 až 15 minut'); closeAll() };
  ($('#bDop') || {}).onclick = async () => { await api('POST', 'doprava/refresh'); toast('Dálnice a železnice se stahují, trvá to pár minut'); closeAll() };
  $('#bmkCopy').onclick = async () => { try { await navigator.clipboard.writeText(bookmarklet()); toast('Adresa záložky zkopírována') } catch (e) { toast('Kopírování prohlížeč nepovolil') } };
  $('#bmk').onclick = e => { e.preventDefault(); toast('Tlačítko přetáhněte myší na lištu záložek') };
  $('#bScrape').onclick = async () => { try { await api('POST', 'scrape') } catch (err) { return toast(err.message) } toast(S ? 'Stahování běží, nové inzeráty se objeví asi do hodiny' : 'Stahování běží, inzeráty budou přibývat'); closeAll(); HEALTH = await api('GET', 'health'); renderList() };
}

events(); setupDropdowns();
load().then(() => { setupSearch(); loadSaved() }).catch(e => { $('#cards').innerHTML = `<div class="empty"><b>Aplikaci se nepodařilo spustit</b>${esc(e.message)}</div>` });
}
