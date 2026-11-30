"""Procedural SFX generator for ValeMaker (Babylon.js).
All sounds are synthesized from scratch -> no licensing issues (CC0 / own work).
Output: out/audio/<category>/<name>.ogg (+ .mp3 fallback) and sounds.json manifest.
"""
import json, os, subprocess, sys
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100
RNG = np.random.default_rng(20261125)
OUT = sys.argv[1] if len(sys.argv) > 1 else "out/audio"
TMP = "tmp_wav"

# ---------------------------------------------------------------- primitives
def t(d):
    return np.arange(int(d * SR)) / SR

def env(d, a=0.005, dec=None, s=0.0, r=0.05, curve=4.0):
    """attack/decay exponential envelope over duration d."""
    n = int(d * SR)
    x = np.zeros(n)
    na = max(1, int(a * SR))
    x[:na] = np.linspace(0, 1, na)
    rest = n - na
    if rest > 0:
        tt = np.linspace(0, 1, rest)
        x[na:] = s + (1 - s) * np.exp(-curve * tt)
    nr = min(n, int(r * SR))
    if nr > 0:
        x[-nr:] *= np.linspace(1, 0, nr)
    return x

def perc(d, curve=6.0, a=0.002):
    return env(d, a=a, curve=curve, r=min(0.02, d / 4))

def noise(d):
    return RNG.uniform(-1, 1, int(d * SR))

def brown(d):
    w = RNG.normal(0, 1, int(d * SR))
    b = np.cumsum(w)
    b = signal.lfilter([1], [1, -0.995], w)
    return b / (np.max(np.abs(b)) + 1e-9)

def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], btype="band", fs=SR, output="sos")
    return signal.sosfilt(sos, x)

def lp(x, f, order=2):
    sos = signal.butter(order, f, btype="low", fs=SR, output="sos")
    return signal.sosfilt(sos, x)

def hp(x, f, order=2):
    sos = signal.butter(order, f, btype="high", fs=SR, output="sos")
    return signal.sosfilt(sos, x)

def sweep(d, f0, f1, kind="exp", wave="sine"):
    tt = t(d)
    if kind == "exp":
        f = f0 * (f1 / f0) ** (tt / d)
    else:
        f = f0 + (f1 - f0) * tt / d
    ph = 2 * np.pi * np.cumsum(f) / SR
    if wave == "sine":
        return np.sin(ph)
    if wave == "tri":
        return 2 / np.pi * np.arcsin(np.sin(ph))
    if wave == "square":
        return np.tanh(4 * np.sin(ph))
    if wave == "saw":
        return 2 * ((ph / (2 * np.pi)) % 1) - 1
    return np.sin(ph)

def tone(d, f, wave="sine", harm=None):
    tt = t(d)
    if harm:
        return sum(a * np.sin(2 * np.pi * f * k * tt) for k, a in harm)
    return sweep(d, f, f, wave=wave)

def pad(x, d):
    n = int(d * SR)
    if len(x) >= n:
        return x[:n]
    return np.concatenate([x, np.zeros(n - len(x))])

def mix(*parts, d=None):
    """parts = (offset_seconds, array)"""
    end = max(int(o * SR) + len(a) for o, a in parts)
    if d:
        end = max(end, int(d * SR))
    out = np.zeros(end)
    for o, a in parts:
        i = int(o * SR)
        out[i:i + len(a)] += a
    return out

def reverb(x, wet=0.25, size=1.0):
    delays = [int(SR * s * size) for s in (0.0297, 0.0371, 0.0411, 0.0437)]
    out = np.concatenate([x, np.zeros(int(SR * 0.6 * size))])
    acc = np.zeros_like(out)
    for dl in delays:
        y = np.zeros_like(out)
        g = 0.78
        # comb via lfilter: y[n] = x[n] + g*y[n-dl]
        a = np.zeros(dl + 1); a[0] = 1; a[dl] = -g
        y = signal.lfilter([1], a, out)
        acc += y
    acc = lp(acc / len(delays), 6000)
    return (1 - wet) * out + wet * acc * 0.5

def norm(x, peak=0.89):
    x = x - np.mean(x)
    m = np.max(np.abs(x)) + 1e-9
    return x / m * peak

def fade(x, fi=0.003, fo=0.01):
    x = x.copy()
    a, b = int(fi * SR), int(fo * SR)
    if a: x[:a] *= np.linspace(0, 1, a)
    if b: x[-b:] *= np.linspace(1, 0, b)
    return x

def loopify(x, xf=1.0):
    """Seamless loop: crossfade tail into head (equal-power)."""
    n = int(xf * SR)
    head, body, tail = x[:n], x[n:-n], x[-n:]
    w = np.linspace(0, np.pi / 2, n)
    blended = tail * np.cos(w) + head * np.sin(w)
    return np.concatenate([body[: len(body)], blended])[: len(x) - n]

def note(n):
    """MIDI -> Hz"""
    return 440.0 * 2 ** ((n - 69) / 12)

def pluck(f, d=0.4, bright=0.5):
    """Karplus-Strong-ish marimba/pluck via additive w/ fast decay of overtones."""
    tt = t(d)
    x = (np.sin(2 * np.pi * f * tt) * np.exp(-tt * 6)
         + bright * 0.5 * np.sin(2 * np.pi * f * 2 * tt) * np.exp(-tt * 14)
         + bright * 0.25 * np.sin(2 * np.pi * f * 3.98 * tt) * np.exp(-tt * 25))
    return x * env(d, a=0.002, curve=1.0, r=0.03)

