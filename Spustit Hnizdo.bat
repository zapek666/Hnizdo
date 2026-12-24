@echo off
chcp 65001 >nul
title Hnizdo - vyhledavac realit
cd /d "%~dp0"
set PYTHONUTF8=1
set HNIZDO_OPEN_BROWSER=1

rem --- najit Python ---
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY ( where python >nul 2>nul && set "PY=python" )
if not defined PY goto nopython

rem --- priprava prostredi (opakuje se, dokud instalace jednou cela nedobehne) ---
if not exist ".venv\Scripts\python.exe" (
  echo.
  echo  Pripravuji prostredi...
  %PY% -m venv .venv || goto fail
)
if not exist ".venv\instalace-ok.txt" (
  echo.
  echo  Instaluji knihovny, trva to 1 az 3 minuty...
  echo.
  ".venv\Scripts\python.exe" -m pip install --upgrade pip >nul
  ".venv\Scripts\python.exe" -m pip install --only-binary=:all: -r backend\requirements.txt || goto fail
  echo ok> ".venv\instalace-ok.txt"
)
if not exist ".env" copy ".env.example" ".env" >nul

cd backend
"..\.venv\Scripts\python.exe" -m hnizdo serve
echo.
echo  Hnizdo bylo ukonceno.
pause
exit /b 0

:nopython
echo.
echo  Python neni nainstalovany.
echo  1) Otevre se stranka python.org - stahnete Python 3.12 nebo novejsi.
echo  2) Pri instalaci ZASKRTNETE "Add python.exe to PATH".
echo  3) Pak znovu spustte tento soubor.
echo.
start "" https://www.python.org/downloads/
pause
exit /b 1

:fail
echo.
echo  Instalace se nepovedla. Zkontrolujte pripojeni k internetu a spustte soubor znovu.
echo  Pokud chyba trva, poslete text chyby z tohoto okna.
pause
exit /b 1
