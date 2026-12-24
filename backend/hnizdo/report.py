"""E-mailové reporty podle uložených hledání."""
import datetime as dt, logging, smtplib, ssl
from email.message import EmailMessage
from zoneinfo import ZoneInfo
from jinja2 import Environment, FileSystemLoader, select_autoescape
from . import config, db, pipeline
from .filters import match, quiet

log = logging.getLogger("hnizdo")
env = Environment(loader=FileSystemLoader(str(config.ROOT / "backend" / "hnizdo" / "templates")), autoescape=select_autoescape(["html"]))
SRC = {"sreality": "Sreality", "idnes": "iDNES Reality", "bezrealitky": "Bezrealitky", "ceskereality": "České reality", "ereality": "eReality", "bazos": "Bazoš", "realitymix": "RealityMix"}
FREQ = {"daily": "denně", "weekly": "týdně", "instant": "průběžně"}
POS = {"samostatny": "samostatný", "rohovy": "rohový", "radovy": "řadový", "blok": "v bloku"}
PLACE = {"samota": "samota", "okraj": "okraj obce", "klidna": "klidná část obce", "centrum": "centrum obce", "rusna": "rušná část"}


def fmt(n):
    return f"{n:,}".replace(",", " ")


def due(s, now):
    if not s.get("active", True) or not s.get("email"):
        return False
    last = dt.datetime.fromisoformat(s["lastSent"]).astimezone(ZoneInfo(config.TZ)) if s.get("lastSent") else None
    if s.get("freq") == "instant":
        return True
    h, m = map(int, (s.get("time") or "07:00").split(":"))
    slot = now.replace(hour=h, minute=m, second=0, microsecond=0)
    if s.get("freq") == "weekly":
        slot -= dt.timedelta(days=(slot.weekday() - 0) % 7)       # poslední pondělí
    if now < slot:
        slot -= dt.timedelta(days=7 if s.get("freq") == "weekly" else 1)
    return last is None or last < slot


def build(s, items, since):
    f, polys = s.get("filters") or {}, s.get("polys") or []
    hits = [it for it in items if match(it, f, polys)]
    since_d = since[:10] if since else None
    new = [it for it in hits if not since_d or it["added"] >= since_d] if s.get("onlyNew", True) else hits
    drops = []
    if s.get("drops", True):
        for it in hits:
            h = it.get("priceHist") or []
            if len(h) > 1 and h[-1][1] < h[-2][1] and (not since_d or h[-1][0] >= since_d) and it not in new:
                drops.append(it)
    new.sort(key=lambda it: (-(quiet(it) or -1), it.get("price") or 9e12))
    return new[:40], drops[:20], len(hits)


def decorate(it):
    h = it.get("priceHist") or []
    d = dict(it)
    d["price_txt"] = (fmt(it["price"]) + (" Kč/měs." if it.get("offer") == "pronajem" else " Kč")) if it.get("price") else "Cena na dotaz"
    if it.get("cur") and it.get("priceOrig"):
        sym = {"EUR": "€", "USD": "$", "GBP": "£"}.get(it["cur"], it["cur"])
        d["price_txt"] = f"{fmt(it['priceOrig'])} {sym} (≈ {fmt(it['price'])} Kč)"
    d["drop"] = round((1 - it["price"] / h[0][1]) * 100) if len(h) > 1 and it.get("price") and h[0][1] > it["price"] else 0
    facts = [x for x in [f"{it['area']} m²" if it.get("area") else None, f"pozemek {fmt(it['land'])} m²" if it.get("land") else None,
                         POS.get(it.get("pos")), PLACE.get(it.get("place")), (f"klid {quiet(it)}/100" if quiet(it) is not None else "poloha jen podle obce") if it.get("cat") != "byt" else None] if x]
    d["facts"] = " · ".join(facts)
    d["sources"] = [{"name": SRC.get(x["s"], x["s"]), "url": x["url"]} for x in it.get("sources", []) if x.get("url")]
    d["link"] = d["sources"][0]["url"] if d["sources"] else config.APP_URL
    if not d.get("title"):
        gen = {"rodinny": "rodinného domu", "vila": "vily", "usedlost": "zemědělské usedlosti", "dvougeneracni": "dvougeneračního domu", "chata": "chaty",
               "chalupa": "chalupy", "stavebni": "stavebního pozemku", "zahrada": "zahrady", "louka": "louky", "les": "lesa", "pole": "zemědělské půdy", "sad": "sadu", "komercni": "komerčního pozemku"}
        o = "Pronájem" if it.get("offer") == "pronajem" else "Prodej"
        if it.get("cat") == "byt": d["title"] = f"{o} bytu {it.get('rooms') or ''} {it.get('area') or ''} m²"
        elif it.get("cat") == "pozemek": d["title"] = f"{o} {gen.get(it.get('sub'), 'pozemku')} {fmt(it.get('land') or 0)} m²"
        else: d["title"] = f"{o} {gen.get(it.get('sub'), 'domu')} {it.get('area') or ''} m²" + (f", pozemek {fmt(it['land'])} m²" if it.get("land") else "")
    return d


