# Hnízdo

**Web:** https://zapek666.github.io/Hnizdo/ – běží na GitHubu, otevřete odkudkoli (i z mobilu).

## Provoz na GitHubu

- Inzeráty stahuje **GitHub Actions** každé 4 hodiny (workflow `.github/workflows/hnizdo.yml`), pak se obnoví web na **GitHub Pages**.
- **E-mailové reporty** posílá GitHub po každém stažení. Adresa a SMTP jsou v *Settings → Secrets and variables → Actions*:
  `MAIL_TO`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS` (`ssl`/`starttls`), `SMTP_USER`, `SMTP_PASS`.
- **Ukládání z webu** (hledání, nastavení, „Stáhnout teď“, ruční import z iDNES): v Nastavení webu vložte osobní klíč GitHubu
  (fine-grained token jen pro tento repozitář, oprávnění *Contents* a *Actions*: Read and write). Klíč zůstává jen v prohlížeči.
- Hledání a nastavení jsou v `config/` (bez e-mailových adres). Databáze inzerátů se drží v mezipaměti Actions.

---

# Hnízdo – všechny reality ČR na jedné mapě

Webová aplikace pro hledání nemovitostí ke koupi. Stahuje inzeráty z českých realitních serverů,
sloučí duplicity (stejný dům nabízený na více serverech), zobrazí je na mapě ČR, kde si myší zakreslíte
oblast, a podle uložených hledání posílá pravidelné e-mailové reporty.

## Co umí

- **Zdroje:** Sreality, Bezrealitky, iDNES Reality, Bazoš, České reality, eReality, RealityMix.
- **Mapa ČR** s kraji, okresy a všemi 6 259 obcemi. Velká města se zobrazují hned, menší obce se objevují
  při přibližování. Vyhledávání obce nebo okresu přesune mapu na dané místo.
- **Kreslení oblasti myší** (i prstem na mobilu). Oblastí může být víc, každá jde smazat křížkem.
- **Filtry** jako na velkých portálech: prodej/pronájem, druh a typ nemovitosti, cena, plocha, pozemek, cena za m²,
  dispozice, stav, konstrukce, vybavení, sítě, vytápění, energetická třída, kraj, velikost obce, stáří inzerátu, zdroj.
- **Filtry pro klidné bydlení:** poloha domu (samostatný / řadový / rohový / v bloku), umístění v obci
  (samota, okraj obce, klidná část, centrum, rušná část), vzdálenost k nejbližšímu městu nad 5 000 obyvatel
  a *skóre klidného bydlení* 0–100. Tlačítko **„Klidný dům na okraji obce“** vše nastaví jedním klikem:
  jen samostatné domy na okraji obce, v klidné části nebo na samotě, žádné řadovky ani zástavba.
- **Uložená hledání a e-mailové reporty** – denně, týdně, nebo průběžně po každém stažení; jen nové inzeráty
  a zlevněné inzeráty. Náhled e-mailu přímo v aplikaci.
- Oblíbené, skryté inzeráty, historie ceny, odkazy na všechny servery, kde je nemovitost nabízená.
- **Doprava v mapě:** dálnice, rychlostní silnice a železniční tratě (vypínatelné vrstvy) a v detailu inzerátu
  vzdálenost k nejbližší železnici, dálnici a rychlostní silnici. Data ze státního mapového díla ČÚZK Data50
  (záloha OpenStreetMap) se stáhnou při prvním spuštění a obnovují se jednou za 30 dní. Úplnost dálnic
  se kontroluje podle seznamu ŘSD (Nastavení).
- **Silnice I.–III. třídy** (ČÚZK Data50): I. třída vždy, II. třída od přiblížení na okres, III. třída na úrovni obcí.
  Blízkost silnice I. třídy (do 250 m) snižuje skóre klidu a lze ji vyloučit filtrem.
- **Letecká mapa:** přepínač Mapa / Letecká v panelu vrstev – ortofoto ČÚZK (jen v aplikaci na PC).
- **Kompletní mapa je součástí programu** (složka `backend\mapdata`): dálnice, rychlostní silnice, železnice, vodstvo
  a areály z ČÚZK se stavem k datu stažení (zobrazeno v Nastavení). Nic se při spuštění nestahuje. Při změnách
  (nová dálnice) stačí v Nastavení kliknout **Stáhnout aktuální** – čerstvá data se uloží do `backend\data`
  a mají přednost před výchozími. Silnice I.–III. třídy se stáhnou samy při prvním spuštění (jednou).
- **Vodstvo v mapě:** řeky, potoky, rybníky, jezera a nádrže z ČÚZK Data50 (~200 000 úseků toků, ~25 000 ploch).
  Řeky a plochy od 5 ha jsou vidět vždy, potoky a malé rybníky po přiblížení. V detailu inzerátu je vzdálenost
  k nejbližšímu vodnímu toku a rybníku s jejich názvem. Stáhne se po dopravě, obnovuje se jednou za 90 dní.
- **Průmyslové a zemědělské areály** (ČÚZK ZABAGED, vrstva Areál účelové zástavby): průmysl podle odvětví, sklady,
  zemědělské areály (bývalá JZD, družstva, statky), chov hospodářských zvířat, skleníky, čistírny odpadních vod,
  skládky a lomy. V detailu inzerátu vzdálenost k nejbližšímu areálu každého druhu s jeho typem a názvem.
- **Skóre klidu a filtry podle okolí:** blízkost zemědělských a průmyslových areálů, lomů, skládek, ČOV, železnice
  a dálnic snižuje skóre klidu (srážky jsou v detailu inzerátu) a ve Všech filtrech lze nastavit minimální vzdálenost.
  Stejné filtry platí i pro e-mailové reporty.

## Spuštění na PC (Windows)

1. Nainstalujte **Python 3.12 nebo novější** z https://www.python.org/downloads/ – v prvním okně instalace
   zaškrtněte **„Add python.exe to PATH“**.
2. Rozbalte tento archiv, např. do `C:\Hnizdo` (ne do složky, kterou synchronizuje OneDrive).
3. Dvakrát klikněte na **`Spustit Hnizdo.bat`**. Poprvé se 1–3 minuty instaluje, pak se sám otevře prohlížeč
   s adresou **http://localhost:8000**. Černé okno nechte otevřené – dokud běží, běží aplikace.
4. V aplikaci klikněte na **Nastavení** → vyplňte odchozí e-mail (tlačítko Seznam.cz / Gmail / Outlook.com
   doplní server) → **Odeslat** zkušební e-mail → **Uložit nastavení**.
5. Stahování inzerátů začne samo hned po spuštění. Všechny servery se stahují souběžně a jen inzeráty
   z posledního měsíce; inzeráty přibývají průběžně (tlačítko Obnovit v seznamu).

**Automatické spuštění se zapnutím PC:** `Win + R` → `shell:startup` → do otevřené složky vložte
zástupce souboru `Spustit Hnizdo.bat`. Reporty se posílají, jen když aplikace běží (PC nespí).

**Ukončení:** zavřete černé okno. **Aktualizace na novou verzi:** přepište soubory, složky `.venv`
a `backend\data` (databáze, nastavení) ponechte.

**Na telefonu v domácí síti:** v souboru `.env` nastavte `HNIZDO_HOST=0.0.0.0`, aplikaci restartujte
a v telefonu otevřete `http://<IP adresa PC>:8000` (Windows se zeptá na povolení ve firewallu).

