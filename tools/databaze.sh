#!/usr/bin/env bash
# Zveřejní databázi inzerátů jako soubor vydání „databaze“; aplikace na PC si ji odtud převezme.
set -e
python -c "from hnizdo import shared; import sys; sys.exit(0 if shared.dump('hnizdo.sqlite.gz') else 'Databáze je prázdná')"
gh release view databaze >/dev/null 2>&1 || gh release create databaze --latest=false --title "Databáze inzerátů" --notes "Aktuální databáze pro aplikaci Hnízdo na PC. Obnovuje se po každém stahování."
gh release upload databaze hnizdo.sqlite.gz --clobber
