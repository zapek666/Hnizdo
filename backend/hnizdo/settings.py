"""Nastavení měnitelné z webové aplikace (uloží se do backend/data/settings.json a přepíše hodnoty z .env)."""
import json
from . import config

FILE = config.DB_PATH.parent / "settings.json"
KEYS = {
    "smtp_host": "SMTP_HOST", "smtp_port": "SMTP_PORT", "smtp_tls": "SMTP_TLS", "smtp_user": "SMTP_USER",
    "smtp_pass": "SMTP_PASS", "smtp_from": "SMTP_FROM", "categories": "CATEGORIES", "offers": "OFFERS",
    "sources": "SOURCES", "interval": "SCRAPE_INTERVAL_MIN", "max_age": "MAX_AGE_DAYS", "regions": "REGIONS",
}


def current(mask=True):
    out = {k: getattr(config, v) for k, v in KEYS.items()}
    if mask:
        out["has_pass"] = bool(out.pop("smtp_pass"))
    return out


def apply(d):
    for k, attr in KEYS.items():
        if k not in d or d[k] is None:
            continue
        v = d[k]
        if k == "smtp_pass" and v == "":
            continue                      # prázdné heslo = ponechat stávající
        if k in ("smtp_port", "interval", "max_age"):
            v = int(v)
        if k in ("categories", "offers", "sources", "regions") and isinstance(v, str):
            v = [x.strip() for x in v.split(",") if x.strip()]
        setattr(config, attr, v)


def load():
    if FILE.exists():
        try:
            apply(json.loads(FILE.read_text(encoding="utf-8")))
        except Exception:
            pass


def save(d):
    apply(d)
    full = current(mask=False)
    FILE.parent.mkdir(parents=True, exist_ok=True)
    FILE.write_text(json.dumps(full, ensure_ascii=False, indent=2), encoding="utf-8")
    return current()


load()
