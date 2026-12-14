@echo off
setlocal
title English TBI 2.5
pushd "%~dp0" || goto problem
if not exist "local\server.py" goto problem
if not exist "moteur\python.exe" goto problem
echo English TBI 2.5 - Ouverture dans le navigateur...
"moteur\python.exe" -B -X utf8 "local\server.py"
if errorlevel 1 goto problem
popd
exit /b
:problem
echo Verifiez que le ZIP a ete extrait en entier dans un dossier accessible en ecriture.
echo Cette edition est prevue pour Windows 10 et 11 x64.
pause
exit /b 1
