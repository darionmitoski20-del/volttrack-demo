#!/usr/bin/env python3
"""Draws the demo pictures: company logo + garage item photos (illustrations, no real photos)."""
import os, subprocess, tempfile
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'demo')
def bg(c1, c2): return f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient><filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-opacity=".25"/></filter></defs><rect width="640" height="640" fill="url(#g)"/><ellipse cx="320" cy="560" rx="230" ry="24" fill="#000" opacity=".12"/>'
def svg(body, c1='#f4f6fa', c2='#dfe5ee'): return f'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">{bg(c1,c2)}{body}</svg>'
def coil(col, hi, rings=9):
    s = '<g filter="url(#s)">'
    for i in range(rings):
        r = 210 - i * 13
        s += f'<ellipse cx="320" cy="{300+i*2}" rx="{r}" ry="{r*0.78:.0f}" fill="none" stroke="{col}" stroke-width="14"/><ellipse cx="320" cy="{296+i*2}" rx="{r}" ry="{r*0.78:.0f}" fill="none" stroke="{hi}" stroke-width="3" opacity=".6"/>'
    return s + '<ellipse cx="320" cy="320" rx="70" ry="52" fill="#e9edf3"/></g>'
def pipe(y, rot):
    return f'<g transform="rotate({rot} 320 320) translate(0 {y})"><rect x="40" y="290" width="560" height="44" rx="6" fill="#aeb8c4"/><rect x="40" y="290" width="560" height="14" rx="6" fill="#dfe6ee"/><rect x="40" y="322" width="560" height="12" fill="#8893a1" opacity=".6"/><rect x="40" y="290" width="40" height="44" rx="4" fill="#9aa5b3"/></g>'
