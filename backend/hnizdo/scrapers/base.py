"""Společný základ scraperů: HTTP s pauzami a opakováním, obecný parser detailu z HTML."""
import json, re, time, logging
import httpx
from bs4 import BeautifulSoup
from .. import config
from ..normalize import label_params, infer_from_text, to_int, cat_from_title, sub_from_title

log = logging.getLogger("hnizdo")
GPS_RE = [
    re.compile(r'"lat(?:itude)?"\s*:\s*"?(4[89]\.\d{3,}|5[01]\.\d{3,})"?\s*,\s*"(?:lng|lon|longitude)"\s*:\s*"?(1[2-8]\.\d{3,})'),
    re.compile(r'data-lat(?:itude)?="(4[89]\.\d{3,}|5[01]\.\d{3,})"[^>]*data-(?:lng|lon|longitude)="(1[2-8]\.\d{3,})"'),
    re.compile(r'[?&](?:q|ll|center)=(4[89]\.\d{3,}|5[01]\.\d{3,})[,%2C]+(1[2-8]\.\d{3,})'),
    re.compile(r'[?&]y=(4[89]\.\d{3,})&(?:amp;)?x=(1[2-8]\.\d{3,})'),
]


class RateLimited(RuntimeError):
    """Server dočasně omezil počet požadavků – zdroj se v tomto běhu ukončí a zkusí se příště."""


class Http:
    def __init__(self, base_delay=None):
        self.c = httpx.Client(headers={"User-Agent": config.USER_AGENT, "Accept-Language": "cs-CZ,cs;q=0.9"}, timeout=30, follow_redirects=True)
        self.delay = base_delay if base_delay is not None else (config.REQUEST_DELAY or 0.8)
        self._last = 0

    def _wait(self):
        d = self.delay - (time.time() - self._last)
        if d > 0:
            time.sleep(d)
        self._last = time.time()

    def get(self, url, **kw):
        last = "?"
        for attempt in range(3):
            self._wait()
            try:
                r = self.c.get(url, **kw)
                if r.status_code in (429, 503):
                    last = f"server omezil počet požadavků (HTTP {r.status_code})"
                    self.delay = min(max(self.delay * 2, 2), 10)        # zpomalit do konce běhu
                    try:
                        wait = min(int(r.headers.get("Retry-After", "")), 300)
                    except ValueError:
                        wait = 30 * 2 ** attempt                          # 30, 60, 120 s
                    log.warning("%s: %s, čekám %s s", url.split("?")[0], last, wait)
                    time.sleep(wait); continue
                if r.status_code in (400, 422):
                    raise RuntimeError(f"HTTP {r.status_code} – server odmítl parametry dotazu ({url.split('?')[0]})")
                if r.status_code in (401, 403, 404, 410):
                    raise RuntimeError(f"HTTP {r.status_code} – server adresu odmítá nebo zrušil ({url.split('?')[0]})")
                r.raise_for_status()
                head = r.text[:4000].lower()
                if "anubis" in head or "cf-challenge" in head or "just a moment..." in head:
                    raise RuntimeError("server je chráněný proti robotům a automatické stahování odmítá – vypněte ho v Nastavení")
                return r
            except httpx.HTTPError as e:
                last = str(e)
                log.warning("GET %s selhal (%s), pokus %s", url, e, attempt + 1)
                time.sleep(3 * (attempt + 1))
        if "omezil" in last:
            raise RateLimited(last)
        raise RuntimeError(f"Nepodařilo se stáhnout {url.split('?')[0]} ({last})")

    def post_json(self, url, payload, headers=None):
        for attempt in range(4):
            self._wait()
            try:
                r = self.c.post(url, json=payload, headers=headers or {})
                r.raise_for_status()
                return r.json()
            except httpx.HTTPError as e:
                log.warning("POST %s selhal (%s)", url, e)
                time.sleep(3 * (attempt + 1))
        raise RuntimeError(f"Nepodařilo se odeslat {url}")


class Scraper:
    name = "base"
    delay = 0.8              # pauza mezi požadavky na tento server (s)
    sorted_newest = False    # výpis je řazený od nejnovějších → lze skončit u prvních starých
    # které kombinace podporuje: {(offer, cat): parametry}
    def __init__(self):
        self.warnings = []
        self.http = Http(self.delay if config.REQUEST_DELAY is None else config.REQUEST_DELAY)

    def listing(self, offer, cat):
        """Generátor základních údajů z výpisu (každý dict musí mít source_id a url)."""
        raise NotImplementedError

    def detail(self, ad):
        """Doplní detail (parametry, popis, GPS). Volá se jen pro nové inzeráty nebo při změně ceny."""
        return ad


