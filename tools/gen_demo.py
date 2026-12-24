"""Vygeneruje ukázková data inzerátů (web/data/listings.json) ve stejném schématu,
jaké vrací backend. Slouží jen pro náhled aplikace bez běžícího backendu."""
import json, math, random, datetime as dt
from pathlib import Path

random.seed(20261207)
ROOT = Path(__file__).resolve().parents[1]
geo = json.loads((ROOT / "web/data/obce.json").read_text())
OKR, KRA, OBCE = geo["okresy"], geo["kraje"], geo["obce"]
TODAY = dt.date(2026, 12, 7)

# základní cena Kč/m² (dům, střední stav) podle kraje
KRAJ_M2 = {
    "Hlavní město Praha": 105000, "Středočeský kraj": 52000, "Jihomoravský kraj": 50000,
    "Plzeňský kraj": 40000, "Královéhradecký kraj": 38000, "Liberecký kraj": 38000,
    "Jihočeský kraj": 37000, "Pardubický kraj": 36000, "Olomoucký kraj": 35000,
    "Zlínský kraj": 34000, "Kraj Vysočina": 32000, "Moravskoslezský kraj": 30000,
    "Karlovarský kraj": 27000, "Ústecký kraj": 24000,
}
POZ_M2 = {k: v / 22 for k, v in KRAJ_M2.items()}
SRC = ["sreality", "idnes", "bezrealitky", "ceskereality", "ereality", "bazos", "realitymix"]
SRC_W = [40, 18, 12, 10, 7, 8, 5]

def pick(opts):
    vals, w = zip(*opts)
    return random.choices(vals, weights=w)[0]

def town():
    while True:
        t = random.choice(OBCE)
        p = t[3] or random.randint(120, 900)
        if random.random() < min(1, (math.sqrt(p) / 70) + 0.18):
            return t, p