### macOS / Linux

`./spustit.sh` (potřebuje Python 3.10+).

### Docker (NAS, server běžící nonstop)

```bash
cp .env.example .env
docker compose up -d --build
```

### Další příkazy (ve složce `backend`, s Pythonem z `.venv`)

| Příkaz | Co dělá |
|---|---|
| `python -m hnizdo scrape sreality` | jednorázově stáhne jeden zdroj |
| `python -m hnizdo report --dry --force` | vytvoří HTML náhled reportů do `backend/data/` bez odeslání |
| `python -m hnizdo selftest` | ověří, že scrapery umí číst jednotlivé servery |
| `python -m hnizdo import-demo` | naplní databázi ukázkovými daty (vyzkoušení bez stahování) |
| `python -m hnizdo import-searches hledani.json` | načte hledání zkopírovaná z verze bez serveru |

## Jak to funguje

```
web/                     aplikace (HTML + JS, mapa Leaflet nad vlastními vektorovými daty ČR)
  data/cr|kraje|okresy.json   hranice (zjednodušené)
  data/obce.json              obce se souřadnicemi a počtem obyvatel
backend/hnizdo/
  scrapers/              jeden soubor na server; HTML portály se nastavují ve slovníku PORTALS (portals.py)
  normalize.py           sjednocení parametrů, geokódování podle obcí a PSČ, odhad „okraj obce“
  pipeline.py            stažení → detail → párování duplicit → uložení (SQLite)
  filters.py             stejné filtry jako ve webu (report obsahuje přesně to, co vidíte v aplikaci)
  report.py + templates/ e-mailové reporty
  api.py                 /api/listings, /api/searches, statický web
```

