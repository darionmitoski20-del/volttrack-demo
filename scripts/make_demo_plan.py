#!/usr/bin/env python3
"""
Builds the DEMO electrical plan for "Westfield Elementary School - Classroom Wing".

Everything here is made up: the school, the firms, the rooms and the devices.
It writes, into demo-assets/plan/:
  plan.pdf          the drawing set (5 sheets, vector)
  sheet-<no>.jpg    one picture per sheet (what Plan Reader shows)
  plan-data.json    sheets, devices (with x/y in sheet points) and the AI summary,
                    used by supabase/migrations/0051_demo_plan.sql

Run:  python3 scripts/make_demo_plan.py      (needs reportlab and pdftoppm)
"""
import hashlib, json, os, subprocess, sys
from collections import Counter, OrderedDict
from reportlab.pdfgen import canvas
from reportlab.lib.colors import Color, black, white

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'demo', 'plan')
os.makedirs(OUT, exist_ok=True)

W, H = 1728.0, 1296.0          # 24 x 18 in, in points
LEG_X = W - 250                 # the right-hand legend column starts here
PROJECT = 'WESTFIELD ELEMENTARY SCHOOL - CLASSROOM WING'
ADDRESS = '40 ELM STREET, WESTFIELD, NJ 07090'
FIRM_A = 'DEMO ARCHITECTS LLC'
FIRM_E = 'DEMO ENGINEERING ASSOCIATES, P.C.'
ISSUE = 'ISSUED FOR BID - NOVEMBER 2026'

# ------------------------------------------------------------------ names (same as the app's engine)
CLASSES = {
    'DUP': 'Duplex receptacle (TR)', 'QUAD': 'Quad receptacle', 'GFCI': 'GFCI receptacle',
    'J': 'Junction box (J)', 'EQ': 'Equipment connection (VAV/mech.)', 'RECT': 'Disconnect / equipment',
    'DATA': 'Data outlet', 'TELDATA': 'Telephone data outlet (48")', 'EXIT': 'Exit sign',
    'SS': 'Speaker/strobe – ceiling', 'SS_W': 'Speaker/strobe – wall', 'SMK': 'Smoke detector',
    'HEAT': 'Heat detector', 'CO': 'CO detector', 'F': 'Pull station', 'MM': 'Monitor module',
    'FACP': 'Fire alarm panel (FACP)', 'WPHS': 'Exterior horn/strobe (WP)', 'OS': 'Occupancy sensor (OS)',
    'D': 'Dimmer switch (D)', 'SP': 'PA speaker + clock (SP)', 'WAP': 'Wireless access point (WAP)',
}
def cls_name(c):
    import re
    if re.match(r'^L\d+$', c): return f'Light fixture {c}'
    if re.match(r'^EM\d+$', c): return f'Emergency light {c}'
    return CLASSES[c]
TEXT_CLASSES = {'L1', 'L2', 'L3', 'L4', 'EM1', 'OS', 'D', 'SP', 'WAP'}   # read from their tags, not by shape

# ------------------------------------------------------------------ the building (top-down points)
CORR = (90, 560, 1410, 640)
ROOMS = OrderedDict([
    ('101', ('KINDERGARTEN',    (90, 190, 380, 560),   'room', 'S')),
    ('102', ('CLASSROOM',       (380, 190, 670, 560),  'room', 'S')),
    ('103', ('CLASSROOM',       (670, 190, 960, 560),  'room', 'S')),
    ('104', ('CLASSROOM',       (960, 190, 1230, 560), 'room', 'S')),
    ('105', ('COMPUTER LAB',    (1230, 190, 1410, 560), 'lab', 'S')),
    ('106', ('CLASSROOM',       (90, 640, 380, 1010),  'room', 'N')),
    ('107', ('CLASSROOM',       (380, 640, 670, 1010), 'room', 'N')),
    ('108', ('TEACHERS LOUNGE', (670, 640, 870, 1010), 'lounge', 'N')),
    ('109', ('BOYS RESTROOM',   (870, 640, 990, 1010), 'wc', 'N')),
    ('110', ('GIRLS RESTROOM',  (990, 640, 1110, 1010), 'wc', 'N')),
    ('111', ('JANITOR',         (1110, 640, 1190, 1010), 'jan', 'N')),
    ('112', ('ELECTRICAL ROOM', (1190, 640, 1300, 1010), 'elec', 'N')),
    ('113', ('MECHANICAL',      (1300, 640, 1410, 1010), 'mech', 'N')),
])
CORR_ROOM = '100 CORRIDOR'
def rname(num): return f'{num} {ROOMS[num][0]}'

def where(x, y):
    for num, (_, (x0, y0, x1, y1), _, _) in ROOMS.items():
        if x0 <= x <= x1 and y0 <= y <= y1: return rname(num)
    return CORR_ROOM

# ------------------------------------------------------------------ device placement
def wall_pts(num):
    """Handy points of a room: far wall (f), corridor wall (c), side walls, centre."""
    _, (x0, y0, x1, y1), _, side = ROOMS[num]
    w, h = x1 - x0, y1 - y0
    f = (y0 + 13) if side == 'S' else (y1 - 13)            # far wall y
    c = (y1 - 13) if side == 'S' else (y0 + 13)            # corridor wall y
    return dict(x0=x0, y0=y0, x1=x1, y1=y1, w=w, h=h, f=f, c=c, cx=x0 + w / 2, cy=y0 + h / 2, side=side,
                west=x0 + 13, east=x1 - 13)