def bell(f, d=0.8):
    tt = t(d)
    partials = [(1, 1, 3), (2.0, 0.5, 5), (2.76, 0.35, 7), (5.4, 0.2, 11), (8.9, 0.1, 16)]
    x = sum(a * np.sin(2 * np.pi * f * r * tt) * np.exp(-tt * k) for r, a, k in partials)
    return x * env(d, a=0.001, curve=0.5, r=0.05)

def thud(f0=120, f1=45, d=0.25, click=0.3):
    body = sweep(d, f0, f1) * perc(d, 7)
    c = hp(noise(0.015), 2000) * perc(0.015, 8) * click
    return mix((0, body), (0, c))

def chirp(f0, f1, d, vib=0.0, vibf=30):
    tt = t(d)
    f = f0 * (f1 / f0) ** (tt / d) * (1 + vib * np.sin(2 * np.pi * vibf * tt))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * tt / d) ** 2

def formant_voice(d, f0_curve, formants, breath=0.05, vib=0.0):
    """Source-filter voice: sawtooth-ish glottal source through formant bandpasses."""
    tt = t(d)
    f0 = f0_curve(tt) * (1 + vib * np.sin(2 * np.pi * 5.5 * tt))
    ph = 2 * np.pi * np.cumsum(f0) / SR
    kmax = max(2, int((SR / 2 - 1000) / (np.max(f0) + 1)))
    src = sum(np.sin(k * ph) / k for k in range(1, min(30, kmax)))
    src += breath * noise(d)
    out = np.zeros_like(src)
    for fc, bw, g in formants:
        out += g * bp(src, max(50, fc - bw / 2), min(SR / 2 - 100, fc + bw / 2), order=2)
    return out

# ---------------------------------------------------------------- registry
SOUNDS = []

def reg(cat, name, desc, volume=1.0, loop=False, spatial=False, variants_of=None):
    def deco(fn):
        SOUNDS.append(dict(cat=cat, name=name, fn=fn, desc=desc, volume=volume,
                           loop=loop, spatial=spatial, group=variants_of))
        return fn
    return deco

# ================================================================ UI
@reg("ui", "ui_click", "Nút bấm thường", 0.6)
def _():
    return mix((0, pluck(1400, 0.06, 0.3)), (0, hp(noise(0.006), 3000) * 0.3))

@reg("ui", "ui_hover", "Rê chuột qua nút", 0.3)
def _():
    return pluck(2200, 0.035, 0.1) * 0.5

@reg("ui", "ui_open", "Mở panel/menu/túi đồ", 0.6)
def _():
    s = sweep(0.14, 500, 1100, wave="tri") * env(0.14, a=0.01, curve=3)
    w = bp(noise(0.14), 1500, 5000) * env(0.14, a=0.04, curve=3) * 0.25
    return reverb(mix((0, s), (0, w)), 0.15)

@reg("ui", "ui_close", "Đóng panel/menu", 0.6)
def _():
    s = sweep(0.12, 1000, 450, wave="tri") * env(0.12, a=0.005, curve=4)
    w = bp(noise(0.12), 1200, 4000) * env(0.12, a=0.005, curve=5) * 0.2
    return mix((0, s), (0, w))

@reg("ui", "ui_confirm", "Xác nhận / OK", 0.6)
def _():
    return reverb(mix((0, pluck(note(76), 0.25)), (0.07, pluck(note(83), 0.35))), 0.2)

@reg("ui", "ui_error", "Không đủ tiền / thao tác không hợp lệ", 0.6)
def _():
    a = tone(0.12, 220, harm=[(1, 1), (2, .4), (3, .25)]) * env(0.12, a=0.003, curve=2)
    b = tone(0.18, 180, harm=[(1, 1), (2, .4), (3, .25)]) * env(0.18, a=0.003, curve=3)
    return lp(mix((0, a), (0.13, b)), 2500)

@reg("ui", "ui_tab", "Chuyển tab", 0.4)
def _():
    return mix((0, pluck(900, 0.05, 0.4)), (0.035, pluck(1300, 0.05, 0.4)))

@reg("ui", "ui_notification", "Thông báo / nhiệm vụ mới", 0.6)
def _():
    return reverb(mix((0, bell(note(84), 0.6)), (0.12, bell(note(91), 0.8) * 0.7)), 0.3)

@reg("ui", "ui_place", "Đặt công trình/đồ trang trí xuống", 0.7)
def _():
    return mix((0, thud(160, 60, 0.2, 0.5)), (0.01, bp(noise(0.12), 300, 1500) * perc(0.12, 6) * 0.5))

@reg("ui", "ui_rotate", "Xoay vật thể khi đặt", 0.4)
def _():
    return mix((0, bp(noise(0.05), 2000, 6000) * perc(0.05, 6)), (0, pluck(700, 0.06, 0.2) * 0.5))

@reg("ui", "ui_pickup_item", "Nhặt vật phẩm vào túi", 0.6)
def _():
    return sweep(0.1, 600, 1600, wave="sine") * env(0.1, a=0.003, curve=3)

# ================================================================ Rewards / progression
@reg("reward", "coin_single", "Nhận 1 đồng xu", 0.6)
def _():
    a = tone(0.07, 1975, harm=[(1, 1), (2.7, .3)]) * perc(0.07, 4)
    b = tone(0.35, 2637, harm=[(1, 1), (2.7, .3)]) * perc(0.35, 5)
    return mix((0, a), (0.06, b))

@reg("reward", "coin_multi", "Nhận nhiều xu / bán hàng", 0.6)
def _():
    parts = []
    for i in range(7):
        f = RNG.uniform(1800, 3200)
        parts.append((i * 0.045 + RNG.uniform(0, .015), tone(0.25, f, harm=[(1, 1), (2.7, .3)]) * perc(0.25, 6) * RNG.uniform(.5, 1)))
    return reverb(mix(*parts), 0.15)