def gen(i):
    t, pop = town()
    name, lat, lon, _, oi, ki = t
    kraj, okres = KRA[ki], OKR[oi]
    big = pop > 40000
    cat = pick([("dum", 46 if not big else 18), ("byt", 8 if pop < 3000 else 45),
                ("pozemek", 26 if not big else 10), ("chata", 12 if pop < 5000 else 2)])
    offer = "pronajem" if (cat == "byt" and random.random() < .3) or (cat == "dum" and random.random() < .05) else "prodej"

    if cat == "dum":
        place = pick([("klidna", 34), ("okraj", 22 if pop < 20000 else 12), ("centrum", 18), ("rusna", 8 if pop > 3000 else 3), ("samota", 5 if pop < 3000 else 1)])
        pos = pick([("samostatny", 64 if pop < 20000 else 40), ("radovy", 18 if pop > 2000 else 6), ("rohovy", 9), ("blok", 4 if pop > 5000 else 1)])
    elif cat == "byt":
        place = pick([("klidna", 40), ("centrum", 30), ("rusna", 18), ("okraj", 12)])
        pos = "blok"
    elif cat == "chata":
        place = pick([("samota", 25), ("okraj", 35), ("klidna", 40)])
        pos = "samostatny"
    else:
        place = pick([("okraj", 50), ("klidna", 35), ("samota", 8), ("centrum", 7)])
        pos = None

    # vzdálenost od středu obce
    base_r = 0.25 + math.sqrt(pop) / 140
    mult = {"centrum": .25, "rusna": .6, "klidna": .75, "okraj": 1.15, "samota": 1.9}[place]
    r_km = base_r * mult * random.uniform(.6, 1.2)
    ang = random.uniform(0, 2 * math.pi)
    la = lat + (r_km / 111) * math.sin(ang)
    lo = lon + (r_km / (111 * math.cos(math.radians(lat)))) * math.cos(ang)

    m2 = KRAJ_M2[kraj] * (1.35 if pop > 100000 else 1.15 if pop > 20000 else 1 if pop > 5000 else .82 if pop > 1000 else .68)
    cond = None; constr = None; rooms = None; area = None; land = None; sub = None
    energy = random.choices("ABCDEFG", weights=[4, 10, 18, 20, 18, 14, 16])[0]
    feat, util = [], {}
    heating = None

    if cat in ("dum", "chata", "byt"):
        cond = pick([("novostavba", 12), ("velmi_dobry", 22), ("dobry", 26), ("po_rekonstrukci", 16), ("pred_rekonstrukci", 16), ("k_demolici", 2), ("ve_vystavbe", 6)])
        cm = {"novostavba": 1.25, "ve_vystavbe": 1.15, "velmi_dobry": 1.1, "po_rekonstrukci": 1.1, "dobry": 1, "pred_rekonstrukci": .72, "k_demolici": .45}[cond]
        if cond in ("novostavba", "ve_vystavbe"): energy = random.choice("AB")
    if cat == "dum":
        sub = pick([("rodinny", 78), ("vila", 8), ("usedlost", 6), ("dvougeneracni", 8)])
        area = random.randint(80, 190) if sub == "rodinny" else random.randint(160, 380)
        land = int(random.choice([random.randint(250, 900), random.randint(600, 1800), random.randint(1200, 4500)]) * (.5 if pos in ("radovy", "blok") else 1))
        if sub == "usedlost": land = random.randint(2500, 12000)
        rooms = f"{max(2, min(7, area // 32))}+{random.choice(['kk', '1', '1'])}"
        constr = pick([("cihlova", 58), ("smisena", 14), ("drevostavba", 14 if cond == "novostavba" else 5), ("kamenna", 6 if pop < 2000 else 1), ("panelova", 1)])
        price = area * m2 * cm + land * POZ_M2[kraj] * .35
        feat = [f for f, p in [("garaz", .45), ("parkovani", .8), ("sklep", .5), ("terasa", .55), ("bazen", .08), ("zahrada", .92 if land > 300 else .3), ("krb", .2)] if random.random() < p]
        heating = pick([("plyn", 40 if pop > 600 else 15), ("tepelne_cerpadlo", 22), ("tuha_paliva", 22 if pop < 3000 else 6), ("elektrina", 12)])
    elif cat == "byt":
        sub = random.choice(["1+kk", "1+1", "2+kk", "2+1", "2+kk", "3+kk", "3+1", "3+kk", "4+kk", "4+1", "5+kk"])
        rooms = sub
        n = int(sub[0])
        area = int(random.uniform(18, 28) + n * random.uniform(16, 24))
        constr = pick([("panelova", 40 if cond != "novostavba" else 2), ("cihlova", 50), ("skeletova", 10)])
        price = area * m2 * 1.18 * cm
        feat = [f for f, p in [("balkon", .55), ("sklep", .6), ("vytah", .5), ("parkovani", .35), ("terasa", .15), ("garaz", .15)] if random.random() < p]
        heating = pick([("ustredni_dalkove", 50), ("plyn", 35), ("elektrina", 10), ("tepelne_cerpadlo", 5)])
    elif cat == "chata":
        sub = pick([("chata", 60), ("chalupa", 40)])
        area = random.randint(30, 80) if sub == "chata" else random.randint(70, 180)
        land = random.randint(250, 2200)
        rooms = f"{max(1, area // 30)}+{random.choice(['kk', '1'])}"
        constr = pick([("drevostavba", 50 if sub == "chata" else 10), ("kamenna", 15), ("cihlova", 25), ("smisena", 15)])
        price = area * m2 * .65 * cm + land * POZ_M2[kraj] * .15
        feat = [f for f, p in [("terasa", .5), ("parkovani", .6), ("sklep", .35), ("krb", .4), ("zahrada", .7)] if random.random() < p]
        heating = pick([("tuha_paliva", 60), ("elektrina", 30), ("plyn", 5), ("tepelne_cerpadlo", 5)])
        energy = "G"
    else:
        sub = pick([("stavebni", 62), ("zahrada", 12), ("louka", 8), ("les", 4), ("pole", 7), ("sad", 3), ("komercni", 4)])
        land = {"stavebni": random.choice([random.randint(450, 1200), random.randint(800, 2500)]), "zahrada": random.randint(200, 1500),
                "louka": random.randint(1500, 20000), "les": random.randint(3000, 60000), "pole": random.randint(3000, 50000),
                "sad": random.randint(1000, 8000), "komercni": random.randint(1500, 12000)}[sub]
        pm = POZ_M2[kraj] * (1.4 if pop > 50000 else 1 if pop > 5000 else .7 if pop > 1000 else .5)
        pm *= {"stavebni": 1, "zahrada": .35, "louka": .05, "les": .02, "pole": .03, "sad": .06, "komercni": .9}[sub]
        price = land * pm
        energy = None
        if sub == "stavebni":
            util = {"voda": random.choice(["vodovod", "vodovod", "studna", "na_hranici", None]), "odpad": random.choice(["kanalizace", "kanalizace", "septik", "cov", None]),
                    "plyn": random.random() < .5, "elektro": random.random() < .85}
    if cat in ("dum", "chata"):
        util = {"voda": "vodovod" if (pop > 700 and random.random() < .85) else "studna",
                "odpad": "kanalizace" if (pop > 1500 and random.random() < .8) else random.choice(["septik", "cov"]),
                "plyn": heating == "plyn" or random.random() < .2, "elektro": True}

    if offer == "pronajem":
        price = area * (m2 / 270) * random.uniform(.9, 1.15)
    price = price * random.uniform(.85, 1.18)
    price = int(round(price, -4 if price > 300000 else -2))
    if random.random() < .03: price = None

    days = int(random.expovariate(1 / 14))
    days = min(days, 29)
    added = TODAY - dt.timedelta(days=days)
    hist = []
    if price and days > 10 and random.random() < .22:
        old = int(round(price * random.uniform(1.04, 1.15), -4))
        hist = [[added.isoformat(), old], [(added + dt.timedelta(days=random.randint(5, days))).isoformat(), price]]

    nsrc = 1 + (random.random() < .28) + (random.random() < .1)
    srcs = random.sample(SRC, k=nsrc) if nsrc > 1 else [random.choices(SRC, weights=SRC_W)[0]]
    sources = []
    for k, s in enumerate(srcs):
        sp = price if (k == 0 or not price) else int(round(price * random.uniform(.97, 1.04), -3))
        sources.append({"s": s, "price": sp, "url": None})

    return {
        "id": f"demo-{i:04d}", "offer": offer, "cat": cat, "sub": sub, "price": price,
        "area": area, "land": land, "rooms": rooms, "cond": cond, "constr": constr,
        "pos": pos, "place": place, "energy": energy, "heating": heating, "feat": feat, "util": util,
        "lat": round(la, 5), "lon": round(lo, 5), "town": name, "okres": okres, "kraj": kraj, "pop": pop,
        "added": added.isoformat(), "priceHist": hist, "sources": sources, "seed": random.randint(1, 99999),
    }

items = [gen(i) for i in range(1, 1201)]
out = {"demo": True, "generated": TODAY.isoformat(), "count": len(items), "items": items}
(ROOT / "web/data/listings.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print(len(items), (ROOT / "web/data/listings.json").stat().st_size)
from collections import Counter
print(Counter(x["cat"] for x in items), Counter(x["place"] for x in items if x["cat"] == "dum"))
