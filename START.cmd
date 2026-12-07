@echo off
rem Double-click to open the Chess Analyzer in your browser.
cd /d "%~dp0"
py -3 serve.py || python serve.py
pause
