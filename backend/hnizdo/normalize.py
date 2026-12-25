"""Převod údajů z různých serverů do jednotného schématu + geokódování podle obcí ČR."""
import csv, math, re, unicodedata
from functools import lru_cache
from . import config


def norm(s):
    s = unicodedata.normalize("NFD", str(s or "").lower())
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn").strip()


@lru_cache(maxsize=1)
def obce():
    rows = []
    with open(config.OBCE_CSV, encoding="utf-8") as f:
        for r in csv.DictReader(f, delimiter=";"):
            rows.append({"name": r["obec"], "okres": r["okres"], "kraj": r["kraj"], "psc": r["psc"],
                         "lat": float(r["lat"]), "lon": float(r["lon"]), "pop": int(r["pop"] or 0), "n": norm(r["obec"])})
    return rows


@lru_cache(maxsize=1)
def _idx():
    by_name, by_psc = {}, {}
    for o in obce():
        by_name.setdefault(o["n"], []).append(o)
        by_psc.setdefault(o["psc"].replace(" ", ""), []).append(o)
    return by_name, by_psc


def km(a, b, c, d):
    x = (d - b) * math.cos(math.radians((a + c) / 2))
    return math.hypot(x, c - a) * 111.2


def nearest(lat, lon):
    best, bd = None, 1e9
    for o in obce():
        if abs(o["lat"] - lat) > .2 or abs(o["lon"] - lon) > .3:
            continue
        d = km(lat, lon, o["lat"], o["lon"])
        if d < bd:
            best, bd = o, d
    return best, bd


def find_town(text, psc=None, okres=None):
    """Najde obec podle textu lokality („Zbraslavice, okres Kutná Hora“, „Praha 6 - Dejvice“, PSČ)."""
    by_name, by_psc = _idx()
    if psc:
        c = by_psc.get(re.sub(r"\D", "", psc))
        if c:
            return max(c, key=lambda o: o["pop"])
    t = norm(text)
    if not okres:
        m = re.search(r"okres\s+([^,]+)", t)
        okres = m.group(1).strip() if m else None
    coarse = [p.strip() for p in re.split(r"[,–()]|\s-\s", t) if p.strip()]       # „Morkovice-Slížany“, „Frýdek-Místek“ drží pohromadě
    parts = list(dict.fromkeys(coarse + [p.strip() for p in re.split(r"[,\-–()]", t) if p.strip()]))
    cands = [re.sub(r"^(obec|mesto|ulice)\s+", "", p) for p in parts + [re.sub(r"\s+\d+$", "", p) for p in parts]]
    if okres:          # nejdřív jen obce ve správném okrese (ulice se může jmenovat jako jiná obec)
        for p in cands:
            cc = [o for o in by_name.get(p, []) if norm(o["okres"]).startswith(norm(okres))]
            if cc:
                return cc[0]
    for p in cands:
        c = by_name.get(p)
        if c:
            return max(c, key=lambda o: o["pop"])
    if t.startswith("praha"):
        return by_name["praha"][0]
    return None


# ---------- slovníky parametrů ----------
COND = {"novostavba": "novostavba", "ve vystavbe": "ve_vystavbe", "projekt": "ve_vystavbe", "velmi dobry": "velmi_dobry", "dobry": "dobry",
        "po rekonstrukci": "po_rekonstrukci", "pred rekonstrukci": "pred_rekonstrukci", "spatny": "pred_rekonstrukci", "k demolici": "k_demolici"}
CONSTR = {"cihl": "cihlova", "drevo": "drevostavba", "smisen": "smisena", "kamen": "kamenna", "panel": "panelova", "skelet": "skeletova", "montovan": "drevostavba"}
PLACE = {"samota": "samota", "okraj": "okraj", "klidna": "klidna", "centrum": "centrum", "rusna": "rusna"}
POS = {"samostatn": "samostatny", "radov": "radovy", "rohov": "rohovy", "v bloku": "blok", "dvojdom": "radovy"}
HEAT = {"tepeln": "tepelne_cerpadlo", "plyn": "plyn", "tuh": "tuha_paliva", "kotel na drevo": "tuha_paliva", "krb": "tuha_paliva",
        "elektr": "elektrina", "dalkov": "ustredni_dalkove", "ustredni": "ustredni_dalkove"}


def pick(val, table):
    v = norm(val)
    for k, out in table.items():
        if k in v:
            return out
    return None


