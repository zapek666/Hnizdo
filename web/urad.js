/* Úřední mapy: katastr, územní plány, záplavy, elektrické vedení, ochranná pásma, příroda, památky, geologie a hluk.
   Vše se čte přímo z veřejných služeb úřadů (nic se neukládá) a slouží jako vrstvy v mapě i jako „Prověrka místa“. */
window.Urad = function (X) {
  const { map, esc, nf, ic, store, TOWNS } = X, L = window.L;
  const CU = 'https://ags.cuzk.gov.cz/arcgis/rest/services/', ZAB = CU + 'ZABAGED_POLOHOPIS/MapServer', RUI = CU + 'RUIAN/MapServer',
    VUV = 'https://ags.vuv.cz/arcgis/rest/services/isvs_voda/isvs_voda/MapServer', GEO = 'https://mapy.geology.cz/arcgis/rest/services/',
    AOPK = 'https://gis.nature.cz/arcgis/rest/services/UzemneAnalytickePodklady/UdajeOUzemi/MapServer', NPU = 'https://geoportal.npu.cz/arcgis/rest/services/Tematicke/CP_UAP/MapServer',
    SHM = 'https://geoportal.mzcr.cz/server/rest/services/SHM2022/', JCK = 'https://gis.kraj-jihocesky.cz/arcgis/rest/services/',
    MSK = 'https://gis2.msk.cz/arcgis/rest/services/UP/UP_02_HlavniVykres_wm/MapServer', PHA = 'https://gs-pub.praha.eu/imgs/rest/services/pup/uzemni_plan_v4_99/ImageServer',
    KN = 'https://services.cuzk.gov.cz/wms/wms.asp', DTM = 'https://dmvs.cuzk.gov.cz/api/wms/';

  /* ---------- dotazy ---------- */
  async function get(u, p, sig) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 20000); sig && sig.addEventListener('abort', () => c.abort());
    try {
      const r = await fetch(u + '?' + new URLSearchParams({ f: 'json', ...p }), { signal: c.signal });
      const d = await r.json(); if (d.error) throw new Error(d.error.message || 'chyba služby'); return d;
    } finally { clearTimeout(t) }
  }
  const at = (u, lat, lon, m, p) => get(u + '/query', { geometry: lon + ',' + lat, geometryType: 'esriGeometryPoint', inSR: 4326, outSR: 4326, spatialRel: 'esriSpatialRelIntersects', outFields: '*', returnGeometry: false, ...(m ? { distance: m, units: 'esriSRUnit_Meter' } : {}), ...p }).then(d => p && p.returnCountOnly ? d.count : (d.features || []));
  const A = f => f.map(x => x.attributes);
  // vzdálenost bodu od lomené čáry v metrech
  function lineD(lat, lon, paths) {
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 111200; let best = Infinity;
    for (const c of paths) for (let i = 1; i < c.length; i++) {
      const ax = (c[i - 1][0] - lon) * kx, ay = (c[i - 1][1] - lat) * ky, bx = (c[i][0] - lon) * kx, by = (c[i][1] - lat) * ky, dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy;
      const t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0; best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }
  const volt = s => Math.max(0, ...String(s || '').split(/[;,]/).map(x => +x || 0));
  // ochranné pásmo nadzemního vedení (§ 46 energetického zákona), metry od krajního vodiče na každou stranu
  const opV = v => v > 220 ? 20 : v > 110 ? 15 : v > 35 ? 12 : 7;
  // ochranné pásmo silnice (§ 30 zákona o pozemních komunikacích), metry od osy, jen mimo souvislou zástavbu
  const opS = k => k[0] === 'D' ? 100 : k[0] === 'M' || k.startsWith('S1') ? 50 : 15;
  const mt = d => d < 5 ? 'přímo v místě' : d < 1000 ? `${Math.round(d / 5) * 5} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`;

  /* ---------- vrstvy: obrázek celého výřezu ---------- */
  const P3 = ll => L.CRS.EPSG3857.project(ll);
  let failN = 0;
  // šetření pamětí: na telefonu menší obrázky, velké se zpracují po jednom a plátna se hned uvolní
  const MOB = Math.min(screen.width, screen.height) < 600, OKRAJ = MOB ? .12 : .3;
  const platno = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }, uvolni = c => { c.width = c.height = 0 };
  const fronta1 = n => { const f = []; let b = 0; const jed = () => { while (b < n && f.length) { b++; const [fn, ok, no] = f.shift(); Promise.resolve().then(fn).then(ok, no).finally(() => { b--; jed() }) } }; return fn => new Promise((ok, no) => { f.push([fn, ok, no]); jed() }) };
  const radaO = fronta1(1), radaP = fronta1(MOB ? 2 : 4);
  // plátno umístěné v mapě jako obrázek (bez převodu na PNG)
  const Platno = L.ImageOverlay.extend({
    _initImage() { const c = this._image = this.cv; c.className = 'leaflet-image-layer leaflet-zoom-animated'; c.onselectstart = c.onmousemove = () => false },
    onRemove(m) { L.ImageOverlay.prototype.onRemove.call(this, m); uvolni(this.cv) }
  });
  const Dyn = L.Layer.extend({
    initialize(fn, o) { this.fn = fn; this.o = o },
    onAdd(m) { m.on('moveend', this._later, this); m.on('zoom', this._zoom, this); m.on('zoomanim', this._zoom, this); this._go() },
    onRemove(m) { m.off('moveend', this._later, this); m.off('zoom', this._zoom, this); m.off('zoomanim', this._zoom, this); clearTimeout(this._t); this._tk = null; this._drop('_img'); this._drop('_nxt') },
    _drop(k) { if (this[k]) { this[k].remove(); this[k] = null } },
    _later() { clearTimeout(this._t); this._t = setTimeout(() => this._go(), 220) },
    refresh() { if (this._map) this._go() },
    // starý obrázek se smí roztáhnout nejvýš dvaapůlkrát, větší by telefonu zabral všechnu paměť
    _zoom(e) { const z = e.zoom ?? this._map.getZoom(); for (const k of ['_img', '_nxt']) if (this[k] && z - this[k].z > 1.3) this._drop(k) },
    _go() {
      const m = this._map; if (!m) return; this._drop('_nxt');
      if (m.getZoom() < this.o.min) { this._tk = null; return this._drop('_img') }
      const b = m.getBounds(), s = m.getSize(), sw = P3(b.getSouthWest()), ne = P3(b.getNorthEast()); if (!s.x || !s.y) return;
      const k = Math.min(Math.max(1, (typeof this.o.k === 'function' ? this.o.k(m.getZoom()) : this.o.k) || Math.min(devicePixelRatio || 1, 2)), (this.o.max || 2000) / Math.max(s.x, s.y));
      if (this.o.strop) { const f = this.o.strop(k, s); if (f !== k) return this._kresli(f, b, s, sw, ne) } this._kresli(k, b, s, sw, ne);
    },
    _kresli(k, b, s, sw, ne) {
      const u = this.fn([sw.x, sw.y, ne.x, ne.y].map(v => v.toFixed(1)).join(','), Math.round(s.x * k), Math.round(s.y * k), k, b);
      if (!u) return this._drop('_img');
      if (this.o.thick) return this._thick(u, b, s, k);
      this._show(u, b, sw, ne);
    },
    // tenké čáry z podrobného obrázku: zmenší na obrazovku a zesílí, aby byly vidět i na satelitní mapě
    _thick(u, b, s, k) {
      const t = this._tk = {}, zz = this._map.getZoom(), ok = () => this._tk === t && this._map;
      radaO(async () => {
        if (!ok()) return; const im = new Image(); im.crossOrigin = 'anonymous'; im.src = u;
        try { await im.decode() } catch (e) { if (ok()) { this._drop('_img'); if (++failN === 2) X.toast('Některá úřední mapa teď neodpovídá, zkuste to později') } return }
        if (!ok()) return im.removeAttribute('src');
        const q = Math.min(devicePixelRatio || 1, 2), w = Math.round(s.x * q), h = Math.round(s.y * q), r = (k > 2.2 ? 1.1 : .55) * q, a = platno(w, h), c = platno(w, h), x = c.getContext('2d');
        a.getContext('2d').drawImage(im, 0, 0, w, h); im.removeAttribute('src');
        for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]]) x.drawImage(a, i * r, j * r); uvolni(a);
        if (!ok()) return uvolni(c); this._drop('_nxt'); this._drop('_img');
        this._img = new Platno('', b, { pane: this.o.pane || 'urad', opacity: this.o.op || .6, interactive: false }); this._img.cv = c; this._img.z = zz; this._img.addTo(this._map);
      });
    },
    _show(u, b, sw, ne) {
      const m = this._map; this._drop('_nxt'); const i = this._nxt = L.imageOverlay(u, b, { pane: this.o.pane || 'urad', opacity: this.o.op || .6, interactive: false }); i.z = m.getZoom();
      i.on('load', () => { if (this._nxt === i && this.o.clip) i.getElement().style.clipPath = clipP(this.o.clip, sw, ne); if (this._nxt === i) { this._drop('_img'); this._img = i; this._nxt = null } });
      i.on('error', () => { if (this._nxt === i) { this._drop('_nxt'); this._drop('_img'); if (++failN === 2) X.toast('Některá úřední mapa teď neodpovídá, zkuste to později') } });
      i.addTo(m);
    }
  });
  // oříznutí obrázku podle hranice obce (procenta z rozměru obrázku, takže platí i při zoomování)
  const clipP = (ring, sw, ne) => 'polygon(' + ring.map(c => { const p = P3(L.latLng(c[1], c[0])); return `${((p.x - sw.x) / (ne.x - sw.x) * 100).toFixed(2)}% ${((ne.y - p.y) / (ne.y - sw.y) * 100).toFixed(2)}%` }).join(',') + ')';
  const _ob = {}; const obRing = t => _ob[t[1] + ',' + t[2]] ||= at(RUI + '/12', t[1], t[2], 0, { returnGeometry: true, outFields: 'kod', geometryPrecision: 5, maxAllowableOffset: .0001 }).then(f => f[0] ? f[0].geometry.rings.sort((a, b) => b.length - a.length)[0] : null).catch(() => null);
  const exp = (svc, q) => (bb, w, h, k) => `${svc}/export?` + new URLSearchParams({ f: 'image', format: 'png32', transparent: true, bboxSR: 3857, imageSR: 3857, size: w + ',' + h, dpi: Math.round(96 * k), bbox: bb, ...q });
  // geologické mapy se v podrobném měřítku samy vypínají, proto se jim hlásí měřítko nejvýš 1 : 10 000 (tvary se nemění, jen se zvětší)
  const expG = (svc, q) => (bb, w, h, k) => { const c = bb.split(','), mpp = (c[2] - c[0]) / w; return exp(svc, { ...q, dpi: Math.max(Math.round(96 * k), Math.ceil(254 / mpp)) })(bb, w, h, k) };
  const expI = svc => (bb, w, h) => `${svc}/exportImage?` + new URLSearchParams({ f: 'image', format: 'png32', bboxSR: 3857, imageSR: 3857, size: w + ',' + h, bbox: bb });
  const fill = (c, style = 'esriSFSSolid', oc) => ({ type: 'simple', symbol: { type: 'esriSFS', style, color: c, outline: oc ? { type: 'esriSLS', style: 'esriSLSSolid', color: oc, width: 1.2 } : null } });
  const own = l => ({ dynamicLayers: JSON.stringify(l.map(([id, r]) => ({ id, source: { type: 'mapLayer', mapLayerId: id }, drawingInfo: { renderer: r } }))) });

  // digitální technická mapa: sítě, které do ní předávají jejich správci (ČEZ, EG.D, CETIN, plynárny, vodárny, obce)
  const dtmU = (svc, l, bb, w, h, q) => `${DTM}${svc}?` + new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetMap', layers: l, styles: '', crs: 'EPSG:3857', bbox: bb, width: w, height: h, format: 'image/png', transparent: true, ...q });
  // nízké napětí a přípojky služba kreslí jen v měřítku podrobnějším než 1 : 800 (0,27 m na bod obrázku), proto se od přiblížení 17 žádá o jemnější obrázek
  const Dtm = (l, pr) => {
    const mpp = z => 156543.034 / 2 ** z, o = { op: 1, pane: 'uradv', thick: 1, max: 4096, k: z => z >= 17 ? Math.max(1.5, mpp(z) / .265) : 2,
      // když by podrobný obrázek byl moc velký, vezme se hrubší, dráty nízkého napětí se pak ukážou po dalším přiblížení
      strop: (k, s) => s.x * s.y * k * k > (MOB ? 3.6e6 : 9e6) ? Math.min(2, Math.sqrt((MOB ? 1.6e6 : 5e6) / (s.x * s.y))) : k };
    return [new Dyn((bb, w, h) => dtmU('dtm_ti_ver', l, bb, w, h), { ...o, min: 14.7 }), ...(pr ? [new Dyn((bb, w, h) => { const c = bb.split(','); return (c[2] - c[0]) / w > .28 ? null : dtmU('dtm_pripojky', pr, bb, w, h) }, { ...o, min: 17 })] : [])];
  };

  /* ---------- vrstvy: čáry ze ZABAGED ---------- */
  const Vec = L.LayerGroup.extend({
    initialize(o) { L.LayerGroup.prototype.initialize.call(this); this.o = o },
    onAdd(m) { L.LayerGroup.prototype.onAdd.call(this, m); m.on('moveend', this._later, this); this._go() },
    onRemove(m) { m.off('moveend', this._later, this); this._ac && this._ac.abort(); this._key = null; this.clearLayers(); L.LayerGroup.prototype.onRemove.call(this, m) },
    _later() { clearTimeout(this._t); this._t = setTimeout(() => this._go(), 250) },
    refresh() { },
    async _go() {
      const m = this._map; if (!m) return; const z = m.getZoom();
      if (z < this.o.min) { this.clearLayers(); this._key = null; this._data = null; return }
      const parts = this.o.parts(z), key = parts.map(p => p.id + (p.where || '')).join('|'), v = m.getBounds();
      if (this._key === key && this._bb && this._bb.contains(v) && z <= this._z + 2) return this._draw();
      this._ac && this._ac.abort(); const ac = this._ac = new AbortController(), b = v.pad(.35);
      try {
        const r = await Promise.all(parts.map(async p => {
          const all = []; let off = 0;
          for (let i = 0; i < 4; i++) {
            const d = await get(`${ZAB}/${p.id}/query`, { where: p.where || '1=1', geometry: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(x => x.toFixed(5)).join(','), geometryType: 'esriGeometryEnvelope', inSR: 4326, outSR: 4326, spatialRel: 'esriSpatialRelIntersects', outFields: p.f, geometryPrecision: 5, ...(p.pt ? {} : { maxAllowableOffset: (z < 12 ? .0008 : z < 14 ? .0002 : .00002) }), resultOffset: off }, ac.signal);
            all.push(...(d.features || [])); if (!d.exceededTransferLimit) break; off += d.features.length;
          }
          return all.map(f => ({ p, a: f.attributes, g: f.geometry }));
        }));
        if (ac.signal.aborted || !this._map) return;
        this._data = r.flat().filter(f => f.g); this._key = key; this._bb = b; this._z = z; this._draw();
      } catch (e) { if (!ac.signal.aborted && ++failN === 2) X.toast('Úřední mapa ČÚZK teď neodpovídá, zkuste to později') }
    },
    _draw() {
      this.clearLayers(); if (!this._data) return; const m = this._map, z = m.getZoom(), mpp = 40075016.7 * Math.cos(m.getCenter().lat * Math.PI / 180) / 256 / 2 ** z;
      const under = [], over = [];
      for (const f of this._data) {
        if (f.g.paths) {
          let ll = f.g.paths.map(p => p.map(c => [c[1], c[0]])); const s = f.p.sty(f.a), w = s.op ? 2 * s.op / mpp : 0;
          if (s.vn && z >= 17 && vnT.size) ll = ll.flatMap(p => { const o = []; let r = []; for (const c of dens(p, .02)) if (vnT.has(tkey(c[0], c[1]))) { if (r.length > 1) o.push(r); r = [] } else r.push(c); if (r.length > 1) o.push(r); return o });
          if (!ll.length) continue;
          if (w >= 3) under.push(L.polyline(ll, { pane: 'uradv', renderer: rend(), color: s.oc || s.c, weight: w, opacity: .22, lineCap: 'butt', interactive: false }));
          if (s.w) over.push(L.polyline(ll, { pane: 'uradv', renderer: rend(), color: s.c, weight: s.w, opacity: .95, dashArray: s.d, interactive: false }));
        } else if (f.g.x) over.push(L.circleMarker([f.g.y, f.g.x], { pane: 'uradv', renderer: rend(), radius: 3.5, color: '#fff', weight: 1.2, fillColor: f.p.c, fillOpacity: 1, interactive: false }));
      }
      [...under, ...over].forEach(l => this.addLayer(l));
    }
  });
  let _r; const rend = () => _r ||= L.canvas({ pane: 'uradv', padding: OKRAJ });

  /* ---------- vedení doplněná ručně (data/doplneno.json): co úřední mapy nemají nebo mají nepřesně ---------- */
  let _dv; const doplneno = () => _dv ||= fetch('data/doplneno.json').then(r => r.ok ? r.json() : { v: [] }).then(d => d.v || []).catch(() => []);
  const Dopl = L.LayerGroup.extend({
    onAdd(m) { L.LayerGroup.prototype.onAdd.call(this, m); m.on('zoomend', this._go, this); this._go() },
    onRemove(m) { m.off('zoomend', this._go, this); this.clearLayers(); L.LayerGroup.prototype.onRemove.call(this, m) },
    async _go() {
      const d = await doplneno(), m = this._map; this.clearLayers(); if (!m || m.getZoom() < 14) return;
      const mpp = 40075016.7 * Math.cos(m.getCenter().lat * Math.PI / 180) / 256 / 2 ** m.getZoom(), o = { pane: 'uradv', renderer: rend(), interactive: false };
      for (const v of d) {
        const c = v.t === 'nn' ? '#3f6f8f' : '#a8660a';
        if (v.t !== 'nn') this.addLayer(L.polyline(v.ll, { ...o, color: c, weight: 14 / mpp, opacity: .22, lineCap: 'butt' }));
        this.addLayer(L.polyline(v.ll, { ...o, color: c, weight: 2, dashArray: '6 4' })); (v.s || []).forEach(i => this.addLayer(L.circleMarker(v.ll[i], { ...o, radius: 4.5, color: '#fff', weight: 1.4, fillColor: c, fillOpacity: 1 })));
      }
    }
  });
  // parcela v bodě a parcely, které s ní přímo sousedí (dům a zahrada bývají zvlášť)
  const inPoly = (la, lo, rings) => { let c = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > la) !== (r[j][1] > la) && lo < (r[j][0] - r[i][0]) * (la - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c };
  async function parcels(la, lo) {
    const f = await at(RUI + '/5', la, lo, 60, { returnGeometry: true, geometryPrecision: 7, outFields: 'cisloparcely,druhcislovanikod,druhpozemkukod,vymeraparcely' }), own = f.find(x => inPoly(la, lo, x.geometry.rings)); if (!own) return [];
    const pts = own.geometry.rings.flat();
    return f.filter(x => x === own || [2, 3, 4, 5, 6, 7, 13].includes(x.attributes.druhpozemkukod) && x.attributes.vymeraparcely < 30000 && pts.some(p => lineD(p[1], p[0], x.geometry.rings) < .3)).map(x => ({ own: x === own, a: x.attributes, r: x.geometry.rings }));
  }
  // vztah čáry k parcele: 0 = vede přes ni, jinak vzdálenost v metrech
  function overlap(paths, rings, la, lo) {
    const kx = 111320 * Math.cos(la * Math.PI / 180), ky = 111200; let best = Infinity;
    for (const c of paths) for (let i = 1; i < c.length; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot((c[i][0] - c[i - 1][0]) * kx, (c[i][1] - c[i - 1][1]) * ky)));
      for (let k = 0; k <= n; k++) { const x = c[i - 1][0] + (c[i][0] - c[i - 1][0]) * k / n, y = c[i - 1][1] + (c[i][1] - c[i - 1][1]) * k / n; if (Math.hypot((x - lo) * kx, (y - la) * ky) > 400) continue; if (inPoly(y, x, rings)) return 0; best = Math.min(best, lineD(y, x, rings)) }
    }
    return best;
  }

  /* ---------- sítě u pozemku z digitální technické mapy ----------
     Služba nevrací souřadnice čar, jen obrázek a údaje o prvku v bodě. Proto se na obrázku najdou nakreslená místa,
     porovnají se s hranicemi parcel a u elektřiny se v nich zjistí napětí. */
  const SITE = { el: ['el_ved', 'el_ved_prip'], tel: ['el_kom'], voda: ['voda', 'vod_prip'], kan: ['kan', 'kan_prip'], plyn: ['plyn', 'plyn_prip'] }, R_SITE = 90;
  const pixely = (...a) => radaP(() => _pixely(...a));
  async function _pixely(svc, l, bb, W) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 20000);
    try {
      const r = await fetch(dtmU(svc, l, bb.join(','), W, W), { signal: ac.signal }); if (!r.ok || !/png/.test(r.headers.get('content-type') || '')) throw new Error('DTM');
      const im = await createImageBitmap(await r.blob()), cv = document.createElement('canvas'); cv.width = cv.height = W; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); im.close(); const d = x.getImageData(0, 0, W, W).data; uvolni(cv); return d;
    } finally { clearTimeout(t) }
  }
  // zjednodušení obrázku: jeden bod na čtverec g × g pixelů, nejsytější pixel (šedé jsou jen obrysy provozního prostoru)
  function bunky(d, W, g) {
    const seen = {}, o = [];
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const n = (j * W + i) * 4, a = d[n + 3]; if (a < 90 || Math.max(d[n], d[n + 1], d[n + 2]) - Math.min(d[n], d[n + 1], d[n + 2]) < 70) continue; const u = i / g | 0, v = j / g | 0, k = v * 1000 + u; if (!seen[k]) o.push(seen[k] = { i, j, a, u, v }); else if (a > seen[k].a) Object.assign(seen[k], { i, j, a }) }
    return o;
  }
  // elektrická vedení v bodě obrázku: napětí, dráty nebo kabel, správce a šířka ochranného pásma
  async function prvky(svc, l, bb, W, p) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 12000);
    try {
      const d = await fetch(dtmU(svc, l, bb.join(','), W, W, { request: 'GetFeatureInfo', query_layers: l, i: p.i, j: p.j, info_format: 'application/json', feature_count: 20 }), { signal: ac.signal }).then(r => r.json());
      return (d.features || []).map(f => f.properties).filter(a => /^trasa/.test(a.objektovytypnazev || '')).map(a => {
        const hl = +a.maximalninapetovahladina, kv = parseFloat(String(a.provozninapeti || '').replace(',', '.')) || 0, v = { id: a.id, kv, vn: kv ? kv > 1 : hl >= 2 && hl <= 4, vvn: kv > 35, zem: +a.urovenumisteniobjektuti < 0, iz: +a.izolacevenkovnihovedeni === 1, obec: /místní/.test(a.objektovytypnazev), kdo: a.nazevvlastnika || a.nazevspravce || a.vkladosoba || '' };
        v.op = opE(v); return v;
      });
    } finally { clearTimeout(t) }
  }
  // § 46 energetického zákona: kabel v zemi 1 m (nad 110 kV 3 m), dráty nad 1 kV podle napětí a izolace, nízké napětí na sloupech žádné. Obecní sítě (veřejné osvětlení) pod něj nespadají.
  const opE = v => v.obec ? 0 : v.zem ? (v.kv > 110 ? 3 : 1) : !v.vn ? 0 : v.iz && v.kv <= 110 ? (v.kv > 35 ? 5 : 2) : opV(v.kv);

  /* ---------- ochranná pásma elektrických vedení v mapě ----------
     Čáry z obrázku se projdou po souvislých kusech, na každých 45 až 70 m se služba zeptá na napětí a kolem čáry se vybarví pásmo.
     Kde se šířka pásma mezi sousedními odpověďmi mění, zeptá se ještě mezi nimi. */
  const fronta = []; let bezi = 0; const radou = fn => new Promise((ok, no) => { const jed = () => { bezi++; fn().then(ok, no).finally(() => { bezi--; fronta.length && fronta.shift()() }) }; bezi < 10 ? jed() : fronta.push(jed) });
  async function pasma(bb, W, g, S, stop) {
    const c = bunky(await pixely('dtm_ti_ver', 'el_ved', bb, W), W, g), ix = new Map(c.map(p => [p.v * 1000 + p.u, p])), src = [];
    const sous = p => { const o = []; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const q = (x || y) && ix.get((p.v + y) * 1000 + p.u + x); if (q) o.push(q) } return o };
    // vzdálenost po čáře od nejbližšího dotazu
    const sir = s => { let n = 0, f = [s]; s.t = 0; s.s = s; while (f.length) { const nx = []; for (const p of f) for (const q of sous(p)) if (p.t + 1 < (q.t ?? 1e9)) { q.t = p.t + 1; q.s = s; nx.push(q); n++ } f = nx } return n };
    const ptej = p => radou(() => stop() ? Promise.resolve([]) : prvky('dtm_ti_ver', 'el_ved', bb, W, p)).then(r => p.r = r.sort((a, b) => b.op - a.op)[0] || null, () => p.r = null);
    for (const p of c) if ((p.t ?? 1e9) > S) { if (sir(p) > 4) src.push(p) }
    await Promise.all(src.map(ptej)); const op = p => p.s && p.s.r ? p.s.r.op : 0;
    for (let k = 0; k < 2 && !stop(); k++) {
      const no = []; for (const p of c) if (p.t > 3 && sous(p).some(q => q.s !== p.s && Math.abs(op(q) - op(p)) > 1) && !no.some(q => Math.abs(q.u - p.u) + Math.abs(q.v - p.v) < 8)) no.push(p);
      await Promise.all(no.map(ptej)); no.forEach(sir);
    }
    return c.filter(p => op(p) > 0).map(p => ({ i: p.i, j: p.j, v: p.s.r }));
  }
  const vnT = new Set(), tkey = (la, lo) => { const p = P3(L.latLng(la, lo)); return Math.floor((p.x + 20037508.34) / 305.748) + ',' + Math.floor((20037508.34 - p.y) / 305.748) };
  const _pt = new Map(), uroven = m => m ? Math.min(18, Math.max(17, Math.round(m.getZoom()))) : 0;
  const Pasma = L.GridLayer.extend({
    createTile(co, done) {
      const cv = document.createElement('canvas'), z = co.z, T = 40075016.68 / 2 ** z, M = 18, x0 = co.x * T - 20037508.34, y1 = 20037508.34 - co.y * T, sc = 1 / Math.cos(L.CRS.EPSG3857.unproject(L.point(x0, y1 - T / 2)).lat * Math.PI / 180), m = M * sc, bb = [x0 - m, y1 - T - m, x0 + m + T, y1 + m];
      const mpp = z >= 18 ? .262 : .31, W = Math.round((T + 2 * m) / mpp), px = (T + 2 * m) / W, k = [z, co.x, co.y].join('/'), g = Math.round(1.6 / px); cv.width = cv.height = 512;
      if (!_pt.has(k)) _pt.set(k, pasma(bb, W, g, Math.round((z >= 18 ? 70 : 45) * sc / px / g), () => uroven(this._map) !== z).then(r => { if (uroven(this._map) !== z) throw 0; return r }).catch(e => { _pt.delete(k); throw e }));
      _pt.get(k).then(r => {
        const x = cv.getContext('2d'), q = 512 / T;
        for (const kab of [1, 0]) { x.fillStyle = kab ? '#e00000' : '#d98200'; for (const p of r) if (!p.v.vvn && (p.v.zem ? 1 : 0) === kab) { x.beginPath(); x.arc((bb[0] + (p.i + .5) * px - x0) * q, (y1 - bb[3] + (p.j + .5) * px) * q, Math.max(p.v.op, 1) * sc * q, 0, 7); x.fill() } }
        if (r.some(p => !p.v.vvn && !p.v.zem)) { vnT.add(z === 17 ? co.x + ',' + co.y : (co.x >> z - 17) + ',' + (co.y >> z - 17)); this.o.zmena() }
        done(null, cv);
      }, () => { this._ne = 1; done(null, cv) });
      return cv;
    },
    // dílky, které se kvůli rychlému přiblížení nedopočítaly, se načtou znovu
    onAdd(m) { L.GridLayer.prototype.onAdd.call(this, m); m.on('zoomend', this._znovu, this) },
    onRemove(m) { m.off('zoomend', this._znovu, this); L.GridLayer.prototype.onRemove.call(this, m) },
    _znovu() { if (this._ne) { this._ne = 0; this.redraw() } }
  });
  const _dt = {}; const sitDtm = (la, lo) => _dt[la + ',' + lo] ||= (async () => {
    const par = await parcels(la, lo).catch(() => []), c = P3(L.latLng(la, lo)), sc = 1 / Math.cos(la * Math.PI / 180), h = R_SITE * sc, W = 1080, bb = [c.x - h, c.y - h, c.x + h, c.y + h], px = 2 * h / W;
    const ll = (i, j) => { const p = L.CRS.EPSG3857.unproject(L.point(bb[0] + (i + .5) * px, bb[3] - (j + .5) * px)); return [p.lat, p.lng] };
    const scan = async (svc, l) => {
      const o = bunky(await pixely(svc, l, bb, W), W, 9);
      for (const p of o) { p.svc = svc; p.l = l;[p.la, p.lo] = ll(p.i, p.j); p.d = Math.hypot((p.la - la) * 111200, (p.lo - lo) * 111320 / sc) }
      return o;
    };
    const out = { par, any: 0 };
    await Promise.all(Object.entries(SITE).map(async ([k, [a, b]]) => { const r = await Promise.all([scan('dtm_ti_ver', a), b ? scan('dtm_pripojky', b).catch(() => []) : []]); out[k] = r.flat(); out.any += out[k].length }));
    // poloha bodu k parcele: záporná uvnitř, kladná venku (metry od hranice)
    out.pos = (p, r) => { const d = lineD(p.la, p.lo, r); return inPoly(p.la, p.lo, r) ? -d : d };
    // u elektřiny napětí v bodech na parcelách a do 10 m od nich
    const cand = []; for (const p of out.el) { p.in = par.map(q => out.pos(p, q.r)); const m = par.length ? Math.min(...p.in) : p.d; if (m <= 10) cand.push([m > -.7, p]) }
    const pick = []; for (const [, p] of cand.sort((a, b) => a[0] - b[0])) if (pick.length < 40 && !pick.some(q => q.l === p.l && Math.hypot(q.i - p.i, q.j - p.j) < 32)) pick.push(p);
    const jobs = [...pick]; out.ved = [];
    await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { for (let p; p = jobs.pop();) { try {
      out.ved.push(...(await prvky(p.svc, p.l, bb, W, p)).map(v => ({ ...v, p })));
    } catch (e) { } } }));
    return out;
  })().catch(e => { delete _dt[la + ',' + lo]; throw e });

  /* ---------- hluk ze silnic, které úřední mapa nemá ----------
     Úřední hluková mapa (2022) nezahrnuje silnice s menším provozem ani úseky otevřené později. Dopočet: skutečný provoz ze sčítání
     ŘSD 2025 a metodika RLS-90 pro rovný terén bez domů a protihlukových stěn. Oprava KOR vyrovnává výpočet s úřední mapou
     tam, kde existuje (porovnáno na 660 úsecích, střední odchylka do 2 dB). */
  const RSD = 'https://geoportal.rsd.cz/arcgis/rest/services/ScitaniDopravy/MapServer/3/query';
  const RYCH = { 1: [125, 85], 2: [85, 75], 3: [70, 65], 4: [70, 65] }, KOR = { 1: -3.3, 2: -2.2, 3: -1.3, 4: -1.3 }, lg = Math.log10;
  function emise(sv, tv, cls) {
    const [vp, vl] = RYCH[cls], p0 = 100 * tv / sv, lp = 27.7 + 10 * lg(1 + (.02 * vp) ** 3), ll = 23.1 + 12.5 * lg(vl);
    const f = (m, p) => 37.3 + 10 * lg(m * (1 + .082 * p)) + lp - 37.3 + 10 * lg((100 + (10 ** (.1 * (ll - lp)) - 1) * p) / (100 + 8.23 * p));
    return 10 * lg((12 * 10 ** (f(.062 * sv, p0) / 10) + 4 * 10 ** ((f(.042 * sv, p0 * .8) + 5) / 10) + 8 * 10 ** ((f(.0115 * sv, Math.min(60, p0 * 1.6)) + 10) / 10)) / 24) + KOR[cls];
  }
  const post = async (u, p) => { const r = await fetch(u, { method: 'POST', body: new URLSearchParams({ f: 'json', ...p }) }), d = await r.json(); if (d.error) throw new Error(d.error.message); return d };
  const kmLL = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.32 * Math.cos(a[0] * Math.PI / 180));
  const dens = (p, st) => { const o = [p[0]]; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], n = Math.max(1, Math.ceil(kmLL(a, b) / st)); for (let k = 1; k <= n; k++) o.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]) } return o };
  const SEC = new Map(), cov = store.get('hlukCov', {}); let covT;            // úseky už stažené; pokrytí úřední mapou se pamatuje i napříště
  // které body leží v úřední hlukové mapě (silnice mimo města, pak města)
  async function official(pts) {
    const hit = pts.map(() => 0);
    for (const n of ['Silnice_Ldvn', 'Aglomerace_Silnice_Ldvn']) {
      const todo = hit.map((h, i) => h ? -1 : i).filter(i => i >= 0), jobs = []; for (let i = 0; i < todo.length; i += 300) jobs.push(todo.slice(i, i + 300));
      await Promise.all([0, 1, 2, 3].map(async () => { for (let ix; ix = jobs.pop();) { const d = await post(SHM + n + '/ImageServer/getSamples', { geometryType: 'esriGeometryMultipoint', returnFirstValueOnly: true, geometry: JSON.stringify({ points: ix.map(i => [+pts[i][1].toFixed(5), +pts[i][0].toFixed(5)]), spatialReference: { wkid: 4326 } }) }); for (const s of d.samples || []) if (parseInt(s.value) > 0) hit[ix[s.locationId]] = 1 } }));
    }
    return hit;
  }
  async function pokryti(list) {
    const add = list.filter(s => !s.parts), pts = []; if (!add.length) return;
    for (const s of add) { s.d = s.lines.map(l => dens(l, s.cls <= 2 ? .4 : .7)); const n = s.d.reduce((a, l) => a + l.length, 0); if ((cov[s.id] || '').length !== n) { s.at = pts.length; s.d.forEach(l => pts.push(...l)); s.n = n } }
    if (pts.length) { const h = await official(pts); for (const s of add) if (s.n) cov[s.id] = h.slice(s.at, s.at + s.n).join(''); clearTimeout(covT); covT = setTimeout(() => { try { store.set('hlukCov', cov) } catch (e) { } }, 1500) }
    for (const s of add) {
      let o = 0; const c = cov[s.id]; s.parts = [];
      for (const l of s.d) {
        const h = [...c.slice(o, o + l.length)].map(Number); o += l.length;
        // krátká mezera uprostřed úřední mapy bývá tunel, tam se nic nedopočítává
        for (let i = 0; i < h.length;) { let k = i; while (k < h.length && h[k] === h[i]) k++; if (!h[i] && i && k < h.length && (k - i) * .4 < (s.cls === 1 ? 2.4 : .8)) h.fill(1, i, k); i = k }
        for (let i = 0; i < l.length - 1;) { let k = i + 1; while (k < l.length - 1 && h[k] === h[i]) k++; if (!h[i]) s.parts.push(l.slice(i, k + 1)); i = k }
      }
      delete s.d;
    }
  }
  async function useky(p) {
    const out = []; let off = 0;
    for (let i = 0; i < 6; i++) {
      const d = await post(RSD, { inSR: 4326, outSR: 4326, spatialRel: 'esriSpatialRelIntersects', outFields: 'OBJECTID,PSILNICE,SV,TV,PKOD_TR_K', geometryPrecision: 5, maxAllowableOffset: .00005, orderByFields: 'OBJECTID', resultOffset: off, ...p }), f = d.features || [];
      for (const x of f) {
        const a = x.attributes; let s = SEC.get(a.OBJECTID);
        if (!s && a.SV >= 300 && x.geometry) { const cls = RYCH[a.PKOD_TR_K] ? +a.PKOD_TR_K : 4; SEC.set(a.OBJECTID, s = { id: a.OBJECTID, ref: String(a.PSILNICE || '').trim(), cls, sv: a.SV, e: emise(a.SV, a.TV || 0, cls), lines: x.geometry.paths.map(q => q.map(c => [c[1], c[0]])) }) }
        if (s) out.push(s);
      }
      if (!d.exceededTransferLimit || !f.length) break; off += f.length;
    }
    return out;
  }
  // nově otevřené dálnice a rychlostní silnice, které sčítání ještě nemá: provoz podle ostatních úseků téže silnice
  function bezScitani(b, have) {
    const D = X.dop && X.dop(), o = []; if (!D) return o; const near = new Set(), key = (q, i, j) => Math.round(q[0] / .003 + i) + ',' + Math.round(q[1] / .0045 + j);
    for (const s of have) if (s.cls <= 2) for (const l of s.lines) for (const q of dens(l, .25)) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) near.add(key(q, i, j));
    ['motorway', 'trunk'].forEach(k => (D[k] || []).forEach((c, n) => {
      const ref = String((D[k + 'Ref'] || [])[n] || ''), l = []; for (let i = 0; i < c.length; i += 2) l.push([c[i], c[i + 1]]); if (l.length < 2) return; let run = [];
      const end = () => { if (run.length > 4) { const m = have.filter(s => s.ref === ref).map(s => s.sv).sort((a, b) => a - b), sv = m[m.length >> 1] || 15000, cls = k === 'motorway' ? 1 : 2, id = `n${ref}${run[0].map(v => v.toFixed(3))}`; o.push(SEC.get(id) || (SEC.set(id, { id, ref, cls, sv, est: 1, e: emise(sv, sv * .17, cls), lines: [run] }), SEC.get(id))) } run = [] };
      for (const q of dens(l, .3)) if (b.contains(q) && !near.has(key(q, 0, 0))) run.push(q); else end(); end();
    }));
    return o;
  }
  const hl = (e, s) => { s = Math.max(s, 12); return e + 15.8 - 10 * lg(s) - .0142 * s ** .9 + Math.min(0, 2.5 / s * (34 + 600 / s) - 4.8) };
  const hd = (e, db) => { if (hl(e, 12) < db) return 0; let a = 12, b = 3000; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; hl(e, m) > db ? a = m : b = m } return a };
  const HP = [[50, '#ffff72'], [55, '#ffc200'], [60, '#e50000'], [65, '#b50000'], [70, '#62146e'], [75, '#001f9c']];
  let _rh; const rendH = () => _rh ||= L.canvas({ pane: 'uradh', padding: OKRAJ });
  const Hluk = L.LayerGroup.extend({
    onAdd(m) { L.LayerGroup.prototype.onAdd.call(this, m); m.on('moveend', this._later, this); this._go() },
    onRemove(m) { m.off('moveend', this._later, this); clearTimeout(this._t); this._k = (this._k || 0) + 1; this._bb = null; this.clearLayers(); L.LayerGroup.prototype.onRemove.call(this, m) },
    _later() { clearTimeout(this._t); this._draw(); this._t = setTimeout(() => this._go(), 350) },
    async _go() {
      const m = this._map; if (!m) return; const z = m.getZoom(), v = m.getBounds(), lv = z < 10.5 ? 0 : z < 12.5 ? 1 : 2; if (z < 8) return this.clearLayers();
      if (this._bb && this._bb.contains(v) && lv <= this._lv) return;
      const k = this._k = (this._k || 0) + 1, b = v.pad(.25);
      try {
        const l = await useky({ where: ["PKOD_TR_K IN ('1','2') AND SV>=3000", "PKOD_TR_K IN ('1','2') OR SV>=3000", 'SV>=500'][lv], geometryType: 'esriGeometryEnvelope', geometry: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(x => x.toFixed(4)).join(',') });
        l.push(...bezScitani(b, l)); if (k !== this._k) return;
        l.sort((a, b) => a.cls - b.cls); this._l = l; this._bb = b; this._lv = lv;
        for (let i = 0; i < l.length; i += 250) { await pokryti(l.slice(i, i + 250)); if (k !== this._k) return; this._draw() }
      } catch (e) { if (k === this._k) { this._bb = null; if (!this._w) { this._w = 1; X.toast('Provoz silnic z ŘSD teď nejde načíst, hluk je jen z úřední mapy') } } }
    },
    _draw() {
      this.clearLayers(); const m = this._map; if (!m || !this._l || m.getZoom() < 8) return;
      const z = m.getZoom(), c = m.getCenter(), mpp = 40075016.7 * Math.cos(c.lat * Math.PI / 180) / 256 / 2 ** z, sz = m.getSize(), r = Math.hypot(sz.x, sz.y) * .72 * mpp, ky = 111200, kx = 111320 * Math.cos(c.lat * Math.PI / 180), rec = this._l;
      // úseky silnic v metrech od středu mapy; dál než dosah nejslabšího pásma se nic nekreslí
      const f = [];
      for (const s of rec) {
        if (!s.parts || !s.parts.length || !(z >= 12.5 || s.cls <= 2 || s.sv >= 3000)) continue; const R = s.R ||= HP.map(([db]) => hd(s.e, db)), lim = R[0] + r; if (!R[0]) continue;
        for (const p of s.parts) {
          let run = null, d = Infinity; const end = () => { if (run) f.push({ R, d, p: run }); run = null; d = Infinity };
          for (let i = 1; i < p.length; i++) {
            const ax = (p[i - 1][1] - c.lng) * kx, ay = (p[i - 1][0] - c.lat) * ky, dx = (p[i][1] - c.lng) * kx - ax, dy = (p[i][0] - c.lat) * ky - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0, e = Math.hypot(ax + t * dx, ay + t * dy);
            if (e > lim) { end(); continue } (run ||= [p[i - 1]]).push(p[i]); d = Math.min(d, e);
          }
          end();
        }
      }
      // pásmo, které pokrývá celý výřez, stačí jako obdélník a slabší pásma pod ním odpadnou
      let z0 = -1; HP.forEach((_, i) => { if (f.some(q => q.R[i] >= q.d + r)) z0 = i });
      const o = { pane: 'uradh', renderer: rendH(), interactive: false };
      if (z0 >= 0) this.addLayer(L.rectangle(m.getBounds().pad(.25), { ...o, stroke: false, fillColor: HP[z0][1], fillOpacity: 1 }));
      // od nejslabšího pásma po nejsilnější, takže se pásma sousedních silnic spojí
      for (let i = z0 + 1; i < HP.length; i++) for (const q of f) { const w = 2 * q.R[i] / mpp; if (w >= 1.5 && q.d < q.R[i] + r) this.addLayer(L.polyline(q.p, { ...o, color: HP[i][1], weight: w, opacity: 1, lineCap: 'round', lineJoin: 'round', noClip: true })) }
    }
  });
  // hluk v bodě: součet silnic v okolí, které úřední mapa nepokrývá (z každé jen nejhlasitější úsek), a nejbližší silnice
  const hlukAt = async (la, lo) => {
    const l = await useky({ where: 'SV>=500', geometryType: 'esriGeometryPoint', geometry: lo + ',' + la, distance: 1500, units: 'esriSRUnit_Meter' }); l.push(...bezScitani(L.latLng(la, lo).toBounds(3000), l)); await pokryti(l);
    const D = p => lineD(la, lo, p.map(q => q.map(c => [c[1], c[0]]))), by = {}; let top = null, near = null;
    for (const r of l) { const s = D(r.lines); if (s < 150 && (!near || s < near.s)) near = { r, s }; if (r.parts.length) { const d = D(r.parts), x = hl(r.e, d); if (d < 1500) { by[r.ref] = Math.max(by[r.ref] || 0, x); if (!top || x > top.x) top = { r, s: d, x } } } }
    const sum = Object.values(by).reduce((a, x) => a + 10 ** (x / 10), 0); return { db: sum ? 10 * lg(sum) : 0, top, near };
  };

  /* ---------- územní plány (kraje, které výkresy zveřejňují jako mapovou službu) ---------- */
  const K = s => X.norm(s).replace(/[-–.]/g, ' ').replace(/\bnad\s+|\bn\s+/g, 'n').replace(/\bpod\s+|\bp\s+/g, 'p').replace(/\b(u|v|ve|na)\s+/g, (m, a) => a[0]).replace(/[^a-z0-9]/g, '');
  const ALIAS = { UP_Dobra_Voda_uCB: 'Dobrá Voda u Českých Budějovic', UP_HadrRosicka: 'Hadravova Rosička', UP_Hlavatce_Sob: 'Hlavatce', UP_Hluboka: 'Hluboká nad Vltavou', UP_JarosovNadNezarkou: 'Jarošov nad Nežárkou', UP_KostelecNadVltavou: 'Kostelec nad Vltavou', UP_Rozmberk: 'Rožmberk nad Vltavou', UP_StareMesto: 'Staré Město pod Landštejnem', UP_StrazNadNezarkou: 'Stráž nad Nežárkou', UP_Suchdol: 'Suchdol nad Lužnicí', UP_Sv_Jan_nMalsi: 'Svatý Jan nad Malší', UP_TSviny: 'Trhové Sviny' };
  let _jck; const jckIdx = () => _jck ||= get(JCK + 'DMVS_upd').then(d => {
    const m = {}; const add = (k, n) => (m[k] ||= []).includes(n) || m[k].push(n);
    for (const s of d.services) { const n = s.name.split('/')[1]; if (!n.startsWith('UP_')) continue; const t = n.slice(3).replace(/_/g, ' '); add(K(ALIAS[n] || t), n); if (/ [A-Z][A-Za-z]$/.test(t)) add(K(t.replace(/ [A-Z][A-Za-z]$/, '')), n) }
    return m;
  }).catch(e => { _jck = null; throw e });
  const _lay = {}; const jckLayer = n => _lay[n] ||= get(`${JCK}DMVS_upd/${n}/MapServer`).then(d => { const l = d.layers.filter(x => !x.subLayerIds); return (l.find(x => /hlavn/i.test(x.name)) || l.find(x => /koordina/i.test(x.name)) || l[0]).id }).catch(() => { delete _lay[n]; return null });
  const JCKR = 'Jihočeský kraj', MSKR = 'Moravskoslezský kraj', PHAR = 'Hlavní město Praha';
  const upKraj = k => k === JCKR || k === MSKR || /Praha/.test(k || '');
  const Up = L.LayerGroup.extend({
    onAdd(m) {
      L.LayerGroup.prototype.onAdd.call(this, m); this._obce = {};
      this.addLayer(L.tileLayer(MSK + '/tile/{z}/{y}/{x}', { pane: 'urad', opacity: .72, minZoom: 11.5, maxZoom: 20, maxNativeZoom: 18, bounds: [[49.38, 17.14], [50.33, 18.87]] }));
      this.addLayer(new Dyn((bb, w, h, k, b) => b.intersects([[49.94, 14.22], [50.18, 14.71]]) ? expI(PHA)(bb, w, h) : null, { min: 12, op: .7, k: 1 }));
      m.on('moveend', this._later, this); this._go();
    },
    onRemove(m) { m.off('moveend', this._later, this); clearTimeout(this._t); this.clearLayers(); this._obce = {}; L.LayerGroup.prototype.onRemove.call(this, m) },
    _later() { clearTimeout(this._t); this._t = setTimeout(() => this._go(), 300) },
    refresh() { },
    async _go() {
      const m = this._map; if (!m) return; const z = m.getZoom(), c = m.getCenter(), v = m.getBounds(), want = {};
      if (z >= 12.5) {
        const N = v.getNorth() + .045, S = v.getSouth() - .045, E = v.getEast() + .07, W = v.getWest() - .07;
        const t = TOWNS().filter(t => t[5] === JCKR && t[1] < N && t[1] > S && t[2] < E && t[2] > W).sort((a, b) => (a[1] - c.lat) ** 2 + ((a[2] - c.lng) * .65) ** 2 - (b[1] - c.lat) ** 2 - ((b[2] - c.lng) * .65) ** 2).slice(0, z < 14 ? 14 : 7);
        if (t.length) { let ix; try { ix = await jckIdx() } catch (e) { return X.toast('Územní plány Jihočeského kraje teď neodpovídají') } if (this._map !== m) return; t.forEach(o => (ix[K(o[0])] || []).forEach(n => want[n] = o)) }
      }
      for (const n in this._obce) if (!want[n]) { this._obce[n] && this.removeLayer(this._obce[n]); delete this._obce[n] }
      for (const n in want) if (!(n in this._obce)) {
        this._obce[n] = null;
        Promise.all([jckLayer(n), obRing(want[n])]).then(([id, clip]) => { if (id == null || !this._map || !(n in this._obce) || this._obce[n]) return; this.addLayer(this._obce[n] = new Dyn(exp(`${JCK}DMVS_upd/${n}/MapServer`, { layers: 'show:' + id }), { min: 12.5, op: .72, k: 1, clip })) });
      }
    }
  });

  /* ---------- seznam vrstev ---------- */
  const sw = (c, t) => `<span><i style="background:${c}"></i>${t}</span>`, hat = c => `repeating-linear-gradient(135deg,${c} 0 2px,transparent 2px 5px)`;
  const V_ELEC = s => { const v = volt(s.napeti); return { c: v > 220 ? '#8a1c9c' : v > 110 ? '#c2185b' : v > 35 ? '#e0432b' : '#a8660a', w: v > 110 ? 2.6 : v > 35 ? 2.2 : 1.5, op: opV(v), vn: v <= 35 } };
  const DEF = [
    ['Pozemky a územní plány', [
      ['kat', 'Katastrální mapa', 16, 'Hranice a čísla parcel, budovy. Klepnutím na parcelu ji vyberete a uvidíte výměru, druh pozemku a odkaz na vlastníka.', () => new Dyn((bb, w, h) => KN + '?' + new URLSearchParams({ service: 'WMS', version: '1.1.1', request: 'GetMap', styles: '', format: 'image/png', transparent: true, srs: 'EPSG:3857', width: w, height: h, bbox: bb, layers: X.sat() ? 'KN_I' : 'KN' }), { min: 16, op: 1, pane: 'uradk', k: 1 })],
      ['up', 'Územní plány obcí', 12.5, 'Hlavní výkres. Jako mapu ho zveřejňuje jen Jihočeský a Moravskoslezský kraj a Praha. Jinde klepněte na Prověřit místo a otevřete dokumenty obce.', () => new Up()],
    ]],
    ['Voda', [
      ['zapl', 'Záplavová území', 8, sw('#084594', 'pětiletá voda') + sw('#3182bd', 'dvacetiletá') + sw('#9ecae1', 'stoletá') + sw(hat('#c8102e'), 'aktivní zóna, kde se stavět nesmí'),
        () => new Dyn(exp(VUV, own([[11, fill([200, 16, 46, 255], 'esriSFSBackwardDiagonal', [200, 16, 46, 255])], [15, fill([8, 69, 148, 255])], [14, fill([49, 130, 189, 255])], [13, fill([158, 202, 225, 255])]])), { min: 8, op: .7 })],
      ['opvz', 'Ochrana zdrojů pitné vody', 9, 'Omezuje stavby, jímky, vrty i hnojení.', () => new Dyn(exp(VUV, own([[2, fill([0, 128, 128, 90], 'esriSFSSolid', [0, 110, 110, 255])], [3, fill([0, 160, 150, 90], 'esriSFSSolid', [0, 110, 110, 255])]])), { min: 9, op: .8 }), 'rgba(0,150,140,.4)'],
    ]],
    ['Sítě a ochranná pásma', [
      ['el', 'Elektrické vedení a sloupy', 10, sw('#8a1c9c', '400 kV') + sw('#c2185b', '220 kV') + sw('#e0432b', '110 kV') + sw('#a8660a', 'vysoké napětí do 35 kV') + sw('#e00000', 'všechna vedení včetně nízkého napětí a kabelů, po větším přiblížení') + '<b>Ochranná pásma</b>' + sw('rgba(217,130,0,.45)', 'dráty vysokého napětí, 7 m na každou stranu, izolované 2 m') + sw('rgba(224,0,0,.4)', 'kabel v zemi, 1 m') + 'U velmi vysokého napětí 12 až 20 m v barvě vedení. Dráty nízkého napětí pásmo ze zákona nemají. Podrobná pásma se ukážou od přiblížení na jednotlivé domy. Tečky jsou stožáry.',
        () => { const vec = new Vec({ min: 10, parts: z => [{ id: 88, f: 'napeti', where: z < 12.5 ? 'napeti IS NOT NULL' : '', sty: V_ELEC }, ...(z >= 14.5 ? [{ id: 87, f: 'OBJECTID', pt: 1, c: '#7a4a08' }] : [])] });
          const pas = new Pasma({ pane: 'uradp', minZoom: 17, maxZoom: 20, minNativeZoom: 17, maxNativeZoom: 18, opacity: .38, updateWhenZooming: false, updateWhenIdle: true, keepBuffer: 1, className: 'upas' }); pas.o = { zmena: () => { clearTimeout(pas._zt); pas._zt = setTimeout(() => vec._map && vec._draw(), 200) } };
          return L.layerGroup([vec, pas, new Dopl(), ...Dtm('el_ved', 'el_ved_prip')]) }, '#e00000'],
      ['tel', 'Telefon a internet', 14.7, 'Kabely a dráty CETIN a dalších operátorů.', () => L.layerGroup(Dtm('el_kom')), '#c000ff'],
      ['vk', 'Vodovod a kanalizace', 14.7, sw('#0060e0', 'vodovod') + sw('#9a6000', 'kanalizace'), () => L.layerGroup(Dtm('voda,kan', 'vod_prip,kan_prip')), '#0060e0'],
      ['plyn', 'Plyn a teplo v obci', 14.7, sw('#40e000', 'plyn') + sw('#ff8000', 'teplo'), () => L.layerGroup(Dtm('plyn,teplo', 'plyn_prip')), '#40e000'],
      ['potr', 'Dálkové plynovody a ropovody', 11, sw('#d08700', 'plyn') + sw('#4b3621', 'ropa a ostatní') + 'Jen dálková potrubí. Kolem nich platí i širší bezpečnostní pásmo.',
        () => new Vec({ min: 11, parts: () => [{ id: 89, f: 'druhmed_k', where: "druhmed_k IN ('PL','RO','ET','OS')", sty: a => ({ c: a.druhmed_k === 'PL' ? '#d08700' : '#4b3621', w: 2.4, d: '9 4' }) }] })],
      ['opd', 'Ochranná pásma silnic a tratí', 12.5, 'Dálnice 100 m, silnice I. třídy 50 m, II. a III. třídy 15 m, železnice 60 m. U silnic platí mimo zástavbu.',
        () => new Vec({ min: 12.5, parts: () => [{ id: 79, f: 'typsil_k', sty: a => ({ op: opS(a.typsil_k || 'S3'), c: '#d2571e', oc: '#d2571e' }) }, { id: 75, f: 'OBJECTID', sty: () => ({ op: 60, c: '#33414c', oc: '#33414c' }) }] }), 'rgba(210,87,30,.35)'],
      ['vyst', 'Silnice ve výstavbě', 7, '', () => new Vec({ min: 7, parts: () => [{ id: 81, f: 'silnice', sty: () => ({ c: '#b0008e', w: 3.4, d: '7 6' }) }] }), '#b0008e'],
    ]],
    ['Příroda a památky', [
      ['chu', 'Národní parky, CHKO, rezervace', 7, sw('#cdaa66', 'národní park') + sw('#cdf57a', 'CHKO') + sw('#cc3d3d', 'rezervace a přírodní památky'), () => new Dyn(exp(AOPK, { layers: 'show:0,4,5' }), { min: 7, op: .6 })],
      ['nat', 'Natura 2000', 7, 'Evropsky významné lokality a ptačí oblasti.', () => new Dyn(exp(AOPK, { layers: 'show:11,12' }), { min: 7, op: .55 }), '#b3b5ff'],
      ['pam', 'Památky a památkové zóny', 10, sw('rgba(255,0,0,.3)', 'rezervace') + sw('rgba(0,112,255,.3)', 'zóna') + sw('rgba(130,130,130,.35)', 'ochranné pásmo') + sw(hat('#005ce6'), 'kulturní památka'), () => new Dyn(exp(NPU, { layers: 'show:13,14,18,19,20,21' }), { min: 10, op: .85 })],
    ]],
    ['Podloží a hluk', [
      ['pod', 'Poddolovaná území a stará důlní díla', 9, '', () => new Dyn(expG(GEO + 'Dulni_Dila/poddolovana_uzemi/MapServer', { layers: 'show:1' }), { min: 9, op: .55 }), '#7f1b1b'],
      ['ses', 'Sesuvy půdy', 10, '', () => new Dyn(expG(GEO + 'Geohazardy/svahove_nestability/MapServer', own([[1, fill([225, 90, 30, 150], 'esriSFSSolid', [180, 60, 10, 255])]])), { min: 10, op: .8 }), '#e15a1e'],
      ['rad', 'Radon v podloží', 9.5, sw('#ffbebe', 'vysoký') + sw('#ffd37f', 'střední') + sw('#ffffbe', 'nízký') + 'Mapa v měřítku 1 : 50 000, hranice jsou přesné na desítky metrů.', () => new Dyn(expG(GEO + 'Geohazardy/radon50/MapServer', { layers: 'show:1' }), { min: 9.5, op: .6 })],
      ['hor', 'Horniny v podloží', 9.5, 'Každá hornina má svou barvu. Její název uvidíte, když vyberete parcelu nebo prověříte místo. Mapa v měřítku 1 : 50 000.', () => new Dyn(expG(GEO + 'Geologie/geologicka_mapa50/MapServer', { layers: 'show:2' }), { min: 9.5, op: .55 }), '#f29ac4'],
      ['loz', 'Ložiska surovin a těžba', 9, sw('#d79e9e', 'dobývací prostor') + sw('#beffe8', 'chráněné ložisko'), () => new Dyn(exp(RUI, { layers: 'show:22,24' }), { min: 9, op: .8 })],
      ['hluk', 'Hluk ze silnic a železnic', 8, HP.map(([d, c]) => sw(c, d + (d === 75 ? ' dB a víc' : ' dB'))).join('') + 'Úřední hluková mapa 2022 včetně velkých měst. Silnice, které v ní nejsou (nové úseky dálnic a méně vytížené silnice), jsou dopočtené z provozu v roce 2025, bez vlivu terénu, domů a protihlukových stěn.',
        () => L.layerGroup([...['Silnice', 'Zeleznice', 'Aglomerace_Silnice', 'Aglomerace_Zeleznice'].map(n => new Dyn(expI(SHM + n + '_Ldvn/ImageServer'), { min: 8, op: .42, k: 1 })), new Hluk()])],
    ]]
  ];
  const ALL = DEF.flatMap(g => g[1]), on = store.get('urad', {}), live = {}, opened = {};
  for (const [n, z, e] of [['urad', 401], ['uradh', 401], ['uradk', 406], ['uradp', 406], ['uradv', 407], ['uradx', 412]]) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = 'none' } map.getPane('uradh').style.opacity = .42;
  function set(k, v) {
    const d = ALL.find(x => x[0] === k); if (!d) return; v ? on[k] = 1 : delete on[k]; store.set('urad', on);
    if (v && !live[k]) (live[k] = d[4]()).addTo(map); else if (!v && live[k]) { live[k].remove(); delete live[k] }
    if (v && map.getZoom() < d[2]) X.toast(`${d[1]}: přibližte mapu, vrstva se ukáže`);
  }
  function panel() {
    return DEF.map(([g, ls], i) => {
      const n = ls.filter(l => on[l[0]]).length, op = opened[i] ?? n > 0;
      return `<details class="ug" data-ug="${i}"${op ? ' open' : ''}><summary>${g}${n ? `<span class="n">${n}</span>` : ''}</summary>` + ls.map(([k, t, min, leg, , c]) =>
        `<label class="lr"><input type="checkbox" data-ur="${k}"${on[k] ? ' checked' : ''}>${c ? `<i class="a" style="background:${c}"></i>` : ''}<span>${t}<em data-umin="${min}"${on[k] && map.getZoom() < min ? '' : ' hidden'}>Přibližte mapu</em></span></label>${leg && on[k] ? `<div class="uleg">${leg}</div>` : ''}`).join('') + '</details>';
    }).join('') + '<span class="lnote">Data úřadů: ČÚZK, digitální technické mapy krajů, VÚV, AOPK, NPÚ, Česká geologická služba, Ministerstvo zdravotnictví, kraje.</span>';
  }
  map.on('zoomend', () => document.querySelectorAll('[data-umin]').forEach(e => { const k = e.closest('label').querySelector('input'); e.hidden = !k.checked || map.getZoom() >= +e.dataset.umin }));
  document.addEventListener('toggle', e => { const g = e.target.dataset && e.target.dataset.ug; if (g !== undefined) opened[g] = e.target.open }, true);
  Object.keys(on).forEach(k => { const d = ALL.find(x => x[0] === k); d ? (live[k] = d[4]()).addTo(map) : delete on[k] });

  /* ---------- prověrka místa ---------- */
  const DRUH = { 2: 'orná půda', 3: 'chmelnice', 4: 'vinice', 5: 'zahrada', 6: 'ovocný sad', 7: 'trvalý travní porost', 10: 'lesní pozemek', 11: 'vodní plocha', 13: 'zastavěná plocha a nádvoří', 14: 'ostatní plocha' };
  const HL = { 1: '50 až 55', 2: '55 až 60', 3: '60 až 65', 4: '65 až 70', 5: '70 až 75' };
  const cache = {};
  const uniq = a => [...new Set(a.filter(Boolean))];
  // každá kontrola vrací seznam nálezů [závažnost, nadpis, vysvětlení]; prázdný seznam = bez nálezu. bad = vážné, warn = pozor, info = dobré vědět
  const cp = p => `${p.a.druhcislovanikod === 1 ? 'st. ' : ''}${esc(p.a.cisloparcely)}`, pn = p => `${p.own ? 'tuto parcelu' : 'vedlejší parcelu'} ${cp(p)}`, pi = p => `${p.own ? 'touto parcelou' : 'vedlejší parcelou'} ${cp(p)}`;
  const pd = p => p.own ? '' : `Parcela má ${nf.format(p.a.vymeraparcely)} m² (${DRUH[p.a.druhpozemkukod] || ''}). Ověřte, jestli patří k nemovitosti. `;
  // kolik metrů čtverečních parcely leží v ochranném pásmu drátů vysokého napětí
  function plocha(dt, p, n) {
    const V = dt.ved.filter(v => v.vn && !v.zem), T = dt.ved.filter(v => !(v.vn && !v.zem)); if (!V.length) return '';
    // bod čáry patří k vysokému napětí, když je nejbližší zjištěný bod vysoké napětí
    const nej = (q, a) => a.reduce((m, v) => { const d = Math.hypot(v.p.i - q.i, v.p.j - q.j); return d < m[0] ? [d, v] : m }, [1e9, null]), body = [];
    for (const q of dt.el) { if (q.in[n] > 21) continue; const a = nej(q, V); if (a[0] < 60 && a[0] <= nej(q, T)[0]) body.push([q.la, q.lo, a[1].op]) }
    const f = p.r.flat(), ys = f.map(c => c[1]), xs = f.map(c => c[0]), ky = 111200, y0 = Math.min(...ys), kx = 111320 * Math.cos(y0 * Math.PI / 180), h = Math.max(1, Math.sqrt(p.a.vymeraparcely / 12000)); let s = 0;
    for (let y = y0; y <= Math.max(...ys); y += h / ky) for (let x = Math.min(...xs); x <= Math.max(...xs); x += h / kx) if (body.some(b => Math.hypot((b[0] - y) * ky, (b[1] - x) * kx) <= b[2]) && inPoly(y, x, p.r)) s += h * h;
    return s < 5 ? '' : `V ochranném pásmu leží asi ${nf.format(s < 100 ? Math.round(s / 5) * 5 : Math.round(s / 10) * 10)} m² parcely. `;
  }
  function checks(la, lo) {
    const q = (u, m, p) => at(u, la, lo, m, p);
    return {
      'záplavy': async () => {
        const [az, q5, q20, q100, q500] = await Promise.all([11, 15, 14, 13, 12].map(i => q(`${VUV}/${i}`, 0, { outFields: 'NAZ_TOK' }))); const r = A([az, q5, q20, q100, q500].find(x => x.length) || [])[0]?.NAZ_TOK?.trim(), t = r ? ` (${esc(r)})` : '';
        if (az.length) return [['bad', 'Aktivní zóna záplavového území' + t, 'Nové stavby jsou tu až na výjimky zakázané (§ 67 vodního zákona). Pojištění proti povodni může být drahé nebo nedostupné.']];
        const y = q5.length ? 5 : q20.length ? 20 : q100.length ? 100 : 0;
        if (y) return [[y < 100 ? 'bad' : 'warn', `Záplavové území ${y}leté vody${t}`, 'Ke stavbě je potřeba souhlas vodoprávního úřadu. Předem si zjistěte cenu pojištění.']];
        return q500.length ? [['info', 'Na okraji záplavy pětisetleté vody' + t, 'Zasáhla by ho jen mimořádná povodeň.']] : [];
      },
      'ochrana pitné vody': async () => {
        const [a, b, c] = await Promise.all([q(VUV + '/3'), q(VUV + '/2'), q(VUV + '/0', 0, { outFields: 'NAZ_CHO' })]), o = [], z = A([...a, ...b]).filter(x => x.PLATNOST !== 'ne');
        if (z.length) { const s = z.map(x => String(x.STUPEN || '').trim()).sort()[0]; o.push([s[0] === '1' ? 'bad' : 'warn', `Ochranné pásmo vodního zdroje${/^\d/.test(s) ? `, ${s[0]}. stupeň` : ''}`, 'Může omezit jímku, čističku, vrt, hnojení i stavby. Podmínky určuje rozhodnutí vodoprávního úřadu.']) }
        if (c.length) o.push(['info', 'Chráněná oblast přirozené akumulace vod', esc(A(c)[0].NAZ_CHO || '')]); return o;
      },
      'elektrické vedení': async () => {
        const [f, dop, dt] = await Promise.all([q(ZAB + '/88', 300, { returnGeometry: true, outFields: 'napeti', geometryPrecision: 6 }), doplneno(), sitDtm(la, lo).catch(() => null)]), par = dt ? dt.par : await parcels(la, lo).catch(() => []), best = {}, o = [], uplne = dt && dt.el.length > 0;
        const sup = dop.map(v => ({ v, p: [v.ll.map(c => [c[1], c[0]])] })).filter(x => lineD(la, lo, x.p) < 300);
        const L1 = [...f.map(x => ({ v: volt(x.attributes.napeti), p: x.geometry.paths })), ...sup.filter(x => x.v.t !== 'nn').map(x => ({ v: 0, p: x.p, n: x.v.n }))];
        for (const x of L1) { const d = lineD(la, lo, x.p); if (!(x.v in best) || d < best[x.v]) best[x.v] = d }
        const hit = new Set();
        par.forEach((p, i) => {
          if (!dt) return; const uv = dt.ved.filter(v => v.p.in[i] < -.7), u = f => uv.find(f), kv = v => v.kv ? ' ' + String(v.kv).replace('.', ',') + ' kV' : '', kdo = v => v.kdo ? ` Správce: ${esc(v.kdo.trim().replace(/\.$/, ''))}.` : '';
          const vn = u(v => v.vn && !v.zem), vk = u(v => v.vn && v.zem), nn = u(v => !v.vn && !v.zem && !v.obec), nk = u(v => !v.vn && v.zem && !v.obec), vo = u(v => v.obec), bl = vn ? null : dt.ved.filter(v => v.vn && !v.zem && v.p.in[i] <= v.op).sort((a, b) => a.p.in[i] - b.p.in[i])[0], w = v => v.op;
          if (vn || bl) { const v = vn || bl; hit.add(v.vvn ? v.kv : 0); o.push([vn ? 'bad' : 'warn', `Vysoké napětí${kv(v)} ${vn ? 'vede přes' : 'zasahuje ochranným pásmem na'} ${pn(p)}`, `${pd(p)}${plocha(dt, p, i)}Do ${w(v)} m od krajního vodiče se bez souhlasu správce sítě nesmí stavět a stromy tam mohou mít nejvýš 3 m.${w(v) === 7 ? ' U vedení z doby před rokem 1995 je pásmo 10 m.' : ''}${kdo(v)}`]) }
          if (vk) o.push(['warn', `Podzemní kabel vysokého napětí${kv(vk)} pod ${pi(p)}`, `${pd(p)}Do 1 m od kabelu se bez souhlasu správce nesmí stavět ani kopat.${kdo(vk)}`]);
          // na parcele domu jde o jeho vlastní připojení
          if (p.a.druhpozemkukod === 13) return;
          if (nn) o.push(['warn', `Dráty nízkého napětí vedou přes ${pn(p)}`, `${pd(p)}Může to být přípojka domu nebo vedení k sousedům. Ochranné pásmo ze zákona nemá, ale stavba i stromy od něj musí mít bezpečný odstup a správce k němu musí mít přístup.${kdo(nn)}`]);
          if (nk) o.push(['info', `Kabel nízkého napětí pod ${pi(p)}`, `${pd(p)}Může to být i přípojka domu. Do 1 m od kabelu se bez souhlasu správce nesmí stavět ani kopat.${kdo(nk)}`]);
          if (vo) o.push(['info', `Obecní elektrická síť ${vo.zem ? 'pod' : 'nad'} ${pi(p)}`, `${pd(p)}Obvykle veřejné osvětlení. Před stavbou nebo kopáním se zeptejte obce.${kdo(vo)}`]);
        });
        for (const p of par) {
          let m = null; for (const x of L1) { if (uplne && x.v <= 35 || hit.has(x.v)) continue; const w = opV(x.v), d = overlap(x.p, p.r, la, lo); if (d <= w && (!m || d < m.d)) m = { d, w, x } }
          if (m) { hit.add(m.x.v); o.push([m.d ? 'warn' : 'bad', `${m.x.v ? `Vedení ${m.x.v} kV` : 'Vysoké napětí'} ${m.d ? 'zasahuje ochranným pásmem na' : 'vede přes'} ${pn(p)}`, `${pd(p)}Do ${m.w} m od krajního vodiče se bez souhlasu správce sítě nesmí stavět a stromy tam mohou mít nejvýš 3 m.${m.w === 7 ? ' U vedení z doby před rokem 1995 je pásmo 10 m.' : ''}`]) }
          for (const x of sup) if (!uplne && x.v.t === 'nn' && overlap(x.p, p.r, la, lo) === 0) o.push(['warn', `Sloupy a dráty vedou přes ${pn(p)}`, `${esc(x.v.n)}. ${pd(p)}Úřední mapy taková vedení neukazují. Vlastníka a podmínky zjistíte u správců sítí.`]);
        }
        return [...o, ...Object.entries(best).sort((a, b) => b[0] - a[0]).filter(([v, d]) => +v > 35 || d < 100).map(([v, d]) => {
          v = +v; const w = opV(v), t = v ? `Vedení ${v} kV` : 'Vysoké napětí, obvykle 22 kV', at = hit.has(v) ? ' od bodu inzerátu' : '';
          return [d <= w + 3 ? 'bad' : v > 35 && d < 100 ? 'warn' : d < 30 && !at ? 'warn' : 'info', `${t}, ${mt(d)}${at}`, d <= w + 3 ? `Místo leží v ochranném pásmu ${w} m od krajního vodiče. Bez souhlasu správce sítě se tu nesmí stavět ani sázet vysoké stromy.` : `Ochranné pásmo je ${w} m od krajního vodiče${v > 35 ? '' : ', u vedení z doby před rokem 1995 až 10 m'}. Poloha v mapě může být o několik metrů jinde.`];
        })];
      },
      'sítě u domu': async () => {
        const d = await sitDtm(la, lo), o = []; if (!d.any) return [['info', 'Sítě v okolí nejsou zakreslené', 'Digitální technická mapa tu nemá žádné vedení do 90 m. Na elektřinu, vodu a odpady se zeptejte prodávajícího.']];
        const NM = { el: 'elektřina', voda: 'vodovod', kan: 'kanalizace', plyn: 'plyn', tel: 'telefon nebo internet' }, dum = d.par.filter(p => p.a.druhpozemkukod === 13), poz = d.par.filter(p => p.own || p.a.druhpozemkukod !== 13);
        const u = [], bl = [], ne = [], ne2 = k => Math.max(5, Math.round(k / 5) * 5);
        for (const k in NM) {
          if (!d[k].length) { ne.push(NM[k]); continue }
          const m = Math.min(...d[k].map(p => dum.length ? Math.min(...dum.map(q => d.pos(p, q.r))) : p.d)); m <= 7.5 ? u.push(NM[k]) : bl.push(`${NM[k]} ${ne2(m)} m`);
        }
        const V = (a, t) => a.length ? `${t} ${a.join(', ')}. ` : '', od = dum.length ? 'od domu' : 'od bodu na mapě';
        o.push(['info', u.length ? `Sítě u domu: ${u.join(', ')}` : `Sítě v dosahu: ${bl.map(x => x.replace(/ \d+ m$/, '')).join(', ')}`, `${V(bl, `Nejblíž ${od}:`)}${V(ne, 'Do 90 m není zakreslená síť:')}Jestli je dům opravdu připojený, ověřte u prodávajícího. Některé sítě v mapě chybí.`]);
        for (const p of poz) {
          if (p.a.druhpozemkukod === 13) continue; const z = ['voda', 'kan', 'plyn', 'tel'].filter(k => d[k].some(x => d.pos(x, p.r) < -1)).map(k => NM[k]);
          if (z.length) o.push(['info', `Přes ${pn(p)} vede ${z.join(', ')}`, `${pd(p)}Může to být přípojka domu nebo cizí vedení. Nad ním a těsně u něj se nesmí stavět.`]);
        }
        return o;
      },
      'dálkové plynovody a ropovody': async () => {
        const f = await q(ZAB + '/89', 300, { returnGeometry: true, outFields: 'druhmed_k,druhmed_p', geometryPrecision: 6, where: "druhmed_k IN ('PL','RO','ET','OS')" }); if (!f.length) return [];
        const x = f.map(f => [lineD(la, lo, f.geometry.paths), f.attributes.druhmed_p]).sort((a, b) => a[0] - b[0])[0];
        return [[x[0] < 200 ? 'warn' : 'info', `Dálkové potrubí (${esc(x[1])}), ${mt(x[0])}`, 'Kromě ochranného pásma platí bezpečnostní pásmo, podle typu potrubí i přes 100 m. Ověřte u provozovatele, jestli se tu smí stavět.']];
      },
      'pásma silnic a tratí': async () => {
        const [s, z, v] = await Promise.all([q(ZAB + '/79', 110, { returnGeometry: true, outFields: 'typsil_k,typsil_p,silnice', geometryPrecision: 6 }), q(ZAB + '/75', 110, { returnGeometry: true, outFields: 'OBJECTID', geometryPrecision: 6 }), q(ZAB + '/81', 2000, { returnGeometry: true, outFields: 'silnice', geometryPrecision: 5 })]), o = [];
        const near = f => f.map(x => [lineD(la, lo, x.geometry.paths), x.attributes]).sort((a, b) => a[0] - b[0]);
        const r = near(s).map(([d, a]) => [d, a, opS(a.typsil_k || 'S3')]).filter(x => x[0] <= x[2]).sort((a, b) => b[2] - a[2])[0];
        if (r) o.push([r[2] > 15 ? 'warn' : 'info', `${r[2] === 100 ? 'Dálnice' : r[2] === 50 ? 'Silnice I. třídy' : 'Silnice II. nebo III. třídy'}${r[1].silnice ? ' ' + esc(r[1].silnice) : ''}, ${mt(r[0])}`, `Ochranné pásmo je ${r[2]} m od osy. Platí jen mimo souvislou zástavbu obce.`]);
        const t = near(z)[0]; if (t && t[0] <= 60) o.push(['warn', `Železnice, ${mt(t[0])}`, 'Místo leží v ochranném pásmu dráhy (60 m). Ke stavbě je potřeba souhlas drážního úřadu.']);
        const n = near(v)[0]; if (n) o.push(['warn', `Nová silnice ve výstavbě${n[1].silnice ? ' ' + esc(n[1].silnice) : ''}, ${mt(n[0])}`, 'Po dokončení se tu může změnit hluk i doprava.']); return o;
      },
      'les': async () => (await q(ZAB + '/142', 50, { returnCountOnly: true })) ? [['info', 'Les do 50 m', 'Ke stavbě do 30 m od lesa je potřeba stanovisko správy lesů (§ 14 lesního zákona).']] : [],
      'chráněná příroda': async () => {
        const F = { outFields: 'KAT,NAZEV' }, [v, z, m, mo, e, p] = await Promise.all([q(AOPK + '/0', 0, F), q(AOPK + '/1', 0, { outFields: 'KAT,NAZEV,ZONA' }), q(AOPK + '/4', 0, F), q(AOPK + '/5', 0, { outFields: '*' }), q(AOPK + '/11', 0, F), q(AOPK + '/12', 0, F)]), o = [], zn = A(z)[0]?.ZONA;
        for (const a of A(v)) o.push([a.KAT === 'NP' || /^(I|II|A|B)$/.test(zn || '') ? 'bad' : 'warn', `${a.KAT === 'NP' ? 'Národní park' : a.KAT === 'CHKO' ? 'CHKO' : 'Ochranné pásmo parku'} ${esc(a.NAZEV)}${zn && a.KAT !== 'OP' ? `, ${esc(zn)}. zóna`.replace(/(A|B|C|D)\. zóna/, 'zóna $1') : ''}`, 'Ke stavbám se vyjadřuje ochrana přírody. Může určit vzhled domu, sklon střechy i použité materiály.']);
        if (m.length) o.push(['bad', `Přírodní rezervace nebo památka ${esc(A(m)[0].NAZEV)}`, 'Stavět se tu v podstatě nedá.']); else if (mo.length) o.push(['warn', 'Ochranné pásmo přírodní rezervace', 'Ke stavbě je potřeba souhlas ochrany přírody.']);
        const n = uniq(A([...e, ...p]).map(a => a.NAZEV)); if (n.length) o.push(['warn', `Natura 2000: ${esc(n.join(', '))}`, 'U větších záměrů se posuzuje vliv na přírodu.']); return o;
      },
      'památková ochrana': async () => {
        const F = { outFields: 'PrStavNazev' }, [k, nk, r, z, kz, op] = await Promise.all([14, 13, 18, 19, 20, 21].map(i => q(`${NPU}/${i}`, 0, F))), n = f => esc(A(f)[0].PrStavNazev || '').slice(0, 90), o = [];
        if (nk.length || k.length) o.push(['bad', `Kulturní památka: ${n(nk.length ? nk : k)}`, 'Každou opravu musí předem schválit památkáři. Dá se na ni ale získat dotace.']);
        if (r.length) o.push(['bad', `Památková rezervace ${n(r)}`, 'Závazné stanovisko je potřeba i k výměně oken nebo fasádě.']); else if (z.length || kz.length) o.push(['warn', `Památková zóna ${n(z.length ? z : kz)}`, 'K vnějším úpravám je potřeba stanovisko památkářů.']); else if (op.length) o.push(['info', 'Ochranné pásmo památky', n(op)]); return o;
      },
      'poddolování a sesuvy': async () => {
        const PD = GEO + 'Dulni_Dila/poddolovana_uzemi/MapServer/1', [i, b, d, s0, s] = await Promise.all([q(PD, 0, { outFields: 'nazev,surovina,stari' }), q(PD, 300, { outFields: 'nazev,surovina' }), q(GEO + 'Dulni_Dila/dulni_dila/MapServer/0', 300, { outFields: 'nazev_dila,druh_dila' }), q(GEO + 'Geohazardy/svahove_nestability/MapServer/1', 0, { outFields: 'objectid' }), q(GEO + 'Geohazardy/svahove_nestability/MapServer/1', 150, { outFields: 'objectid' })]), o = [];
        if (i.length) { const a = A(i)[0]; o.push(['bad', `Poddolované území ${esc(a.nazev)}`, `${esc(a.surovina || '')}${a.stari ? ', těžba ' + esc(a.stari) : ''}. Před koupí nechte statiku posoudit odborníkem.`]) } else if (b.length) o.push(['warn', `Poddolované území do 300 m (${esc(A(b)[0].nazev)})`, esc(A(b)[0].surovina || '')]);
        if (d.length) o.push(['warn', 'Staré důlní dílo do 300 m', esc(uniq(A(d).map(a => a.nazev_dila || a.druh_dila)).slice(0, 3).join(', '))]);
        if (s0.length) o.push(['bad', 'Sesuvné území', 'Stavbu i statiku musí posoudit geolog.']); else if (s.length) o.push(['warn', 'Sesuv půdy do 150 m', 'Zeptejte se na geologický posudek.']); return o;
      },
      'radon': async () => { const a = A(await q(GEO + 'Geohazardy/radon50/MapServer/1', 0, { outFields: 'radon_popis,hornina' }))[0]; if (!a || /nízký|nestanoven/.test(a.radon_popis || '')) return []; const v = /vysoký/.test(a.radon_popis); return [[v ? 'warn' : 'info', `${v ? 'Vysoký' : 'Střední'} radonový index podloží`, v ? 'U staršího domu si nechte radon změřit, u novostavby počítejte s protiradonovou izolací. Mapa je orientační.' : 'Před stavbou se dělá měření na pozemku. Mapa je orientační.']] },
      'ložiska a těžba': async () => { const [d, c] = await Promise.all([q(RUI + '/22', 0, { outFields: 'nazev,nerost' }), q(RUI + '/24', 0, { outFields: 'nazev,nerost' })]); const f = d.length ? d : c; if (!f.length) return []; const a = A(f)[0]; return [['warn', `${d.length ? 'Dobývací prostor' : 'Chráněné ložiskové území'} ${esc(a.nazev || '')}`, `${esc(a.nerost || '')}. Stavbu může omezit ochrana ložiska.`]] },
      'hluk': async () => {
        const g = s => get(SHM + s + '/ImageServer/identify', { geometry: JSON.stringify({ x: lo, y: la, spatialReference: { wkid: 4326 } }), geometryType: 'esriGeometryPoint', returnGeometry: false, returnCatalogItems: false }).then(d => parseInt(d.value) || 0);
        const [s, sm, z, zm, p] = await Promise.all([g('Silnice_Ldvn'), g('Aglomerace_Silnice_Ldvn'), g('Zeleznice_Ldvn'), g('Aglomerace_Zeleznice_Ldvn'), hlukAt(la, lo).catch(() => null)]), o = [], S = Math.max(s, sm), lim = 'Celodenní průměr venku. Mezní hodnota pro dopravu je 70 dB, rušivý bývá hluk už od 55 dB.';
        const n = p && p.near, tr = r => `${esc(r.ref)} (${nf.format(Math.round(r.sv / 100) * 100)} vozidel denně)`;
        if (S && !(p && p.db > 47.5 + 5 * Math.min(S, 6) + 2.5)) o.push([S >= 5 ? 'bad' : S >= 2 ? 'warn' : 'info', `Hluk ze silnice ${HL[S] || 'nad 75'} dB`, lim + ' Úřední hluková mapa 2022.']);
        else if (p && p.db >= 50) o.push([p.db >= 70 ? 'bad' : p.db >= 55 ? 'warn' : 'info', `Hluk ze silnice asi ${Math.round(p.db)} dB`, `Dopočet z provozu silnice ${tr(p.top.r)}, vzdálené ${mt(p.top.s)}. Nepočítá s terénem, domy ani protihlukovými stěnami, ve skutečnosti bývá tišeji. ${lim}`]);
        else if (n && n.r.sv >= 1000) o.push(['info', `Silnice ${tr(n.r)}, ${mt(n.s)}`, 'Hluk v místě vychází pod 50 dB.']);
        const Z = Math.max(z, zm); if (Z) o.push([Z >= 5 ? 'bad' : Z >= 2 ? 'warn' : 'info', `Hluk ze železnice ${HL[Z] || 'nad 75'} dB`, lim + ' Úřední hluková mapa 2022.']); return o;
      },
      'letiště a hřbitov': async () => { const [l, h] = await Promise.all([q(ZAB + '/125', 1500, { outFields: '*' }), q(ZAB + '/116', 100, { returnCountOnly: true })]), o = []; if (l.length) o.push(['info', 'Letiště do 1,5 km', esc(A(l)[0].nazev || A(l)[0].jmeno || 'Výšku staveb může omezovat ochranné pásmo.')]); if (h) o.push(['info', 'Hřbitov do 100 m', 'Kolem hřbitova může platit ochranné pásmo.']); return o },
    };
  }
  const hornina = (la, lo) => at(GEO + 'Geologie/geologicka_mapa50/MapServer/2', la, lo, 0, { outFields: 'hor_karto,hor_typ' }).then(f => { const a = A(f)[0]; if (!a) return ''; const t = String(a.hor_karto || '').replace(/<[^>]+>/g, '').trim(), y = String(a.hor_typ || '').trim(); return t + (y ? ` (${y})` : '') }, () => '');
  const radon = (la, lo) => at(GEO + 'Geohazardy/radon50/MapServer/1', la, lo, 0, { outFields: 'radon_popis' }).then(f => String(A(f)[0]?.radon_popis || ''), () => '');
  const base = (la, lo) => Promise.all([
    at(RUI + '/5', la, lo, 0, { outFields: 'id,cisloparcely,vymeraparcely,druhpozemkukod,druhcislovanikod' }), at(RUI + '/7', la, lo, 0, { outFields: 'kod,nazev' }), at(RUI + '/12', la, lo, 0, { outFields: 'kod,nazev' }), at(RUI + '/28', la, lo, 0, { outFields: 'nazev' }).catch(() => []), hornina(la, lo).then(h => [{ attributes: { t: h } }])
  ]).then(r => r.map(f => A(f)[0]));
  const ngup = o => 'https://uzemniplanovani.gov.cz/dokumenty-obci?' + new URLSearchParams({ p_p_id: 'ngup_tpd_v2_INSTANCE_vwhg', p_p_lifecycle: 0, p_p_state: 'normal', p_p_mode: 'view', _ngup_tpd_v2_INSTANCE_vwhg_territoryCode: o.kod, _ngup_tpd_v2_INSTANCE_vwhg_territoryParamName: 'codeMunicipality', _ngup_tpd_v2_INSTANCE_vwhg_searchTerms: o.nazev });
  const lnk = (u, t) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">${t}${ic('out')}</a>`;
  const RANK = { bad: 0, warn: 1, info: 2 };
  function run(la, lo) {
    const k = la.toFixed(5) + ',' + lo.toFixed(5); if (cache[k]) return cache[k];
    const st = cache[k] = { la, lo, base: null, res: {}, err: [], left: 0, cb: new Set() }, c = checks(la, lo), names = Object.keys(c); st.names = names; st.left = names.length + 1;
    const done = () => { st.left--; st.cb.forEach(f => f(st)) };
    base(la, lo).then(b => st.base = b, () => st.base = false).then(done);
    names.forEach(n => c[n]().then(r => st.res[n] = r, () => st.err.push(n)).then(() => { if (!st.left) return; done(); if (!st.left && st.err.length) delete cache[k] }));
    return st;
  }
  function html(st) {
    const [p, ku, ob, bp, ho] = st.base || [], rows = Object.values(st.res).flat().sort((a, b) => RANK[a[0]] - RANK[b[0]]), ok = st.names.filter(n => st.res[n] && !st.res[n].length), busy = st.left > 0;
    const allErr = !busy && st.err.length === st.names.length && !st.base; if (allErr) return '<div class="note"><b>Úřední mapy se nepodařilo načíst.</b> Zkontrolujte připojení. V náhledu v chatu tato část nefunguje, otevřete Hnízdo na webu nebo v počítači.</div>';
    const n = rows.filter(r => r[0] !== 'info').length, t = ob && TOWNS().filter(t => t[0] === ob.nazev).sort((a, b) => Math.hypot(a[1] - st.la, a[2] - st.lo) - Math.hypot(b[1] - st.la, b[2] - st.lo))[0];
    return `<p class="usum${busy ? ' busy' : ''}">${busy ? `Prověřuji úřední mapy, hotovo ${st.names.length + 1 - st.left} z ${st.names.length + 1}` : n ? `${X.plur(n, 'věc', 'věci', 'věcí')}, na které si dát pozor` : 'Žádné vážné omezení jsme nenašli'}</p>
      ${rows.length ? `<ul class="ures">${rows.map(r => `<li class="u-${r[0]}"><b>${r[1]}</b>${r[2] ? `<span>${r[2]}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${ok.length ? `<p class="uok">${ic('check')}<span><b>Bez nálezu:</b> ${ok.join(', ')}.</span></p>` : ''}
      ${!busy && st.err.length ? `<p class="h2n">Neodpověděly mapy: ${st.err.join(', ')}. Zkuste to za chvíli znovu.</p>` : ''}
      ${p ? `<table class="kv"><tr><td>Parcela v tomto bodě</td><td>${p.druhcislovanikod === 1 ? 'st. ' : ''}${esc(p.cisloparcely)}, k. ú. ${esc(ku?.nazev || '')}</td></tr><tr><td>Výměra parcely</td><td>${nf.format(p.vymeraparcely || 0)} m²</td></tr><tr><td>Druh pozemku</td><td>${DRUH[p.druhpozemkukod] || 'neuveden'}</td></tr>${bp ? `<tr><td>Bonita půdy</td><td><a href="https://bpej.vumop.cz/${esc(bp.nazev)}" target="_blank" rel="noopener">BPEJ ${esc(bp.nazev)}</a></td></tr>` : ''}${ho && ho.t ? `<tr><td>Hornina v podloží</td><td>${esc(ho.t)}</td></tr>` : ''}</table>` : st.base && !p ? '<p class="h2n">V tomto bodě katastr nemá digitální parcelu.</p>' : ''}
      <div class="ulinks">${p ? lnk(`https://nahlizenidokn.cuzk.gov.cz/ZobrazObjekt.aspx?typ=parcela&id=${p.id}`, 'Vlastník a břemena v katastru') : ''}${ob ? lnk(ngup(ob), 'Územní plán obce ' + esc(ob.nazev)) : ''}<button class="btn" type="button" data-umap="${st.la},${st.lo}">Parcely${t && upKraj(t[5]) ? ' a územní plán' : ''} v mapě</button></div>
      <p class="h2n">Platí pro bod na mapě, ne pro celý pozemek, a nenahrazuje vyjádření úřadů. Poloha sítí je orientační a některé v mapě chybí, závazné vyjádření dá zdarma jejich správce. Věcná břemena, zástavy a právo na příjezd ověřte na listu vlastnictví.</p>`;
  }
  function mount(el, la, lo) { const st = run(la, lo), f = s => { if (!el.isConnected) return s.cb.delete(f); el.innerHTML = html(s) }; el.innerHTML = html(st); if (st.left) st.cb.add(f) }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-umap]'); if (!b) return; const [la, lo] = b.dataset.umap.split(',').map(Number), t = TOWNS().reduce((m, t) => { const d = (t[1] - la) ** 2 + ((t[2] - lo) * .65) ** 2; return d < m[0] ? [d, t] : m }, [9, null])[1];
    X.toMap(la, lo, 17.25); set('kat', true); if (t && upKraj(t[5])) set('up', true); X.panel();
  });

  /* ---------- výběr parcel klepnutím do mapy ---------- */
  const PB = document.getElementById('bParc'), PE = document.getElementById('parc'), sel = []; let act = null, mode = false, rada = 0; const kuN = {};
  const cpt = a => `${a.druhcislovanikod === 1 ? 'st. ' : ''}${a.cisloparcely}`, parcOn = () => mode || !!on.kat;
  function parcMode(v) {
    if (v) { set('kat', true); X.panel(); if (map.getZoom() < 16) X.toast('Přibližte mapu, až uvidíte hranice parcel, a klepněte na parcelu'); else X.toast('Klepněte na parcelu, další klepnutí přidá další') }
    mode = v; PB.classList.toggle('on', v); PB.setAttribute('aria-pressed', v); map.getContainer().classList.toggle('vyber', v); if (!v) { sel.forEach(s => s.g.remove()); sel.length = 0; act = null; parcDraw() }
  }
  const styl = s => ({ pane: 'uradx', interactive: false, color: s === act ? '#0b5fff' : '#3d7dff', weight: s === act ? 3.5 : 2.2, fillColor: '#3d7dff', fillOpacity: s === act ? .32 : .2 });
  const zrus = s => { s.g.remove(); sel.splice(sel.indexOf(s), 1); if (act === s) act = sel[sel.length - 1] || null };
  async function parcTap(la, lo) {
    const my = ++rada, h = sel.find(s => inPoly(la, lo, s.r)); if (h) { zrus(h); return parcDraw() }
    PE.classList.add('busy'); let f;
    try { f = await at(RUI + '/5', la, lo, 0, { returnGeometry: true, geometryPrecision: 7, outFields: 'id,cisloparcely,vymeraparcely,druhpozemkukod,druhcislovanikod,katastralniuzemi' }) } catch (e) { PE.classList.remove('busy'); return X.toast('Katastr teď neodpovídá, zkuste to za chvíli') }
    PE.classList.remove('busy'); if (!f[0]) return X.toast('Tady katastr nemá digitální parcelu'); const a = f[0].attributes; if (sel.some(s => s.a.id === a.id)) return;
    const s = { a, la, lo, r: f[0].geometry.rings }; s.g = L.polygon(s.r.map(q => q.map(c => [c[1], c[0]])), styl(s)).addTo(map); sel.push(s); act = s; if (!mode) { mode = true; PB.classList.add('on'); PB.setAttribute('aria-pressed', true) }
    parcDraw();
    // panel nesmí zakrýt právě vybrané místo
    if (my === rada) { const b = PE.getBoundingClientRect(), m = map.getContainer().getBoundingClientRect(), p = map.latLngToContainerPoint([la, lo]), T = b.top - m.top, l = b.left - m.left; if (p.y > T - 40 && p.x > l - 40) map.panBy(b.width > m.width * .8 ? [0, p.y - T / 2] : [p.x - l / 2, 0]) }
    kuN[a.katastralniuzemi] ||= at(RUI + '/7', la, lo, 0, { outFields: 'nazev' }).then(x => A(x)[0]?.nazev || '', () => { delete kuN[a.katastralniuzemi]; return '' });
    const [ku, d, ho, ra] = await Promise.all([kuN[a.katastralniuzemi], a.druhpozemkukod === 13 ? at(RUI + '/3', la, lo, 0, { outFields: 'cisladomovni,pocetpodlazi,zastavenaplocha' }).then(x => A(x)[0], () => null) : null, hornina(la, lo), radon(la, lo)]);
    Object.assign(s, { ku, d, ho, ra }); parcDraw();
  }
  function parcDraw() {
    PE.classList.toggle('on', sel.length > 0); sel.forEach(s => s.g.setStyle(styl(s))); if (!sel.length) return PE.innerHTML = '';
    const sum = sel.reduce((a, s) => a + (s.a.vymeraparcely || 0), 0), m2 = v => nf.format(v || 0) + ' m²', y = PE.querySelector('.pl')?.scrollTop || 0;
    PE.innerHTML = `<div class="ph"><div><b>${sel.length === 1 ? 'Vybraná parcela' : X.plur(sel.length, 'parcela', 'parcely', 'parcel')}</b><span>${sel.length === 1 ? 'Klepnutím do mapy přidáte další' : 'Celkem ' + m2(sum)}</span></div><button type="button" data-p="konec" aria-label="Zrušit výběr parcel">${ic('x')}</button></div>
      <ul class="pl">${sel.map((s, i) => `<li class="${s === act ? 'act' : ''}"><div class="pr"><button type="button" class="pn" data-p="akt" data-i="${i}" aria-expanded="${s === act}"><b>${esc(cpt(s.a))}</b><span>${DRUH[s.a.druhpozemkukod] || 'druh neuveden'}</span><em>${m2(s.a.vymeraparcely)}</em></button><button type="button" class="px" data-p="pryc" data-i="${i}" aria-label="Odebrat parcelu ${esc(cpt(s.a))}">${ic('x')}</button></div>
        ${s === act ? `<div class="pd">${[s.ku && 'K. ú. ' + esc(s.ku), s.d && s.d.cisladomovni && `Dům č. p. ${esc(s.d.cisladomovni)}${s.d.pocetpodlazi ? `, podlaží: ${s.d.pocetpodlazi}` : ''}`, s.ho && 'Podloží: ' + esc(s.ho), s.ra && 'Radonový index: ' + esc(s.ra)].filter(Boolean).map(t => `<p>${t}</p>`).join('')}<div class="pb"><a class="btn" href="https://nahlizenidokn.cuzk.gov.cz/ZobrazObjekt.aspx?typ=parcela&id=${s.a.id}" target="_blank" rel="noopener">Vlastník${ic('out')}</a><button type="button" class="btn" data-p="prov">Prověřit místo</button></div></div>` : ''}</li>`).join('')}</ul>
      <button type="button" class="pc" data-p="kopie">Zkopírovat seznam parcel</button>`;
    const l = PE.querySelector('.pl'), li = l.querySelector('.act'); l.scrollTop = y;
    if (li) { const o = li.offsetTop - l.offsetTop; if (o + li.offsetHeight > l.scrollTop + l.clientHeight || o < l.scrollTop) l.scrollTop = Math.min(o, l.scrollHeight - l.clientHeight) }
  }
  if (PB && PE) {
    PB.onclick = () => { X.stop(); parcMode(!mode) }; L.DomEvent.disableClickPropagation(PE); L.DomEvent.disableScrollPropagation(PE);
    PE.addEventListener('click', e => {
      const b = e.target.closest('[data-p]'); if (!b) return; const s = sel[+b.dataset.i], p = b.dataset.p;
      if (p === 'konec') return parcMode(false); if (p === 'akt') { act = act === s ? null : s; return parcDraw() } if (p === 'pryc') { zrus(s); return parcDraw() } if (p === 'prov') return X.probe(act.la, act.lo);
      const t = sel.map(s => `parc. č. ${cpt(s.a)}${s.ku ? ', k. ú. ' + s.ku : ''}, ${DRUH[s.a.druhpozemkukod] || ''}, ${nf.format(s.a.vymeraparcely || 0)} m²`).join('\n') + (sel.length > 1 ? `\nCelkem ${nf.format(sel.reduce((a, s) => a + (s.a.vymeraparcely || 0), 0))} m²` : '');
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => X.toast('Seznam parcel je zkopírovaný'), () => X.toast('Prohlížeč nedovolil kopírování'));
    });
    map.on('click', e => { if (!parcOn() || X.busy()) return; if (map.getZoom() < 16) { if (mode) map.setView(e.latlng, 17); return } parcTap(e.latlng.lat, e.latlng.lng) });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && mode && !document.querySelector('.modal.open,.drawer.open,.dd.open')) parcMode(false) });
  }
  return { panel, set, mount, parcOff: () => mode && parcMode(false), refresh: () => Object.values(live).forEach(l => l.refresh && l.refresh()) };
};