def power():
    out = []
    add = lambda cls, x, y: out.append((cls, round(x, 1), round(y, 1)))
    for num, (_, _, kind, side) in ROOMS.items():
        p = wall_pts(num)
        if kind in ('room',):
            for fx in (0.22, 0.78): add('DUP', p['x0'] + p['w'] * fx, p['f'])
            add('QUAD', p['cx'], p['f'])
            add('DUP', p['west'], p['cy']); add('DUP', p['east'], p['cy'])
            add('DUP', p['x0'] + p['w'] * 0.18, p['c'])
            add('J', p['cx'], p['cy'])
        elif kind == 'lab':
            for fy in (0.25, 0.5, 0.75): add('DUP', p['west'], p['y0'] + p['h'] * fy)
            add('DUP', p['east'], p['cy'])
            for r in (0.35, 0.62):
                for fx in (0.2, 0.5, 0.8): add('QUAD', p['x0'] + p['w'] * fx, p['y0'] + p['h'] * r)
            add('J', p['cx'], p['y0'] + p['h'] * 0.15)
        elif kind == 'lounge':
            for fx in (0.25, 0.75): add('DUP', p['x0'] + p['w'] * fx, p['f'])
            add('QUAD', p['west'], p['cy']); add('GFCI', p['east'], p['y0'] + p['h'] * 0.6)
            add('DUP', p['x0'] + p['w'] * 0.2, p['c']); add('J', p['cx'], p['cy'])
        elif kind == 'wc':
            add('GFCI', p['x0'] + p['w'] * 0.3, p['f']); add('GFCI', p['x0'] + p['w'] * 0.7, p['f'])
            add('DUP', p['x0'] + p['w'] * 0.5, p['c'])
        elif kind == 'jan':
            add('GFCI', p['cx'], p['f'])
        elif kind == 'elec':
            add('DUP', p['west'], p['cy']); add('DUP', p['east'], p['y0'] + p['h'] * 0.7)
            add('RECT', p['cx'], p['y0'] + p['h'] * 0.3)
        elif kind == 'mech':
            add('DUP', p['west'], p['y0'] + p['h'] * 0.8)
            add('RECT', p['cx'], p['y0'] + p['h'] * 0.3); add('RECT', p['cx'], p['y0'] + p['h'] * 0.6)
            add('EQ', p['x0'] + p['w'] * 0.3, p['y0'] + p['h'] * 0.18); add('EQ', p['x0'] + p['w'] * 0.7, p['y0'] + p['h'] * 0.18)
    for x in (250, 650, 1050, 1350): add('DUP', x, CORR[3] - 12)
    return out

def lowvolt():
    out = []
    add = lambda cls, x, y: out.append((cls, round(x, 1), round(y, 1)))
    for num, (_, _, kind, side) in ROOMS.items():
        p = wall_pts(num)
        if kind == 'room':
            add('DATA', p['x0'] + p['w'] * 0.3, p['f']); add('DATA', p['x0'] + p['w'] * 0.7, p['f'])
            add('TELDATA', p['x0'] + p['w'] * 0.12, p['c'])
            add('WAP', p['cx'], p['cy']); add('SP', p['x0'] + p['w'] * 0.8, p['c'] - (10 if side == 'S' else -10))
        elif kind == 'lab':
            for i in range(6): add('DATA', p['x0'] + p['w'] * (0.18 + 0.13 * i), p['f'])
            for i in range(3): add('DATA', p['west'], p['y0'] + p['h'] * (0.35 + 0.2 * i))
            add('DATA', p['east'], p['cy'])
            add('WAP', p['cx'], p['cy']); add('SP', p['x0'] + p['w'] * 0.75, p['c'] - 10)
        elif kind == 'lounge':
            add('DATA', p['west'], p['cy']); add('TELDATA', p['east'], p['cy']); add('SP', p['cx'], p['c'] + 10)
        elif kind == 'elec':
            add('DATA', p['cx'], p['f']); add('DATA', p['west'], p['cy'])
    for x in (330, 900, 1270): add('WAP', x, 600)
    for x in (200, 520, 780, 1050, 1330): add('SP', x, 590)
    return out

def lighting():
    out = []
    add = lambda cls, x, y: out.append((cls, round(x, 1), round(y, 1)))
    for num, (_, _, kind, side) in ROOMS.items():
        p = wall_pts(num)
        if kind == 'room':
            for rx in (0.2, 0.5, 0.8):
                for ry in (0.3, 0.7): add('L1', p['x0'] + p['w'] * rx, p['y0'] + p['h'] * ry)
            add('OS', p['cx'], p['cy']); add('EM1', p['x0'] + p['w'] * 0.4, p['c'] - (14 if side == 'S' else -14))
            add('D', p['x0'] + p['w'] * 0.3, p['c'] - (3 if side == 'S' else -3))
        elif kind == 'lab':
            for rx in (0.3, 0.7):
                for ry in (0.15, 0.38, 0.62, 0.85): add('L1', p['x0'] + p['w'] * rx, p['y0'] + p['h'] * ry)
            add('OS', p['cx'], p['y0'] + p['h'] * 0.3); add('OS', p['cx'], p['y0'] + p['h'] * 0.7)
            add('EM1', p['cx'], p['c'] - 14); add('EM1', p['cx'], p['f'] + 14)
        elif kind == 'lounge':
            for ry in (0.25, 0.7):
                for rx in (0.3, 0.7): add('L1', p['x0'] + p['w'] * rx, p['y0'] + p['h'] * ry)
            add('OS', p['cx'], p['cy']); add('EM1', p['cx'], p['c'] + 14)
        elif kind == 'wc':
            for ry in (0.3, 0.7): add('L3', p['cx'], p['y0'] + p['h'] * ry)
            add('OS', p['cx'], p['cy']); add('EM1', p['cx'], p['c'] + 14)
        elif kind == 'jan':
            add('L3', p['cx'], p['cy'])
        elif kind in ('elec', 'mech'):
            for ry in (0.3, 0.7): add('L4', p['cx'], p['y0'] + p['h'] * ry)
            add('EM1', p['cx'], p['c'] + 14)
    for x in range(150, 1400, 160): add('L2', x, 600)
    for x in (300, 800, 1250): add('EM1', x, 618)
    add('EXIT', 120, 580); add('EXIT', 1380, 580); add('EXIT', 640, 620)
    return out

def firealarm():
    out = []
    add = lambda cls, x, y: out.append((cls, round(x, 1), round(y, 1)))
    for num, (_, _, kind, side) in ROOMS.items():
        p = wall_pts(num)
        if kind in ('room', 'lab', 'lounge'):
            add('SS_W', p['x0'] + p['w'] * 0.7, p['c'] - (16 if side == 'S' else -16))
            add('SMK', p['cx'], p['cy'])
        elif kind == 'wc':
            add('SS', p['cx'], p['cy'])
        elif kind == 'jan':
            add('HEAT', p['cx'], p['cy'])
        elif kind == 'elec':
            add('HEAT', p['cx'], p['y0'] + p['h'] * 0.7); add('FACP', p['cx'], p['y0'] + p['h'] * 0.25)
        elif kind == 'mech':
            add('HEAT', p['cx'], p['y0'] + p['h'] * 0.45); add('CO', p['cx'], p['y0'] + p['h'] * 0.75); add('MM', p['cx'], p['y0'] + p['h'] * 0.15)
    for x in (230, 470, 720, 960, 1200, 1340): add('SS', x, 600)
    for x in (330, 800, 1280): add('SMK', x, 580)
    add('F', 108, 612); add('F', 1392, 612); add('F', 640, 566)
    add('WPHS', 70, 600); add('WPHS', 1430, 600)
    return out

