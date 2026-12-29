#!/usr/bin/env python3
"""
Draws TradingView-like chart pictures, with their truth, for the chart reader's tests.

A development tool: never run by the app or by CI. The pictures are synthetic (random candles):
they test that the reader reads scales right, nothing else. Each chart knows exactly where every
price and moment lies, because it drew them there; that is written next to the pictures as the
truth the tests hold the reader to.

  python3 scripts/make-chart-fixtures.py                  writes tests/fixtures/charts/*.png and truth.json
  python3 scripts/make-chart-fixtures.py --random 10 --seed 7 --out DIR
                                                          writes ten random charts the tests do not hold
                                                          (other seeds, sizes, colours) to try to break the reader
Coordinates are continuous: pixel column c covers x from c to c + 1, so a one-pixel wick drawn in
column 184 stands at x = 184.5. Needs Pillow and the five open fonts (see make-chart-glyphs.py).
"""
import argparse
import glob
import json
import math
import os
import random
from datetime import datetime, timezone

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'fixtures', 'charts')
DATE = '2026-12-01'
FONTS = {
    'dejavu': ('DejaVuSans.ttf', 'DejaVuSans-Bold.ttf'),
    'liberation': ('LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf'),
    'freesans': ('FreeSans.ttf', 'FreeSansBold.ttf'),
    'inter': ('Inter-Regular.otf', 'Inter-Bold.otf'),
    'carlito': ('Carlito-Regular.ttf', 'Carlito-Bold.ttf'),
}
THEMES = {
    'light': dict(bg=(255, 255, 255), text=(19, 23, 34), grid=(240, 243, 250), border=(224, 227, 235),
                  up=(8, 153, 129), down=(242, 54, 69), upwick=(8, 153, 129), downwick=(242, 54, 69), hollow=False,
                  box=(19, 23, 34), boxtext=(255, 255, 255), page=(255, 255, 255), panel=(240, 243, 250)),
    'dark': dict(bg=(19, 23, 34), text=(209, 212, 220), grid=(32, 36, 48), border=(42, 46, 57),
                 up=(38, 166, 154), down=(239, 83, 80), upwick=(38, 166, 154), downwick=(239, 83, 80), hollow=False,
                 box=(209, 212, 220), boxtext=(19, 23, 34), page=(19, 23, 34), panel=(30, 34, 45)),
    'beige': dict(bg=(226, 218, 205), text=(70, 70, 70), grid=None, border=(150, 150, 150),
                  up=(190, 190, 190), down=(0, 0, 0), upwick=(0, 0, 0), downwick=(0, 0, 0), hollow=True,
                  box=(40, 40, 40), boxtext=(240, 240, 240), page=(226, 218, 205), panel=(210, 202, 190)),
}
PRICE_STEPS = [s * 10 ** k for k in range(-2, 4) for s in (1, 2, 2.5, 4, 5)]
TIME_STEPS = [1, 2, 3, 5, 10, 15, 30, 60, 120, 180, 240]


def rh(v):
    """Rounds half up (Python's round goes to even, which would make the candles' places alternate)."""
    return math.floor(v + 0.5)


def font_path(name):
    hits = sorted(glob.glob('/usr/share/fonts/**/' + name, recursive=True))
    if not hits:
        raise SystemExit('font not found: ' + name)
    return hits[0]


def utc_ms(chart_min, offset):
    """A chart-clock minute of DATE (may pass 1440) as ms UTC."""
    day = datetime.strptime(DATE, '%Y-%m-%d').replace(tzinfo=timezone.utc).timestamp() * 1000
    return int(day + (chart_min - offset) * 60000)


