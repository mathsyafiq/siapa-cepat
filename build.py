"""Bina index.html (GitHub Pages) dan apps-script/ daripada src/. Jalankan: python3 build.py"""
import re, pathlib
root = pathlib.Path(__file__).resolve().parent
r = lambda f: (root / 'src' / f).read_text(encoding='utf-8')
page, bank, eng = r('page.html'), r('bank.js'), r('engine.js')
page = page.replace('/*QID*/', r('qid.js'))
page = re.sub(r'<meta name="claude:[^>]*>\n', '', page)
SPLIT = '</style>\n<svg width="0"'
assert page.count(SPLIT) == 1
body = lambda s: s.replace(SPLIT, '</style>\n</head>\n<body>\n<svg width="0"', 1) + '</body>\n</html>\n'

web = page.replace('<title>Siapa Cepat</title>\n', r('head.html'))
web = web.replace('/*ENGINE*/', bank + eng).replace('/*TRANSPORT*/', r('net_fb.js'))
(root / 'index.html').write_text('<!doctype html>\n<html lang="ms">\n<head>\n' + body(web), encoding='utf-8')

gas = page.replace('/*ENGINE*/', '').replace('/*TRANSPORT*/', r('net_gas.js'))
out = root / 'apps-script'; out.mkdir(exist_ok=True)
(out / 'Index.html').write_text('<!DOCTYPE html>\n<html lang="ms">\n<head>\n<meta charset="utf-8">\n<base target="_top">\n' + body(gas), encoding='utf-8')
(out / 'Code.gs').write_text(r('gas_server.js') + '\n' + r('qid.js') + eng + '\n// ---------- Bank soalan sedia ada (dipakai jika tiada tab "Soalan") ----------\n' + bank, encoding='utf-8')
