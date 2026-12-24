"""iDNES Reality, České reality, eReality, RealityMix – HTML portály.
Výpis: stránky s odkazy na detail (regulární výraz). Detail: obecný parser (nadpis, cena, GPS, tabulky parametrů, popis).
Když server změní adresy, upravte jen slovník PORTALS – nic dalšího není potřeba."""
import random, re
from urllib.parse import urljoin
from .base import Scraper, generic_detail
from .. import config
from ..normalize import parse_date

PORTALS = {
    "idnes": {
        "lists": {("prodej", "dum"): "https://reality.idnes.cz/s/prodej/domy/?page={p}",
                  ("prodej", "pozemek"): "https://reality.idnes.cz/s/prodej/pozemky/?page={p}",
                  ("prodej", "chata"): "https://reality.idnes.cz/s/prodej/chaty-chalupy/?page={p}",
                  ("prodej", "byt"): "https://reality.idnes.cz/s/prodej/byty/?page={p}",
                  ("pronajem", "byt"): "https://reality.idnes.cz/s/pronajem/byty/?page={p}"},
        "first_page": 0, "detail": r'href="(/detail/[^"#?]+|https://reality\.idnes\.cz/detail/[^"#?]+)"', "base": "https://reality.idnes.cz",
        "delay": 3,          # iDNES při rychlejším tempu vrací HTTP 429
    },
    "ceskereality": {
        "lists": {("prodej", "dum"): "https://www.ceskereality.cz/prodej/rodinne-domy/?strana={p}",
                  ("prodej", "pozemek"): "https://www.ceskereality.cz/prodej/pozemky/?strana={p}",
                  ("prodej", "chata"): "https://www.ceskereality.cz/prodej/chaty-chalupy/?strana={p}",
                  ("prodej", "byt"): "https://www.ceskereality.cz/prodej/byty/?strana={p}"},
        "first_page": 1, "detail": r'href="((?:https://www\.ceskereality\.cz)?/prodej/[^"#?]+?-\d{5,}\.html)"', "base": "https://www.ceskereality.cz",
    },
    "ereality": {
        # robots.txt eReality zakazuje stránkování (?pg=) – berou se proto jen první stránky výpisů po okresech, od nejnovějších
        "lists": {("prodej", "dum"): "/prodej/domy", ("prodej", "pozemek"): "/prodej/pozemky", ("prodej", "chata"): "/prodej/rekreacni-objekty",
                  ("prodej", "byt"): "/prodej/byty", ("pronajem", "dum"): "/pronajem/domy", ("pronajem", "byt"): "/pronajem/byty"},
        "by_district": True, "delay": 3, "detail": r'href="((?:https://www\.ereality\.cz)?/detail/[^"#?]+)"', "base": "https://www.ereality.cz",
    },
    "realitymix": {
        # pozor: staré adresy /vypis-nabidek/?form[...] web přesměruje na všechny nemovitosti bez filtru
        "lists": {("prodej", "dum"): "https://realitymix.cz/reality/domy/prodej?stranka={p}",
                  ("prodej", "pozemek"): "https://realitymix.cz/reality/pozemky/prodej?stranka={p}",
                  ("prodej", "chata"): "https://realitymix.cz/reality/chaty/prodej?stranka={p}",
                  ("prodej", "byt"): "https://realitymix.cz/reality/byty/prodej?stranka={p}",
                  ("pronajem", "dum"): "https://realitymix.cz/reality/domy/pronajem?stranka={p}",
                  ("pronajem", "byt"): "https://realitymix.cz/reality/byty/pronajem?stranka={p}"},
        "first_page": 1, "max_pages": 2000, "detail": r'href="((?:https://realitymix\.cz)?/detail/[^"#?]+)"', "base": "https://realitymix.cz",
    },
}


