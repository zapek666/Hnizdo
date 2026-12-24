"""Výchozí mapová data dodávaná s programem (backend/mapdata/*.json) a jejich ruční aktualizace.

Dálnice, železnice, silnice, vodstvo a areály se mění zřídka, proto jsou součástí programu (s datem stažení
z ČÚZK). Tlačítko „Aktualizovat“ v Nastavení stáhne čerstvá data do backend/data/ a ta mají přednost.
Aktualizace programu přepíše jen výchozí data, ručně stažená zůstanou."""
import re
from . import config

DEFAULT_DIR = config.ROOT / "backend" / "mapdata"


def resolve(user_file):
    """Platný soubor: ručně aktualizovaný (backend/data), jinak výchozí (backend/mapdata), jinak None."""
    try:
        if user_file.exists() and user_file.stat().st_size > 1000:
            return user_file
    except OSError:
        pass
    d = DEFAULT_DIR / user_file.name
    return d if d.exists() else None


def describe(user_file):
    p = resolve(user_file)
    if p is None:
        return {"available": False, "kind": None, "date": None}
    date = None
    try:
        with open(p, encoding="utf-8") as f:
            m = re.search(r'"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"', f.read(4000))
            date = m.group(1) if m else None
    except OSError:
        pass
    return {"available": True, "kind": "rucne" if p == user_file else "vychozi", "date": date}
