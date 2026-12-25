"""Nastavení se čte z proměnných prostředí (soubor .env v kořeni projektu)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]          # kořen projektu (obsahuje web/ a backend/)


def _load_env():
    f = ROOT / ".env"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"'))


_load_env()


def env(k, d=None):
    v = os.environ.get(k)
    return d if v is None or v.strip() == "" else v.strip()   # prázdná hodnota (nevyplněný GitHub Secret) = výchozí; mezery/odřádkování z mobilu pryč


DB_PATH = Path(env("HNIZDO_DB", str(ROOT / "backend" / "data" / "hnizdo.sqlite")))
WEB_DIR = ROOT / "web"
OBCE_CSV = ROOT / "backend" / "mapdata" / "obce.csv"   # součást aplikace, ne uživatelská data
VERSION = "11"
# hotová databáze z GitHubu, kterou si aplikace na PC převezme při spuštění („ne“ = nepoužívat)
SHARED_DB = env("HNIZDO_SHARED_DB", "https://github.com/zapek666/Hnizdo/releases/download/databaze/hnizdo.sqlite.gz")
if SHARED_DB == "ne" or os.environ.get("GITHUB_ACTIONS"):
    SHARED_DB = ""

# Co stahovat: kategorie dum, pozemek, chata, byt; nabídky prodej, pronajem
CATEGORIES = [c.strip() for c in env("HNIZDO_CATEGORIES", "dum,pozemek,chata").split(",") if c.strip()]
OFFERS = [o.strip() for o in env("HNIZDO_OFFERS", "prodej").split(",") if o.strip()]
# České reality jsou chráněné proti robotům (Anubis) – ve výchozím stavu vypnuté
SOURCES = [s.strip() for s in env("HNIZDO_SOURCES", "sreality,bezrealitky,bazos,ereality,realitymix").split(",") if s.strip()]
REGIONS = [s.strip() for s in env("HNIZDO_REGIONS", "").split(",") if s.strip()]   # prázdné = celá ČR
MAX_PAGES = int(env("HNIZDO_MAX_PAGES", "200"))
MAX_AGE_DAYS = int(env("HNIZDO_MAX_AGE_DAYS", "30"))           # starší inzeráty se nestahují ani nezobrazují
REQUEST_DELAY = float(env("HNIZDO_DELAY_OVERRIDE")) if env("HNIZDO_DELAY_OVERRIDE") else None   # pauza mezi požadavky (s); prázdné = výchozí podle serveru
SCRAPE_INTERVAL_MIN = int(env("HNIZDO_SCRAPE_INTERVAL_MIN", "120"))
TIME_BUDGET_MIN = float(env("HNIZDO_TIME_BUDGET_MIN", "0"))   # GitHub Actions: po tolika minutách stahování ukončit (0 = bez limitu)
DEACTIVATE_AFTER_H = int(env("HNIZDO_DEACTIVATE_AFTER_H", "36"))  # inzerát nenalezený tak dlouho = stažený
USER_AGENT = env("HNIZDO_USER_AGENT", "Mozilla/5.0 (X11; Linux x86_64) HnizdoBot/1.0 (osobni vyhledavani nemovitosti)")

SMTP_HOST = env("SMTP_HOST")
SMTP_PORT = int(env("SMTP_PORT", "587"))
SMTP_USER = env("SMTP_USER")
SMTP_PASS = env("SMTP_PASS")
SMTP_FROM = env("SMTP_FROM") or SMTP_USER or "hnizdo@localhost"
SMTP_TLS = env("SMTP_TLS", "starttls")   # starttls | ssl | none
APP_URL = env("HNIZDO_APP_URL", "http://localhost:8000")
TZ = env("HNIZDO_TZ", "Europe/Prague")
