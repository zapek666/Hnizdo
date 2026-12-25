"""Inzeráty z e-mailů hlídacího psa iDNES Reality.

iDNES posílá nové nabídky podle uloženého hledání e-mailem. Tento modul se podívá do schránky (jen pro čtení, zprávy
neoznačuje, nemaže ani nepřesouvá), vezme pouze zprávy od odesílatele idnes.cz a uloží z nich inzeráty. Na server iDNES se nic neposílá.

Přístup: IMAP_HOST, IMAP_USER, IMAP_PASS (volitelně IMAP_PORT, IMAP_FOLDER). Když nejsou vyplněné, použije se stejná
schránka, ze které se posílají reporty (SMTP_*). Vypnutí: HNIZDO_MAIL=0."""
import base64, datetime as dt, email, email.policy, hashlib, imaplib, logging, re
from urllib.parse import unquote
from . import config, db
from .normalize import _idx, norm, to_int, cat_from_title, sub_from_title, infer_from_text
from .scrapers.base import soup

log = logging.getLogger("hnizdo.mail")
LINK = re.compile(r"reality\.idnes\.cz/detail/(prodej|pronajem)/([a-z-]+)/([^/\s\"'<>?#]*)/?([0-9a-f]{24})", re.I)
SENDER = re.compile(r"[@.]idnes\.cz$", re.I)
CAT = {"dum": "dum", "pozemek": "pozemek", "byt": "byt", "chata": "chata", "chalupa": "chata"}
DAYS = 14          # jak staré zprávy se prohlížejí (už zpracované se přeskočí)
GUESS = {"smtp.seznam.cz": "imap.seznam.cz", "smtp.gmail.com": "imap.gmail.com", "smtp.office365.com": "outlook.office365.com",
         "smtp.centrum.cz": "imap.centrum.cz", "smtp.volny.cz": "imap.volny.cz", "smtp.mail.me.com": "imap.mail.me.com"}


def account():
    env, sm = config.env, config.SMTP_HOST or ""
    return {"host": env("IMAP_HOST") or (GUESS.get(sm) or (("imap." + sm[5:]) if sm.startswith("smtp.") else None)),
            "port": int(env("IMAP_PORT", "993")), "user": env("IMAP_USER") or config.SMTP_USER,
            "pass": env("IMAP_PASS") or (config.SMTP_PASS if not env("IMAP_USER") else None), "folder": env("IMAP_FOLDER", "INBOX")}


def enabled():
    a = account()
    return config.env("HNIZDO_MAIL", "1") != "0" and bool(a["host"] and a["user"] and a["pass"])


def _find(href):
    """Odkaz na inzerát – přímý, nebo zabalený v měřicím odkazu (zakódovaná adresa v parametru, případně base64)."""
    t = href or ""
    for _ in range(3):
        m = LINK.search(t)
        if m:
            return m
        t = unquote(t)
    for b in re.findall(r"[A-Za-z0-9_-]{40,}", href or ""):
        try:
            m = LINK.search(base64.urlsafe_b64decode(b + "=" * (-len(b) % 4)).decode("latin-1"))
            if m:
                return m
        except ValueError:
            pass
    return None


def _town_from_slug(slug):
    """„morkovice-slizany-olejna“ → „Morkovice-Slížany“ (nejdelší začátek adresy, který je název obce)."""
    w = [x for x in slug.lower().split("-") if x]
    names = _slugs()
    for n in range(len(w), 0, -1):
        if "-".join(w[:n]) in names:
            return names["-".join(w[:n])]
    return None


_SL = None


def _slugs():
    global _SL
    if _SL is None:
        _SL = {}
        for lst in _idx()[0].values():
            for o in lst:
                k = re.sub(r"[^a-z0-9]+", "-", norm(o["name"])).strip("-")
                if k not in _SL or o["pop"] > _SL[k][1]:
                    _SL[k] = (o["name"], o["pop"])
        _SL = {k: v[0] for k, v in _SL.items()}
    return _SL