def summary(f, polys):
    parts = [("Prodej" if f.get("offer", "prodej") == "prodej" else "Pronájem")]
    names = {"dum": "domy", "pozemek": "pozemky", "chata": "chaty a chalupy", "byt": "byty"}
    if f.get("cats"): parts.append(", ".join(names.get(c, c) for c in f["cats"]))
    if f.get("pMax"): parts.append(f"do {fmt(f['pMax'])} Kč")
    if f.get("place"): parts.append(" / ".join(PLACE.get(p, p) for p in f["place"]))
    if f.get("pos"): parts.append(" / ".join(POS.get(p, p) for p in f["pos"]))
    if polys: parts.append("zakreslená oblast" if len(polys) == 1 else f"{len(polys)} zakreslené oblasti")
    return " · ".join(parts)


def send(to, subject, html, text):
    if not config.SMTP_HOST:
        raise RuntimeError("Není nastaven odchozí e-mail – vyplňte ho v aplikaci v Nastavení")
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = config.SMTP_FROM or config.SMTP_USER, to, subject
    msg.set_content(text); msg.add_alternative(html, subtype="html")
    ctx = ssl.create_default_context()
    if config.SMTP_TLS == "ssl":
        with smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ctx, timeout=30) as s:
            config.SMTP_USER and s.login(config.SMTP_USER, config.SMTP_PASS); s.send_message(msg)
    else:
        with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=30) as s:
            if config.SMTP_TLS == "starttls": s.starttls(context=ctx)
            config.SMTP_USER and s.login(config.SMTP_USER, config.SMTP_PASS); s.send_message(msg)


def render(s, new, drops):
    html = env.get_template("report.html").render(s=s, new=[decorate(i) for i in new], drops=[decorate(i) for i in drops],
                                                  summary=summary(s.get("filters") or {}, s.get("polys")), freq=FREQ.get(s.get("freq"), ""), app_url=config.APP_URL)
    text = "\n".join(f"{decorate(i)['title']} – {i.get('town')} – {decorate(i)['price_txt']} – {decorate(i)['link']}" for i in new + drops)
    return html, text


def send_test(to):
    html = env.get_template("report.html").render(s={"name": "Zkušební e-mail"}, new=[], drops=[], summary="Nastavení e-mailu funguje.", freq="", app_url=config.APP_URL)
    send(to, "Hnízdo: zkušební e-mail", html, "Nastavení e-mailu v aplikaci Hnízdo funguje.")


def run(force=False, dry=False, only=None):
    now = dt.datetime.now(ZoneInfo(config.TZ))
    cache, sent = {}, 0
    for s in db.searches():
        if only and s["id"] != only:
            continue
        if not force and not due(s, now):
            continue
        offer = (s.get("filters") or {}).get("offer", "prodej")
        items = cache.setdefault(offer, pipeline.items(offer))
        new, drops, total = build(s, items, None if force and dry else s.get("lastSent"))
        if not new and not drops:
            if not dry:
                s["lastSent"] = now.isoformat(); db.save_search(s)
            continue
        html, text = render(s, new, drops)
        subj = f"Hnízdo: {len(new)} nových – {s['name']}" + (f", {len(drops)} zlevněných" if drops else "")
        if dry:
            out = config.ROOT / "backend" / "data" / f"report-{s['id']}.html"
            out.write_text(html, encoding="utf-8"); log.info("Náhled reportu uložen: %s", out)
        else:
            try:
                send(s["email"], subj, html, text)
                s["lastSent"] = now.isoformat(); db.save_search(s); sent += 1
                log.info("Report „%s“ odeslán na %s (%s nových)", s["name"], s["email"], len(new))
            except Exception as e:
                log.error("Report „%s“ se nepodařilo odeslat: %s", s["name"], e)
    return sent
