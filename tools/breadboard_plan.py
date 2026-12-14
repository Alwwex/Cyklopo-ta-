#!/usr/bin/env python3
"""Plánek zapojení CykloCompu na nepájivém poli 30 řad × a–j (BOARD_BREADBOARD).

Vytvoří docs/img/breadboard-30.svg (díra po díře). PNG se z něj dělá v prohlížeči:
    python3 tools/breadboard_plan.py && (otevřít SVG v Chrome a uložit / Playwright)

Souřadnice díry: řada 1–30 (číslo na desce) + písmeno a–j.
Kreslí se jako na běžné desce: řada 1 vlevo, j nahoře, a dole.
"""
import os

P = 34                       # rozteč 2,54 mm v px
BX, BY = 470, 180            # levý horní roh desky
X1 = BX + 56                 # x řady 1
W, H = 1640, 1730

def X(r):
    return X1 + (r - 1) * P

Y0 = BY + 26 + 3 * P         # y řádku j
LET = {'j': Y0, 'i': Y0 + P, 'h': Y0 + 2 * P, 'g': Y0 + 3 * P, 'f': Y0 + 4 * P,
       'e': Y0 + 7 * P, 'd': Y0 + 8 * P, 'c': Y0 + 9 * P, 'b': Y0 + 10 * P, 'a': Y0 + 11 * P}
RAIL = {'T-': BY + 26, 'T+': BY + 26 + P, 'B+': Y0 + 13 * P, 'B-': Y0 + 14 * P}
BOARD_W = 56 * 2 + 29 * P
BOARD_H = 26 + 3 * P + 14 * P + 26
BOT = BY + BOARD_H                 # spodní hrana desky
CH = (LET['f'] + LET['e']) / 2           # středová drážka
RAIL_ROWS = [r for g in (1, 7, 13, 19, 25) for r in range(g, g + 5)]


def hole(name):
    """'a5' -> (x, y); 'B-3' -> díra spodní − lišty u řady 3."""
    if name[0] in 'TB' and name[1] in '+-':
        return X(int(name[2:])), RAIL[name[:2]]
    return X(int(name[1:])), LET[name[0]]


COL = {
    'gnd': '#1f2328', 'v33': '#e5393b', 'bat': '#ff7a00', 'v5': '#ff7a00',
    'scl': '#f2c200', 'sda': '#2e9e46', 'res': '#8e44c9', 'dc': '#8d5a3b', 'cs': '#1f7ae0',
    'tx': '#13a3b8', 'rx': '#e8428c',
    'mode': '#3949ab', 'start': '#009688', 'pause': '#c2185b', 'opt': '#8a94a6',
}

out = []
add = out.append


def text(x, y, s, size=13, fill='#2b2f36', weight=500, anchor='middle', extra=''):
    add(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill}" font-weight="{weight}" '
        f'text-anchor="{anchor}" {extra}>{s}</text>')


def rounded(pts, r=14):
    d = f'M{pts[0][0]:.1f},{pts[0][1]:.1f}'
    for i in range(1, len(pts) - 1):
        (x0, y0), (x1, y1), (x2, y2) = pts[i - 1], pts[i], pts[i + 1]
        l1 = max(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** .5, 1e-6)
        l2 = max(((x2 - x1) ** 2 + (y2 - y1) ** 2) ** .5, 1e-6)
        k = min(r, l1 / 2, l2 / 2)
        ax, ay = x1 - (x1 - x0) / l1 * k, y1 - (y1 - y0) / l1 * k
        bx, by = x1 + (x2 - x1) / l2 * k, y1 + (y2 - y1) / l2 * k
        d += f' L{ax:.1f},{ay:.1f} Q{x1:.1f},{y1:.1f} {bx:.1f},{by:.1f}'
    return d + f' L{pts[-1][0]:.1f},{pts[-1][1]:.1f}'


