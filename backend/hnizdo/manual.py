"""Ruční import ze stránek otevřených v prohlížeči uživatele (záložka „Do Hnízda“).

Servery jako iDNES Reality blokují automatické stahování. Uživatel si ale stránku normálně otevře ve svém
prohlížeči a záložkou ji pošle do Hnízda – stejně jako by si inzerát opsal. Nic dalšího se ze serveru nestahuje:
zpracuje se jen HTML stránky, kterou má uživatel právě před sebou.

- detail inzerátu → kompletní údaje (parametry, popis, fotka, GPS, pokud je na stránce),
- výpis (výsledky hledání) → všechny inzeráty na stránce se základními údaji (nadpis, cena, obec, fotka);
  poloha je pak podle obce, přesnou doplní pozdější import detailu."""
import json, re, uuid
from urllib.parse import urlparse, urljoin
from . import db, money, config
from .normalize import finalize, to_int, cat_from_title, sub_from_title, infer_from_text
from .scrapers.base import generic_detail, soup
from .scrapers.portals import PORTALS
from .pipeline import _from_title, find_group

HOSTS = {urlparse(c["base"]).netloc.replace("www.", ""): n for n, c in PORTALS.items()}
CAT_URL = [("dum", "dum"), ("domy", "dum"), ("rodinne-domy", "dum"), ("pozemek", "pozemek"), ("pozemky", "pozemek"),
           ("chata", "chata"), ("chalupa", "chata"), ("chaty-chalupy", "chata"), ("rekreacni", "chata"),
           ("byt", "byt"), ("byty", "byt")]


def source_of(url):
    host = urlparse(url).netloc.replace("www.", "")
    return HOSTS.get(host)


def _offer_cat(url, title=""):
    path = urlparse(url).path.lower()
    offer = "pronajem" if "/pronajem" in path else "prodej"
    segs = re.split(r"[/?&]", path)
    cat = next((c for k, c in CAT_URL for s in segs if s == k), None) or cat_from_title(title)
    return offer, cat


def _sid(url):
    p = urlparse(url).path.rstrip("/")
    return re.sub(r"[^\w-]", "", p.rsplit("/", 1)[-1].replace(".html", ""))[-60:]


def _store(name, ad, full):
    ad = money.apply(finalize(_from_title(ad)))
    if not ad.get("cat") or not ad.get("lat") or not ad.get("town"):
        return "bez polohy"
    if not ad.get("approx") and not money.in_cz(ad["lat"], ad["lon"]):
        return "zahraničí"
    key = f"{name}:{ad['source_id']}"
    old = db.get_ad(key)
    if old and old["detail_done"] and not full:
        db.touch(key)                       # už máme úplný detail – z výpisu jen potvrdit, že je inzerát v nabídce
        return "beze změny"
    grp = (old and old["grp"]) or find_group(ad) or uuid.uuid4().hex[:12]
    res = db.upsert_ad(ad, grp)
    if full:
        db.mark_detail(key)
    return res


def _idnes_detail(ad, html):
    """iDNES: obec z podtitulku, poloha z JSON mapy na stránce (jen bod tohoto inzerátu, ne „podobných“ nemovitostí)."""
    s = soup(html)
    info = s.select_one(".b-detail__info")
    if info:
        ad["locality"] = " ".join(info.get_text(" ").split())
    ad.pop("lat", None); ad.pop("lon", None)
    js = s.find("script", attrs={"data-maptiler-json": True})
    try:
        for f in json.loads(js.string)["geojson"]["features"]:
            if f["properties"].get("id") == ad["source_id"]:
                ad["lon"], ad["lat"] = f["geometry"]["coordinates"][:2]
    except (AttributeError, KeyError, TypeError, ValueError):
        pass


def _detail(name, url, html):
    offer, cat = _offer_cat(url)
    ad = {"source": name, "source_id": _sid(url), "url": url.split("#")[0], "offer": offer, "cat": cat}
    ad = generic_detail(ad, html)
    if name == "idnes":
        _idnes_detail(ad, html)
        if ad.get("locality"):
            return [(_store(name, ad, True), ad)]
    loc = re.search(r'"(?:addressLocality|locality)"\s*:\s*"([^"]+)"', html)
    if loc:
        ad["locality"] = loc.group(1)
    elif ad.get("title"):
        ad["locality"] = ad["title"].split(",")[-1]
    return [(_store(name, ad, True), ad)]