SHEETS = [
    # number, title shown on the sheet, discipline (as the app names it), device list
    ('E1.01', 'FIRST FLOOR POWER PLAN',       'Power',       power()),
    ('E1.02', 'FIRST FLOOR LIGHTING PLAN',    'Lighting',    lighting()),
    ('E1.03', 'FIRST FLOOR LOW VOLTAGE PLAN', 'Low voltage', lowvolt()),
    ('E1.04', 'FIRST FLOOR FIRE ALARM PLAN',  'Fire alarm',  firealarm()),
]
LEGEND_ORDER = {
    'Power': ['DUP', 'QUAD', 'GFCI', 'J', 'RECT', 'EQ'],
    'Lighting': ['L1', 'L2', 'L3', 'L4', 'EM1', 'EXIT', 'OS', 'D'],
    'Low voltage': ['DATA', 'TELDATA', 'WAP', 'SP'],
    'Fire alarm': ['SS', 'SS_W', 'SMK', 'HEAT', 'CO', 'F', 'MM', 'FACP', 'WPHS'],
}
LEGEND_TEXT = {
    'DUP': 'DUPLEX RECEPTACLE, 20A, TAMPER-RESISTANT', 'QUAD': 'QUAD RECEPTACLE, 20A', 'GFCI': 'GFCI RECEPTACLE, 20A',
    'J': 'JUNCTION BOX (PROJECTOR / EQUIPMENT)', 'RECT': 'DISCONNECT SWITCH / EQUIPMENT', 'EQ': 'MECHANICAL EQUIPMENT CONNECTION',
    'L1': '2X4 LED TROFFER, 4000K', 'L2': '6" LED DOWNLIGHT', 'L3': '2X2 LED TROFFER (RESTROOMS)', 'L4': '4 FT LED STRIP (UTILITY ROOMS)',
    'EM1': 'EMERGENCY EGRESS LIGHT, BATTERY', 'EXIT': 'EXIT SIGN, LED', 'OS': 'OCCUPANCY SENSOR, CEILING', 'D': 'WALL DIMMER SWITCH',
    'DATA': 'DATA OUTLET, CAT6', 'TELDATA': 'TELEPHONE / DATA OUTLET, 48" AFF', 'WAP': 'WIRELESS ACCESS POINT, CEILING', 'SP': 'PA SPEAKER AND CLOCK',
    'SS': 'SPEAKER / STROBE - CEILING', 'SS_W': 'SPEAKER / STROBE - WALL', 'SMK': 'SMOKE DETECTOR', 'HEAT': 'HEAT DETECTOR',
    'CO': 'CARBON MONOXIDE DETECTOR', 'F': 'MANUAL PULL STATION', 'MM': 'MONITOR MODULE', 'FACP': 'FIRE ALARM CONTROL PANEL',
    'WPHS': 'EXTERIOR HORN / STRIBE (WEATHERPROOF)'.replace('STRIBE', 'STROBE'),
}

# ------------------------------------------------------------------ drawing
GREY = Color(0.82, 0.82, 0.82)