@reg("reward", "purchase", "Mua hàng thành công (ka-ching)", 0.7)
def _():
    reg_ = bell(note(88), 0.7)
    drawer = thud(200, 90, 0.12, 0.6) * 0.6
    coins = _coin_multi_short()
    return reverb(mix((0, drawer), (0.05, reg_ * 0.8), (0.08, coins * 0.6)), 0.2)

def _coin_multi_short():
    parts = [(i * 0.04, tone(0.2, RNG.uniform(2000, 3000), harm=[(1, 1), (2.7, .3)]) * perc(0.2, 7)) for i in range(4)]
    return mix(*parts)

@reg("reward", "xp_gain", "Nhận kinh nghiệm", 0.5)
def _():
    s = sweep(0.25, 800, 2400, wave="sine") * env(0.25, a=0.01, curve=2)
    sh = bp(noise(0.25), 4000, 9000) * env(0.25, a=0.05, curve=2) * 0.15
    return reverb(mix((0, s * 0.6), (0, sh)), 0.25)

@reg("reward", "level_up", "Lên cấp", 0.8)
def _():
    seq = [72, 76, 79, 84]
    parts = [(i * 0.09, pluck(note(n), 0.5, 0.7)) for i, n in enumerate(seq)]
    chord = sum(bell(note(n), 1.4) for n in (84, 88, 91)) / 3
    sh = bp(noise(1.2), 5000, 11000) * env(1.2, a=0.2, curve=3) * 0.12
    return reverb(mix(*parts, (0.36, chord), (0.3, sh)), 0.35)

@reg("reward", "unlock", "Mở khóa khu vực / vật phẩm mới", 0.8)
def _():
    click = mix((0, hp(noise(0.01), 1500) * perc(0.01, 5)), (0.05, thud(300, 150, 0.08, 0.8) * 0.5))
    swell = sweep(0.6, 300, 1200, wave="tri") * env(0.6, a=0.4, curve=1.5) * 0.4
    chime = mix((0, bell(note(79), 1.0)), (0.1, bell(note(86), 1.0) * 0.7), (0.2, bell(note(91), 1.2) * 0.6))
    return reverb(mix((0, click), (0.1, swell), (0.55, chime)), 0.35)

@reg("reward", "quest_complete", "Hoàn thành nhiệm vụ / đơn hàng", 0.8)
def _():
    seq = [(0, 67), (0.1, 72), (0.2, 76), (0.32, 79), (0.32, 84)]
    parts = [(o, pluck(note(n), 0.7, 0.6)) for o, n in seq]
    return reverb(mix(*parts), 0.3)

# ================================================================ Farming
@reg("farming", "hoe_till", "Cuốc đất / xới luống", 0.8)
def _():
    hit = thud(110, 50, 0.18, 0.8)
    dirt = lp(bp(noise(0.3), 200, 2500) * env(0.3, a=0.005, curve=5), 2500)
    crumbs = mix(*[(0.05 + RNG.uniform(0, .2), bp(noise(0.02), 1500, 5000) * perc(0.02, 5) * RNG.uniform(.1, .3)) for _ in range(10)])
    return mix((0, hit), (0, dirt * 0.8), (0, crumbs))

@reg("farming", "seed_plant", "Gieo hạt", 0.6)
def _():
    rustle = bp(noise(0.12), 2000, 7000) * env(0.12, a=0.01, curve=4) * 0.4
    pat = mix((0, lp(noise(0.05), 800) * perc(0.05, 8)), (0.07, lp(noise(0.05), 700) * perc(0.05, 8) * 0.7))
    pop = sweep(0.06, 400, 900) * perc(0.06, 5) * 0.4
    return mix((0, rustle), (0.08, pat), (0.2, pop))

@reg("farming", "water_pour", "Tưới nước bằng bình", 0.7)
def _():
    d = 1.1
    stream = bp(noise(d), 600, 5000) * env(d, a=0.08, s=0.7, curve=1, r=0.25)
    burb = np.zeros(int(d * SR))
    for _ in range(40):
        o = RNG.uniform(0.05, d - 0.1)
        f = RNG.uniform(500, 1600)
        b = sweep(0.03, f, f * 1.6) * perc(0.03, 4) * RNG.uniform(.1, .4)
        i = int(o * SR); burb[i:i + len(b)] += b
    return mix((0, stream * 0.6), (0, burb))

@reg("farming", "water_splash_small", "Nước tưới chạm đất", 0.6)
def _():
    return mix((0, bp(noise(0.25), 800, 6000) * perc(0.25, 6)), (0.02, sweep(0.08, 300, 900) * perc(0.08, 5) * 0.4))

@reg("farming", "harvest_pop", "Thu hoạch cây trồng (bật lên)", 0.8)
def _():
    pull = bp(noise(0.12), 600, 3000) * env(0.12, a=0.04, curve=3) * 0.5
    pop = sweep(0.08, 300, 1200) * perc(0.08, 5)
    sparkle = mix(*[(0.06 + i * 0.03, tone(0.15, note(88 + k), wave="sine") * perc(0.15, 6) * 0.25) for i, k in enumerate((0, 4, 7))])
    return reverb(mix((0, pull), (0.1, pop), (0.12, sparkle)), 0.15)

@reg("farming", "fruit_pick", "Hái trái cây trên cây", 0.7)
def _():
    snap = hp(noise(0.02), 1500) * perc(0.02, 6)
    leaves = bp(noise(0.25), 2500, 8000) * env(0.25, a=0.01, curve=4) * 0.4
    pop = sweep(0.07, 500, 1100) * perc(0.07, 5) * 0.6
    return mix((0, leaves), (0.03, snap), (0.06, pop))

