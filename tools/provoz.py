"""Provoz a hluk silnic: sčítání dopravy ŘSD 2025 (© Ředitelství silnic a dálnic) → web/data/provoz.json.

Úřední hluková mapa (Ministerstvo zdravotnictví, 2022) nemá silnice s menším provozem ani úseky otevřené později.
Pro ně se hluk dopočítá ze skutečného provozu podle metodiky RLS-90 (rovný terén, bez zástavby a protihlukových stěn).
Výsledek je srovnaný s úřední mapou tam, kde existuje: oprava K podle třídy silnice, pak je střední odchylka do 2 dB.

Řádek: [označení, třída 1–4, vozidel denně, emise dB, stav, souřadnice…]; stav 0 = pokrývá úřední mapa, 1 = dopočet, 2 = dopočet s odhadnutým provozem.
Spouští se na GitHubu: Actions → Hnízdo → mode „provoz“."""
import datetime as dt, json, math, statistics, sys, time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import httpx

ROOT = Path(__file__).resolve().parent.parent
RSD = "https://geoportal.rsd.cz/arcgis/rest/services/ScitaniDopravy/MapServer/3/query"
SHM = "https://geoportal.mzcr.cz/server/rest/services/SHM2022/{}/ImageServer/getSamples"
C = httpx.Client(timeout=120, headers={"User-Agent": "HnizdoBot (osobni vyhledavac nemovitosti; github.com/zapek666/Hnizdo)"})
V = {1: (125, 85), 2: (85, 75), 3: (70, 65), 4: (70, 65)}          # rychlost osobních a nákladních aut
K = {1: -3.3, 2: -2.2, 3: -1.3, 4: -1.3}                           # srovnání s úřední mapou


def post(url, data, tries=6):
    err = ""
    for i in range(tries):
        try:
            r = C.post(url, data={"f": "json", **data}); r.raise_for_status(); d = r.json()
            if "error" in d: raise RuntimeError(str(d["error"])[:200])
            return d
        except Exception as e:
            err = f"{type(e).__name__} {str(e)[:200]}"; print("opakuji:", err, flush=True); time.sleep(4 * (i + 1))
    raise RuntimeError(url + " " + err)


def emission(sv, tv, cls):
    """Ldvn bez útlumu vzdáleností; hladina ve vzdálenosti s = E + 15.8 − 10·log s − 0.0142·s^0.9 + min(0, 2.5/s·(34+600/s) − 4.8)"""
    vp, vl = V[cls]; p0 = 100 * tv / sv
    lp, ll = 27.7 + 10 * math.log10(1 + (.02 * vp) ** 3), 23.1 + 12.5 * math.log10(vl)
    def f(m, p):
        return 37.3 + 10 * math.log10(m * (1 + .082 * p)) + lp - 37.3 + 10 * math.log10((100 + (10 ** (.1 * (ll - lp)) - 1) * p) / (100 + 8.23 * p))
    d, e, n = f(.062 * sv, p0), f(.042 * sv, p0 * .8), f(.0115 * sv, min(60, p0 * 1.6))
    return 10 * math.log10((12 * 10 ** (d / 10) + 4 * 10 ** ((e + 5) / 10) + 8 * 10 ** ((n + 10) / 10)) / 24) + K[cls]


km = lambda a, b: math.hypot((a[1] - b[1]) * 111.2, (a[0] - b[0]) * 111.32 * math.cos(math.radians(a[1])))


def dense(path, step=.3):
    """Čáru rozdělit na dílky do 300 m."""
    out = [path[0]]
    for a, b in zip(path, path[1:]):
        n = max(1, math.ceil(km(a, b) / step))
        out += [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] for i in range(1, n + 1)]
    return out


def covered(pts):
    hit = [False] * len(pts)
    def one(job, depth=0):
        svc, idx = job
        try:
            d = post(SHM.format(svc), {"geometryType": "esriGeometryMultipoint", "returnFirstValueOnly": "true",
                                       "geometry": json.dumps({"points": [[round(pts[k][0], 5), round(pts[k][1], 5)] for k in idx], "spatialReference": {"wkid": 4326}})}, 3)
        except RuntimeError as e:
            if depth > 3: print("::warning::vynecháno", len(idx), "bodů:", str(e)[:200]); return
            h = len(idx) // 2; one((svc, idx[:h]), depth + 1); one((svc, idx[h:]), depth + 1); return
        for s in d.get("samples", []):
            try:
                if float(s["value"]) > 0: hit[idx[s["locationId"]]] = True
            except (ValueError, TypeError): pass
    for svc in ("Silnice_Ldvn", "Aglomerace_Silnice_Ldvn"):
        todo = [k for k in range(len(pts)) if not hit[k]]
        jobs = [(svc, todo[i:i + 400]) for i in range(0, len(todo), 400)]
        print(svc, "bodů", len(todo), "dotazů", len(jobs), flush=True)
        with ThreadPoolExecutor(3) as ex:
            for n, _ in enumerate(ex.map(one, jobs)):
                if n % 25 == 0: print(n, time.strftime("%H:%M:%S"), flush=True)
    return hit