def wire_path(d, net, width=6, dashed=False):
    dash = ' stroke-dasharray="10 7"' if dashed else ''
    add(f'<path d="{d}" fill="none" stroke="#0b0d12" stroke-opacity=".55" stroke-width="{width + 3}" '
        f'stroke-linecap="round" stroke-linejoin="round"{dash}/>')
    add(f'<path d="{d}" fill="none" stroke="{COL[net]}" stroke-width="{width}" '
        f'stroke-linecap="round" stroke-linejoin="round"{dash}/>')


def pin_end(x, y, net):
    add(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="7.5" fill="#fff" stroke="{COL[net]}" stroke-width="3"/>')
    add(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.6" fill="#8b8f97"/>')


def plug(x, y, net):
    """dupont konektor zastrčený do díry"""
    add(f'<rect x="{x - 7:.1f}" y="{y - 7:.1f}" width="14" height="14" rx="2.5" fill="#15171c" '
        f'stroke="{COL[net]}" stroke-width="2.5"/>')
    add(f'<rect x="{x - 2:.1f}" y="{y - 2:.1f}" width="4" height="4" fill="#c9a227"/>')


def jumper(a, b, net, arc=0.0, dashed=False):
    """drátěná propojka mezi dvěma dírami (arc = prohnutí v px, + nahoru)"""
    (x1, y1), (x2, y2) = hole(a), hole(b)
    if arc:
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2 - arc
        d = f'M{x1},{y1} C{x1},{my} {x2},{my} {x2},{y2}'
    else:
        d = f'M{x1},{y1} L{x2},{y2}'
    wire_path(d, net, 6, dashed)
    pin_end(x1, y1, net)
    pin_end(x2, y2, net)


def dupont(pts, net, end_hole):
    """kabel od modulu k díře; pts = body cesty bez koncové díry"""
    hx, hy = hole(end_hole)
    wire_path(rounded(pts + [(hx, hy)]), net, 6)
    plug(hx, hy, net)


def tag(x, y, s, net, anchor='middle'):
    w = 9 + 7.4 * len(s)
    x0 = x - w / 2 if anchor == 'middle' else (x if anchor == 'start' else x - w)
    add(f'<rect x="{x0:.1f}" y="{y - 11:.1f}" width="{w:.1f}" height="20" rx="10" fill="{COL[net]}"/>')
    fill = '#1f2328' if net in ('scl',) else '#fff'
    text(x0 + w / 2, y + 4, s, 12, fill, 750)


# ------------------------------------------------------------------ pozadí + nadpis
add(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
    'font-family="Inter, \'Segoe UI\', \'Helvetica Neue\', \'DejaVu Sans\', Arial, sans-serif">')
add(f'<rect width="{W}" height="{H}" fill="#eef0f3"/>')
text(40, 58, 'CykloComp – zapojení na nepájivém poli', 34, '#141821', 800, 'start')
text(40, 92, 'deska 30 řad × a–j · ESP32-C3-Zero, displej ST7789 2,0″ (bez BLK), GPS, 3 tlačítka, '
     'TP4056 + Li-Po · firmware: BOARD_BREADBOARD', 16, '#4b5563', 500, 'start')
text(40, 120, 'Desku polož jako na obrázku: řada 1 vlevo, písmeno j nahoře. Barvy drátů jsou jen pro přehled – '
     'důležité jsou díry.', 16, '#4b5563', 500, 'start')

# ------------------------------------------------------------------ deska
add(f'<rect x="{BX}" y="{BY}" width="{BOARD_W}" height="{BOARD_H}" rx="14" fill="#fbfaf6" '
    'stroke="#cfcab9" stroke-width="2"/>')
add(f'<rect x="{BX + 10}" y="{CH - 13}" width="{BOARD_W - 20}" height="26" rx="5" fill="#e7e3d6"/>')
# lišty
for key, sign, color in (('T-', '−', '#2f6fdf'), ('T+', '+', '#e5393b'), ('B+', '+', '#e5393b'), ('B-', '−', '#2f6fdf')):
    y = RAIL[key]
    off = -15 if key in ('T-', 'B+') else 15
    if key == 'B+':
        off = -15
    if key == 'B-':
        off = 15
    if key == 'T-':
        off = -15
    if key == 'T+':
        off = 15
    add(f'<line x1="{BX + 34}" y1="{y + off}" x2="{BX + BOARD_W - 34}" y2="{y + off}" stroke="{color}" stroke-width="2.5"/>')
    for xx in (BX + 20, BX + BOARD_W - 20):
        text(xx, y + 6, sign, 20, color, 800)
    for r in RAIL_ROWS:
        add(f'<rect x="{X(r) - 4.5}" y="{y - 4.5}" width="9" height="9" rx="1.5" fill="#3b3f47"/>')
# díry + popisky
for r in range(1, 31):
    for l, y in LET.items():
        add(f'<rect x="{X(r) - 4.5}" y="{y - 4.5}" width="9" height="9" rx="1.5" fill="#3b3f47"/>')
    bold = 800 if r in (1, 5, 10, 15, 20, 25, 30) else 500
    text(X(r), Y0 - P + 5, str(r), 12, '#6b7280', bold)
    text(X(r), LET['a'] + P + 5, str(r), 12, '#6b7280', bold)
for l, y in LET.items():
    text(BX + 22, y + 5, l, 15, '#6b7280', 700)
    text(BX + BOARD_W - 22, y + 5, l, 15, '#6b7280', 700)
text(X(26), RAIL['T+'] - 12, 'horní + lišta se nepoužívá', 12, '#9aa0aa', 600)

# ------------------------------------------------------------------ USB kabel (jen nahrávání)
add(f'<path d="M{X1 - 64},{CH} C{X1 - 120},{CH} {X1 - 150},{CH + 40} {X1 - 200},{CH + 40}" fill="none" '
    'stroke="#5b6170" stroke-width="12" stroke-linecap="round"/>')
add(f'<rect x="{X1 - 78}" y="{CH - 11}" width="30" height="22" rx="5" fill="#7b8190"/>')
text(X1 - 205, CH + 72, 'USB-C kabel do počítače', 13, '#4b5563', 650, 'middle')
text(X1 - 205, CH + 89, '(nahrávání, appka)', 12, '#6b7280', 500, 'middle')

# ------------------------------------------------------------------ ESP32-C3-Zero (řady 1–9, sloupce c a h)
mx0, mx1 = X(1) - 0.63 * P, X(9) + 0.63 * P
my0, my1 = LET['h'] - 0.46 * P, LET['c'] + 0.46 * P
add(f'<rect x="{mx0:.1f}" y="{my0:.1f}" width="{mx1 - mx0:.1f}" height="{my1 - my0:.1f}" rx="8" fill="#182033" '
    'stroke="#0b101c" stroke-width="2"/>')
add(f'<rect x="{mx0 - 22:.1f}" y="{CH - 52}" width="52" height="104" rx="9" fill="#c3c8d0" stroke="#8a919c" stroke-width="2"/>')
add(f'<rect x="{mx0 - 16:.1f}" y="{CH - 38}" width="8" height="76" rx="4" fill="#8a919c"/>')
add(f'<rect x="{X(5) - 30}" y="{CH - 30}" width="60" height="60" rx="5" fill="#2a3246" stroke="#404a63"/>')
text(X(5), CH + 4, 'C3', 14, '#9fb0d0', 700)
text(X(7) + 10, CH - 6, 'ESP32-C3-Zero', 15, '#ffffff', 800)
text(X(7) + 10, CH + 13, 'USB-C ← ven z desky', 11, '#9fb0d0', 600)
TOP = ['GP21', 'GP20', 'GP19', 'GP18', 'GP10', 'GP9', 'GP8', 'GP7', 'GP6']
BOT_PINS = ['5V', 'GND', '3V3', 'GP0', 'GP1', 'GP2', 'GP3', 'GP4', 'GP5']
for i in range(9):
    for name, l, dy in ((TOP[i], 'h', 24), (BOT_PINS[i], 'c', -16)):
        x, y = X(i + 1), LET[l]
        add(f'<circle cx="{x}" cy="{y}" r="7" fill="#d4a92a" stroke="#8c6d10" stroke-width="1.5"/>')
        add(f'<circle cx="{x}" cy="{y}" r="2.5" fill="#5b4708"/>')
        used = name in ('GP21', 'GP20', 'GP10', 'GP9', 'GP8', 'GP6', '5V', 'GND', '3V3', 'GP1', 'GP2', 'GP3', 'GP4')
        text(x, y + dy, name, 10.5, '#ffffff' if used else '#7d8aa6', 700 if used else 500)

# ------------------------------------------------------------------ dioda 1N5819: katoda b1, anoda + lišta (řada 1)
dx, dy1, dy2 = X(1), LET['b'], RAIL['B+']
add(f'<line x1="{dx}" y1="{dy1}" x2="{dx}" y2="{dy2}" stroke="#a7adb7" stroke-width="3"/>')
add(f'<rect x="{dx - 9}" y="{dy1 + 22}" width="18" height="52" rx="6" fill="#26282d"/>')
add(f'<rect x="{dx - 9}" y="{dy1 + 24}" width="18" height="9" fill="#c9ced6"/>')
pin_end(dx, dy1, 'v5')
pin_end(dx, dy2, 'v5')

# ------------------------------------------------------------------ propojky na desce
jumper('a2', 'B-2', 'gnd')
jumper('j7', 'j13', 'mode', arc=46)
jumper('j6', 'j18', 'start', arc=78)
jumper('j5', 'j23', 'pause', arc=108)
for r in (15, 20, 25):
    jumper(f'a{r}', f'B-{r}', 'gnd')

# ------------------------------------------------------------------ tlačítka (přes drážku, nožičky e/f)
for r, name, net in ((13, 'MODE', 'mode'), (18, 'START', 'start'), (23, 'PAUZA', 'pause')):
    x0, x1 = X(r) - 12, X(r + 2) + 12
    y0, y1 = LET['f'] - 12, LET['e'] + 12
    for (rr, l) in ((r, 'f'), (r, 'e'), (r + 2, 'f'), (r + 2, 'e')):
        add(f'<circle cx="{X(rr)}" cy="{LET[l]}" r="5" fill="#9aa1ab"/>')
    add(f'<rect x="{x0}" y="{y0 + 10}" width="{x1 - x0}" height="{y1 - y0 - 20}" rx="6" fill="#2d3138" stroke="#14161a" stroke-width="2"/>')
    add(f'<circle cx="{(x0 + x1) / 2}" cy="{CH}" r="19" fill="#{"e5e7eb"}" stroke="#9aa1ab" stroke-width="2"/>')
    add(f'<circle cx="{(x0 + x1) / 2}" cy="{CH}" r="12" fill="{COL[net]}"/>')
    tag((x0 + x1) / 2, LET['e'] + 2.15 * P, name, net)

# ------------------------------------------------------------------ GPS (vlevo nahoře)
gx0, gy0, gx1, gy1 = 150, 230, 380, 410
add(f'<rect x="{gx0}" y="{gy0}" width="{gx1 - gx0}" height="{gy1 - gy0}" rx="10" fill="#1d4f91" stroke="#123362" stroke-width="2"/>')
add(f'<rect x="{gx0 + 22}" y="{gy0 + 30}" width="105" height="105" rx="8" fill="#e8dcc0" stroke="#b9a77d" stroke-width="2"/>')
add(f'<rect x="{gx0 + 52}" y="{gy0 + 60}" width="45" height="45" rx="4" fill="#cfbf98"/>')
text(gx0 + 75, gy0 + 158, 'anténa nahoru', 11, '#cfe0ff', 600)
text(gx0 + 178, gy0 + 34, 'GPS', 20, '#ffffff', 800)
text(gx0 + 178, gy0 + 54, 'ATGM336H', 11, '#cfe0ff', 600)
text(gx0 + 178, gy0 + 68, '/ NEO-6M', 11, '#cfe0ff', 600)
GPS = [('GND', 'gnd'), ('TX', 'tx'), ('RX', 'rx'), ('VCC', 'v33')]
gp = {}
for i, (n, net) in enumerate(GPS):
    py = gy0 + 92 + i * 22
    gp[n] = py
    add(f'<rect x="{gx1 - 10}" y="{py - 6}" width="14" height="12" rx="2" fill="#d4a92a"/>')
    text(gx1 - 16, py + 4, n, 12, '#ffffff', 700, 'end')
text(gx0 + (gx1 - gx0) / 2, gy1 + 20, 'pořadí pinů se u modulů liší – řiď se popisky', 11, '#6b7280', 600)
dupont([(gx1 + 4, gp['TX']), (456, gp['TX']), (456, LET['j'] - 56), (X(2), LET['j'] - 56)], 'tx', 'j2')
dupont([(gx1 + 4, gp['RX']), (482, gp['RX']), (482, LET['j'] - 30), (X(1), LET['j'] - 30)], 'rx', 'j1')
dupont([(gx1 + 4, gp['GND']), (430, gp['GND']), (430, RAIL['T-']), ], 'gnd', 'T-1')
dupont([(gx1 + 4, gp['VCC']), (446, gp['VCC']), (446, BOT + 50), (X(3), BOT + 50)], 'v33', 'a3')

# ------------------------------------------------------------------ propojka zemí: − dole ↔ − nahoře (řada 29)
jumper('B-29', 'T-29', 'gnd')
tag(X(29) - 36, CH, 'GND ↕', 'gnd')

# ------------------------------------------------------------------ dioda – popisek vlevo
add(f'<line x1="{X(1) - 14}" y1="{LET["b"] + 48}" x2="{BX - 50}" y2="{LET["b"] + 48}" stroke="#6b7280" stroke-width="1.5" stroke-dasharray="4 3"/>')
text(BX - 56, LET['b'] + 44, 'dioda 1N5819', 13, '#1f2328', 800, 'end')
text(BX - 56, LET['b'] + 61, 'proužek (katoda) → b1', 12, '#4b5563', 600, 'end')
text(BX - 56, LET['b'] + 77, 'druhý konec → + lišta', 12, '#4b5563', 600, 'end')

# ------------------------------------------------------------------ displej (dole, piny mezi řadami 3½–9½)
pxs = [X(3) + P / 2 + i * P for i in range(7)]
sx0, sy0, sx1, sy1 = pxs[0] - 50, BOT + 130, pxs[-1] + 50, BOT + 470
add(f'<rect x="{sx0}" y="{sy0}" width="{sx1 - sx0}" height="{sy1 - sy0}" rx="12" fill="#1b3a6b" stroke="#0f2446" stroke-width="2"/>')
add(f'<rect x="{sx0 + 24}" y="{sy0 + 60}" width="{sx1 - sx0 - 48}" height="{sy1 - sy0 - 84}" rx="6" fill="#070a10"/>')
text((sx0 + sx1) / 2, sy0 + 180, '29.8', 60, '#f5f7fb', 800)
text((sx0 + sx1) / 2, sy0 + 210, 'km/h', 17, '#9aa7bd', 600)
text((sx0 + sx1) / 2, sy0 + 250, 'displej ST7789 2,0″', 14, '#6b7a94', 600)
for i, n in enumerate(['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS']):
    add(f'<rect x="{pxs[i] - 6}" y="{sy0 - 8}" width="12" height="16" rx="2" fill="#d4a92a"/>')
    text(pxs[i], sy0 + 28, n, 11.5, '#ffffff', 700)
top = sy0 - 10
dupont([(pxs[0], top), (pxs[0], BOT), (X(4), BOT)], 'gnd', 'B-4')
dupont([(pxs[1], top), (pxs[1], LET['a'] - 17), (X(3), LET['a'] - 17)], 'v33', 'b3')
dupont([(pxs[4], top), (pxs[4], BOT + 50), (X(5), BOT + 50)], 'res', 'a5')
dupont([(pxs[5], top), (pxs[5], BOT + 35), (X(6), BOT + 35)], 'dc', 'a6')
dupont([(pxs[6], top), (pxs[6], BOT + 20), (X(7), BOT + 20)], 'cs', 'a7')
dupont([(pxs[2], top), (pxs[2], BOT + 80), (X(8), BOT + 80)], 'scl', 'a8')
dupont([(pxs[3], top), (pxs[3], BOT + 95), (X(10) + P / 2, BOT + 95), (X(10) + P / 2, LET['i']), (X(9), LET['i'])], 'sda', 'i9')

# ------------------------------------------------------------------ TP4056 + baterie (dole vpravo)
tx0, ty0, tx1, ty1 = X(12), BOT + 130, X(19) + 22, BOT + 290
add(f'<rect x="{tx0}" y="{ty0}" width="{tx1 - tx0}" height="{ty1 - ty0}" rx="10" fill="#1d4f91" stroke="#123362" stroke-width="2"/>')
add(f'<rect x="{tx0 - 16}" y="{(ty0 + ty1) / 2 - 26}" width="34" height="52" rx="8" fill="#c3c8d0" stroke="#8a919c" stroke-width="2"/>')
text((tx0 + tx1) / 2 + 8, ty0 + 70, 'TP4056', 20, '#ffffff', 800)
text((tx0 + tx1) / 2 + 8, ty0 + 92, 'USB-C nabíjení', 12, '#cfe0ff', 600)
text((tx0 + tx1) / 2 + 8, ty0 + 108, '(nabíjíš tímhle konektorem)', 11, '#cfe0ff', 500)
TP = [('OUT+', 'bat', X(13)), ('OUT−', 'gnd', X(16)), ('B+', 'bat', X(18)), ('B−', 'gnd', X(19))]
for n, net, px in TP:
    add(f'<rect x="{px - 9}" y="{ty0 - 6}" width="18" height="12" rx="3" fill="#d4a92a"/>')
    text(px, ty0 + 24, n, 12, '#ffffff', 700)
dupont([(X(13), ty0 - 8)], 'bat', 'B+13')
dupont([(X(16), ty0 - 8)], 'gnd', 'B-16')
# baterie
bx0, by0, bx1, by1 = X(21) + 10, BOT + 120, X(29) + 20, BOT + 300
add(f'<rect x="{bx0}" y="{by0}" width="{bx1 - bx0}" height="{by1 - by0}" rx="14" fill="#c9ccd3" stroke="#9097a3" stroke-width="2"/>')
add(f'<rect x="{bx0 + 16}" y="{by0 + 16}" width="{bx1 - bx0 - 32}" height="{by1 - by0 - 32}" rx="8" fill="#3b6fc7"/>')
text((bx0 + bx1) / 2, by0 + 84, 'Li-Po 103450', 22, '#ffffff', 800)
text((bx0 + bx1) / 2, by0 + 108, '3,7 V · s ochranou (PCM)', 13, '#dbe6ff', 600)
wire_path(rounded([(X(18), ty0 - 6), (X(18), ty0 - 34), (bx0 + 40, ty0 - 34), (bx0 + 40, by0 + 4)]), 'v33', 6)
wire_path(rounded([(X(19), ty0 - 6), (X(19), ty0 - 20), (bx0 + 70, ty0 - 20), (bx0 + 70, by0 + 4)]), 'gnd', 6)
text(bx0 + 40, by0 + 34, '+', 22, '#ffffff', 800)
text(bx0 + 70, by0 + 34, '−', 22, '#ffffff', 800)
text((X(18) + bx0) / 2 + 30, ty0 - 44, 'připájet', 12, '#4b5563', 650)

# ------------------------------------------------------------------ popisky lišt dole
text(X(17) - 6, BY + BOARD_H + 24, 'spodní + lišta = OUT+ z nabíječky (baterie 3–4,2 V) – NE pro displej ani GPS!', 13, '#c2410c', 750, 'start')
text(X(17) - 6, BY + BOARD_H + 44, '− lišty (dole i nahoře) = GND, zem', 13, '#1d4ed8', 750, 'start')

# ------------------------------------------------------------------ seznam drátů
LY = BOT + 560
add(f'<rect x="30" y="{LY - 46}" width="{W - 60}" height="{H - LY + 16}" rx="16" fill="#ffffff" stroke="#d6dae1"/>')
text(56, LY - 12, 'Seznam – díra po díře', 22, '#141821', 800, 'start')
cols = [
    ('Na desce', [
        ('v5', 'ESP32-C3-Zero', 'piny c1–c9 a h1–h9, USB-C ven z desky'),
        ('v5', 'dioda 1N5819', 'proužek → b1, druhý konec → + lišta dole'),
        ('gnd', 'GND z ESP', 'a2 → − lišta dole'),
        ('gnd', 'zem nahoru', '− dole → − nahoře (řada 29)'),
        ('mode', 'MODE (GP8)', 'j7 → j13 · tlačítko e13 f13 e15 f15'),
        ('start', 'START (GP9)', 'j6 → j18 · tlačítko e18 f18 e20 f20'),
        ('pause', 'PAUZA (GP10)', 'j5 → j23 · tlačítko e23 f23 e25 f25'),
        ('gnd', 'tlačítka → GND', 'a15, a20, a25 → − lišta dole'),
    ]),
    ('Displej ST7789', [
        ('gnd', 'GND', '− lišta dole'),
        ('v33', 'VCC', 'b3  (3V3)'),
        ('scl', 'SCL', 'a8  (GP4)'),
        ('sda', 'SDA', 'i9  (GP6)'),
        ('res', 'RES', 'a5  (GP1)'),
        ('dc', 'DC', 'a6  (GP2)'),
        ('cs', 'CS', 'a7  (GP3)'),
    ]),
    ('GPS', [
        ('v33', 'VCC', 'a3  (3V3)'),
        ('gnd', 'GND', '− lišta nahoře'),
        ('tx', 'TX', 'j2  (GP20)'),
        ('rx', 'RX', 'j1  (GP21)'),
    ]),
    ('Nabíječka TP4056', [
        ('bat', 'OUT+', '+ lišta dole'),
        ('gnd', 'OUT−', '− lišta dole'),
        ('bat', 'B+ / B−', 'baterie + / −'),
    ]),
]
cx = [56, 640, 960, 1250]
for (title, rows), x in zip(cols, cx):
    text(x, LY + 26, title, 16, '#141821', 800, 'start')
    for i, (net, a, b) in enumerate(rows):
        y = LY + 56 + i * 27
        add(f'<rect x="{x}" y="{y - 12}" width="26" height="14" rx="7" fill="{COL[net]}"/>')
        text(x + 36, y, a, 14, '#141821', 750, 'start')
        bx = x + (164 if title == 'Na desce' else 96)
        text(bx, y, b, 14, '#374151', 500, 'start')
text(1250, LY + 160, 'Pozor', 16, '#b91c1c', 800, 'start')
for i, s_ in enumerate(['Displej a GPS jen na 3V3 (a3, b3),',
                        'nikdy na + lištu s baterií.',
                        'START = BOOT: nedrž ho při zapínání.',
                        'Kontrola modulu: 5V → c1, GP21 → h1.']):
    text(1250, LY + 186 + i * 22, s_, 13, '#374151', 500, 'start')
text(56, LY + 290, 'Kabely: k displeji a GPS dupont samice–samec, na desce propojky samec–samec. '
     'ESP32-C3-Zero musí mít připájené kolíkové lišty (kolíky dolů).', 13, '#4b5563', 500, 'start')
text(56, LY + 312, 'Volitelně % baterie: propojka b4 → b12, 100 kΩ z + lišty do a12, 100 kΩ z c12 do − lišty, 100 nF z d12 do − lišty; '
     've firmwaru BAT_ADC_PIN 0.', 13, '#4b5563', 500, 'start')

add('</svg>')

path = os.path.join(os.path.dirname(__file__), '..', 'docs', 'img', 'breadboard-30.svg')
with open(path, 'w', encoding='utf-8') as f:
    f.write('\n'.join(out))
print('ok', os.path.normpath(path))