@reg("farming", "crop_ready", "Cây trồng đã chín (lấp lánh)", 0.4, spatial=True)
def _():
    parts = [(i * 0.07, bell(note(n), 0.5) * 0.5) for i, n in enumerate((91, 96, 100))]
    sh = bp(noise(0.5), 6000, 12000) * env(0.5, a=0.05, curve=3) * 0.1
    return reverb(mix(*parts, (0, sh)), 0.3)

@reg("farming", "fertilize", "Bón phân", 0.6)
def _():
    shake = mix(*[(i * 0.08, bp(noise(0.07), 1500, 6000) * env(0.07, a=0.01, curve=4) * 0.6) for i in range(4)])
    fall = bp(noise(0.4), 400, 2500) * env(0.4, a=0.05, curve=3) * 0.3
    return mix((0, shake), (0.1, fall))

@reg("farming", "scythe_cut", "Cắt cỏ / gặt", 0.7)
def _():
    swish = bp(noise(0.22), 1500, 7000) * np.sin(np.pi * np.linspace(0, 1, int(.22 * SR))) ** 2
    tear = mix(*[(0.1 + RNG.uniform(0, .08), hp(noise(0.015), 2500) * perc(0.015, 5) * .4) for _ in range(8)])
    return mix((0, swish * 0.7), (0, tear))

@reg("farming", "axe_chop", "Chặt cây (mỗi nhát)", 0.9, spatial=True)
def _():
    hit = mix((0, thud(220, 90, 0.2, 1.0)), (0, bp(noise(0.08), 800, 4000) * perc(0.08, 8) * 0.8))
    wood = tone(0.25, 340, harm=[(1, 1), (2.3, .5), (3.9, .3)]) * perc(0.25, 10) * 0.5
    return reverb(mix((0, hit), (0, wood)), 0.15)

@reg("farming", "tree_fall", "Cây đổ", 0.9, spatial=True)
def _():
    d = 2.2
    creak = formant_voice(0.9, lambda tt: 60 + 40 * tt, [(400, 200, 1), (900, 300, .5)], breath=0.1) * env(0.9, a=0.3, curve=1)
    whoosh = bp(noise(0.7), 300, 3000) * np.sin(np.pi * np.linspace(0, 1, int(.7 * SR))) ** 2 * 0.6
    leaves = bp(noise(1.0), 2000, 8000) * env(1.0, a=0.02, curve=3) * 0.5
    crash = mix((0, thud(90, 35, 0.6, 1.0) * 1.2), (0, lp(noise(0.6), 1200) * perc(0.6, 5) * 0.8))
    return reverb(mix((0, creak * 0.4), (0.7, whoosh), (1.3, crash), (1.3, leaves)), 0.3, 1.3)[: int(d * SR)]

@reg("farming", "pickaxe_rock", "Đập đá bằng cuốc chim", 0.9, spatial=True)
def _():
    ring = tone(0.4, 1800, harm=[(1, 1), (1.47, .6), (2.31, .4), (3.1, .2)]) * perc(0.4, 9) * 0.5
    hit = mix((0, hp(noise(0.03), 1000) * perc(0.03, 6)), (0, thud(300, 120, 0.1, 0.5)))
    chips = mix(*[(0.02 + RNG.uniform(0, .15), bp(noise(0.012), 3000, 9000) * perc(0.012, 4) * .3) for _ in range(6)])
    return reverb(mix((0, hit), (0, ring), (0, chips)), 0.2)

@reg("farming", "rock_break", "Tảng đá vỡ", 0.9, spatial=True)
def _():
    crack = mix((0, hp(noise(0.05), 800) * perc(0.05, 4)), (0, thud(150, 50, 0.4, 1.0)))
    rubble = mix(*[(0.05 + RNG.uniform(0, .5), lp(noise(0.06), RNG.uniform(1500, 4000)) * perc(0.06, 6) * RNG.uniform(.2, .6)) for _ in range(18)])
    return reverb(mix((0, crack), (0, rubble)), 0.2)

@reg("farming", "shovel_dig", "Đào đất bằng xẻng (ao, hầm)", 0.8)
def _():
    scrape = bp(noise(0.18), 1200, 5000) * env(0.18, a=0.03, curve=2) * 0.5
    stab = thud(130, 60, 0.15, 0.6)
    toss = lp(noise(0.3), 1500) * env(0.3, a=0.05, curve=4) * 0.6
    return mix((0, scrape), (0.12, stab), (0.35, toss))

# ================================================================ Player / movement
def _step(surface, seed):
    r = np.random.default_rng(seed)
    if surface == "grass":
        x = bp(r.uniform(-1, 1, int(.16 * SR)), 1500 + r.uniform(-300, 300), 7000) * env(.16, a=0.01, curve=5) * 0.6
        x += lp(r.uniform(-1, 1, int(.16 * SR)), 300) * perc(.16, 10) * 0.8
    elif surface == "dirt":
        x = lp(r.uniform(-1, 1, int(.14 * SR)), 1800 + r.uniform(-300, 300)) * perc(.14, 8)
        x = x + pad(lp(r.uniform(-1, 1, int(.05 * SR)), 250) * perc(.05, 6) * 1.2, .14)
    elif surface == "wood":
        f = 180 + r.uniform(-20, 20)
        x = tone(.15, f, harm=[(1, 1), (2.2, .5), (3.5, .25)]) * perc(.15, 12) * 0.8
        x += pad(bp(r.uniform(-1, 1, int(.03 * SR)), 1000, 4000) * perc(.03, 6) * 0.4, .15)
    elif surface == "stone":
        x = hp(r.uniform(-1, 1, int(.1 * SR)), 1200) * perc(.1, 14) * 0.7
        x += pad(lp(r.uniform(-1, 1, int(.04 * SR)), 500) * perc(.04, 6), .1)
    elif surface == "water":
        d = .3
        x = bp(r.uniform(-1, 1, int(d * SR)), 500, 4000) * env(d, a=0.01, curve=5)
        b = sweep(.08, 250 + r.uniform(0, 100), 700) * perc(.08, 4) * 0.5
        x = mix((0, x), (0.02, b))
    return x