def parse(html, day=None):
    """Inzeráty z těla zprávy: [ad, …]"""
    s = soup(html)
    for t in s(["script", "style", "head"]):
        t.decompose()
    first, out = {}, []
    for a in s.find_all("a", href=True):
        m = _find(a["href"])
        if m:
            first.setdefault(m.group(4).lower(), []).append((a, m))
    if not first:                                # zpráva jen v prostém textu
        for m in LINK.finditer(s.get_text(" ")):
            first.setdefault(m.group(4).lower(), []).append((None, m))
    for sid, lst in first.items():
        a, m = lst[0]
        offer, kind, slug = m.group(1).lower(), m.group(2).lower(), m.group(3)
        ad = {"source": "idnes", "source_id": sid, "offer": offer, "cat": CAT.get(kind), "listed": day,
              "url": f"https://reality.idnes.cz/detail/{offer}/{kind}/{slug + '/' if slug else ''}{sid}/"}
        if kind not in CAT:
            continue                             # komerční prostory, garáže…
        card = a
        while card is not None and card.parent is not None and card.parent.name not in ("body", "[document]", "html"):
            up = card.parent
            ids = {x.group(4).lower() for x in (_find(l["href"]) for l in up.find_all("a", href=True)) if x}
            if len(ids) > 1 or len(up.get_text(" ", strip=True)) > 3000:
                break
            card = up
        lines = []
        if card is not None:
            lines = [" ".join(x.replace("\u200d", "").split()) for x in card.get_text("\n").split("\n")]
            for b in card.find_all(["h1", "h2", "h3", "strong", "b", "a", "p", "td"]):    # nadpis rozdělený do více značek
                lines.append(" ".join(b.get_text(" ").replace("\u200d", "").split()))
            img = next((i for i in card.find_all("img", src=True) if re.search(r"1gr\.cz|/thumbs/|\.(jpe?g|webp)", i["src"])), None)
            if img:
                ad["img"] = img["src"]
                lines.append(" ".join((img.get("alt") or "").split()))
        lines = [l for l in lines if l]
        title = None
        for l in sorted(set(lines), key=len):    # „prodej domu 180 m² s pozemkem 380 m²“ (bez obce a ceny za tím)
            m2 = re.search(r"\b(?:prodej|pronájem|dražba)\s+[^\W\d][^|]*?\d[\d\s\u00a0]*m[²2](?:\s+s\s+pozemkem\s+\d[\d\s\u00a0]*m[²2])?", l, re.I)
            if m2 and (not title or len(m2.group(0)) > len(title)):
                title = m2.group(0)
        title = title or next((l for l in sorted(set(lines), key=len) if re.search(r"^(prodej|pronájem|dražba)\s+[^\W\d]{4,}", l, re.I) and len(l) < 120), None)
        title = title and title[0].upper() + title[1:]
        ad["title"] = title or {"dum": "Prodej domu", "pozemek": "Prodej pozemku", "byt": "Prodej bytu", "chata": "Prodej chaty"}[ad["cat"]]
        if offer == "pronajem" and not title:
            ad["title"] = ad["title"].replace("Prodej", "Pronájem")
        txt = " | ".join(lines)
        pr = re.search(r"(\d{1,3}(?:[\s\u00a0.]\d{3})+)\s*(Kč|CZK|€|EUR)", txt)
        if pr:
            ad["price"] = to_int(pr.group(1))
            if pr.group(2) in ("€", "EUR"):
                ad["currency"] = "EUR"
        loc = next((l for l in lines if re.search(r"\bokres\b|\bokr\.", l) and len(l) < 120 and not re.search(r"\d\s*(m²|m2|Kč)", l)), None)
        town = _town_from_slug(slug)
        ad["locality"] = loc or town or ""
        if loc is None and town is None:
            continue
        if ad["cat"] == "dum" and re.search(r"\bchat|chalup", ad["title"], re.I):
            ad["cat"] = "chata"
        ad["cat"] = ad["cat"] or cat_from_title(ad["title"])
        ad["sub"] = sub_from_title(ad["cat"], ad["title"])
        infer_from_text(ad, ad["title"])
        out.append(ad)
    return out


def _body(msg):
    p = msg.get_body(preferencelist=("html", "plain"))
    return p.get_content() if p else ""