def simplify(p, eps=.00006):
    if len(p) < 3: return p
    a, b = p[0], p[-1]; dx, dy = b[0] - a[0], b[1] - a[1]; n = math.hypot(dx * .65, dy) or 1e-12; m, k = 0, 0
    for i in range(1, len(p) - 1):
        d = abs(dx * (p[i][1] - a[1]) - dy * (p[i][0] - a[0])) * .65 / n if n > 1e-9 else km(a, p[i]) / 111
        if d > m: m, k = d, i
    return simplify(p[:k + 1], eps)[:-1] + simplify(p[k:], eps) if m > eps else [a, b]


def main():
    F, off = [], 0
    while True:
        d = post(RSD, {"where": "SV>=1000 OR PKOD_TR_K IN ('1','2')", "outFields": "PSILNICE,SV,TV,PKOD_TR_K", "outSR": 4326, "geometryPrecision": 6, "orderByFields": "OBJECTID",
                       "resultOffset": off, "resultRecordCount": 1000})
        F += d["features"]; off += len(d["features"])
        if not d.get("exceededTransferLimit") or not d["features"]: break
    print("úseků", len(F))
    if len(F) < 5000: sys.exit("Podezřele málo úseků")
    roads, byref = [], defaultdict(list)
    for f in F:
        a = f["attributes"]; sv = a["SV"] or 0; c = int(a["PKOD_TR_K"] or 4) if str(a["PKOD_TR_K"]) in "1234" else 4
        if sv < 100 or not f.get("geometry"): continue
        byref[a["PSILNICE"].strip()].append((sv, a["TV"] or 0))
        for p in f["geometry"]["paths"]: roads.append([a["PSILNICE"].strip(), c, sv, emission(sv, a["TV"] or 0, c), 1, dense(p, .3 if c <= 2 else .6)])
    # dálnice a rychlostní silnice, které sčítání nemá (nově otevřené): provoz podle ostatních úseků téže silnice
    cell = lambda q: (int(q[0] / .005), int(q[1] / .0035)); grid = set()
    for r in roads:
        if r[1] <= 2:
            for q in r[5]:
                x, y = cell(q); grid.update((x + i, y + j) for i in (-1, 0, 1) for j in (-1, 0, 1))
    T = json.loads((ROOT / "backend/mapdata/doprava.json").read_text(encoding="utf-8")); est = 0
    for k in ("motorway", "trunk"):
        for c, ref in zip(T[k], T[k + "Ref"]):
            ref = str(ref or ""); run = []
            for q in dense([[c[i + 1], c[i]] for i in range(0, len(c), 2)]) + [None]:
                if q is not None and cell(q) not in grid: run.append(q); continue
                if len(run) > 4:
                    o = byref.get(ref) or [(15000, 2400)]; sv = int(statistics.median(x[0] for x in o)); tv = int(statistics.median(x[1] for x in o)); cl = 1 if k == "motorway" else 2
                    roads.append([ref, cl, sv, emission(sv, tv, cl), 2, run]); est += 1; print("bez sčítání:", ref, f"{sum(km(a, b) for a, b in zip(run, run[1:])):.1f} km", [round(x, 3) for x in run[0]])
                run = []
    hit = covered([q for r in roads for q in r[5]]); out, i, L = [], 0, defaultdict(float)
    for ref, c, sv, e, st, p in roads:
        h = hit[i:i + len(p)]; i += len(p); j = 0
        while j < len(h):                              # krátká mezera v úřední mapě bývá tunel → nechat být
            k = j
            while k < len(h) and h[k] == h[j]: k += 1
            if not h[j] and j > 0 and k < len(h) and sum(km(a, b) for a, b in zip(p[j:k], p[j + 1:k])) < (2.4 if c == 1 else .7): h[j:k] = [True] * (k - j)
            j = k
        j = 0
        while j < len(p) - 1:
            k = j + 1
            while k < len(p) - 1 and h[k] == h[j]: k += 1
            q = simplify(p[j:k + 1]); s = 0 if h[j] else st
            L[(c, s)] += sum(km(a, b) for a, b in zip(q, q[1:]))
            out.append([ref, c, sv, round(e, 1), s] + [v for x in q for v in (round(x[1], 4), round(x[0], 4))]); j = k
    (ROOT / "web/data/provoz.json").write_text(json.dumps({"date": dt.date.today().isoformat(), "note": "© ŘSD, sčítání dopravy 2025", "s": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kb = (ROOT / "web/data/provoz.json").stat().st_size // 1024
    print(f"::notice::Úseků {len(out)}, {kb} kB, bez sčítání {est}; km podle třídy/stavu: " + ", ".join(f"{c}/{s}: {v:.0f}" for (c, s), v in sorted(L.items())))


try:
    main()
except Exception as e:
    import traceback
    print("::error::" + repr(e)[:300] + " | " + traceback.format_exc()[-400:].replace("\n", " / ")); sys.exit(1)