for surf in ("grass", "dirt", "wood", "stone", "water"):
    for i in range(1, 5 if surf in ("grass", "dirt") else 4):
        reg("player", f"footstep_{surf}_{i:02d}", f"Bước chân trên {surf} (biến thể {i})", 0.45,
            variants_of=f"footstep_{surf}")(lambda s=surf, k=i: _step(s, hash((s, k)) % 2**32))

@reg("player", "jump", "Nhảy", 0.5)
def _():
    return mix((0, bp(noise(0.12), 800, 4000) * env(0.12, a=0.02, curve=3) * 0.5), (0, sweep(0.12, 200, 450) * perc(0.12, 4) * 0.3))

@reg("player", "land", "Tiếp đất sau khi nhảy", 0.6)
def _():
    return mix((0, thud(100, 45, 0.18, 0.4)), (0, lp(noise(0.15), 1500) * perc(0.15, 6) * 0.7))

@reg("player", "splash_big", "Rơi xuống nước / nhảy xuống ao", 0.8)
def _():
    d = 1.0
    hit = bp(noise(d), 300, 6000) * env(d, a=0.005, curve=5)
    bubbles = mix(*[(0.1 + RNG.uniform(0, .6), sweep(0.04, f := RNG.uniform(400, 1500), f * 1.8) * perc(0.04, 4) * RNG.uniform(.1, .35)) for _ in range(30)])
    return reverb(mix((0, hit), (0, thud(80, 40, 0.3, 0) * 0.6), (0, bubbles)), 0.2)

@reg("player", "tool_swing", "Vung công cụ (whoosh)", 0.5)
def _():
    d = 0.25
    return bp(noise(d), 500, 3500) * np.sin(np.pi * np.linspace(0, 1, int(d * SR))) ** 3

@reg("player", "tool_equip", "Đổi công cụ trên tay", 0.5)
def _():
    return mix((0, bp(noise(0.08), 1500, 6000) * perc(0.08, 5) * 0.5), (0.04, tone(0.15, 1200, harm=[(1, 1), (2.4, .5)]) * perc(0.15, 10) * 0.4))

# ================================================================ Fishing
@reg("fishing", "fishing_cast", "Quăng cần câu", 0.7)
def _():
    d = 0.55
    whip = bp(noise(d), 1500, 8000) * np.sin(np.pi * np.linspace(0, 1, int(d * SR))) ** 4 * 0.6
    line = sweep(d, 3000, 1200) * env(d, a=0.1, curve=2) * 0.08
    plop = mix((0, sweep(0.08, 350, 900) * perc(0.08, 4) * 0.6), (0, bp(noise(0.2), 600, 4000) * perc(0.2, 6) * 0.4))
    return mix((0, whip), (0, line), (d, plop))

@reg("fishing", "fishing_bite", "Cá cắn câu (phao chìm)", 0.8)
def _():
    plunk = mix((0, sweep(0.1, 600, 250) * perc(0.1, 4)), (0, bp(noise(0.15), 800, 4000) * perc(0.15, 6) * 0.5))
    alert = mix((0.12, pluck(note(86), 0.2)), (0.2, pluck(note(86), 0.25)))
    return mix((0, plunk), (0, alert * 0.6))

@reg("fishing", "fishing_reel", "Quay cuộn dây (loop)", 0.5, loop=True)
def _():
    d = 1.0
    tt = t(d)
    rate = 24
    clicks = (np.sin(2 * np.pi * rate * tt) > 0.95).astype(float)
    clicks = signal.lfilter(*signal.butter(2, [2500, 7000], btype="band", fs=SR), clicks) * 4
    whirr = bp(noise(d), 800, 2500) * 0.15 * (0.7 + 0.3 * np.sin(2 * np.pi * rate * tt))
    return clicks + whirr

@reg("fishing", "fish_splash", "Cá quẫy nước khi kéo lên", 0.8)
def _():
    parts = [(i * 0.13 + RNG.uniform(0, .04), bp(noise(0.18), 600, 6000) * perc(0.18, 6) * RNG.uniform(.5, 1)) for i in range(4)]
    return mix(*parts)

@reg("fishing", "fish_catch", "Bắt được cá (jingle)", 0.8)
def _():
    sp = mix((0, bp(noise(0.3), 500, 6000) * perc(0.3, 5)))
    jingle = mix(*[(0.15 + i * 0.08, pluck(note(n), 0.5, 0.7)) for i, n in enumerate((74, 78, 81, 86))])
    return reverb(mix((0, sp), (0, jingle)), 0.3)

# ================================================================ Building
@reg("building", "build_hammer", "Gõ búa khi xây (mỗi nhát)", 0.8, spatial=True)
def _():
    hit = tone(0.2, 420, harm=[(1, 1), (2.6, .5), (4.1, .3)]) * perc(0.2, 14)
    knock = thud(260, 120, 0.1, 0.9)
    return reverb(mix((0, hit * 0.6), (0, knock)), 0.15)