def _card_of(a, rx):
    """Nejmenší předek odkazu, který obsahuje cenu – „karta“ inzerátu ve výpisu (s odkazem jen na jeden inzerát)."""
    el = a
    for _ in range(7):
        el = el.parent
        if el is None:
            return None
        t = el.get_text(" ", strip=True)
        links = {x["href"].split("?")[0].rstrip("/") for x in el.find_all("a", href=True) if rx.search(f'href="{x["href"]}"')}
        if len(t) > 1500 or len(links) > 1:
            return None
        if re.search(r"\d\s*(Kč|€|EUR)|Cena\W+(?:na\W+)?(?:dotaz|vyžádání|dohodou)|Info o ceně", t, re.I):
            return el
    return None


def _listing(name, url, html):
    rx = re.compile(PORTALS[name]["detail"])
    base = PORTALS[name]["base"]
    s = soup(html)
    out, seen = [], set()
    for a in s.find_all("a", href=True):
        if not rx.search(f'href="{a["href"]}"'):
            continue
        link = urljoin(base, a["href"]).split("#")[0].split("?")[0]
        if link in seen:
            continue
        card = _card_of(a, rx)
        if card is None:
            continue
        seen.add(link)
        lines = [l for l in (x.strip() for x in card.get_text("\n").split("\n")) if l]
        h = card.find(["h2", "h3"]) or a
        title = " ".join(h.get_text(" ").split()) or (lines[0] if lines else "")
        txt = " ".join(lines)
        offer, cat = _offer_cat(link, title)
        ad = {"source": name, "source_id": _sid(link), "url": link, "offer": offer, "cat": cat or cat_from_title(title), "title": title}
        m = re.search(r"(\d{1,3}(?:[\s .]\d{3})+)\s*Kč", txt)
        if m:
            ad["price"] = to_int(m.group(1))
        else:
            m = re.search(r"(\d{1,3}(?:[\s .,]\d{3})+)\s*(€|EUR)", txt)
            if m:
                ad["price"], ad["currency"] = to_int(m.group(1)), "EUR"
        # obec: řádek pod nadpisem, který není cenou ani parametrem (iDNES: „Ulice, Obec - část, okres X“)
        cand = [l for l in lines if l != title and not re.search(r"\d\s*(Kč|€|m²|m2)|Cena|^\d+$", l) and 3 < len(l) < 90]
        info = card.select_one(".c-products__info, .ereality-property-locality")
        place = [l for l in cand if re.search(r"\bokres\b|\bokr\.", l)]        # štítky („Zlevněno“, „Nové“) nejsou obec
        if info and info.get_text(strip=True):
            ad["locality"] = " ".join(info.get_text(" ").split())
        elif place or cand:
            ad["locality"] = (place or cand)[0]
        img = card.find("img")
        if img:
            src = img.get("data-src") or img.get("src") or ""
            if src.startswith("http"):
                ad["img"] = src
        ad["sub"] = sub_from_title(ad["cat"], title)
        infer_from_text(ad, title)
        out.append((_store(name, ad, False), ad))
    return out


def import_page(url, html):
    name = source_of(url)
    if not name:
        raise ValueError("Tuto stránku Hnízdo nezná – import funguje pro iDNES Reality, eReality, RealityMix a České reality.")
    if not html or len(html) < 500:
        raise ValueError("Stránka je prázdná – počkejte, až se úplně načte, a klikněte znovu.")
    is_detail = "/detail/" in urlparse(url).path or re.search(r"-\d{5,}\.html$", urlparse(url).path)
    res = _detail(name, url, html) if is_detail else _listing(name, url, html)
    stat = {}
    for r, _ in res:
        stat[r] = stat.get(r, 0) + 1
    exact = sum(1 for r, a in res if r in ("new", "price", "same") and not a.get("approx"))
    db.log_run(name, db.now(), len(res), stat.get("new", 0), None if res else "ruční import: na stránce nebyl nalezen žádný inzerát")
    return {"source": name, "detail": bool(is_detail), "found": len(res), "stat": stat, "exact": exact,
            "titles": [a.get("title") for _, a in res[:3]]}