IMG = {}
IMG['12-2-mc-cable'] = svg(coil('#9aa3ad', '#e5eaf0') + '<rect x="250" y="230" width="140" height="60" rx="6" fill="#f5c400"/><text x="320" y="268" font-family="Helvetica" font-weight="700" font-size="26" text-anchor="middle" fill="#111">12/2 MC</text>')
IMG['thhn-12-black'] = svg('<g filter="url(#s)"><rect x="120" y="150" width="400" height="36" rx="10" fill="#8b5a2b"/><rect x="120" y="454" width="400" height="36" rx="10" fill="#8b5a2b"/><rect x="170" y="186" width="300" height="268" fill="#1c1f26"/>' + ''.join(f'<rect x="170" y="{190+i*14}" width="300" height="5" fill="#3a3f4a"/>' for i in range(19)) + '<rect x="150" y="150" width="340" height="340" rx="0" fill="none"/></g><rect x="235" y="280" width="170" height="80" rx="6" fill="#fff"/><text x="320" y="318" font-family="Helvetica" font-weight="700" font-size="26" text-anchor="middle">THHN #12</text><text x="320" y="346" font-family="Helvetica" font-size="20" text-anchor="middle" fill="#555">BLACK 500 FT</text>')
IMG['3-4-emt'] = svg('<g filter="url(#s)">' + pipe(-70, -18) + pipe(0, -18) + pipe(70, -18) + '</g>')
IMG['emt-connector'] = svg('<g filter="url(#s)"><rect x="90" y="200" width="460" height="260" rx="10" fill="#c79a5a"/><rect x="90" y="200" width="460" height="40" rx="10" fill="#d9b06f"/>' + ''.join(f'<g transform="translate({140+(i%4)*105} {270+(i//4)*85})"><rect x="0" y="10" width="70" height="34" rx="5" fill="#b5bfcb"/><rect x="-18" y="16" width="22" height="22" rx="3" fill="#8e99a7"/><circle cx="50" cy="27" r="7" fill="#6e7886"/></g>' for i in range(8)) + '</g><rect x="230" y="150" width="180" height="44" rx="6" fill="#f5c400"/><text x="320" y="180" font-family="Helvetica" font-weight="700" font-size="22" text-anchor="middle">EMT 3/4" x50</text>')
IMG['square-box'] = svg('<g filter="url(#s)"><rect x="150" y="150" width="340" height="340" rx="14" fill="#b9c3cf"/><rect x="180" y="180" width="280" height="280" rx="8" fill="#8f9bab"/><rect x="195" y="195" width="250" height="250" rx="6" fill="#a4afbd"/>' + ''.join(f'<circle cx="{cx}" cy="{cy}" r="22" fill="#7f8a99"/><circle cx="{cx}" cy="{cy}" r="14" fill="#95a0ae"/>' for cx, cy in ((320, 165), (320, 475), (165, 320), (475, 320))) + ''.join(f'<circle cx="{cx}" cy="{cy}" r="9" fill="#6c7686"/>' for cx, cy in ((215, 215), (425, 425))) + '</g>')
IMG['20a-gfci'] = svg('<g filter="url(#s)"><rect x="190" y="110" width="260" height="420" rx="26" fill="#fafafa" stroke="#d5d9df" stroke-width="3"/><rect x="215" y="135" width="210" height="370" rx="18" fill="#f1f3f6"/><rect x="262" y="165" width="50" height="36" rx="5" fill="#2d2f36"/><text x="287" y="228" font-family="Helvetica" font-weight="700" font-size="15" text-anchor="middle">TEST</text><rect x="328" y="165" width="50" height="36" rx="5" fill="#c9321f"/><text x="353" y="228" font-family="Helvetica" font-weight="700" font-size="15" text-anchor="middle">RESET</text>' + ''.join(f'<g transform="translate(320 {y})"><rect x="-70" y="-48" width="140" height="96" rx="18" fill="#e6e9ee" stroke="#cfd4db" stroke-width="2"/><rect x="-36" y="-22" width="9" height="30" rx="2" fill="#333"/><rect x="27" y="-22" width="9" height="30" rx="2" fill="#333"/><circle cx="0" cy="22" r="6" fill="#333"/></g>' for y in (320, 440)) + '</g>')
IMG['2x4-led-troffer'] = svg('<g opacity=".35">' + ''.join(f'<path d="M{x} 330 L{x+(x-320)*0.6:.0f} 560" stroke="#ffe08a" stroke-width="14" stroke-linecap="round"/>' for x in (190, 255, 320, 385, 450)) + '</g><g filter="url(#s)"><path d="M90 230 L550 230 L520 330 L120 330 Z" fill="#e7ebf0"/><path d="M110 236 L530 236 L508 322 L132 322 Z" fill="#fffbe9"/><path d="M110 236 L530 236 L520 262 L120 262 Z" fill="#fff"/><path d="M90 230 L550 230 L552 216 L88 216 Z" fill="#cdd4dd"/></g>', '#eaf0f8', '#cfd8e6')

def render(name, s, size, fmt):
    with tempfile.NamedTemporaryFile('w', suffix='.svg', delete=False) as f: f.write(s); p = f.name
    png = p + '.png'
    subprocess.check_call(['rsvg-convert', '-w', str(size), '-h', str(size), p, '-o', png])
    dst = os.path.join(OUT, name)
    if fmt == 'jpg': subprocess.check_call(['convert', png, '-quality', '80', dst])
    else: os.replace(png, dst)
    os.unlink(p)

os.makedirs(os.path.join(OUT, 'garage'), exist_ok=True)
for k, v in IMG.items(): render(f'garage/{k}.jpg', v, 480, 'jpg')
logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="110" fill="#0e1628"/><path d="M290 70 L150 290 L240 290 L214 442 L362 214 L270 214 Z" fill="#f5c400"/></svg>'
with tempfile.NamedTemporaryFile('w', suffix='.svg', delete=False) as f: f.write(logo); p = f.name
subprocess.check_call(['rsvg-convert', '-w', '256', '-h', '256', p, '-o', os.path.join(OUT, 'logo.png')])
print(sorted(os.listdir(OUT)), sorted(os.listdir(os.path.join(OUT, 'garage'))))
