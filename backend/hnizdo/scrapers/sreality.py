"""Sreality.cz – nové JSON API /api/v1/estates/search (staré /api/cs/v2 bylo v roce 2026 zrušeno).

Ověřeno z veřejných zdrojů: výpis vrací {"pagination": {"limit","offset","total"}, "results": [...]},
stránkuje se přes limit/offset (offset + limit nejvýš 10 000), řádek obsahuje hash_id, advert_name,
price_czk, locality{gps_lat, gps_lon, …}, category_sub_cb{name, value}. Detail: /api/v1/estates/{id} → {"result": {...}}.
Ostatní názvy polí (datum, obrázky, parametry detailu) se hledají obecně, aby změna API nic nerozbila."""
import re
from .base import Scraper
from .. import config
from ..normalize import label_params, infer_from_text, norm, parse_date, to_int

SEARCH = "https://www.sreality.cz/api/v1/estates/search"
DETAIL = "https://www.sreality.cz/api/v1/estates/{}"
MAIN = {"byt": 1, "dum": 2, "pozemek": 3}
TYPE = {"prodej": 1, "pronajem": 2}
SUB = {
    37: ("dum", "rodinny", "rodinny"), 39: ("dum", "vila", "vila"), 44: ("dum", "usedlost", "zemedelska-usedlost"),
    54: ("dum", "dvougeneracni", "vicegeneracni-dum"), 40: ("dum", "rodinny", "na-klic"), 35: ("dum", "rodinny", "pamatka"),
    33: ("chata", "chata", "chata"), 43: ("chata", "chalupa", "chalupa"),
    19: ("pozemek", "stavebni", "bydleni"), 18: ("pozemek", "komercni", "komercni"), 20: ("pozemek", "pole", "pole"),
    22: ("pozemek", "louka", "louka"), 21: ("pozemek", "les", "les"), 48: ("pozemek", "sad", "sady-vinice"),
    23: ("pozemek", "zahrada", "zahrada"), 24: ("pozemek", "stavebni", "ostatni-pozemky"), 46: ("pozemek", "louka", "rybnik"),
}
MAIN_SLUG = {1: "byt", 2: "dum", 3: "pozemek"}
# kraje → locality_region_id sreality
REGION = {"Jihočeský kraj": 1, "Plzeňský kraj": 2, "Karlovarský kraj": 3, "Ústecký kraj": 4, "Liberecký kraj": 5,
          "Královéhradecký kraj": 6, "Pardubický kraj": 7, "Olomoucký kraj": 8, "Zlínský kraj": 9, "Hlavní město Praha": 10,
          "Středočeský kraj": 11, "Moravskoslezský kraj": 12, "Kraj Vysočina": 13, "Jihomoravský kraj": 14}
# klíče detailu → české názvy parametrů, které zná label_params
KEYMAP = {"usable_area": "Užitná plocha", "floor_area": "Užitná plocha", "estate_area": "Plocha pozemku", "land_area": "Plocha pozemku",
          "building_condition": "Stav objektu", "building_type": "Stavba", "object_location": "Umístění objektu", "object_kind": "Poloha domu",
          "object_type": "Poloha domu", "heating": "Topení", "water": "Voda", "sewage": "Odpad", "gas": "Plyn", "electricity": "Elektřina",
          "energy_efficiency_rating": "Energetická náročnost", "garage": "Garáž", "parking_lots": "Parkování", "cellar": "Sklep",
          "terrace": "Terasa", "balcony": "Balkón", "basin": "Bazén", "elevator": "Výtah"}
DATE_KEY = re.compile(r"publish|created|inserted|since|edited|updated|update|aktualiz|vlozen", re.I)


def _val(v):
    if isinstance(v, dict):
        return v.get("name") if v.get("name") not in (None, "") else v.get("value")
    if isinstance(v, list):
        return ", ".join(str(_val(x)) for x in v)
    if isinstance(v, bool):
        return "ano" if v else "ne"
    return v


def _code(v):
    if isinstance(v, dict):
        v = v.get("value")
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _walk(o, fn, depth=0):
    if depth > 6:
        return
    if isinstance(o, dict):
        for k, v in o.items():
            fn(k, v)
            _walk(v, fn, depth + 1)
    elif isinstance(o, list):
        for x in o:
            fn(None, x)
            _walk(x, fn, depth + 1)


def _find_date(o):
    found = []
    def fn(k, v):
        if isinstance(k, str) and DATE_KEY.search(k) and isinstance(v, (str, int)):
            d = parse_date(str(v)) if not isinstance(v, int) else None
            if d: found.append(d)
    _walk(o, fn)
    return min(found) if found else None