@reg("building", "build_saw", "Cưa gỗ", 0.6, spatial=True)
def _():
    d = 1.2
    tt = t(d)
    stroke = np.abs(np.sin(2 * np.pi * 2.2 * tt))
    x = bp(noise(d), 1500, 6000) * stroke * (0.7 + 0.3 * np.sin(2 * np.pi * 180 * tt))
    return fade(x, 0.02, 0.1)

@reg("building", "build_complete", "Xây xong công trình", 0.8)
def _():
    poof = lp(noise(0.5), 1500) * env(0.5, a=0.02, curve=3) * 0.5
    fan = mix(*[(0.1 + i * 0.07, pluck(note(n), 0.6, 0.6)) for i, n in enumerate((67, 71, 74, 79, 83))])
    return reverb(mix((0, poof), (0, fan)), 0.3)

@reg("building", "demolish", "Phá dỡ / thu hồi công trình", 0.8)
def _():
    crash = mix((0, thud(120, 40, 0.5, 1.0)), (0, lp(noise(0.7), 2500) * perc(0.7, 4) * 0.7))
    debris = mix(*[(0.05 + RNG.uniform(0, .5), tone(0.12, RNG.uniform(200, 500), harm=[(1, 1), (2.3, .4)]) * perc(0.12, 12) * .3) for _ in range(10)])
    return reverb(mix((0, crash), (0, debris)), 0.2)

@reg("building", "door_open", "Mở cửa (nhà, chuồng)", 0.6, spatial=True)
def _():
    creak = formant_voice(0.5, lambda tt: 140 + 90 * np.sin(np.pi * tt / 0.5), [(700, 200, 1), (1600, 400, .4)], breath=0.2) * env(0.5, a=0.05, curve=1.5)
    latch = hp(noise(0.02), 2000) * perc(0.02, 6)
    return mix((0, latch), (0.03, creak * 0.35))

@reg("building", "door_close", "Đóng cửa", 0.6, spatial=True)
def _():
    return mix((0, bp(noise(0.08), 500, 2000) * perc(0.08, 4) * 0.4), (0.06, thud(140, 70, 0.25, 0.7)))

# ================================================================ Animals (synth placeholders)
@reg("animals", "chicken_cluck", "Gà cục tác", 0.6, spatial=True)
def _():
    parts = []
    for i, f in enumerate((750, 820, 700)):
        d = 0.07
        v = formant_voice(d, lambda tt, f=f: f * (1 + 0.3 * tt / d), [(1100, 300, 1), (2600, 500, .6)], breath=0.3)
        parts.append((i * 0.11, v * env(d, a=0.005, curve=3)))
    d = 0.3
    long = formant_voice(d, lambda tt: 650 + 400 * np.sin(np.pi * tt / d), [(1100, 300, 1), (2600, 500, .6)], breath=0.3) * env(d, a=0.02, curve=2)
    parts.append((0.38, long))
    return mix(*parts)

@reg("animals", "chick_peep", "Gà con chiếp chiếp", 0.4, spatial=True)
def _():
    return mix(*[(i * 0.15, chirp(4200, 3300, 0.08)) for i in range(3)])

@reg("animals", "cow_moo", "Bò kêu", 0.7, spatial=True)
def _():
    d = 1.4
    f0 = lambda tt: 95 + 35 * np.sin(np.pi * np.clip(tt / 0.9, 0, 1)) - 15 * (tt / d)
    v = formant_voice(d, f0, [(350, 150, 1), (700, 200, .6), (2400, 400, .15)], breath=0.05, vib=0.01)
    # 'mm' -> 'oo' : open the formants over time
    tt = t(d)
    e = env(d, a=0.15, s=0.6, curve=1.5, r=0.35)
    return lp(v * e, 1200 + 1500 * np.mean(np.sin(np.pi * tt / d)))

@reg("animals", "sheep_baa", "Cừu kêu be be", 0.6, spatial=True)
def _():
    d = 0.8
    f0 = lambda tt: 230 + 30 * np.sin(np.pi * tt / d)
    v = formant_voice(d, f0, [(800, 200, 1), (1300, 250, .7), (2600, 400, .3)], breath=0.15, vib=0.0)
    tt = t(d)
    trem = 1 + 0.45 * np.sin(2 * np.pi * 9 * tt)
    return v * trem * env(d, a=0.04, s=0.5, curve=2, r=0.2)

@reg("animals", "pig_oink", "Heo ụt ịt", 0.6, spatial=True)
def _():
    parts = []
    for i, d in enumerate((0.13, 0.18)):
        f0 = lambda tt, d=d: 160 - 40 * tt / d
        v = formant_voice(d, f0, [(450, 200, 1), (1100, 300, .5)], breath=0.4)
        v = np.tanh(3 * v / (np.max(np.abs(v)) + 1e-9)) * env(d, a=0.01, curve=2)
        parts.append((i * 0.2, lp(v, 1800)))
    return mix(*parts)

@reg("animals", "duck_quack", "Vịt quạc quạc", 0.6, spatial=True)
def _():
    parts = []
    for i in range(2):
        d = 0.16
        v = formant_voice(d, lambda tt: 300 - 60 * tt / d, [(1000, 300, 1), (1800, 400, .8), (3000, 500, .4)], breath=0.3)
        v = np.tanh(2 * v / (np.max(np.abs(v)) + 1e-9)) * env(d, a=0.005, curve=2)
        parts.append((i * 0.22, v))
    return mix(*parts)

