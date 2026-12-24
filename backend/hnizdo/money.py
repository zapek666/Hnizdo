"""Měny a hranice ČR: převod cen v cizí měně na Kč (denní kurz ČNB) a vyřazení inzerátů ze zahraničí."""
import datetime as dt, json, logging, re, threading
import httpx
from . import config
from .normalize import norm

log = logging.getLogger("hnizdo")
CNB = "https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/denni_kurz.txt"
FALLBACK = {"CZK": 1.0, "EUR": 25.0, "USD": 23.0, "GBP": 29.5, "CHF": 26.5, "PLN": 5.8, "HUF": 0.064}
_rates, _day, _lock = dict(FALLBACK), None, threading.Lock()


def rates():
    """Kurzy ČNB, stahují se jednou denně; při výpadku poslední známé (nebo přibližné výchozí)."""
    global _day
    today = dt.date.today()
    with _lock:
        if _day != today:
            _day = today
            try:
                txt = httpx.get(CNB, timeout=15).text
                for line in txt.splitlines()[2:]:
                    p = line.split("|")
                    if len(p) == 5:
                        _rates[p[3].strip()] = float(p[4].replace(",", ".")) / float(p[2])
            except Exception as e:
                log.warning("Kurz ČNB se nepodařilo načíst (%s) – použije se poslední známý", e)
    return _rates


def detect(text):
    """Měna z textu ceny („795 000 €“, „EUR 120 000“, „5 490 000 Kč“). Bez označení = Kč."""
    t = norm(text)
    if "€" in str(text) or re.search(r"\beur\b|\beuro", t): return "EUR"
    if "$" in str(text) or re.search(r"\busd\b", t): return "USD"
    if "£" in str(text) or re.search(r"\bgbp\b", t): return "GBP"
    if re.search(r"\bchf\b", t): return "CHF"
    if re.search(r"\bpln\b|zl\b", t): return "PLN"
    return "CZK"


def code(v):
    """Sjednotí označení měny z API („EUR“, „eur“, „€“, None)."""
    if not v:
        return "CZK"
    v = str(v).strip().upper()
    return {"KČ": "CZK", "KC": "CZK", "€": "EUR", "$": "USD", "£": "GBP"}.get(v, v if len(v) == 3 else detect(v))


def to_czk(price, cur):
    if not price or code(cur) == "CZK":
        return price
    r = rates().get(code(cur))
    return int(round(price * r, -3)) if r else price


def apply(ad):
    """Cenu v cizí měně uloží jako priceOrig + cur a do price dá přepočet na Kč (filtry a řazení počítají v Kč)."""
    cur = code(ad.get("currency") or ad.get("cur"))
    ad.pop("currency", None)
    if cur != "CZK" and ad.get("price"):
        orig = ad["price"]                 # cena právě ze serveru, v měně inzerátu
        ad.update(priceOrig=orig, cur=cur, price=to_czk(orig, cur))
    elif cur == "CZK":
        ad.pop("priceOrig", None); ad.pop("cur", None)
    return ad


# ---------- hranice ČR ----------
_ring = None


def _load():
    global _ring
    if _ring is None:
        g = json.loads((config.WEB_DIR / "data" / "cr.json").read_text(encoding="utf-8"))["features"][0]["geometry"]
        rings = g["coordinates"] if g["type"] == "Polygon" else [r for poly in g["coordinates"] for r in poly]
        _ring = max(rings, key=len)
    return _ring


def in_cz(lat, lon):
    """Leží bod v ČR? (s tolerancí ~1 km kvůli zjednodušené hranici)"""
    if not (48.5 <= lat <= 51.1 and 12.0 <= lon <= 18.9):
        return False
    ring = _load()
    for dlat, dlon in ((0, 0), (.009, 0), (-.009, 0), (0, .014), (0, -.014)):
        y, x, inside, j = lat + dlat, lon + dlon, False, len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i]; xj, yj = ring[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                inside = not inside
            j = i
        if inside:
            return True
    return False
