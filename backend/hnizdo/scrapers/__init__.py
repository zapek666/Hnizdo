from .sreality import Sreality
from .bezrealitky import Bezrealitky
from .bazos import Bazos
from .portals import Portal, PORTALS


def get(name):
    if name == "sreality": return Sreality()
    if name == "bezrealitky": return Bezrealitky()
    if name == "bazos": return Bazos()
    if name in PORTALS: return Portal(name)
    raise KeyError(f"Neznámý zdroj {name}")


ALL = ["sreality", "bezrealitky", "idnes", "bazos", "ceskereality", "ereality", "realitymix"]