class Portal(Scraper):
    delay = 0.7
    sorted_newest = True     # výpisy portálů jsou standardně od nejnovějších

    def __init__(self, name):
        super().__init__()
        self.name, self.cfg = name, PORTALS[name]
        if self.cfg.get("delay") and config.REQUEST_DELAY is None:
            self.http.delay = self.cfg["delay"]
        self.rx = re.compile(self.cfg["detail"])
        if self.cfg.get("by_district"):
            self.sorted_newest = False       # každý okres je samostatný výpis
            self.partial = True              # vidíme jen nejnovější část nabídky → chybějící inzeráty nejsou stažené z nabídky

    def listing(self, offer, cat):
        tpl = self.cfg["lists"].get((offer, cat))
        if not tpl:
            return
        from .. import config
        seen = set()
        if self.cfg.get("by_district"):
            yield from self._by_district(offer, cat, tpl)
            return
        for i in range(self.cfg.get("max_pages", config.MAX_PAGES)):
            try:
                html = self.http.get(tpl.format(p=self.cfg["first_page"] + i)).text
            except Exception as e:
                if i == 0 or type(e).__name__ == "RateLimited":
                    raise
                if "404" in str(e):
                    break                 # za poslední stránkou výpisu vrací server 404 – konec, ne chyba
                self.warnings.append(f"{cat}: stránka {i + 1} nedostupná, staženo jen {len(seen)} inzerátů ({e})")
                break
            links = [urljoin(self.cfg["base"], m) for m in self.rx.findall(html)]
            new = [l for l in dict.fromkeys(links) if l not in seen]
            if not new:
                break
            for l in new:
                seen.add(l)
                sid = re.sub(r"[^\w-]", "", l.rstrip("/").rsplit("/", 1)[-1].replace(".html", ""))[-60:]
                # detail je u HTML portálů nutný vždy – výpis neobsahuje spolehlivé parametry
                yield {"source": self.name, "source_id": sid, "url": l, "offer": offer, "cat": cat, "_needs_detail": True}

    def _by_district(self, offer, cat, path):
        base, seen = self.cfg["base"], set()
        krx = re.compile(r'href="(%s/[a-z-]+)"' % re.escape(path))
        krx2 = re.compile(r'href="(%s/[a-z-]+/[a-z0-9-]+)"' % re.escape(path))
        kraje = list(dict.fromkeys(krx.findall(self.http.get(base + path).text)))
        if len(kraje) < 10:
            self.warnings.append(f"{cat}: na stránce výpisu nenalezen seznam krajů")
        okresy = []
        for k in kraje:
            html = self.http.get(f"{base}{k}?ordr=TIME").text
            subs = [u for u in dict.fromkeys(krx2.findall(html)) if u.startswith(k + "/")]
            okresy += subs or [k]
        random.shuffle(okresy)               # když server běh přeruší, příště přijdou na řadu jiné okresy
        for u in okresy:
            html = self.http.get(f"{base}{u}?ordr=TIME").text
            for l in dict.fromkeys(urljoin(base, m) for m in self.rx.findall(html)):
                if l in seen:
                    continue
                seen.add(l)
                sid = re.sub(r"[^\w-]", "", l.rstrip("/").rsplit("/", 1)[-1])[-60:]
                yield {"source": self.name, "source_id": sid, "url": l, "offer": offer, "cat": cat, "_needs_detail": True}

    def detail(self, ad):
        html = self.http.get(ad["url"]).text
        ad = generic_detail(ad, html)
        loc = re.search(r'"(?:addressLocality|locality)"\s*:\s*"([^"]+)"', html) or re.search(r'data-address="([^"]+)"', html)
        if loc:
            ad["locality"] = loc.group(1)
        elif ad.get("title"):
            ad["locality"] = ad["title"].split(",")[-1]
        if self.name == "ereality" and not ad.get("listed"):
            # „Historie ceny 02.09.2026 5.95 mil. 30.10.2026 5.6 mil.“ → první datum = kdy se inzerát objevil
            t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
            m = re.search(r"Historie ceny((?: ?\d{2}\.\d{2}\.\d{4} ?[\d., ]+(?:mil|tis)?\.?)+)", t)
            ds = [parse_date(x) for x in re.findall(r"\d{2}\.\d{2}\.\d{4}", m.group(1))] if m else []
            if any(ds):
                ad["listed"] = min(d for d in ds if d)
        return ad
