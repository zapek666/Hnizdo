"""Bazoš reality – HTML výpis. Bez GPS: poloha se určí podle PSČ / obce (označí se jako přibližná)."""
import re
from .base import Scraper, soup, generic_detail
from .. import money
from ..normalize import cat_from_title, sub_from_title, to_int, parse_date

BASE = "https://reality.bazos.cz"
PATH = {("prodej", "dum"): "/prodam/dum/", ("prodej", "pozemek"): "/prodam/pozemek/", ("prodej", "chata"): "/prodam/chata/",
        ("prodej", "byt"): "/prodam/byt/", ("pronajem", "dum"): "/pronajmu/dum/", ("pronajem", "byt"): "/pronajmu/byt/"}


class Bazos(Scraper):
    name = "bazos"
    delay = 0.7
    sorted_newest = True

    def needs_detail(self, raw):
        return False          # výpis obsahuje vše podstatné (nadpis, cena, obec, PSČ, začátek popisu) – detail by stahování zpomalil 15×

    def listing(self, offer, cat):
        path = PATH.get((offer, cat))
        if not path:
            return
        off = 0
        for _ in range(2000):         # končí na konci výpisu nebo u inzerátů starších než limit (řazeno od nejnovějších)
            url = BASE + path + (f"{off}/" if off else "")
            s = soup(self.http.get(url).text)
            rows = s.select("div.inzeraty")
            if not rows:
                break
            off += len(rows)          # Bazoš dává 40 inzerátů na stránku (dříve 20)
            for r in rows:
                a = r.select_one("h2.nadpis a") or r.select_one(".nadpis a")
                if not a:
                    continue
                href = a.get("href", "")
                m = re.search(r"/inzerat/(\d+)/", href)
                if not m:
                    continue
                title = a.get_text(" ", strip=True)
                lok = r.select_one(".inzeratylok")
                lok_t = lok.get_text("\n", strip=True) if lok else ""
                psc = re.search(r"\d{3}\s?\d{2}", lok_t)
                price = r.select_one(".inzeratycena")
                desc = r.select_one(".popis")
                img = r.select_one("img")
                c = cat_from_title(title) or cat
                dm = re.search(r"(\d{1,2}\.\s*\d{1,2}\.\s*20\d\d)", r.get_text(" "))
                yield {"source": self.name, "source_id": m.group(1), "url": href if href.startswith("http") else BASE + href,
                       "offer": offer, "cat": c, "sub": sub_from_title(c, title), "title": title,
                       "price": to_int(price.get_text(" ", strip=True)) if price else None,
                       "currency": money.detect(price.get_text(" ", strip=True)) if price else None,
                       "locality": lok_t.split("\n")[0], "psc": psc.group(0) if psc else None,
                       "desc": desc.get_text(" ", strip=True) if desc else "", "img": img.get("src") if img else None,
                       "listed": parse_date(dm.group(1)) if dm else None}

    def detail(self, ad):
        html = self.http.get(ad["url"]).text
        s = soup(html)
        d = s.select_one(".popisdetail")
        if d:
            ad["desc"] = d.get_text("\n", strip=True)
        return generic_detail(ad, html)