def run():
    """Projde nové zprávy. Do záznamů (jsou na GitHubu veřejné) se píší jen počty, nikdy adresy ani obsah."""
    from .manual import _store
    st = {"on": enabled(), "last": db.now(), "mails": 0, "ads": 0, "new": 0, "unread": 0, "confirm": 0, "links": 0, "offers": 0, "error": None}
    if not st["on"]:
        db.meta_set("mail", st)
        return st
    db.migrate()
    a = account()
    seen = db.meta_get("mail_seen") or {}
    M = None
    try:
        M = imaplib.IMAP4_SSL(a["host"], a["port"], timeout=40)
        try:
            M.login(a["user"], a["pass"])
        except imaplib.IMAP4.error:
            raise RuntimeError("schránka odmítla přihlášení (zkontrolujte IMAP a heslo pro aplikace)")
        ok, _ = M.select('"%s"' % a["folder"].replace('"', ""), readonly=True)
        if ok != "OK":
            raise RuntimeError("složka schránky nenalezena")
        since = (dt.date.today() - dt.timedelta(days=DAYS)).strftime("%d-%b-%Y")
        _, d = M.uid("SEARCH", None, "SINCE", since, "FROM", '"idnes.cz"')
        for uid in (d[0] or b"").split():
            _, r = M.uid("FETCH", uid, "(BODY.PEEK[])")
            raw = next((x[1] for x in r if isinstance(x, tuple)), None)
            if not raw:
                continue
            msg = email.message_from_bytes(raw, policy=email.policy.default)
            addr = email.utils.parseaddr(str(msg.get("From", "")))[1]
            mid = hashlib.sha1((str(msg.get("Message-ID") or "") or str(uid)).encode()).hexdigest()[:20]
            if mid in seen or not SENDER.search(addr):
                continue
            try:
                day = msg["Date"].datetime.date().isoformat()
            except (AttributeError, TypeError, ValueError):
                day = dt.date.today().isoformat()
            body = _body(msg)
            ads = parse(body, day)
            st["mails"] += 1
            txt = str(msg.get("Subject", "")) + " " + soup(body).get_text(" ")
            # potvrzení / aktivace hlídacího psa (bez nabídek: žádná cena ani výměra) není chyba čtení
            offers = len(re.findall(r"\d\s*(?:Kč|m²|m2)", txt))
            confirm = not ads and offers < 2 and bool(re.search(r"potvr[zď]|aktiv|zapnut|nastaven|založen|vytvořen|registr|vítejte", txt, re.I))
            st["confirm"] += confirm
            st["links"] = max(st["links"], len(re.findall(r"<a\s", body, re.I)) if not ads else 0)
            st["offers"] = max(st["offers"], offers if not ads else 0)
            unread = not ads and not confirm and (offers >= 2 or bool(re.search(r"hl[ií]dac|nov[ée] nab[ií]d", txt, re.I)))
            if unread:
                st["unread"] += 1                 # zpráva hlídacího psa, ze které se nic nepřečetlo
            for ad in ads:
                if ad["offer"] not in config.OFFERS or ad["cat"] not in config.CATEGORIES:
                    continue
                st["ads"] += 1
                st["new"] += _store("idnes", ad, False) == "new"
            if not unread:
                seen[mid] = day                  # nepřečtenou zprávu zkusit znovu (po opravě čtení)
    except Exception as e:
        st["error"] = str(e) if isinstance(e, RuntimeError) else f"schránka nedostupná ({type(e).__name__})"
    finally:
        try:
            M and M.logout()
        except Exception:
            pass
    lim = (dt.date.today() - dt.timedelta(days=DAYS + 7)).isoformat()
    db.meta_set("mail_seen", {k: v for k, v in seen.items() if v >= lim})
    tot = db.meta_get("mail") or {}
    st["total"] = (tot.get("total") or 0) + st["new"]
    st["lastMail"] = db.now() if st["mails"] else tot.get("lastMail")
    db.meta_set("mail", st)
    log.info("Hlídací pes iDNES: %s zpráv, %s inzerátů, %s nových%s", st["mails"], st["ads"], st["new"], f", chyba: {st['error']}" if st["error"] else "")
    return st