def to_int(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return int(v)
    m = re.search(r"\d[\d\s .]*", str(v))
    if not m:
        return None
    d = re.sub(r"[^\d]", "", m.group(0))
    return int(d) if d else None


def infer_from_text(ad, text):
    """Doplní polohu domu, umístění a vybavení z textu inzerátu, pokud je server neuvádí."""
    t = norm(text)
    if not ad.get("place"):
        for pat, val in [(r"\bna samote\b|\bsamota\b|samostatne stojici.*mimo obec", "samota"), (r"okraj(i|ove casti)? obce|na okraji|okrajov", "okraj"),
                         (r"klidn(e|a) (casti|cast|lokalit|ulic|prostredi)|klidne lokalite|v klidu", "klidna"), (r"centr(u|um) obce|v centru|na namesti", "centrum"),
                         (r"rusn|frekventovan|hlavni silnic", "rusna")]:
            if re.search(pat, t):
                ad["place"], ad["placeSrc"] = val, "text"
                break
    if ad.get("cat") == "dum" and not ad.get("pos"):
        if re.search(r"radov(y|eho|em) dum|radovk|koncov(y|eho) dum|dvojdom", t):
            ad["pos"] = "radovy"
        elif re.search(r"rohov(y|eho) dum", t):
            ad["pos"] = "rohovy"
        elif re.search(r"samostatn(e|y) stoj|samostatn(y|eho) (rodinn|dum)|izolovan", t):
            ad["pos"] = "samostatny"
    feats = set(ad.get("feat") or [])
    for k, pat in {"garaz": r"\bgaraz", "sklep": r"\bsklep", "terasa": r"\bteras", "bazen": r"\bbazen", "krb": r"\bkrb", "zahrada": r"\bzahrad",
                   "balkon": r"\bbalkon", "parkovani": r"parkovan|parkovaci stani", "vytah": r"\bvytah"}.items():
        if re.search(pat, t):
            feats.add(k)
    ad["feat"] = sorted(feats)
    if ad.get("cat") in ("dum", "chata", "pozemek"):
        u = {}
        if re.search(r"obecni vodovod|verejny vodovod|vodovod", t): u["voda"] = "vodovod"
        elif re.search(r"\bstudn", t): u["voda"] = "studna"
        if re.search(r"kanalizac", t): u["odpad"] = "kanalizace"
        elif re.search(r"septik|jimk", t): u["odpad"] = "septik"
        elif re.search(r"\bcov\b|cistirn", t): u["odpad"] = "cov"
        if re.search(r"\bplyn", t): u["plyn"] = True
        if re.search(r"elektr", t): u["elektro"] = True
        u.update(ad.get("util") or {})            # údaje z parametrů mají přednost před textem
        if u: ad["util"] = u
    return ad


def finalize(ad):
    """Doplní obec, okres, kraj, počet obyvatel, odhad umístění v obci a výchozí hodnoty."""
    town = None
    if ad.get("lat") and ad.get("lon"):
        town, d = nearest(ad["lat"], ad["lon"])
        named = find_town(ad.get("locality") or "") if ad.get("locality") else None
        if named and km(ad["lat"], ad["lon"], named["lat"], named["lon"]) < 8:
            town = named
    else:
        town = find_town(ad.get("locality") or ad.get("town") or "", ad.get("psc"))
        if town:
            ad["lat"], ad["lon"], ad["approx"] = town["lat"], town["lon"], True
    if town:
        ad.update(town=town["name"], okres=town["okres"], kraj=town["kraj"], pop=town["pop"])
        if not ad.get("place") and not ad.get("approx"):
            # odhad podle vzdálenosti od středu obce vzhledem k její velikosti
            r = 0.25 + math.sqrt(town["pop"] or 300) / 140
            dist = km(ad["lat"], ad["lon"], town["lat"], town["lon"])
            ad["place"] = "samota" if dist > r * 2.2 and (town["pop"] or 0) < 5000 else "okraj" if dist > r * 1.05 else None
            if ad["place"]:
                ad["placeSrc"] = "odhad"
    ad.setdefault("feat", []); ad.setdefault("util", {})
    for k in ("price", "area", "land"):
        ad[k] = to_int(ad.get(k))
        if ad[k] is not None and ad[k] <= 1:   # 1 Kč = cena na dotaz
            ad[k] = None
    return ad


def parse_date(v):
    """„Dnes“, „Včera“, „8.12.2026“, „8. 12. 2026“, „2026-12-08“, „[8.12. 2026]“ → ISO datum, jinak None."""
    import datetime as dt
    t = norm(v)
    today = dt.date.today()
    if not t:
        return None
    if "dnes" in t: return today.isoformat()
    if "vcera" in t: return (today - dt.timedelta(days=1)).isoformat()
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", t)
    if m: return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    m = re.search(r"(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})", t)
    if m:
        try: return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()
        except ValueError: return None
    m = re.search(r"(\d+)\s*(dn|den|day)", t)
    if m: return (today - dt.timedelta(days=int(m.group(1)))).isoformat()
    return None


def label_params(ad, pairs):
    """pairs = [(název parametru, hodnota)] – společné mapování českých názvů parametrů ze všech serverů."""
    feats = set(ad.get("feat") or [])
    util = dict(ad.get("util") or {})
    for name, val in pairs:
        n, v = norm(name), str(val if val is not None else "")
        nv = norm(v)
        if not n:
            continue
        if n.startswith(("datum vlozeni", "vlozeno", "zverejneno", "datum zverejneni", "aktualizace", "datum aktualizace", "aktualizovano")):
            d = parse_date(v)
            if d and (not ad.get("listed") or n.startswith(("datum vlozeni", "vlozeno", "zverejn"))):
                ad["listed"] = d
            continue
        if n.startswith("uzitn") or n in ("plocha", "obytna plocha", "podlahova plocha") or n.startswith("plocha domu") or n.startswith("velikost"):
            ad.setdefault("area", to_int(v))
        elif n.startswith("plocha zahrady"):
            if not ad.get("land"):
                ad["land"] = to_int(v)             # zahrada je jen část pozemku – celkovou výměru nepřepisovat
        elif "pozemk" in n or "parcel" in n or n == "vymera":
            ad["land"] = to_int(v) or ad.get("land")
        elif n.startswith(("stav objektu", "stav budovy")) or n == "stav":
            ad["cond"] = pick(v, COND) or ad.get("cond")
        elif n.startswith("stavba") or n.startswith("konstrukce") or n.startswith("druh stavby") or n.startswith("typ stavby"):
            ad["constr"] = pick(v, CONSTR) or ad.get("constr")
        elif n.startswith("umisteni objektu") or n == "umisteni" or n.startswith("lokalita"):
            ad["place"] = pick(v, PLACE) or ad.get("place")
        elif n.startswith("poloha domu") or n.startswith("typ domu") or n.startswith("poloha"):
            ad["pos"] = pick(v, POS) or ad.get("pos")
        elif n.startswith("dispozice") or n.startswith("pocet pokoju"):
            m = re.search(r"\d\s*\+\s*(kk|\d)", nv)
            ad["rooms"] = m.group(0).replace(" ", "") if m else ad.get("rooms")
        elif n.startswith(("topeni", "vytapeni", "zdroj vytapeni")):
            ad["heating"] = pick(v, HEAT) or ad.get("heating")
        elif n.startswith(("energetick", "penb")):
            m = re.search(r"\b([a-g])\b", nv)
            ad["energy"] = m.group(1).upper() if m else ad.get("energy")
        elif n.startswith("voda"):
            util["voda"] = "vodovod" if "vodovod" in nv else "studna" if "studn" in nv else util.get("voda")
        elif n.startswith("odpad") or n.startswith("kanalizace"):
            util["odpad"] = "kanalizace" if "kanaliz" in nv or nv in ("ano", "true") else "septik" if ("septik" in nv or "jimk" in nv) else "cov" if ("cov" in nv or "cistir" in nv) else util.get("odpad")
        elif n.startswith("plyn"):
            util["plyn"] = nv not in ("ne", "false", "", "0")
        elif n.startswith("elektr"):
            util["elektro"] = nv not in ("ne", "false", "", "0")
        for f, pat in {"garaz": "garaz", "sklep": "sklep", "terasa": "teras", "bazen": "bazen", "balkon": "balkon", "parkovani": "parkov", "vytah": "vytah"}.items():
            if n.startswith(pat) and nv not in ("ne", "false", "0"):
                feats.add(f)
    ad["feat"] = sorted(feats)
    if util:
        ad["util"] = util
    return ad


def cat_from_title(title):
    t = norm(title)
    if re.search(r"\bchat(a|y|u)\b|chalup|rekreacn", t): return "chata"
    if re.search(r"\bdum\b|\bdomu\b|\bvil(a|y)\b|usedlost|statek|rodinn", t): return "dum"
    if re.search(r"\bbyt|\d\+(kk|\d)\b", t): return "byt"
    if re.search(r"pozem|parcel|zahrad|\bles\b|lesa|louk|pole\b|orna puda", t): return "pozemek"
    return None


def sub_from_title(cat, title):
    t = norm(title)
    if cat == "dum":
        return "vila" if re.search(r"\bvil", t) else "usedlost" if re.search(r"usedlost|statek|zemedel", t) else "dvougeneracni" if re.search(r"dvougener|vicegener", t) else "rodinny"
    if cat == "chata":
        return "chalupa" if "chalup" in t else "chata"
    if cat == "pozemek":
        for k, p in [("stavebni", r"staveb|k vystavbe"), ("zahrada", r"zahrad"), ("louka", r"louk"), ("les", r"\bles"), ("pole", r"pole|orna|zemedel"), ("sad", r"\bsad|vinic"), ("komercni", r"komerc|prumysl")]:
            if re.search(p, t):
                return k
        return "stavebni"
    if cat == "byt":
        m = re.search(r"\d\+(kk|\d)", t)
        return m.group(0) if m else None
    return None