class Sheet:
    def __init__(self, c): self.c = c
    def Y(self, y): return H - y
    def line(self, x0, y0, x1, y1, w=1.0, col=black):
        self.c.setStrokeColor(col); self.c.setLineWidth(w); self.c.line(x0, self.Y(y0), x1, self.Y(y1))
    def rect(self, x0, y0, x1, y1, w=1.0, fill=None, col=black):
        c = self.c; c.setLineWidth(w); c.setStrokeColor(col)
        if fill is not None: c.setFillColor(fill)
        c.rect(x0, self.Y(y1), x1 - x0, y1 - y0, stroke=1, fill=1 if fill is not None else 0)
    def circle(self, x, y, r, w=0.9, fill=None):
        c = self.c; c.setLineWidth(w); c.setStrokeColor(black)
        if fill is not None: c.setFillColor(fill)
        c.circle(x, self.Y(y), r, stroke=1, fill=1 if fill is not None else 0)
    def text(self, x, y, s, size=8, font='Helvetica', col=black, anchor='l'):
        c = self.c; c.setFillColor(col); c.setFont(font, size)
        {'l': c.drawString, 'c': c.drawCentredString, 'r': c.drawRightString}[anchor](x, self.Y(y), s)

    def symbol(self, cls, x, y):
        s = self
        if cls == 'DUP':
            s.circle(x, y, 6); s.line(x - 9, y, x + 9, y, 0.9)
        elif cls == 'QUAD':
            s.circle(x, y, 6); s.line(x - 9, y, x + 9, y, 0.9); s.line(x, y - 9, x, y + 9, 0.9)
        elif cls == 'GFCI':
            s.circle(x, y, 6); s.line(x - 9, y, x + 9, y, 0.9); s.text(x, y + 16, 'GFCI', 5.5, anchor='c')
        elif cls == 'J':
            s.rect(x - 5, y - 5, x + 5, y + 5, 1.0); s.text(x, y + 2.3, 'J', 7, 'Helvetica-Bold', anchor='c')
        elif cls == 'RECT':
            s.rect(x - 9, y - 7, x + 9, y + 7, 1.2); s.line(x - 9, y + 7, x + 9, y - 7, 1.0)
        elif cls == 'EQ':
            s.circle(x, y, 7, 1.0); s.text(x, y + 2.5, 'M', 7, 'Helvetica-Bold', anchor='c')
        elif cls == 'DATA':
            p = s.c.beginPath(); p.moveTo(x, s.Y(y - 7)); p.lineTo(x - 7, s.Y(y + 6)); p.lineTo(x + 7, s.Y(y + 6)); p.close()
            s.c.setFillColor(black); s.c.setLineWidth(0.9); s.c.drawPath(p, stroke=1, fill=1)
        elif cls == 'TELDATA':
            p = s.c.beginPath(); p.moveTo(x, s.Y(y - 8)); p.lineTo(x - 8, s.Y(y + 7)); p.lineTo(x + 8, s.Y(y + 7)); p.close()
            s.c.setFillColor(white); s.c.setLineWidth(1.0); s.c.drawPath(p, stroke=1, fill=1)
            s.text(x, y + 5, 'T', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'WAP':
            s.circle(x, y, 8, 1.0, fill=white); s.text(x, y + 2, 'WAP', 5, 'Helvetica-Bold', anchor='c')
        elif cls == 'SP':
            s.rect(x - 8, y - 6, x + 8, y + 6, 1.0, fill=white); s.text(x, y + 2.2, 'SP', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'L1':
            s.rect(x - 14, y - 6, x + 14, y + 6, 1.0, fill=white); s.text(x, y + 2.4, 'L1', 7, 'Helvetica-Bold', anchor='c')
        elif cls == 'L2':
            s.circle(x, y, 7, 1.0, fill=white); s.text(x, y + 2.4, 'L2', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'L3':
            s.rect(x - 8, y - 8, x + 8, y + 8, 1.0, fill=white); s.line(x - 8, y - 8, x + 8, y + 8, 0.7); s.line(x - 8, y + 8, x + 8, y - 8, 0.7)
            s.text(x, y + 20, 'L3', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'L4':
            s.rect(x - 14, y - 3.5, x + 14, y + 3.5, 1.0, fill=white); s.text(x, y - 8, 'L4', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'EM1':
            s.rect(x - 10, y - 5, x + 10, y + 5, 1.0, fill=Color(0.35, 0.35, 0.35)); s.text(x, y + 2.2, 'EM1', 6, 'Helvetica-Bold', col=white, anchor='c')
        elif cls == 'EXIT':
            s.rect(x - 11, y - 6, x + 11, y + 6, 1.2, fill=white); s.text(x, y + 2.2, 'EXIT', 6, 'Helvetica-Bold', anchor='c')
        elif cls == 'OS':
            s.rect(x - 6, y - 6, x + 6, y + 6, 1.0, fill=white); s.text(x, y + 2.2, 'OS', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'D':
            s.circle(x, y, 5, 0.9, fill=white); s.text(x, y + 2.2, 'D', 6.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'SS':
            s.circle(x, y, 8, 1.1, fill=white); s.text(x, y + 2.2, 'S/S', 5.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'SS_W':
            s.rect(x - 9, y - 6, x + 9, y + 6, 1.1, fill=white); s.text(x, y + 2.2, 'S/S', 5.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'SMK':
            s.circle(x, y, 6.5, 1.0, fill=white); s.text(x, y + 2.4, 'S', 7, 'Helvetica-Bold', anchor='c')
        elif cls == 'HEAT':
            s.circle(x, y, 6.5, 1.0, fill=white); s.text(x, y + 2.4, 'H', 7, 'Helvetica-Bold', anchor='c')
        elif cls == 'CO':
            s.circle(x, y, 7, 1.0, fill=white); s.text(x, y + 2.2, 'CO', 5.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'F':
            s.rect(x - 6, y - 6, x + 6, y + 6, 1.2, fill=white); s.text(x, y + 2.6, 'F', 8, 'Helvetica-Bold', anchor='c')
        elif cls == 'MM':
            s.rect(x - 8, y - 5, x + 8, y + 5, 1.0, fill=white); s.text(x, y + 2, 'MM', 5.5, 'Helvetica-Bold', anchor='c')
        elif cls == 'FACP':
            s.rect(x - 22, y - 13, x + 22, y + 13, 1.5, fill=white); s.text(x, y + 3, 'FACP', 8, 'Helvetica-Bold', anchor='c')
        elif cls == 'WPHS':
            s.circle(x, y, 7.5, 1.0, fill=white); s.text(x, y + 2.2, 'WP', 5.5, 'Helvetica-Bold', anchor='c')

def doors_of(num):
    """The door gap of a room in the corridor wall (x centre, y of the wall, which way it opens)."""
    _, (x0, y0, x1, y1), _, side = ROOMS[num]
    cx = x0 + (x1 - x0) * 0.62 if num not in ('109', '110', '111', '112', '113') else (x0 + x1) / 2
    return (cx, y1 if side == 'S' else y0, side)

def draw_building(s, desks=True):
    c = s.c
    # floor of the corridor and rooms
    s.rect(90, 190, 1410, 1010, 3.2, fill=white)
    s.line(90, 560, 1410, 560, 1.6); s.line(90, 640, 1410, 640, 1.6)
    for num, (_, (x0, y0, x1, y1), kind, side) in ROOMS.items():
        s.rect(x0, y0, x1, y1, 1.6)
        # desks (light)
        if desks and kind in ('room', 'lab'):
            cols, rows = (5, 3) if kind == 'room' else (3, 4)
            for i in range(cols):
                for j in range(rows):
                    dx = x0 + (x1 - x0) * (0.14 + 0.72 * i / (cols - 1 if cols > 1 else 1))
                    dy = y0 + (y1 - y0) * (0.30 + 0.45 * j / (rows - 1 if rows > 1 else 1))
                    s.rect(dx - 13, dy - 8, dx + 13, dy + 8, 0.5, fill=white, col=GREY)
    # doors: erase the wall and draw the leaf + swing
    for num in ROOMS:
        cx, wy, side = doors_of(num)
        s.rect(cx - 15, wy - 2.5, cx + 15, wy + 2.5, 0, fill=white, col=white)
        d = 1 if side == 'S' else -1
        s.line(cx - 15, wy, cx - 15, wy - 30 * d, 1.0)
        c.setLineWidth(0.5); c.setStrokeColor(black); c.setDash(2, 2)
        c.arc(cx - 45, s.Y(wy + 30 * d if d < 0 else wy - 30), cx + 15, s.Y(wy - 30 * d if d < 0 else wy + 30), 90 if d > 0 else 0, 90) if False else None
        c.setDash()
    # exterior exit doors at both ends of the corridor
    for ex in (90, 1410):
        s.rect(ex - 3, 578, ex + 3, 622, 0, fill=white, col=white)
        s.line(ex, 578, ex + (22 if ex == 90 else -22), 578, 1.0)
        s.line(ex, 622, ex + (22 if ex == 90 else -22), 622, 1.0)

def draw_room_tags(s):
    for num, (name, (x0, y0, x1, y1), kind, side) in ROOMS.items():
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 + (28 if kind in ('room', 'lab', 'lounge') else 0)
        s.text(cx, cy, num, 15, 'Helvetica-Bold', anchor='c')
        words = name.split()
        if len(name) > 14 and len(words) > 1:
            s.text(cx, cy + 12, words[0], 7.5, anchor='c'); s.text(cx, cy + 21, ' '.join(words[1:]), 7.5, anchor='c')
        else:
            s.text(cx, cy + 12, name, 7.5, anchor='c')
    s.text(750, 603, 'CORRIDOR', 8, 'Helvetica-Bold', col=Color(0.45, 0.45, 0.45), anchor='c')
    s.text(750, 597, '100', 8, 'Helvetica-Bold', col=Color(0.45, 0.45, 0.45), anchor='c') if False else None

def frame(s, number, title, discipline):
    c = s.c
    s.rect(24, 24, W - 24, H - 24, 2.2)
    s.rect(34, 34, W - 34, H - 34, 0.8)
    # legend column
    s.line(LEG_X, 34, LEG_X, H - 34, 1.2)
    s.text(LEG_X + 14, 62, 'LEGEND', 12, 'Helvetica-Bold')
    s.line(LEG_X + 14, 68, W - 48, 68, 0.8)
    y = 92
    for cls in LEGEND_ORDER.get(discipline, []):
        s.symbol(cls, LEG_X + 34, y)
        txt = LEGEND_TEXT[cls]
        words, line = txt.split(), ''
        for w in words:
            if len(line) + len(w) > 25: s.text(LEG_X + 66, y - 1, line, 6.6); y += 9; line = w
            else: line = (line + ' ' + w).strip()
        s.text(LEG_X + 66, y - 1, line, 6.6)
        y += 26 if cls != 'FACP' else 34
    y += 12
    s.text(LEG_X + 14, y, 'GENERAL NOTES', 10, 'Helvetica-Bold'); y += 8
    s.line(LEG_X + 14, y, W - 48, y, 0.8); y += 14
    notes = {
        'Power': ['1. ALL RECEPTACLES 20A, TAMPER-RESISTANT, UNLESS NOTED.', '2. MOUNT RECEPTACLES AT 18" AFF TO CENTERLINE.', '3. GFCI RECEPTACLES WITHIN 6 FT OF ANY SINK.',
                  '4. J = JUNCTION BOX FOR CEILING PROJECTOR, COORDINATE WITH A/V.', '5. CIRCUITING PER PANEL SCHEDULES, SHEET E0.01.'],
        'Lighting': ['1. LIGHT FIXTURES PER SCHEDULE, SHEET E0.01.', '2. OCCUPANCY SENSORS IN ALL CLASSROOMS, WITH MANUAL-ON.', '3. EM1 TO BE ON UNSWITCHED CIRCUIT OF THE ROOM.',
                     '4. EXIT SIGNS ABOVE ALL EXIT DOORS.', '5. DIMMERS: 0-10V, 48" AFF.'],
        'Low voltage': ['1. DATA OUTLETS: CAT6 TO MDF IN ROOM 112.', '2. WIRELESS ACCESS POINTS CENTERED IN THE CEILING.', '3. PA SPEAKER/CLOCK AT 96" AFF.',
                        '4. TELEPHONE/DATA OUTLET AT 48" AFF.', '5. COORDINATE ALL LOW VOLTAGE WITH OWNER IT.'],
        'Fire alarm': ['1. ADDRESSABLE SYSTEM, CONNECT TO EXISTING CAMPUS LOOP.', '2. STROBES 75 CD MINIMUM IN CLASSROOMS, 110 CD IN CORRIDOR.', '3. PULL STATIONS AT 48" AFF AT EACH EXIT.',
                       '4. FACP IN ELECTRICAL ROOM 112.', '5. TEST AND CERTIFY PER NFPA 72 BEFORE OCCUPANCY.'],
    }[discipline]
    for n in notes:
        words, line = n.split(), ''
        for w in words:
            if len(line) + len(w) > 33: s.text(LEG_X + 14, y, line, 6.6); y += 9; line = '   ' + w
            else: line = (line + ' ' + w).strip() if line else w
        s.text(LEG_X + 14, y, line, 6.6); y += 13
    # title block
    ty = H - 330
    s.line(LEG_X, ty, W - 34, ty, 1.2)
    s.text(LEG_X + 14, ty + 22, PROJECT, 8.5, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 34, ADDRESS, 7)
    s.text(LEG_X + 14, ty + 56, 'ARCHITECT', 6, col=Color(.4, .4, .4)); s.text(LEG_X + 14, ty + 66, FIRM_A, 7.5, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 86, 'ENGINEER', 6, col=Color(.4, .4, .4)); s.text(LEG_X + 14, ty + 96, FIRM_E, 7.5, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 118, ISSUE, 7)
    s.text(LEG_X + 14, ty + 134, 'SAMPLE DRAWING FOR DEMONSTRATION ONLY', 6.5, 'Helvetica-Bold', col=Color(.55, .1, .1))
    s.line(LEG_X, ty + 148, W - 34, ty + 148, 1.2)
    s.text(LEG_X + 14, ty + 170, title, 11, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 186, 'SCALE: 1/8" = 1\'-0"  (NOT TO SCALE ON THIS SAMPLE)', 6.5)
    s.line(LEG_X, ty + 198, W - 34, ty + 198, 1.2)
    s.text(LEG_X + 14, ty + 244, number, 46, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 262, 'SHEET NUMBER', 6, col=Color(.4, .4, .4))
    # plan title above the drawing, like on real sets
    s.text(90, 150, title, 20, 'Helvetica-Bold'); s.text(90, 166, "SCALE: 1/8\" = 1'-0\"", 8)
    s.text(60, 100, PROJECT, 12, 'Helvetica-Bold'); s.text(60, 114, ADDRESS, 8)
    # north arrow
    s.circle(1330, 120, 16, 1.0); s.line(1330, 136, 1330, 104, 1.6); s.text(1330, 98, 'N', 9, 'Helvetica-Bold', anchor='c')

def table(s, x, y, cols, rows, widths, size=6.6, head_h=14, row_h=11.5, fill_head=Color(.9, .9, .9)):
    tw = sum(widths)
    s.rect(x, y, x + tw, y + head_h, 0.8, fill=fill_head)
    cx = x
    for i, h in enumerate(cols):
        s.text(cx + 3, y + 10, h, size, 'Helvetica-Bold'); cx += widths[i]
    yy = y + head_h
    for r in rows:
        s.line(x, yy + row_h, x + tw, yy + row_h, 0.3, Color(.6, .6, .6))
        cx = x
        for i, v in enumerate(r):
            s.text(cx + 3, yy + 8.5, str(v)[: int(widths[i] / (size * 0.52))], size); cx += widths[i]
        yy += row_h
    s.rect(x, y, x + tw, yy, 0.8)
    cx = x
    for w in widths[:-1]:
        cx += w; s.line(cx, y, cx, yy, 0.3, Color(.6, .6, .6))
    return yy

FIXTURES = [
    ('L1', '2X4 LED TROFFER, 4000K, 0-10V DIM', 'PER SPEC 26 51 00', '4000 LM', '36W', 'RECESSED', '120/277', 'CLASSROOMS, LAB, LOUNGE'),
    ('L2', '6" LED DOWNLIGHT, 4000K', 'PER SPEC 26 51 00', '1500 LM', '15W', 'RECESSED', '120/277', 'CORRIDOR'),
    ('L3', '2X2 LED TROFFER, 4000K', 'PER SPEC 26 51 00', '2500 LM', '24W', 'RECESSED', '120/277', 'RESTROOMS, JANITOR'),
    ('L4', '4 FT LED STRIP, 4000K', 'PER SPEC 26 51 00', '4400 LM', '30W', 'SURFACE', '120/277', 'ELECTRICAL, MECHANICAL'),
    ('EM1', 'LED EMERGENCY EGRESS LIGHT, 90 MIN BATTERY', 'PER SPEC 26 52 00', '-', '4W', 'WALL, 84" AFF', '120/277', 'EGRESS PATH'),
    ('EXIT', 'LED EXIT SIGN, GREEN, EDGE-LIT', 'PER SPEC 26 52 00', '-', '3W', 'WALL / CEILING', '120/277', 'ABOVE EXIT DOORS'),
]
def panel_rows():
    rows = []
    n = 1
    names = []
    for num in ROOMS:
        if ROOMS[num][2] in ('room', 'lab', 'lounge'):
            names.append(f'RECEPTACLES - {rname(num).title()}')
    names += ['RESTROOM / JANITOR RECEPTACLES', 'CORRIDOR RECEPTACLES', 'ELECTRICAL / MECH RECEPTACLES', 'PROJECTOR JUNCTION BOXES', 'FIRE ALARM PANEL', 'DATA HEAD-END RACK', 'PA SYSTEM', 'LIGHTING - CLASSROOMS 101-104', 'LIGHTING - ROOMS 105-108', 'LIGHTING - CORRIDOR / EXIT', 'EMERGENCY LIGHTING', 'RTU-1 DISCONNECT', 'SPARE', 'SPARE', 'SPACE']
    for nm in names:
        brk = '20A/1P' if 'LIGHT' not in nm and 'RTU' not in nm else ('20A/1P' if 'RTU' not in nm else '30A/3P')
        if nm == 'SPACE': brk = '-'
        rows.append((n, nm, brk, '#12 CU' if brk not in ('-', '30A/3P') else ('#10 CU' if brk == '30A/3P' else '-')))
        n += 2 if brk == '30A/3P' else 1
    return rows

def draw_legend_sheet(s):
    c = s.c
    s.rect(24, 24, W - 24, H - 24, 2.2); s.rect(34, 34, W - 34, H - 34, 0.8)
    s.text(60, 100, PROJECT, 12, 'Helvetica-Bold'); s.text(60, 114, ADDRESS, 8)
    s.text(60, 160, 'ELECTRICAL LEGEND, SCHEDULES AND NOTES', 22, 'Helvetica-Bold')
    s.line(60, 172, W - 60, 172, 1.2)
    # symbols
    s.text(60, 205, 'SYMBOL LEGEND', 12, 'Helvetica-Bold')
    y = 232
    allc = [c for d in LEGEND_ORDER.values() for c in d]
    colw = 330
    for i, cls in enumerate(allc):
        col, row = divmod(i, 20)
        x = 80 + col * colw; yy = y + row * 30
        s.symbol(cls, x, yy); s.text(x + 34, yy + 2, LEGEND_TEXT[cls], 7)
    # fixture schedule
    s.text(60, 880, 'LIGHT FIXTURE SCHEDULE', 12, 'Helvetica-Bold')
    table(s, 60, 892, ['TYPE', 'DESCRIPTION', 'MANUFACTURER', 'LUMENS', 'WATTS', 'MOUNTING', 'VOLTS', 'NOTES'], FIXTURES,
          [40, 230, 120, 60, 45, 90, 55, 150], 6.8)
    # panel schedule
    px = 960
    s.text(px, 205, 'PANEL SCHEDULE - LP-1', 12, 'Helvetica-Bold')
    s.text(px, 219, '208Y/120V, 3 PHASE, 4 WIRE - 225A MAIN LUGS ONLY - 42 SPACES - ROOM 112 - FED FROM MDP', 7)
    table(s, px, 232, ['CKT', 'DESCRIPTION', 'BREAKER', 'WIRE'], panel_rows(), [40, 330, 80, 70], 6.6, 14, 14.6)
    s.text(px, 880, 'GENERAL NOTES', 12, 'Helvetica-Bold')
    gn = ['1. ALL WORK PER NEC 2023 AND NJ UNIFORM CONSTRUCTION CODE.', '2. THIS IS A SAMPLE DRAWING SET CREATED FOR A SOFTWARE DEMONSTRATION.',
          '3. ALL WIRING IN EMT CONDUIT; MC CABLE ALLOWED ABOVE ACCESSIBLE CEILINGS.', '4. FIELD VERIFY ALL DIMENSIONS BEFORE ROUGH-IN.']
    for i, n in enumerate(gn): s.text(px, 900 + i * 13, n, 7.5)
    s.line(LEG_X, H - 330, LEG_X, H - 330, 0)
    ty = H - 330
    s.line(LEG_X, ty, W - 34, ty, 1.2); s.line(LEG_X, 34, LEG_X, H - 34, 1.2) if False else None
    s.text(LEG_X + 14, ty + 22, PROJECT, 8.5, 'Helvetica-Bold'); s.text(LEG_X + 14, ty + 34, ADDRESS, 7)
    s.text(LEG_X + 14, ty + 56, 'ARCHITECT', 6, col=Color(.4, .4, .4)); s.text(LEG_X + 14, ty + 66, FIRM_A, 7.5, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 86, 'ENGINEER', 6, col=Color(.4, .4, .4)); s.text(LEG_X + 14, ty + 96, FIRM_E, 7.5, 'Helvetica-Bold')
    s.text(LEG_X + 14, ty + 118, ISSUE, 7)
    s.text(LEG_X + 14, ty + 134, 'SAMPLE DRAWING FOR DEMONSTRATION ONLY', 6.5, 'Helvetica-Bold', col=Color(.55, .1, .1))
    s.line(LEG_X, ty + 148, W - 34, ty + 148, 1.2)
    s.text(LEG_X + 14, ty + 170, 'LEGEND, SCHEDULES AND NOTES', 10, 'Helvetica-Bold')
    s.line(LEG_X, ty + 198, W - 34, ty + 198, 1.2)
    s.text(LEG_X + 14, ty + 244, 'E0.01', 46, 'Helvetica-Bold'); s.text(LEG_X + 14, ty + 262, 'SHEET NUMBER', 6, col=Color(.4, .4, .4))

# ------------------------------------------------------------------ build the PDF
def build():
    pdf = os.path.join(OUT, 'plan.pdf')
    c = canvas.Canvas(pdf, pagesize=(W, H))
    c.setTitle('Westfield Elementary School - Classroom Wing - Electrical (SAMPLE)'); c.setAuthor('VoltTrack demo')
    s = Sheet(c)
    draw_legend_sheet(s); c.showPage()
    for number, title, disc, devs in SHEETS:
        frame(s, number, title, disc)
        draw_building(s, desks=True)
        draw_room_tags(s)
        for cls, x, y in devs: s.symbol(cls, x, y)
        c.showPage()
    c.save()
    return pdf

def render(pdf):
    subprocess.check_call(['pdftoppm', '-jpeg', '-jpegopt', 'quality=74', '-r', '100', pdf, os.path.join(OUT, 'pg')])
    order = ['E0.01'] + [x[0] for x in SHEETS]
    for i, num in enumerate(order, 1):
        os.replace(os.path.join(OUT, f'pg-{i}.jpg'), os.path.join(OUT, f'sheet-{num}.jpg'))

def uid(sheet, cls, x, y): return hashlib.sha1(f'{sheet}|{cls}|{x}|{y}'.encode()).hexdigest()[:12]

def data():
    K = 150 / 72    # the app measures sheets at 150 DPI
    sheets = [dict(page=1, number='E0.01', title='ELECTRICAL LEGEND, SCHEDULES AND NOTES', discipline='Schedules', floor='All floors', level=0,
                   width=round(W * K, 1), height=round(H * K, 1), image=f'sheet-E0.01.jpg')]
    items = []
    for pg, (number, title, disc, devs) in enumerate(SHEETS, 2):
        sheets.append(dict(page=pg, number=number, title=title, discipline=disc, floor='1st floor', level=1, width=round(W * K, 1), height=round(H * K, 1), image=f'sheet-{number}.jpg'))
        for cls, x, y in devs:
            txt = cls in TEXT_CLASSES
            h = int(hashlib.md5(f'{number}{cls}{x}{y}'.encode()).hexdigest()[:4], 16)
            items.append(dict(uid=uid(number, cls, x, y), sheet=number, cls=cls, name=cls_name(cls), x=round(x * K, 1), y=round(y * K, 1), room=where(x, y),
                              existing=False, conf=1.0 if txt else round(0.93 + (h % 65) / 1000, 3), src='text' if txt else 'symbol'))
    return sheets, items

MOUNT = {'DUP': '18" AFF', 'QUAD': '18" AFF', 'GFCI': '42" AFF', 'J': 'Above ceiling', 'RECT': 'Per equipment', 'EQ': 'Per equipment',
         'L1': 'Recessed in ceiling', 'L2': 'Recessed in ceiling', 'L3': 'Recessed in ceiling', 'L4': 'Surface', 'EM1': '84" AFF', 'EXIT': 'Above door',
         'OS': 'Ceiling', 'D': '48" AFF', 'DATA': '18" AFF', 'TELDATA': '48" AFF', 'WAP': 'Ceiling', 'SP': '96" AFF',
         'SS': 'Ceiling', 'SS_W': '80" AFF', 'SMK': 'Ceiling', 'HEAT': 'Ceiling', 'CO': 'Per manufacturer', 'F': '48" AFF', 'MM': 'Above ceiling',
         'FACP': '66" AFF to top', 'WPHS': '96" AFF'}
CAT = {'DUP': 'Power', 'QUAD': 'Power', 'GFCI': 'Power', 'J': 'Power', 'RECT': 'Power', 'EQ': 'Power',
       'L1': 'Lighting', 'L2': 'Lighting', 'L3': 'Lighting', 'L4': 'Lighting', 'EM1': 'Lighting', 'EXIT': 'Lighting', 'OS': 'Lighting', 'D': 'Lighting',
       'DATA': 'Low voltage', 'TELDATA': 'Low voltage', 'WAP': 'Low voltage', 'SP': 'Low voltage',
       'SS': 'Fire alarm', 'SS_W': 'Fire alarm', 'SMK': 'Fire alarm', 'HEAT': 'Fire alarm', 'CO': 'Fire alarm', 'F': 'Fire alarm', 'MM': 'Fire alarm', 'FACP': 'Fire alarm', 'WPHS': 'Fire alarm'}
SPEC = {'DUP': '20A, 125V, tamper-resistant, white', 'QUAD': '20A, 125V, two duplex on one yoke', 'GFCI': '20A, 125V, GFCI, tamper-resistant',
        'J': '4-11/16 box with cover, for projector', 'L1': '2x4 LED, 4000K, 0-10V dimming', 'L2': '6" LED downlight', 'L3': '2x2 LED', 'L4': '4 ft LED strip',
        'EM1': 'LED, 90-minute battery', 'EXIT': 'LED, green, edge-lit', 'OS': 'Ceiling, dual technology', 'D': '0-10V dimmer', 'DATA': 'Cat6, single port',
        'TELDATA': 'Cat6, 2 port', 'WAP': 'Ceiling, Cat6 feed', 'SP': 'PA speaker with clock', 'SS': 'Ceiling, 110 cd', 'SS_W': 'Wall, 75 cd',
        'SMK': 'Addressable photoelectric', 'HEAT': 'Addressable, 135 F', 'CO': 'Addressable', 'F': 'Addressable, dual action', 'MM': 'Addressable',
        'FACP': 'Addressable, 2 loops', 'WPHS': 'Weatherproof horn/strobe, 75 cd'}

def report(items):
    cnt = Counter(i['cls'] for i in items)
    by_room = OrderedDict()
    for i in items:
        by_room.setdefault(i['room'], Counter())[i['cls']] += 1
    pretty = lambda r: (lambda a: a[0] + ' ' + ' '.join(a[1:]).capitalize())(r.split())
    floors_totals = [dict(item=cls_name(c), count=n, category=CAT[c]) for c, n in sorted(cnt.items(), key=lambda kv: (list(CAT).index(kv[0]) if False else 0, CAT[kv[0]], kv[0]))]
    rooms = []
    for r, cn in sorted(by_room.items()):
        rooms.append(dict(room=pretty(r), items=[dict(item=cls_name(c), count=n, category=CAT[c]) for c, n in sorted(cn.items())]))
    lighting = [dict(type=t, description=d, manufacturer=m, catalog='-', watts=w, mounting=mt, count=cnt.get(t, 0) if t != 'EXIT' else cnt.get('EXIT', 0),
                     emergency_count=None) for (t, d, m, lm, w, mt, v, n) in FIXTURES if t not in ('EM1', 'EXIT')]
    rows = panel_rows()
    panels = [dict(name='LP-1', status='new', voltage='208Y/120V 3PH 4W', main='225A MLO', location='Electrical room 112', fed_from='MDP', feeder='4#4/0 + #4 G in 2-1/2" EMT',
                   circuits=[dict(ckt=str(n), description=d.title() if d != 'SPACE' else 'Space', breaker=b if b != '-' else '', wire=w if w != '-' else '') for (n, d, b, w) in rows]),
              dict(name='RP-1', status='new', voltage='208Y/120V 3PH 4W', main='100A MLO', location='Mechanical room 113', fed_from='LP-1',
                   feeder='3#3 + #8 G in 1-1/4" EMT', circuits=[dict(ckt='1', description='RTU-1', breaker='30A/3P', wire='#10 CU'), dict(ckt='7', description='Exhaust fans', breaker='20A/1P', wire='#12 CU'),
                                                                 dict(ckt='9', description='Service receptacle', breaker='20A/1P', wire='#12 CU'), dict(ckt='11', description='Spare', breaker='20A/1P', wire='')])]
    install = []
    for c in ['DUP', 'QUAD', 'GFCI', 'J', 'DATA', 'TELDATA', 'WAP', 'SP', 'L1', 'L2', 'L3', 'L4', 'EM1', 'EXIT', 'OS', 'D', 'SS', 'SS_W', 'SMK', 'HEAT', 'CO', 'F', 'MM', 'FACP', 'WPHS', 'RECT']:
        if cnt.get(c):
            install.append(dict(symbol=c, device=cls_name(c), category=CAT[c], count=cnt[c], mount_height=MOUNT[c], spec=SPEC.get(c, ''), source='Legend, sheet E0.01'))
    materials = [
        dict(category='Boxes', item='4" square box with mud ring', quantity=cnt['DUP'] + cnt['QUAD'] + cnt['GFCI'] + cnt['DATA'] + cnt['TELDATA'] + cnt['D'], unit='pcs', basis='counted from the plans'),
        dict(category='Devices', item='20A tamper-resistant duplex receptacle', quantity=cnt['DUP'], unit='pcs', basis='counted'),
        dict(category='Devices', item='20A GFCI receptacle', quantity=cnt['GFCI'], unit='pcs', basis='counted'),
        dict(category='Lighting', item='2x4 LED troffer (L1)', quantity=cnt['L1'], unit='pcs', basis='counted'),
        dict(category='Lighting', item='LED emergency egress light (EM1)', quantity=cnt['EM1'], unit='pcs', basis='counted'),
        dict(category='Conduit', item='3/4" EMT', quantity='~4,800', unit='ft', basis='estimated from room sizes'),
        dict(category='Wire', item='#12 THHN copper', quantity='~18,000', unit='ft', basis='estimated from circuits'),
        dict(category='Wire', item='Cat6 cable', quantity='~9,500', unit='ft', basis='estimated, ' + str(cnt['DATA'] + 2 * cnt['TELDATA'] + cnt['WAP']) + ' drops'),
        dict(category='Fire alarm', item='Addressable devices (all types)', quantity=sum(cnt[c] for c in ('SS', 'SS_W', 'SMK', 'HEAT', 'CO', 'F', 'MM', 'WPHS')), unit='pcs', basis='counted'),
    ]
    fa_dev = [dict(item=cls_name(c), count=cnt[c], category='Fire alarm') for c in ('FACP', 'F', 'SMK', 'HEAT', 'CO', 'SS', 'SS_W', 'WPHS', 'MM') if cnt.get(c)]
    return dict(
        model='demo sample',
        project=dict(name='Westfield Elementary School - Classroom Wing', address='40 Elm Street, Westfield, NJ 07090', owner='Westfield Board of Education (sample)',
                     architect=FIRM_A.title(), engineer=FIRM_E.title(), issue_date='November 2026'),
        scope='New single-story classroom wing: 7 classrooms, a computer lab, a teachers lounge, restrooms, and utility rooms. Electrical work includes power, LED lighting with occupancy control, '
              'low-voltage data/PA, and an addressable fire alarm connected to the campus loop. New panel LP-1 (225A) and RP-1 (100A) in the electrical and mechanical rooms.',
        sheets=[dict(number='E0.01', title='Electrical legend, schedules and notes', discipline='Schedules')] + [dict(number=n, title=t.title(), discipline=d) for n, t, d, _ in SHEETS],
        electrical=dict(floors=[dict(name='First floor', totals=floors_totals, rooms=rooms)], lighting=lighting, panels=panels, materials=materials,
                        demolition=['No demolition. New construction.'], install=install,
                        general_notes=['All receptacles are 20A tamper-resistant unless noted.', 'Occupancy sensors in all classrooms, manual-on.', 'Emergency lights on the unswitched circuit of the room.',
                                       'All wiring in EMT; MC cable allowed above accessible ceilings.']),
        fire_alarm=dict(summary='Addressable system with the control panel in electrical room 112, connected to the campus loop. Speaker/strobes in every room, smoke detectors in rooms and corridor, pull stations at both exits.',
                        floors=[dict(name='First floor', devices=fa_dev)], devices=fa_dev,
                        notes=['Strobes: 75 cd in classrooms, 110 cd in the corridor.', 'Test and certify to NFPA 72 before occupancy.']),
        other_trades=[dict(name='Mechanical', summary='One rooftop unit (RTU-1) with exhaust fans; electrical connections only are in this set.', items=['RTU-1, 30A / 3 pole disconnect in room 113', 'Two equipment connections in room 113'],
                           equipment=[dict(tag='RTU-1', description='Rooftop unit', location='Roof / room 113', power='208V 3PH 30A')], notes=['Coordinate disconnect location with the mechanical contractor.'])],
        risks=['Classroom projectors are shown as junction boxes only: the A/V vendor must confirm the exact locations before rough-in.', 'The corridor has 8 L2 downlights on one switch leg: check the load against the code energy rules.'],
        rfi=['Is the PA system wired to the campus head-end, or a new one in room 112?', 'Please confirm the mounting height of the teacher-wall quad receptacles in the classrooms.'],
        changes=[],
    )

if __name__ == '__main__':
    pdf = build(); render(pdf)
    sheets, items = data()
    rep = report(items)
    with open(os.path.join(OUT, '..', '..', '..', 'scripts', 'demo-plan-data.json'), 'w') as f:
        json.dump(dict(file_name='Westfield Elementary - Electrical Plans (sample).pdf', sheets=sheets, items=items, report=rep), f, separators=(',', ':'))
    print('items', len(items), dict(Counter(i['sheet'] for i in items)))
    print({k: os.path.getsize(os.path.join(OUT, k)) // 1024 for k in sorted(os.listdir(OUT))})