def fmt_price(cents, style):
    whole, frac = divmod(cents, 100)
    if style == 'comma2':
        return '{:,}.{:02d}'.format(whole, frac)
    if style == 'plain2':
        return '{}.{:02d}'.format(whole, frac)
    if style == 'plain1':
        return '{}.{}'.format(whole, frac // 10)
    return str(whole)


def fmt_time(minute, clock, pad):
    h, m = divmod(minute % 1440, 60)
    if clock == '24':
        return ('{:02d}:{:02d}' if pad else '{}:{:02d}').format(h, m)
    ampm = 'AM' if h < 12 else 'PM'
    h12 = h % 12 or 12
    return ('{:02d}:{:02d} {}' if pad else '{}:{:02d} {}').format(h12, m, ampm)


class Chart:
    """One chart drawn into a picture at (ox, oy), css size w x h, at device scale s."""

    def __init__(self, img, rnd, o):
        self.img, self.rnd, self.o = img, rnd, o
        self.d = ImageDraw.Draw(img)
        s = o['scale']
        self.s = s
        th = THEMES[o['theme']] if isinstance(o['theme'], str) else o['theme']
        self.th = th
        reg, bold = FONTS[o['font']]
        px = round(o['size'] * s)
        self.f = ImageFont.truetype(font_path(reg), px)
        self.fb = ImageFont.truetype(font_path(bold), px)
        self.cap = -self.f.getbbox('0', anchor='ls')[1]

    def text_mid(self, x, y, txt, font, fill, anchor_x='l'):
        """Text whose digits are centred on row y (continuous)."""
        base = rh(y + self.cap / 2)
        self.d.text((x, base), txt, font=font, fill=fill, anchor=anchor_x + 's')

    def draw(self):
        o, s, th, d, rnd = self.o, self.s, self.th, self.d, self.rnd
        ox, oy = o['at']
        W, H = round(o['w'] * s), round(o['h'] * s)
        d.rectangle([ox, oy, ox + W - 1, oy + H - 1], fill=th['bg'])
        sample = fmt_price(o['price_mid'], o['style'])
        label_w = self.f.getlength(sample + '0')
        scale_w = round(label_w + 16 * s)
        time_h = round(28 * s)
        px0, py0 = ox, oy
        px1 = ox + W - scale_w
        py1 = oy + H - time_h
        panes = [(py0, py1)]
        if o.get('pane2'):
            split = py0 + round((py1 - py0) * 0.72)
            panes = [(py0, split), (split + 1, py1)]
        main0, main1 = panes[0]
        # Borders: plot | price scale, plot / time row, and between panes.
        d.line([(px1, oy), (px1, oy + H - 1)], fill=th['border'], width=1)
        d.line([(ox, py1), (ox + W - 1, py1)], fill=th['border'], width=1)
        if len(panes) > 1:
            d.line([(ox, panes[1][0] - 1), (ox + W - 1, panes[1][0] - 1)], fill=th['border'], width=1)

        # Candles: a random walk in ticks, one every `sp` device px.
        bar = o['bar']
        sp = o['spacing'] * s
        tick = o.get('tick', 25)
        n = int((px1 - px0) / sp) + 2
        empty = o.get('empty', 6)
        first_min = o['start'] - (n - empty) * bar  # the leftmost bar (cut off) opens here
        # Centres on half pixels when the wick is one pixel wide (odd), on whole ones when two: drawn exactly there.
        x_first = px1 - empty * sp - (n - empty - 1) * sp + (0.5 if max(1, round(s)) % 2 else 0)
        bars = []
        price = o['price_mid']
        for i in range(n - empty):
            op = price
            hi = lo = op
            move, wick = o.get('move', 6), o.get('wick', 4)
            cl = op + rnd.randint(-move, move) * tick
            hi = max(op, cl) + rnd.randint(0, wick) * tick
            lo = min(op, cl) - rnd.randint(0, wick) * tick
            if hi == lo:
                hi += tick
            price = cl
            bars.append(dict(i=i, x=x_first + i * sp, open=op, high=hi, low=lo, close=cl, t=first_min + i * bar))
        # The price scale: the top label and the pitch.
        lo_all = min(b['low'] for b in bars)
        hi_all = max(b['high'] for b in bars)
        step = o['price_step']
        main_h = main1 - main0
        pitch = o['pitch'] * s
        span = (main_h / pitch) * step
        mid = (lo_all + hi_all) / 2
        top_price = mid + span / 2
        # y(p): continuous. A label value of k*step lies on y(k*step).
        y_of = lambda p: main0 + (top_price - p) / step * pitch
        # Squeeze the walk into the pane if it ran out of it.
        if hi_all > top_price - 0.4 * step or lo_all < top_price - span + 0.4 * step:
            f = (span - step) / max(1, hi_all - lo_all)
            for b in bars:
                for k in ('open', 'high', 'low', 'close'):
                    b[k] = int(round((mid + (b[k] - mid) * f) / tick)) * tick
        self.bars = bars
        clip = [px0 + 1, main0 + 1, px1 - 1, main1 - 1]

        # Grid.
        k_top = math.ceil((top_price - 0.3 * step) / step)
        values = []
        v = k_top * step
        while y_of(v) < main1 - 0.3 * pitch:
            if y_of(v) > main0 + 0.3 * pitch:
                values.append(v)
            v -= step
        stepm = next(t for t in TIME_STEPS if t % bar == 0 and t / bar * sp >= o.get('time_gap', 90) * s)
        tlabels = [b for b in bars if b['t'] % stepm == 0]
        if th['grid']:
            for v in values:
                y = math.floor(y_of(v))
                d.line([(px0, y), (px1 - 1, y)], fill=th['grid'])
            for b in tlabels:
                x = math.floor(b['x'])
                d.line([(x, py0), (x, py1 - 1)], fill=th['grid'])

        # A moving average, a zone, and lines he drew.
        if o.get('ma'):
            pts, acc = [], None
            for b in bars:
                acc = b['close'] if acc is None else acc + (b['close'] - acc) * 0.15
                pts.append((b['x'], y_of(acc)))
            d.line(pts, fill=(242, 120, 40), width=max(1, round(s)))
        lines = []
        for lp in o.get('line_labels', []):
            p = int(round((lo_all + (hi_all - lo_all) * lp) / tick)) * tick
            lines.append(p)
            y = math.floor(y_of(p))
            d.line([(px0, y), (px1 - 1, y)], fill=th['text'], width=1)

        # Candles.
        ww = max(1, round(s))
        bw = max(ww, round(0.7 * sp))
        if (bw - ww) % 2:
            bw -= 1
        for b in bars:
            left = rh(b['x'] - ww / 2)
            if left < px0 + 1 or left + ww > px1 - 1:
                continue
            up = b['close'] >= b['open']
            col = th['upwick'] if up else th['downwick']
            yh, yl = rh(y_of(b['high'])), rh(y_of(b['low']))
            d.rectangle([left, yh, left + ww - 1, max(yh, yl - 1)], fill=col)
            yt, yb = rh(y_of(max(b['open'], b['close']))), rh(y_of(min(b['open'], b['close'])))
            bl = left - (bw - ww) // 2
            body = th['up'] if up else th['down']
            if th['hollow']:
                d.rectangle([bl, yt, bl + bw - 1, max(yt, yb - 1)], fill=body, outline=(0, 0, 0))
            else:
                d.rectangle([bl, yt, bl + bw - 1, max(yt, yb - 1)], fill=body)

        # The second pane: an oscillator 0..100 with a scale of its own.
        if len(panes) > 1:
            q0, q1 = panes[1]
            ostep, opitch = 2000, (q1 - q0) / 5.5
            otop = 10000 + 0.25 * ostep
            oy_of = lambda v: q0 + (otop - v) / ostep * opitch
            val, pts = 5000, []
            for b in bars:
                val = min(9500, max(500, val + rnd.randint(-600, 600)))
                pts.append((b['x'], oy_of(val)))
            d.line(pts, fill=(126, 87, 194), width=max(1, round(s)))
            v = 10000
            while oy_of(v) < q1 - 0.3 * opitch:
                if oy_of(v) > q0 + 0.3 * opitch:
                    self.text_mid(px1 + round(8 * s), oy_of(v), fmt_price(v, o['style']), self.f, th['text'])
                v -= ostep

        # The price labels; boxes hide the labels under them.
        boxes = []
        if o.get('last_box'):
            last = bars[-1]['close']
            boxes.append((last, th['up'] if bars[-1]['close'] >= bars[-1]['open'] else th['down'], (255, 255, 255), True))
            y = math.floor(y_of(last))
            for x in range(px0, px1, round(4 * s)):
                d.line([(x, y), (x + round(2 * s), y)], fill=boxes[-1][1])
        for p in lines:
            boxes.append((p, th['box'], th['boxtext'], False))
        box_h = round((o['size'] + 8) * s)
        hidden = []
        for p, *_rest in boxes:
            yc = y_of(p)
            tall = box_h * (2 if _rest[2] else 1)
            hidden.append((yc - box_h / 2 - self.cap, yc - box_h / 2 + tall + self.cap))
        shown = []
        for v in values:
            y = y_of(v)
            if any(a <= y <= b for a, b in hidden):
                continue
            shown.append(v)
            self.text_mid(px1 + round(8 * s), y, fmt_price(v, o['style']), self.f, th['text'])
        for p, fill, ink, countdown in boxes:
            yc = y_of(p)
            tall = box_h * (2 if countdown else 1)
            top = rh(yc - box_h / 2)
            d.rectangle([px1 + 1, top, ox + W - 1, top + tall - 1], fill=fill)
            self.text_mid(px1 + round(8 * s), yc, fmt_price(p, o['style']), self.f, ink)
            if countdown:
                self.text_mid(px1 + round(8 * s), yc + box_h, '00:42', self.f, ink)

        # The time labels, bold on the hour; a day number where a day begins.
        ty = py1 + time_h / 2
        for b in tlabels:
            if b['x'] > px1 - 25 * s:
                continue
            m = b['t'] % 1440
            if m == 0 and o.get('day_number'):
                txt, font = str(int(DATE[-2:]) + b['t'] // 1440), self.fb
            else:
                txt, font = fmt_time(m, o['clock'], o.get('pad', True)), self.fb if m % 60 == 0 else self.f
            self.text_mid(b['x'], ty, txt, font, th['text'], 'm')
        if o.get('crosshair'):
            b = bars[len(bars) // 3]
            x, y = math.floor(b['x']), math.floor(y_of((b['high'] + b['low']) / 2))
            for yy in range(py0, py1, round(6 * s)):
                d.line([(x, yy), (x, yy + round(3 * s))], fill=th['border'])
            for xx in range(px0, px1, round(6 * s)):
                d.line([(xx, y), (xx + round(3 * s), y)], fill=th['border'])
            txt = "Tue 01 Dec '26  " + fmt_time(b['t'], o['clock'], True)
            tw = self.f.getlength(txt) + 16 * s
            d.rectangle([x - tw / 2, py1 + 2, x + tw / 2, oy + H - 2], fill=th['box'])
            self.text_mid(x, ty, txt, self.f, th['boxtext'], 'm')
        # The legend at the top left: a symbol and numbers that are not a scale.
        lg = 'MESZ2026 · {} · CME   O{} H{} L{} C{}'.format(bar, *(fmt_price(bars[-1][k], 'plain2') for k in ('open', 'high', 'low', 'close')))
        d.text((px0 + round(8 * s), main0 + round(6 * s)), lg, font=self.f, fill=th['text'])
        offset = o['offset']
        lab = [b for b in tlabels if b['x'] <= px1 - 25 * s]
        b0, b1 = lab[0], lab[-1]
        self.truth = dict(
            plot=dict(x0=px0, y0=main0, x1=px1, y1=main1),
            price=dict(y0=y_of(shown[0]), p0=int(round(shown[0])), y1=y_of(shown[-1]), p1=int(round(shown[-1]))),
            time=dict(x0=b0['x'], t0=utc_ms(b0['t'], offset), x1=b1['x'], t1=utc_ms(b1['t'], offset)),
            barMs=bar * 60000, offsetMin=offset,
            labels=dict(price=len(shown), step=int(round(step)), time=len(lab), stepMin=stepm),
        )
        self.clip = clip
        self.y_of = y_of
        self.time_row = (py1, oy + H)
        return self

    def fills(self, k, rnd, shift_price=0, shift_min=0, above=0):
        """k fills that sit on drawn candles (not the last few, not under the legend)."""
        o = self.o
        ok = [b for b in self.bars if self.clip[0] + 4 * self.s < b['x'] < self.clip[2] - 4 * self.s
              and self.y_of(b['high']) > self.clip[1] + 30 * self.s]
        chosen = sorted(rnd.sample(ok, k), key=lambda b: b['i'])
        tick = o.get('tick', 25)
        out = []
        for b in chosen:
            p = rnd.randint(b['low'] // tick, b['high'] // tick) * tick if not above else b['high'] + above
            t = utc_ms(b['t'] + shift_min, o['offset']) + rnd.randint(0, o['bar'] * 60 - 1) * 1000
            out.append(dict(t=t, price=int(p + shift_price)))
        return out


def page(img, rnd, o, th):
    """Around the chart: a toolbar on top, one on the left, a watchlist of numbers on the right, a panel below."""
    d = ImageDraw.Draw(img)
    W, H = img.size
    f = ImageFont.truetype(font_path(FONTS[o['font']][0]), 13)
    d.rectangle([0, 0, W - 1, 37], fill=th['panel'])
    d.text((60, 12), 'MESZ2026   1m   Indicators   Alert   Replay', font=f, fill=th['text'])
    d.rectangle([0, 38, 51, H - 1], fill=th['panel'])
    for y in range(50, H - 100, 40):
        d.rectangle([16, y, 34, y + 18], outline=th['text'])
    d.rectangle([W - 345, 38, W - 1, H - 1], fill=th['panel'])
    d.text((W - 330, 48), 'Watchlist', font=f, fill=th['text'])
    syms = ['MESZ2026', 'ESZ2026', 'NQZ2026', 'MNQZ2026', 'YMZ2026', 'RTYZ2026', 'CLF2027', 'GCG2027', 'BTCUSD', 'EURUSD', 'DXY', 'VIX', 'SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META']
    for i, sym in enumerate(syms):
        y = 84 + i * 28
        last = rnd.randint(100, 2400000)
        chg = rnd.randint(-5000, 5000)
        d.text((W - 330, y), sym, font=f, fill=th['text'])
        d.text((W - 160, y), fmt_price(last, 'comma2'), font=f, fill=th['text'], anchor='ra')
        d.text((W - 90, y), ('+' if chg >= 0 else '') + fmt_price(abs(chg), 'plain2'), font=f, fill=(8, 153, 129) if chg >= 0 else (242, 54, 69), anchor='ra')
        d.text((W - 20, y), '{:.2f}%'.format(chg / 1000), font=f, fill=th['text'], anchor='ra')
    d.rectangle([52, H - 36, W - 346, H - 1], fill=th['panel'])
    d.text((70, H - 26), 'Stock Screener    Pine Editor    Strategy Tester    Trading Panel', font=f, fill=th['text'])


def not_a_chart(rnd):
    """A page of notes: lines of words, a table of numbers that is no scale, a coloured blob."""
    img = Image.new('RGB', (1000, 640), (250, 250, 247))
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(font_path('DejaVuSans.ttf'), 14)
    words = 'the open swept the lows then ran to the highs before ten and he held the long to the target'.split()
    for i in range(18):
        line = ' '.join(rnd.choice(words) for _ in range(rnd.randint(6, 11)))
        d.text((40, 40 + i * 26), line, font=f, fill=(40, 40, 40))
    for i in range(14):
        v = rnd.randint(100000, 900000)
        d.text((900, 40 + i * 30), fmt_price(v, 'comma2'), font=f, fill=(40, 40, 40), anchor='ra')
    for r in range(80, 0, -2):
        d.ellipse([560 - r, 420 - r, 560 + r, 420 + r], fill=(120 + r, 160, 220 - r))
    return img


# The committed set: name -> options. Each picture's cases say what the reader must make of it.
BASE = dict(at=(0, 0), start=10 * 60, offset=-360, tick=25, pad=True, clock='12', style='comma2')
SET = [
    dict(name='light-dejavu-1m', theme='light', font='dejavu', size=11, scale=1, w=900, h=520, bar=1, spacing=9,
         price_mid=742000, price_step=200, pitch=36, ma=True, offsets=[-360, -300, 0]),
    dict(name='dark-liberation-5m-nq', theme='dark', font='liberation', size=12, scale=1.25, w=860, h=480, bar=5, spacing=8,
         price_mid=2168425, price_step=1000, pitch=40, style='plain2', clock='24', offsets=[-300, -360, 0]),
    dict(name='beige-inter-boxes', theme='beige', font='inter', size=13, scale=1.5, w=820, h=470, bar=1, spacing=10,
         price_mid=741075, price_step=400, pitch=40, last_box=True, line_labels=[0.12, 0.88], pad=False, offsets=[-360, -300, 0]),
    dict(name='light-carlito-2x-quarter', theme='light', font='carlito', size=12, scale=2, w=640, h=360, bar=1, spacing=12,
         price_mid=742000, price_step=25, pitch=26, tick=25, move=1, wick=1, clock='24', offsets=[-360, 0]),
    dict(name='dark-freesans-16-5m', theme='dark', font='freesans', size=16, scale=1, w=900, h=540, bar=5, spacing=11,
         price_mid=742000, price_step=500, pitch=48, style='int', offsets=[-360, -300]),
    dict(name='page-liberation-1080', theme='light', font='liberation', size=12, scale=1, w=1520, h=960, bar=1, spacing=8,
         price_mid=741000, price_step=250, pitch=34, crosshair=True, ma=True, page=True, at=(52, 38), offsets=[-360, -300, 0]),
    dict(name='beige-dejavu-two-panes', theme='beige', font='dejavu', size=12, scale=1.25, w=880, h=600, bar=1, spacing=9,
         price_mid=740000, price_step=200, pitch=36, pane2=True, offsets=[-360, -300, 0]),
    dict(name='dark-carlito-midnight', theme='dark', font='carlito', size=14, scale=1, w=900, h=480, bar=5, spacing=9,
         price_mid=741500, price_step=250, pitch=40, clock='24', day_number=True, start=26 * 60, offsets=[-360, -300]),
    dict(name='light-freesans-nofills', theme='light', font='freesans', size=13, scale=1.25, w=800, h=460, bar=1, spacing=9,
         price_mid=741500, price_step=200, pitch=38, pad=False, nofills=True, offsets=[-360, -300]),
]


def make(o, rnd):
    o = {**BASE, **o}
    th = THEMES[o['theme']] if isinstance(o['theme'], str) else o['theme']
    s = o['scale']
    if o.get('page'):
        img = Image.new('RGB', (1920, 1080), th['page'])
        page(img, rnd, o, th)
    else:
        img = Image.new('RGB', (round(o['w'] * s), round(o['h'] * s)), th['bg'])
    chart = Chart(img, rnd, o).draw()
    return img, chart, o


def save(img, name, out):
    path = os.path.join(out, name + '.png')
    img.save(path, optimize=True)
    return os.path.getsize(path)


def build_set(out):
    rnd = random.Random(20261201)
    pictures = []
    for o in SET:
        img, chart, o = make(o, rnd)
        size = save(img, o['name'], out)
        hints = dict(fills=[] if o.get('nofills') else chart.fills(4, rnd), offsets=o['offsets'], date=DATE)
        cases = [dict(name='reads', hints=hints, refusal=None)]
        if o['name'] == 'light-dejavu-1m':
            cases.append(dict(name='prices far away', refusal='prices-do-not-fit',
                              hints=dict(fills=chart.fills(3, rnd, shift_price=20000), offsets=o['offsets'], date=DATE)))
            cases.append(dict(name='another day', refusal='times-do-not-fit',
                              hints=dict(fills=chart.fills(3, rnd, shift_min=-3 * 1440), offsets=o['offsets'], date=DATE)))
            cases.append(dict(name='fills off the candles', refusal='not-sure',
                              hints=dict(fills=chart.fills(3, rnd, above=500), offsets=o['offsets'], date=DATE)))
        pictures.append(dict(file=o['name'] + '.png', width=img.width, height=img.height, truth=chart.truth, cases=cases))
        print(o['name'], img.size, size, 'bytes')
        if o['name'] == 'beige-inter-boxes':
            # The same chart cropped above its time row: the price scale alone.
            crop = img.crop((0, 0, img.width, chart.time_row[0] - round(4 * o['scale'])))
            size = save(crop, 'crop-no-time-row', out)
            pictures.append(dict(file='crop-no-time-row.png', width=crop.width, height=crop.height, truth=None,
                                 cases=[dict(name='no time row', hints=hints, refusal='no-time-scale')]))
            print('crop-no-time-row', crop.size, size, 'bytes')
    img = not_a_chart(rnd)
    size = save(img, 'not-a-chart', out)
    pictures.append(dict(file='not-a-chart.png', width=img.width, height=img.height, truth=None,
                         cases=[dict(name='not a chart', hints=dict(fills=[], offsets=[-360], date=DATE), refusal='no-price-scale')]))
    print('not-a-chart', img.size, size, 'bytes')
    with open(os.path.join(out, 'truth.json'), 'w') as fh:
        json.dump(dict(note='Synthetic charts drawn by scripts/make-chart-fixtures.py; coordinates continuous.', pictures=pictures), fh, indent=1)


def build_random(out, k, seed):
    rnd = random.Random(seed)
    pictures = []
    for i in range(k):
        theme = rnd.choice(['light', 'dark', 'beige', 'random'])
        if theme == 'random':
            bg = tuple(rnd.randint(0, 255) for _ in range(3))
            light = sum(bg) > 380
            ink = (20, 20, 20) if light else (230, 230, 230)
            theme = dict(bg=bg, text=ink, grid=None if rnd.random() < 0.5 else tuple(min(255, max(0, c + (-10 if light else 12))) for c in bg),
                         border=tuple(min(255, max(0, c + (-40 if light else 40))) for c in bg),
                         up=(rnd.randint(0, 120), rnd.randint(120, 255), rnd.randint(0, 160)), down=(rnd.randint(150, 255), rnd.randint(0, 90), rnd.randint(0, 90)),
                         upwick=ink, downwick=ink, hollow=False, box=ink, boxtext=bg, page=bg, panel=bg)
        scale = rnd.choice([1, 1.25, 1.5, 2])
        bar = rnd.choice([1, 1, 5, 15])
        o = dict(name='random-{}'.format(i), theme=theme, font=rnd.choice(list(FONTS)), size=rnd.randint(11, 16), scale=scale,
                 w=rnd.randint(600, 1100) if scale < 2 else rnd.randint(500, 900), h=rnd.randint(380, 620), bar=bar, spacing=rnd.randint(6, 14),
                 price_mid=rnd.choice([742000, 2168425, 589050, 4123375]), price_step=rnd.choice([100, 200, 250, 400, 500, 1000]),
                 pitch=rnd.randint(30, 56), style=rnd.choice(['comma2', 'plain2', 'int']), clock=rnd.choice(['12', '24']), pad=rnd.random() < 0.6,
                 ma=rnd.random() < 0.5, last_box=rnd.random() < 0.5, line_labels=[rnd.random()] if rnd.random() < 0.4 else [],
                 pane2=rnd.random() < 0.25, start=rnd.choice([9 * 60, 10 * 60 + 30, 12 * 60, 15 * 60]),
                 offset=rnd.choice([-360, -300, 0, 60]), offsets=[])
        if o['style'] == 'int' and o['price_step'] % 100:
            o['style'] = 'comma2'  # a scale whose step has cents writes them
        o['offsets'] = sorted({o['offset'], -360, -300, 0}, key=lambda v: rnd.random())
        img, chart, o = make(o, rnd)
        save(img, o['name'], out)
        cases = [dict(name='reads', hints=dict(fills=chart.fills(4, rnd), offsets=o['offsets'], date=DATE), refusal=None)]
        pictures.append(dict(file=o['name'] + '.png', width=img.width, height=img.height, truth=chart.truth, cases=cases))
    with open(os.path.join(out, 'truth.json'), 'w') as fh:
        json.dump(dict(pictures=pictures), fh, indent=1)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--random', type=int, default=0)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    if a.random:
        build_random(a.out, a.random, a.seed)
    else:
        build_set(a.out)
