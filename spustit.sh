#!/usr/bin/env bash
# Hnízdo pro macOS / Linux
cd "$(dirname "$0")"
export HNIZDO_OPEN_BROWSER=1
if [ ! -x .venv/bin/python ]; then
  echo "První spuštění – připravuji prostředí…"
  python3 -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install --only-binary=:all: -r backend/requirements.txt || { echo "Instalace selhala"; exit 1; }
fi
[ -f .env ] || cp .env.example .env
cd backend && ../.venv/bin/python -m hnizdo serve
