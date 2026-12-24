"""Bezrealitky.cz – GraphQL API, které používá jejich web.
Názvy polí ověřte příkazem `python -m hnizdo selftest bezrealitky`; při změně API upravte QUERY."""
from .base import Scraper
from ..normalize import label_params, infer_from_text, sub_from_title, parse_date

GQL = "https://api.bezrealitky.cz/graphql/"
ESTATE = {"dum": ["DUM"], "pozemek": ["POZEMEK"], "chata": ["REKREACNI_OBJEKT"], "byt": ["BYT"]}
OFFER = {"prodej": "PRODEJ", "pronajem": "PRONAJEM"}
QUERY = """query ListAdverts($offerType:[OfferType],$estateType:[EstateType],$limit:Int,$offset:Int,$order:ResultOrder,$locale:Locale!){
 listAdverts(offerType:$offerType,estateType:$estateType,limit:$limit,offset:$offset,order:$order){
  totalCount
  list{ id uri estateType offerType disposition surface surfaceLand price currency
        gps{lat lng} address(locale:$locale) __AGE__ imageAltText(locale:$locale)
        mainImage{ url(filter:RECORD_THUMB) } }
 }}"""
DETAIL = """query Advert($id:ID!,$locale:Locale!){ advert(id:$id){ id description(locale:$locale) condition construction
  heating water sewage gas garage parking cellar terrace balcony lift energyEfficiencyRating surface surfaceLand } }"""


class Bezrealitky(Scraper):
    name = "bezrealitky"
    delay = 0.35
    sorted_newest = True
    with_age = True          # pole daysActive; když ho API odmítne, stahuje se bez něj

    def listing(self, offer, cat):
        off, lim = 0, 60
        from .. import config
        while off < lim * config.MAX_PAGES:
            q = QUERY.replace("__AGE__", "daysActive" if self.with_age else "")
            data = self.http.post_json(GQL, {"operationName": "ListAdverts", "query": q, "variables": {
                "offerType": [OFFER[offer]], "estateType": ESTATE[cat], "limit": lim, "offset": off, "order": "TIMEORDER_DESC", "locale": "CS"}})
            if data.get("errors") and self.with_age and "daysActive" in str(data["errors"]):
                self.with_age = False; continue
            la = ((data.get("data") or {}).get("listAdverts") or {})
            items = la.get("list") or []
            if not items:
                if data.get("errors"):
                    raise RuntimeError(f"bezrealitky GraphQL: {data['errors'][0].get('message')}")
                break
            for a in items:
                gps = a.get("gps") or {}
                title = a.get("imageAltText") or ""
                yield {"source": self.name, "source_id": str(a["id"]), "url": f"https://www.bezrealitky.cz/nemovitosti-byty-domy/{a.get('uri')}",
                       "offer": offer, "cat": cat, "sub": sub_from_title(cat, title) if cat != "byt" else (a.get("disposition") or "").replace("DISP_", "").replace("_", "+").lower() or None,
                       "title": title, "price": a.get("price"), "currency": a.get("currency"), "area": a.get("surface"), "land": a.get("surfaceLand"),
                       "locality": a.get("address"), "lat": gps.get("lat"), "lon": gps.get("lng"),
                       "img": (a.get("mainImage") or {}).get("url"), "listed": self._listed(a.get("daysActive"))}
            off += lim
            if off >= (la.get("totalCount") or 0):
                break

    @staticmethod
    def _listed(v):
        if v in (None, ""):
            return None
        if isinstance(v, (int, float)) or str(v).strip().isdigit():
            import datetime as dt
            return (dt.date.today() - dt.timedelta(days=int(v))).isoformat()
        return parse_date(str(v))

    def detail(self, ad):
        try:
            d = ((self.http.post_json(GQL, {"operationName": "Advert", "query": DETAIL, "variables": {"id": ad["source_id"], "locale": "CS"}}).get("data") or {}).get("advert") or {})
        except Exception:
            return ad
        ad["desc"] = d.get("description") or ""
        b = lambda v: "ano" if v else "ne"
        label_params(ad, [("Stav objektu", d.get("condition") or ""), ("Stavba", d.get("construction") or ""), ("Topení", d.get("heating") or ""),
                          ("Voda", d.get("water") or ""), ("Odpad", d.get("sewage") or ""), ("Plyn", b(d.get("gas"))), ("Garáž", b(d.get("garage"))),
                          ("Parkování", b(d.get("parking"))), ("Sklep", b(d.get("cellar"))), ("Terasa", b(d.get("terrace"))), ("Balkón", b(d.get("balcony"))),
                          ("Výtah", b(d.get("lift"))), ("Energetická náročnost", d.get("energyEfficiencyRating") or "")])
        infer_from_text(ad, (ad.get("title") or "") + " " + ad["desc"])
        return ad