@reg("animals", "animal_happy", "Vuốt ve / cho thú ăn (tim bay lên)", 0.6)
def _():
    pop = mix(*[(i * 0.09, sweep(0.08, 500 + 200 * i, 1100 + 300 * i) * perc(0.08, 4) * 0.5) for i in range(3)])
    return reverb(mix((0, pop), (0.25, bell(note(93), 0.6) * 0.4)), 0.3)

@reg("animals", "animal_eat", "Thú ăn (nhai)", 0.5, spatial=True)
def _():
    return mix(*[(i * 0.16 + RNG.uniform(0, .03), lp(noise(0.07), 1500) * perc(0.07, 5) * RNG.uniform(.5, 1)) for i in range(5)])

@reg("animals", "egg_collect", "Nhặt trứng / sản phẩm từ thú", 0.6)
def _():
    return mix((0, tone(0.15, 900, harm=[(1, 1), (2.8, .3)]) * perc(0.15, 12) * 0.5), (0.05, sweep(0.08, 600, 1300) * perc(0.08, 4) * 0.5))

# ================================================================ Ambience (seamless loops)
def _wind(d, lo=200, hi=900, depth=0.5, seed=1):
    r = np.random.default_rng(seed)
    x = r.uniform(-1, 1, int(d * SR))
    tt = t(d)
    gust = 0.5 + depth * 0.5 * np.sin(2 * np.pi * tt / 6.7) * np.sin(2 * np.pi * tt / 2.9 + 1)
    return bp(x, lo, hi) * gust

def _birds(d, count, seed):
    r = np.random.default_rng(seed)
    out = np.zeros(int(d * SR))
    for _ in range(count):
        o = r.uniform(0, d - 1.2)
        species = r.integers(0, 3)
        base = r.uniform(2500, 4500)
        phrase = []
        if species == 0:  # twittering
            for k in range(r.integers(3, 7)):
                phrase.append((k * 0.09, chirp(base, base * r.uniform(1.2, 1.6), 0.06)))
        elif species == 1:  # two-note whistle
            phrase = [(0, chirp(base * .8, base * .78, 0.18, vib=0.01)), (0.25, chirp(base * .65, base * .63, 0.22, vib=0.01))]
        else:  # trill
            phrase = [(0, chirp(base, base * 0.8, 0.5, vib=0.08, vibf=r.uniform(25, 40)))]
        p = mix(*phrase) * r.uniform(0.2, 0.6)
        pan_gain = r.uniform(.4, 1)
        i = int(o * SR)
        out[i:i + len(p)] += p[: len(out) - i] * pan_gain
    return out

@reg("ambience", "amb_day_farm", "Nền ban ngày: gió nhẹ + chim hót (loop 30s)", 0.35, loop=True)
def _():
    d = 31
    x = _wind(d, 150, 800, 0.6, 3) * 0.35 + _wind(d, 2000, 6000, 0.4, 4) * 0.05
    x += reverb(_birds(d, 22, 5), 0.35, 1.2)[: int(d * SR)] * 0.8
    return loopify(x, 1.0)

@reg("ambience", "amb_night", "Nền ban đêm: dế + côn trùng (loop 30s)", 0.3, loop=True)
def _():
    d = 31
    tt = t(d)
    x = _wind(d, 100, 500, 0.4, 7) * 0.25
    for k, (f, rate, ph) in enumerate(((4600, 16, 0), (5200, 21, 1.3), (3900, 13, 2.1))):
        car = np.sin(2 * np.pi * f * tt)
        chirps = (np.sin(2 * np.pi * rate * tt) > 0.3).astype(float)
        group = (np.sin(2 * np.pi * (0.7 + 0.2 * k) * tt + ph) > -0.1).astype(float)
        am = lp(chirps * group, 200)
        x += car * am * (0.08 if k else 0.12)
    # occasional frog / owl
    r = np.random.default_rng(9)
    for _ in range(6):
        o = r.uniform(1, d - 2)
        frog = formant_voice(0.25, lambda tt: 120 + 0 * tt, [(500, 200, 1), (1200, 300, .4)], breath=0.1)
        frog = frog * (1 + np.sin(2 * np.pi * 25 * t(0.25))) * env(0.25, a=0.01, curve=2) * 0.05
        i = int(o * SR); x[i:i + len(frog)] += frog
    return loopify(x, 1.0)

@reg("ambience", "amb_wind", "Gió trên đồi cao (loop 30s)", 0.35, loop=True)
def _():
    d = 31
    x = _wind(d, 120, 700, 0.9, 11) * 0.6 + _wind(d, 700, 2500, 0.9, 12) * 0.15
    tt = t(d)
    whistle = np.sin(2 * np.pi * np.cumsum(900 + 200 * np.sin(2 * np.pi * tt / 7)) / SR) * 0.02 * (0.5 + 0.5 * np.sin(2 * np.pi * tt / 9.3))
    return loopify(x + whistle, 1.5)

@reg("ambience", "amb_rain", "Mưa (loop 30s)", 0.4, loop=True)
def _():
    d = 31
    x = lp(hp(noise(d), 400), 9000) * 0.25 + bp(brown(d), 100, 600) * 0.4
    r = np.random.default_rng(13)
    drops = np.zeros(int(d * SR))
    for _ in range(1500):
        o = r.uniform(0, d - .05)
        f = r.uniform(1500, 5000)
        dr = tone(0.02, f) * perc(0.02, 6) * r.uniform(.02, .12)
        i = int(o * SR); drops[i:i + len(dr)] += dr
    return loopify(x + drops, 1.0)