def _find_img(o):
    out = []
    def fn(k, v):
        if isinstance(v, str) and v.startswith(("http", "//")) and re.search(r"sdn\.cz|\.jpe?g|\.webp", v) and not out:
            out.append(("https:" + v) if v.startswith("//") else v)
    _walk(o, fn)
    return out[0] if out else None


class Sreality(Scraper):
    name = "sreality"
    delay = 0.35

    def _regions(self):
        sel = [REGION[k] for k in (config.REGIONS or []) if k in REGION]
        return sel or list(REGION.values())

    def listing(self, offer, cat):
        main = MAIN["dum" if cat == "chata" else cat]
        base = {"category_main_cb": main, "category_type_cb": TYPE[offer]}
        if cat != "chata":
            yield from self._query(offer, cat, main, base)
            return
        # chaty a chalupy: API v1 nebere „33|43“ (HTTP 422) → každý podtyp zvlášť,
        # a kdyby nebral ani to, stáhnou se všechny domy a chaty se vyberou podle podtypu
        try:
            for sub in (33, 43):
                yield from self._query(offer, cat, main, {**base, "category_sub_cb": sub})
        except RuntimeError as e:
            if "422" not in str(e):
                raise
            self.log_fallback = True
            yield from self._query(offer, cat, main, base)

    def _query(self, offer, cat, main, base):
        lim = 200
        for region in self._regions():          # rozdělení po krajích – API vrátí nejvýš 10 000 výsledků na dotaz
            off = 0
            while off + lim <= 10000:
                r = self.http.get(SEARCH, params={**base, "locality_region_id": region, "limit": lim, "offset": off})
                data = r.json()
                rows = data.get("results") or []
                if not rows:
                    break
                for e in rows:
                    sub = SUB.get(_code(e.get("category_sub_cb")))
                    hcat = sub[0] if sub else ("byt" if main == 1 else "pozemek" if main == 3 else "dum")
                    if (cat == "dum" and hcat == "chata") or (cat == "chata" and hcat != "chata"):
                        continue
                    loc = e.get("locality") or {}
                    seo = loc.get("city_seo_name") or loc.get("municipality_seo_name") or "cr"
                    loc_txt = ", ".join(str(loc[k]) for k in ("city", "municipality", "citypart", "district", "ward") if isinstance(loc.get(k), str) and loc.get(k))
                    yield {"source": self.name, "source_id": str(e.get("hash_id")),
                           "url": f"https://www.sreality.cz/detail/{offer}/{MAIN_SLUG.get(main, 'dum')}/{sub[2] if sub else 'ostatni'}/{seo}/{e.get('hash_id')}",
                           "offer": offer, "cat": hcat, "sub": sub[1] if sub else None, "title": e.get("advert_name") or e.get("name"),
                           "price": _val(e.get("price_czk")) if not isinstance(e.get("price_czk"), dict) else e["price_czk"].get("value_raw") or e["price_czk"].get("value"),
                           "locality": loc_txt or e.get("locality_name"), "lat": loc.get("gps_lat"), "lon": loc.get("gps_lon"),
                           "desc": e.get("advert_description") or "", "img": _find_img(e.get("advert_images") or e.get("images") or e.get("_links") or {}),
                           "listed": _find_date(e), "area": to_int(e.get("usable_area"))}
                total = (data.get("pagination") or {}).get("total") or 0
                off += lim
                if off >= total or len(rows) < lim:
                    break

    def detail(self, ad):
        d = self.http.get(DETAIL.format(ad["source_id"])).json()
        d = d.get("result") or d.get("estate") or d.get("data") or d
        pairs = []
        def fn(k, v):
            if isinstance(v, dict) and "name" in v and "value" in v and isinstance(v.get("name"), str) and not isinstance(v.get("value"), (dict, list)):
                pairs.append((v["name"], v["value"]))
            if isinstance(k, str) and k in KEYMAP and v not in (None, "", [], {}):
                pairs.append((KEYMAP[k], _val(v)))
        _walk(d, fn)
        label_params(ad, pairs)
        txt = d.get("text")
        ad["desc"] = d.get("advert_description") or (txt.get("value") if isinstance(txt, dict) else None) or ad.get("desc") or ""
        loc = d.get("locality") or {}
        if isinstance(loc, dict) and loc.get("gps_lat"):
            ad["lat"], ad["lon"] = loc["gps_lat"], loc["gps_lon"]
        ad["listed"] = ad.get("listed") or _find_date(d)
        ad["img"] = ad.get("img") or _find_img(d)
        infer_from_text(ad, (ad.get("title") or "") + " " + ad["desc"])
        return ad

    def needs_detail(self, raw):
        """Detail jen tam, kde je opravdu potřeba: domy a chaty (poloha domu, umístění), nebo když chybí datum či GPS."""
        return raw.get("cat") in ("dum", "chata") or not raw.get("listed") or not raw.get("lat")
