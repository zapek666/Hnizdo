/* Úřední mapy: katastr, územní plány, záplavy, elektrické vedení, ochranná pásma, příroda, památky, geologie a hluk.
   Vše se čte přímo z veřejných služeb úřadů (nic se neukládá) a slouží jako vrstvy v mapě i jako „Prověrka místa“. */
window.Urad = function (X) {
  const { map, esc, nf, ic, store, TOWNS } = X, L = window.L;
  const CU = 'https://ags.cuzk.gov.cz/arcgis/rest/services/', ZAB = CU + 'ZABAGED_POLOHOPIS/MapServer', RUI = CU + 'RUIAN/MapServer',
    VUV = 'https://ags.vuv.cz/arcgis/rest/services/isvs_voda/isvs_voda/MapServer', GEO = 'https://mapy.geology.cz/arcgis/rest/services/',
    AOPK = 'https://gis.nature.cz/arcgis/rest/services/UzemneAnalytickePodklady/UdajeOUzemi/MapServer', NPU = 'https://geoportal.npu.cz/arcgis/rest/services/Tematicke/CP_UAP/MapServer',
    SHM = 'https://geoportal.mzcr.cz/server/rest/services/SHM2022/', JCK = 'https://gis.kraj-jihocesky.cz/arcgis/rest/services/',
    MSK = 'https://gis2.msk.cz/arcgis/rest/services/UP/UP_02_HlavniVykres_wm/MapServer', PHA = 'https://gs-pub.praha.eu/imgs/rest/services/pup/uzemni_plan_v4_99/ImageServer',
    KN = 'https://services.cuzk.gov.cz/wms/wms.asp';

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
  const Dyn = L.Layer.extend({
    initialize(fn, o) { this.fn = fn; this.o = o },
    onAdd(m) { m.on('moveend', this._later, this); this._go() },
    onRemove(m) { m.off('moveend', this._later, this); clearTimeout(this._t); this._drop('_img'); this._drop('_nxt') },
    _drop(k) { if (this[k]) { this[k].remove(); this[k] = null } },
    _later() { clearTimeout(this._t); this._t = setTimeout(() => this._go(), 220) },
    refresh() { if (this._map) this._go() },
    _go() {
      const m = this._map; if (!m) return; this._drop('_nxt');
      if (m.getZoom() < this.o.min) return this._drop('_img');
      const b = m.getBounds(), s = m.getSize(), sw = P3(b.getSouthWest()), ne = P3(b.getNorthEast()); if (!s.x || !s.y) return;
      const k = Math.min(Math.max(1, this.o.k || Math.min(devicePixelRatio || 1, 2)), 2000 / Math.max(s.x, s.y));
      const u = this.fn([sw.x, sw.y, ne.x, ne.y].map(v => v.toFixed(1)).join(','), Math.round(s.x * k), Math.round(s.y * k), k, b);
      if (!u) return this._drop('_img');
      const i = this._nxt = L.imageOverlay(u, b, { pane: this.o.pane || 'urad', opacity: this.o.op || .6, interactive: false });
      i.on('load', () => { if (this._nxt === i && this.o.clip) i.getElement().style.clipPath = clipP(this.o.clip, sw, ne); if (this._nxt === i) { this._drop('_img'); this._img = i; this._nxt = null } });
      i.on('error', () => { if (this._nxt === i) { this._drop('_nxt'); this._drop('_img'); if (++failN === 2) X.toast('Některá úřední mapa teď neodpovídá, zkuste to později') } });
      i.addTo(m);
    }
  });
  // oříznutí obrázku podle hranice obce (procenta z rozměru obrázku, takže platí i při zoomování)
  const clipP = (ring, sw, ne) => 'polygon(' + ring.map(c => { const p = P3(L.latLng(c[1], c[0])); return `${((p.x - sw.x) / (ne.x - sw.x) * 100).toFixed(2)}% ${((ne.y - p.y) / (ne.y - sw.y) * 100).toFixed(2)}%` }).join(',') + ')';
  const _ob = {}; const obRing = t => _ob[t[1] + ',' + t[2]] ||= at(RUI + '/12', t[1], t[2], 0, { returnGeometry: true, outFields: 'kod', geometryPrecision: 5, maxAllowableOffset: .0001 }).then(f => f[0] ? f[0].geometry.rings.sort((a, b) => b.length - a.length)[0] : null).catch(() => null);
  const exp = (svc, q) => (bb, w, h, k) => `${svc}/export?` + new URLSearchParams({ f: 'image', format: 'png32', transparent: true, bboxSR: 3857, imageSR: 3857, size: w + ',' + h, dpi: Math.round(96 * k), bbox: bb, ...q });
  const expI = svc => (bb, w, h) => `${svc}/exportImage?` + new URLSearchParams({ f: 'image', format: 'png32', bboxSR: 3857, imageSR: 3857, size: w + ',' + h, bbox: bb });
  const fill = (c, style = 'esriSFSSolid', oc) => ({ type: 'simple', symbol: { type: 'esriSFS', style, color: c, outline: oc ? { type: 'esriSLS', style: 'esriSLSSolid', color: oc, width: 1.2 } : null } });
  const own = l => ({ dynamicLayers: JSON.stringify(l.map(([id, r]) => ({ id, source: { type: 'mapLayer', mapLayerId: id }, drawingInfo: { renderer: r } }))) });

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
          const ll = f.g.paths.map(p => p.map(c => [c[1], c[0]])), s = f.p.sty(f.a), w = s.op ? 2 * s.op / mpp : 0;
          if (w >= 3) under.push(L.polyline(ll, { pane: 'uradv', renderer: rend(), color: s.oc || s.c, weight: w, opacity: .22, lineCap: 'butt', interactive: false }));
          if (s.w) over.push(L.polyline(ll, { pane: 'uradv', renderer: rend(), color: s.c, weight: s.w, opacity: .95, dashArray: s.d, interactive: false }));
        } else if (f.g.x) over.push(L.circleMarker([f.g.y, f.g.x], { pane: 'uradv', renderer: rend(), radius: 3.5, color: '#fff', weight: 1.2, fillColor: f.p.c, fillOpacity: 1, interactive: false }));
      }
      [...under, ...over].forEach(l => this.addLayer(l));
    }
  });
  let _r; const rend = () => _r ||= L.canvas({ pane: 'uradv', padding: .35 });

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
  const V_ELEC = s => { const v = volt(s.napeti); return { c: v > 220 ? '#8a1c9c' : v > 110 ? '#c2185b' : v > 35 ? '#e0432b' : '#a8660a', w: v > 110 ? 2.6 : v > 35 ? 2.2 : 1.5, op: opV(v) } };
  const DEF = [
    ['Pozemky a územní plány', [
      ['kat', 'Katastrální mapa', 16, 'Hranice a čísla parcel, budovy.', () => new Dyn((bb, w, h) => KN + '?' + new URLSearchParams({ service: 'WMS', version: '1.1.1', request: 'GetMap', styles: '', format: 'image/png', transparent: true, srs: 'EPSG:3857', width: w, height: h, bbox: bb, layers: X.sat() ? 'KN_I' : 'KN' }), { min: 16, op: 1, pane: 'uradk', k: 1 })],
      ['up', 'Územní plány obcí', 12.5, 'Hlavní výkres. Jako mapu ho zveřejňuje jen Jihočeský a Moravskoslezský kraj a Praha. Jinde klepněte na Prověřit místo a otevřete dokumenty obce.', () => new Up()],
    ]],
    ['Voda', [
      ['zapl', 'Záplavová území', 8, sw('#084594', 'pětiletá voda') + sw('#3182bd', 'dvacetiletá') + sw('#9ecae1', 'stoletá') + sw(hat('#c8102e'), 'aktivní zóna, kde se stavět nesmí'),
        () => new Dyn(exp(VUV, own([[11, fill([200, 16, 46, 255], 'esriSFSBackwardDiagonal', [200, 16, 46, 255])], [15, fill([8, 69, 148, 255])], [14, fill([49, 130, 189, 255])], [13, fill([158, 202, 225, 255])]])), { min: 8, op: .7 })],
      ['opvz', 'Ochrana zdrojů pitné vody', 9, 'Omezuje stavby, jímky, vrty i hnojení.', () => new Dyn(exp(VUV, own([[2, fill([0, 128, 128, 90], 'esriSFSSolid', [0, 110, 110, 255])], [3, fill([0, 160, 150, 90], 'esriSFSSolid', [0, 110, 110, 255])]])), { min: 9, op: .8 }), 'rgba(0,150,140,.4)'],
    ]],
    ['Sítě a ochranná pásma', [
      ['el', 'Elektrické vedení a stožáry', 10, sw('#8a1c9c', '400 kV') + sw('#c2185b', '220 kV') + sw('#e0432b', '110 kV') + sw('#a8660a', 'vysoké napětí do 35 kV (po přiblížení)') + 'Světlý pruh je ochranné pásmo, tečky jsou stožáry.',
        () => new Vec({ min: 10, parts: z => [{ id: 88, f: 'napeti', where: z < 12.5 ? 'napeti IS NOT NULL' : '', sty: V_ELEC }, ...(z >= 14.5 ? [{ id: 87, f: 'OBJECTID', pt: 1, c: '#7a4a08' }] : [])] })],
      ['potr', 'Plynovody a ropovody', 11, sw('#d08700', 'plyn') + sw('#4b3621', 'ropa a ostatní') + 'Jen dálková potrubí. Kolem nich platí i širší bezpečnostní pásmo.',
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
      ['pod', 'Poddolovaná území a stará důlní díla', 9, '', () => new Dyn(exp(GEO + 'Dulni_Dila/poddolovana_uzemi/MapServer', { layers: 'show:1' }), { min: 9, op: .55 }), '#7f1b1b'],
      ['ses', 'Sesuvy půdy', 10, '', () => new Dyn(exp(GEO + 'Geohazardy/svahove_nestability/MapServer', own([[1, fill([225, 90, 30, 150], 'esriSFSSolid', [180, 60, 10, 255])]])), { min: 10, op: .8 }), '#e15a1e'],
      ['rad', 'Radon v podloží', 9.5, sw('#ffbebe', 'vysoký') + sw('#ffd37f', 'střední') + sw('#ffffbe', 'nízký'), () => new Dyn(exp(GEO + 'Geohazardy/radon50/MapServer', { layers: 'show:1' }), { min: 9.5, op: .6 })],
      ['loz', 'Ložiska surovin a těžba', 9, sw('#d79e9e', 'dobývací prostor') + sw('#beffe8', 'chráněné ložisko'), () => new Dyn(exp(RUI, { layers: 'show:22,24' }), { min: 9, op: .8 })],
      ['hluk', 'Hluk ze silnic a železnic', 9, sw('#ffff72', '50 dB') + sw('#ffc200', '55 dB') + sw('#e50000', '60 dB') + sw('#b50000', '65 dB') + sw('#62146e', '70 dB a víc') + 'Jen kolem nejvytíženějších silnic a tratí.', () => L.layerGroup([new Dyn(expI(SHM + 'Silnice_Ldvn/ImageServer'), { min: 9, op: .6, k: 1 }), new Dyn(expI(SHM + 'Zeleznice_Ldvn/ImageServer'), { min: 9, op: .6, k: 1 })])],
    ]]
  ];
  const ALL = DEF.flatMap(g => g[1]), on = store.get('urad', {}), live = {}, opened = {};
  for (const [n, z, e] of [['urad', 401], ['uradk', 406], ['uradv', 407]]) { map.createPane(n).style.zIndex = z; map.getPane(n).style.pointerEvents = 'none' }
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
    }).join('') + '<span class="lnote">Data úřadů: ČÚZK, VÚV, AOPK, NPÚ, Česká geologická služba, Ministerstvo zdravotnictví, kraje.</span>';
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
        const f = await q(ZAB + '/88', 300, { returnGeometry: true, outFields: 'napeti', geometryPrecision: 6 }), best = {};
        for (const x of f) { const v = volt(x.attributes.napeti), d = lineD(la, lo, x.geometry.paths); if (!(v in best) || d < best[v]) best[v] = d }
        return Object.entries(best).sort((a, b) => b[0] - a[0]).filter(([v, d]) => +v > 35 || d < 100).map(([v, d]) => {
          v = +v; const w = opV(v), t = v ? `Vedení ${v} kV` : 'Elektrické vedení, obvykle do 35 kV';
          return [d <= w + 3 ? 'bad' : v > 35 && d < 100 ? 'warn' : d < 30 ? 'warn' : 'info', `${t}, ${mt(d)}`, d <= w + 3 ? `Místo leží v ochranném pásmu ${w} m od krajního vodiče. Bez souhlasu správce sítě se tu nesmí stavět ani sázet vysoké stromy.` : `Ochranné pásmo je ${w} m od krajního vodiče${v > 35 ? '' : ', u vedení z doby před rokem 1995 až 10 m'}.`];
        });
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
        const [s, z] = await Promise.all([g('Silnice_Ldvn'), g('Zeleznice_Ldvn')]), o = [];
        for (const [v, n] of [[s, 'silnice'], [z, 'železnice']]) if (v) o.push([v >= 5 ? 'bad' : v >= 2 ? 'warn' : 'info', `Hluk ze ${n} ${HL[v] || 'nad 75'} dB`, 'Celodenní průměr podle hlukové mapy 2022. Mezní hodnota pro dopravu je 70 dB, rušivý bývá hluk už od 55 dB.']); return o;
      },
      'letiště a hřbitov': async () => { const [l, h] = await Promise.all([q(ZAB + '/125', 1500, { outFields: '*' }), q(ZAB + '/116', 100, { returnCountOnly: true })]), o = []; if (l.length) o.push(['info', 'Letiště do 1,5 km', esc(A(l)[0].nazev || A(l)[0].jmeno || 'Výšku staveb může omezovat ochranné pásmo.')]); if (h) o.push(['info', 'Hřbitov do 100 m', 'Kolem hřbitova může platit ochranné pásmo.']); return o },
    };
  }
  const base = (la, lo) => Promise.all([
    at(RUI + '/5', la, lo, 0, { outFields: 'id,cisloparcely,vymeraparcely,druhpozemkukod,druhcislovanikod' }), at(RUI + '/7', la, lo, 0, { outFields: 'kod,nazev' }), at(RUI + '/12', la, lo, 0, { outFields: 'kod,nazev' }), at(RUI + '/28', la, lo, 0, { outFields: 'nazev' }).catch(() => [])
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
    const [p, ku, ob, bp] = st.base || [], rows = Object.values(st.res).flat().sort((a, b) => RANK[a[0]] - RANK[b[0]]), ok = st.names.filter(n => st.res[n] && !st.res[n].length), busy = st.left > 0;
    const allErr = !busy && st.err.length === st.names.length && !st.base; if (allErr) return '<div class="note"><b>Úřední mapy se nepodařilo načíst.</b> Zkontrolujte připojení. V náhledu v chatu tato část nefunguje, otevřete Hnízdo na webu nebo v počítači.</div>';
    const n = rows.filter(r => r[0] !== 'info').length, t = ob && TOWNS().filter(t => t[0] === ob.nazev).sort((a, b) => Math.hypot(a[1] - st.la, a[2] - st.lo) - Math.hypot(b[1] - st.la, b[2] - st.lo))[0];
    return `<p class="usum${busy ? ' busy' : ''}">${busy ? `Prověřuji úřední mapy, hotovo ${st.names.length + 1 - st.left} z ${st.names.length + 1}` : n ? `${X.plur(n, 'věc', 'věci', 'věcí')}, na které si dát pozor` : 'Žádné vážné omezení jsme nenašli'}</p>
      ${rows.length ? `<ul class="ures">${rows.map(r => `<li class="u-${r[0]}"><b>${r[1]}</b>${r[2] ? `<span>${r[2]}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${ok.length ? `<p class="uok">${ic('check')}<span><b>Bez nálezu:</b> ${ok.join(', ')}.</span></p>` : ''}
      ${!busy && st.err.length ? `<p class="h2n">Neodpověděly mapy: ${st.err.join(', ')}. Zkuste to za chvíli znovu.</p>` : ''}
      ${p ? `<table class="kv"><tr><td>Parcela v tomto bodě</td><td>${p.druhcislovanikod === 1 ? 'st. ' : ''}${esc(p.cisloparcely)}, k. ú. ${esc(ku?.nazev || '')}</td></tr><tr><td>Výměra parcely</td><td>${nf.format(p.vymeraparcely || 0)} m²</td></tr><tr><td>Druh pozemku</td><td>${DRUH[p.druhpozemkukod] || 'neuveden'}</td></tr>${bp ? `<tr><td>Bonita půdy</td><td><a href="https://bpej.vumop.cz/${esc(bp.nazev)}" target="_blank" rel="noopener">BPEJ ${esc(bp.nazev)}</a></td></tr>` : ''}</table>` : st.base && !p ? '<p class="h2n">V tomto bodě katastr nemá digitální parcelu.</p>' : ''}
      <div class="ulinks">${p ? lnk(`https://nahlizenidokn.cuzk.gov.cz/ZobrazObjekt.aspx?typ=parcela&id=${p.id}`, 'Vlastník a břemena v katastru') : ''}${ob ? lnk(ngup(ob), 'Územní plán obce ' + esc(ob.nazev)) : ''}<button class="btn" type="button" data-umap="${st.la},${st.lo}">Parcely${t && upKraj(t[5]) ? ' a územní plán' : ''} v mapě</button></div>
      <p class="h2n">Platí pro bod na mapě, ne pro celý pozemek, a nenahrazuje vyjádření úřadů. Mapy neukazují podzemní přípojky, věcná břemena, zástavy ani právo na příjezd. Ty ověřte na listu vlastnictví a u správců sítí.</p>`;
  }
  function mount(el, la, lo) { const st = run(la, lo), f = s => { if (!el.isConnected) return s.cb.delete(f); el.innerHTML = html(s) }; el.innerHTML = html(st); if (st.left) st.cb.add(f) }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-umap]'); if (!b) return; const [la, lo] = b.dataset.umap.split(',').map(Number), t = TOWNS().reduce((m, t) => { const d = (t[1] - la) ** 2 + ((t[2] - lo) * .65) ** 2; return d < m[0] ? [d, t] : m }, [9, null])[1];
    X.toMap(la, lo, 17.25); set('kat', true); if (t && upKraj(t[5])) set('up', true); X.panel();
  });
  return { panel, set, mount, refresh: () => Object.values(live).forEach(l => l.refresh && l.refresh()) };
};