def soup(html):
    # iDNES vkládá do čísel neviditelné znaky („4\u200d 790\u200d 000“) – bez jejich odstranění by se cena nepřečetla
    s = BeautifulSoup(re.sub("[\u200b-\u200d\u2060\ufeff]", "", html), "html.parser")
    for d in s.find_all("del"):          # přeškrtnutá původní cena
        d.decompose()
    return s


LAT_ATTR = re.compile(r'data-(?:gps-)?lat(?:itude)?="(4[89]\.\d{3,}|5[01]\.\d{3,})"')
LON_ATTR = re.compile(r'data-(?:gps-)?(?:lng|lon|longitude)="(1[2-8]\.\d{3,})"')


def find_gps(html):
    for rx in GPS_RE:
        m = rx.search(html)
        if m:
            return float(m.group(1)), float(m.group(2))
    a, o = LAT_ATTR.search(html), LON_ATTR.search(html)      # např. RealityMix: data-gps-lon="…" data-gps-lat="…"
    if a and o:
        return float(a.group(1)), float(o.group(1))
    return None, None


def generic_detail(ad, html):
    """Obecný parser detailu: nadpis, cena, GPS, tabulky parametrů (dt/dd, th/td, li „název: hodnota“), popis."""
    s = soup(html)
    h1 = s.find("h1")
    if h1 and not ad.get("title"):
        ad["title"] = " ".join(h1.get_text(" ").split())
    lat, lon = find_gps(html)
    if lat:
        ad["lat"], ad["lon"] = lat, lon
    # JSON-LD
    for sc in s.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(sc.string or "{}")
        except Exception:
            continue
        for d in data if isinstance(data, list) else [data]:
            if not isinstance(d, dict):
                continue
            io = d.get("itemOffered") if isinstance(d.get("itemOffered"), dict) else {}
            geo = d.get("geo") or io.get("geo")
            if isinstance(geo, dict) and geo.get("latitude") and not ad.get("lat"):
                ad["lat"], ad["lon"] = float(geo["latitude"]), float(geo["longitude"])
            off = d.get("offers")
            if isinstance(off, dict) and off.get("price") and not ad.get("price"):
                ad["price"] = to_int(off["price"])
                if off.get("priceCurrency"):
                    ad["currency"] = off["priceCurrency"]
            if d.get("description") and not ad.get("desc"):
                ad["desc"] = d["description"]
            img = d.get("image")
            if img and not ad.get("img"):
                ad["img"] = img[0] if isinstance(img, list) else img if isinstance(img, str) else None
    pairs = []
    for dl in s.find_all("dl"):
        for dt_, dd in zip(dl.find_all("dt"), dl.find_all("dd")):
            pairs.append((dt_.get_text(" ", strip=True).rstrip(":"), dd.get_text(" ", strip=True)))
    for tr in s.find_all("tr"):
        cells = tr.find_all(["th", "td"])
        if len(cells) == 2:
            pairs.append((cells[0].get_text(" ", strip=True).rstrip(":"), cells[1].get_text(" ", strip=True)))
    for li in s.find_all("li"):
        t = li.get_text(" ", strip=True)
        if ":" in t and len(t) < 120:
            k, v = t.split(":", 1)
            pairs.append((k, v))
    label_params(ad, pairs)
    if not ad.get("desc"):
        og = s.find("meta", attrs={"property": "og:description"}) or s.find("meta", attrs={"name": "description"})
        if og and og.get("content"):
            ad["desc"] = og["content"]
        blocks = sorted((p.get_text("\n", strip=True) for p in s.find_all(["p", "div"]) if p.get_text(strip=True)), key=len, reverse=True)
        long = [b for b in blocks if 200 < len(b) < 6000]
        if long:
            ad["desc"] = long[0]
    if not ad.get("img"):
        og = s.find("meta", attrs={"property": "og:image"})
        if og and og.get("content"):
            ad["img"] = og["content"]
    if not ad.get("price"):
        txt = s.get_text(" ")
        m = re.search(r"(\d{1,3}(?:[\s\u00a0.]\d{3})+)\s*Kč", txt)
        if m:
            ad["price"] = to_int(m.group(1))
        else:
            m = re.search(r"(\d{1,3}(?:[\s\u00a0.,]\d{3})+)\s*(€|EUR)|(€|EUR)\s*(\d{1,3}(?:[\s\u00a0.,]\d{3})+)", txt)
            if m:
                ad["price"], ad["currency"] = to_int(m.group(1) or m.group(4)), "EUR"
    if not ad.get("cat"):
        ad["cat"] = cat_from_title(ad.get("title", ""))
    if not ad.get("sub"):
        ad["sub"] = sub_from_title(ad.get("cat"), ad.get("title", ""))
    infer_from_text(ad, " ".join([ad.get("title", ""), ad.get("desc", "") or ""]))
    return ad