@reg("ambience", "amb_stream", "Suối / sông chảy (loop 20s, đặt 3D gần nước)", 0.45, loop=True, spatial=True)
def _():
    d = 21
    tt = t(d)
    x = bp(brown(d), 200, 1200) * 0.5 + bp(noise(d), 1500, 6000) * 0.08 * (0.7 + 0.3 * np.sin(2 * np.pi * tt / 3.1))
    r = np.random.default_rng(17)
    gl = np.zeros(int(d * SR))
    for _ in range(500):
        o = r.uniform(0, d - .06)
        f = r.uniform(600, 2200)
        b = sweep(0.05, f, f * r.uniform(1.3, 2)) * perc(0.05, 4) * r.uniform(.02, .1)
        i = int(o * SR); gl[i:i + len(b)] += b
    return loopify(x + gl, 1.0)

@reg("ambience", "amb_pond", "Ao tĩnh: nước vỗ nhẹ + ếch (loop 20s, 3D)", 0.35, loop=True, spatial=True)
def _():
    d = 21
    tt = t(d)
    lap = lp(brown(d), 500) * (0.5 + 0.5 * np.sin(2 * np.pi * tt / 2.7) ** 2) * 0.5
    r = np.random.default_rng(19)
    for _ in range(10):
        o = r.uniform(0.5, d - 1)
        croak = formant_voice(0.3, lambda tt: 90 + 0 * tt, [(400, 200, 1), (1100, 300, .5)], breath=0.1)
        croak *= (1 + np.sin(2 * np.pi * 30 * t(0.3))) * env(0.3, a=0.01, curve=2) * 0.08
        i = int(o * SR); lap[i:i + len(croak)] += croak
    return loopify(lap, 1.0)

@reg("ambience", "thunder", "Sấm (one-shot, dùng khi mưa bão)", 0.8)
def _():
    d = 4.0
    crack = hp(noise(0.3), 800) * perc(0.3, 5) * 0.6
    rumble = lp(brown(d), 200) * env(d, a=0.15, curve=2.5) * 1.5
    tt = t(d)
    rumble *= 0.6 + 0.4 * np.abs(np.sin(2 * np.pi * tt * 1.3))
    return reverb(mix((0, crack), (0.05, rumble)), 0.3, 2)[: int(d * SR)]

# ================================================================ Music stingers (short)
@reg("music", "stinger_morning", "Chuyển sang buổi sáng (gà gáy + nhạc ngắn)", 0.7)
def _():
    d = 1.3
    f0 = lambda tt: np.where(tt < 0.25, 500 + 400 * tt / 0.25, np.where(tt < 0.9, 900 - 50 * (tt - 0.25), 880 - 500 * (tt - 0.9)))
    rooster = formant_voice(d, f0, [(1000, 300, 1), (2300, 500, .6)], breath=0.2, vib=0.02) * env(d, a=0.05, s=0.7, curve=1, r=0.3) * 0.6
    melody = mix(*[(1.2 + i * 0.14, pluck(note(n), 0.6, 0.5)) for i, n in enumerate((72, 76, 79, 84))])
    return reverb(mix((0, rooster), (0, melody)), 0.35)

@reg("music", "stinger_night", "Chuyển sang buổi tối", 0.6)
def _():
    melody = mix(*[(i * 0.22, bell(note(n), 1.4) * 0.6) for i, n in enumerate((79, 76, 72, 67))])
    return reverb(melody, 0.45, 1.4)

# ---------------------------------------------------------------- render
def main():
    os.makedirs(TMP, exist_ok=True)
    manifest = {"version": 1, "generated": "2026-11-25", "license": "Procedurally generated for ValeMaker — free to use/modify (own work, CC0-equivalent)",
                "basePath": "assets/audio/", "formats": ["ogg", "mp3"], "categories": {}, "sounds": {}, "groups": {}}
    cat_bus = {"ui": "ui", "reward": "ui", "farming": "sfx", "player": "sfx", "fishing": "sfx", "building": "sfx",
               "animals": "sfx", "ambience": "ambience", "music": "music"}
    for s in SOUNDS:
        x = s["fn"]()
        x = np.asarray(x, dtype=float)
        if not s["loop"]:
            x = fade(x, 0.001, 0.02)
            # trim trailing silence
            thr = np.max(np.abs(x)) * 0.002
            nz = np.nonzero(np.abs(x) > thr)[0]
            if len(nz): x = x[: min(len(x), nz[-1] + int(0.03 * SR))]
            x = fade(x, 0.0, 0.02)
        x = norm(x, 0.89 if s["cat"] != "ambience" else 0.7)
        rel = f"{s['cat']}/{s['name']}"
        wav = os.path.join(TMP, s["name"] + ".wav")
        wavfile.write(wav, SR, (x * 32767).astype(np.int16))
        os.makedirs(os.path.join(OUT, s["cat"]), exist_ok=True)
        ogg = os.path.join(OUT, rel + ".ogg")
        mp3 = os.path.join(OUT, rel + ".mp3")
        q = "4" if s["cat"] == "ambience" else "5"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libvorbis", "-q:a", q, ogg], check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libmp3lame", "-q:a", "4", mp3], check=True)
        manifest["sounds"][s["name"]] = {
            "file": rel, "category": s["cat"], "bus": cat_bus[s["cat"]], "volume": s["volume"],
            "loop": s["loop"], "spatial": s["spatial"], "duration": round(len(x) / SR, 3), "desc": s["desc"]}
        if s["group"]:
            manifest["groups"].setdefault(s["group"], []).append(s["name"])
        manifest["categories"].setdefault(s["cat"], []).append(s["name"])
        print(f"{rel:40s} {len(x)/SR:6.2f}s")
    with open(os.path.join(OUT, "sounds.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(len(SOUNDS), "sounds")

if __name__ == "__main__":
    main()