- Stahují se jen inzeráty z posledních 30 dní (změníte v Nastavení). Sreality filtruje stáří přímo v API,
  u ostatních serverů se stahování výpisu ukončí, jakmile přijde 40 starých inzerátů za sebou.
- Všechny servery se stahují souběžně, každý vlastním šetrným tempem (0,35–0,7 s mezi požadavky).
- Detail inzerátu se stahuje jen u nových inzerátů a při změně ceny, takže další běhy jsou rychlé.
- Inzerát, který se na serveru déle než 36 hodin neobjeví, se skryje jako stažený z nabídky.
- **Duplicity:** stejný druh nemovitosti do 250 m od sebe se shodnou plochou (±4 %) nebo pozemkem a cenou se sloučí
  do jedné karty s odkazy na všechny servery a nejnižší cenou.
- **Umístění v obci:** bere se z parametrů inzerátu (Sreality ho uvádí), jinak z textu popisu
  („na okraji obce“, „samota“…), jinak z polohy vůči středu obce – v detailu je pak uvedeno „odhad podle polohy“.
- Bazoš neuvádí souřadnice, poloha je proto přibližná (střed obce podle PSČ).

## Údržba scraperů

Realitní servery občas mění strukturu stránek. `python -m hnizdo selftest` ukáže, který zdroj přestal fungovat:

- **Sreality** – JSON API `/api/v1/estates/search` (staré `/api/cs/v2` bylo zrušeno), dotazy se dělí po krajích.
- **České reality** – web je chráněný proti robotům (Anubis), proto je zdroj ve výchozím stavu vypnutý.
- **Bezrealitky** – GraphQL; při chybě upravte dotaz `QUERY` v `bezrealitky.py`.
- **iDNES, České reality, eReality, RealityMix** – upravte adresu výpisu nebo vzor odkazu na detail v `PORTALS`.
- **Bazoš** – CSS selektory v `bazos.py`.

## Upozornění

Aplikace je určena pro osobní vyhledávání. Stahuje šetrně (pauza mezi požadavky, jen nové detaily).
Před provozem si ověřte obchodní podmínky jednotlivých serverů, data dál nešiřte ani veřejně nepublikujte.

## Licence dat

Hranice územních celků: [siwekm/czech-geojson](https://github.com/siwekm/czech-geojson) (CC BY 4.0, data ČÚZK).
Souřadnice obcí: [33bcdd/souradnice-mest](https://github.com/33bcdd/souradnice-mest). Počty obyvatel: GeoNames (CC BY 4.0).
Doprava: © ČÚZK, Data50 (CC BY 4.0), záloha © přispěvatelé OpenStreetMap (ODbL); přibližná náhradní data Natural Earth (public domain).


## Inzeráty z iDNES Reality (ruční import)

iDNES blokuje automatické stahování (HTTP 429), proto je ve výchozím nastavení vypnutý. Inzeráty si ale můžete
poslat do Hnízda ze svého prohlížeče: v **Nastavení → Ruční import z iDNES Reality** přetáhněte tlačítko
„Do Hnízda“ na lištu záložek. Na stránce iDNES (výpis i detail) pak stačí kliknout na tuto záložku.
Výpis uloží všechny inzeráty ze stránky (poloha podle obce), detail kompletní údaje s přesnou polohou.
Ručně uložené inzeráty zůstávají v nabídce 30 dní od posledního uložení.


## Hlídací pes iDNES (automaticky z e-mailu)

iDNES blokuje stahování programem, ale sám posílá nové nabídky e-mailem. Hnízdo při každém stahování zkontroluje schránku
a uloží inzeráty ze zpráv od idnes.cz (jen čte, nic nemaže ani neoznačuje). Použije se schránka z nastavení reportů (SMTP),
nebo jiná přes `IMAP_HOST`, `IMAP_USER`, `IMAP_PASS` (na GitHubu Secrets, na PC soubor `.env`). Vypnutí: `HNIZDO_MAIL=0`.
