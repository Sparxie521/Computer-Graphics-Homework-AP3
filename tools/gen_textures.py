#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen_textures.py —— AP3 场景的全部位图素材生成脚本（程序化生成，无外部素材）

生成到 ../textures/：
    floor_stone.png    地面石板（可平铺，4×4 块）
    wall_stone.png     庭院石墙（可平铺，4 行错缝砌块）
    crate_wood.png     木箱表面（木板 + 加固框 + 斜撑 + 铁角板）
    crate_normal.png   木箱切线空间法线贴图（由高度场求梯度得到）
    env_px/nx/py/ny/pz/nz.png   立方体天空盒 6 面（天空 + 太阳 + 远处地面）
    probe_px/nx/py/ny/pz/nz.png 反射探针 6 面（天空 + 一圈暖色石墙 + 地面，仅用于材质反射）

生成到 ../screenshots/：
    uv-unwrap.png      木箱的 UV 展开示意图（README 用）

所有噪声都是「整数频率正弦叠加」，因此在纹理边界上天然周期连续，可无缝平铺。
运行：python tools/gen_textures.py
（素材已生成并随仓库提交，正常使用项目不需要运行本脚本。）
"""

import os
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TEX = os.path.join(ROOT, "textures")
SHOT = os.path.join(ROOT, "screenshots")
os.makedirs(TEX, exist_ok=True)
os.makedirs(SHOT, exist_ok=True)

rng = np.random.default_rng(20261205)


# ----------------------------------------------------------------------------
# 基础工具
# ----------------------------------------------------------------------------

def tile_noise(w, h, comps=26, seed=1, fx_max=5, fy_max=5):
    """可无缝平铺的低频噪声：整数频率的正弦波随机叠加（周期 = 纹理尺寸）。"""
    r = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    out = np.zeros((h, w), np.float32)
    for _ in range(comps):
        fx = int(r.integers(-fx_max, fx_max + 1))
        fy = int(r.integers(-fy_max, fy_max + 1))
        if fx == 0 and fy == 0:
            fx = 1
        phase = r.uniform(0, 2 * math.pi)
        amp = r.uniform(0.4, 1.0) / (1.0 + 0.6 * (abs(fx) + abs(fy)))
        out += amp * np.sin(2 * math.pi * (fx * xx / w + fy * yy / h) + phase)
    out -= out.min()
    out /= max(out.max(), 1e-6)
    return out


def hash01(a, b, c=0):
    """确定性伪随机：由格点坐标得到 [0,1) 的值。"""
    v = math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453
    return v - math.floor(v)


def to_img(arr):
    return Image.fromarray(np.clip(arr * 255.0, 0, 255).astype(np.uint8), "RGB")


def save(img, name):
    path = os.path.join(TEX, name)
    img.save(path, optimize=True)
    print("  wrote", path, img.size)


# ----------------------------------------------------------------------------
# 1. 地面石板
# ----------------------------------------------------------------------------

def make_floor(size=1024, tiles=4):
    n = size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    tile = size // tiles
    tx = (xx // tile).astype(np.int32)
    ty = (yy // tile).astype(np.int32)

    # 每块石板的基色（暖灰米色，冷暖差异克制）
    base = np.zeros((n, n, 3), np.float32)
    for j in range(tiles):
        for i in range(tiles):
            h = hash01(i, j, 7)
            h2 = hash01(i, j, 13)
            col = np.array([0.55 + 0.06 * h, 0.52 + 0.05 * h, 0.48 + 0.04 * h2])
            sel = (tx == i) & (ty == j)
            base[sel] = col

    # 石板内部的凹凸 / 斑驳
    coarse = tile_noise(n, n, comps=18, seed=11, fx_max=4, fy_max=4)
    fine = tile_noise(n, n, comps=70, seed=23, fx_max=90, fy_max=90)
    shade = 0.86 + 0.18 * coarse + 0.14 * (fine - 0.5)
    base *= shade[..., None]

    # 石板边缘的倒角（越靠边越暗）
    fx = (xx % tile) / tile
    fy = (yy % tile) / tile
    edge = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy))
    bevel = 0.72 + 0.28 * np.clip(edge / 0.09, 0, 1)          # 边缘 0.72 → 内部 1.0
    base *= bevel[..., None]

    # 灰缝（宽 5px，深灰褐色）
    gap = 5
    mx = (xx % tile) < gap
    my = (yy % tile) < gap
    mortar = mx | my
    grout_col = np.array([0.26, 0.25, 0.23], np.float32)
    grout_shade = 0.85 + 0.3 * fine
    base[mortar] = grout_col * grout_shade[mortar][:, None]

    # 深色污渍 / 苔痕：低频噪声高值处轻微偏绿并压暗
    stain = np.clip(coarse - 0.62, 0, 1) * 2.2
    base[..., 1] += 0.025 * stain
    base[..., 0] -= 0.02 * stain
    base *= (1.0 - 0.14 * stain)[..., None]

    # 细小砂粒
    speck = rng.random((n, n)) < 0.0012
    base[speck] *= 0.62
    speck2 = rng.random((n, n)) < 0.0006
    base[speck2] = np.minimum(base[speck2] + 0.12, 1.0)

    return to_img(base)


# ----------------------------------------------------------------------------
# 2. 石墙（错缝砌块，横向可无缝）
# ----------------------------------------------------------------------------

def make_wall(size=1024):
    n = size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    rows = 4
    bh = n // rows                # 256
    bw = 256                      # 每行 4 块，奇数行错开半块
    base = np.zeros((n, n, 3), np.float32)

    for r in range(rows):
        offset = (bw // 2) if (r % 2) else 0
        xo = (xx + offset)
        bi = (xo // bw).astype(np.int32) % (n // bw)
        sel = (yy >= r * bh) & (yy < (r + 1) * bh)
        # 逐块颜色（在行内循环，因此纹理左右边界同块、无缝）
        for b in range(n // bw):
            h = hash01(b, r, 31)
            h2 = hash01(b, r, 41)
            col = np.array([0.60 + 0.06 * h, 0.57 + 0.05 * h, 0.52 + 0.05 * h2])
            m = sel & (bi == b)
            base[m] = col

    # 石面斑驳
    coarse = tile_noise(n, n, comps=20, seed=51, fx_max=5, fy_max=5)
    fine = tile_noise(n, n, comps=80, seed=57, fx_max=80, fy_max=80)
    base *= (0.84 + 0.20 * coarse)[..., None]
    base *= (0.93 + 0.12 * (fine - 0.5))[..., None]

    # 砌缝：行缝与每块之间的竖缝（竖缝位置随行错开）
    gap = 6
    rowline = (yy % bh) < gap
    xoff = np.where(((yy // bh).astype(np.int32) % 2) == 0, 0.0, bw / 2.0)
    vline = ((xx + xoff) % bw) < gap
    mortar = rowline | vline
    base[mortar] = np.array([0.30, 0.29, 0.27]) * (0.85 + 0.3 * fine[mortar])[:, None]

    # 缝下阴影：缝正下方 4px 压暗，制造深度感
    below = ((yy % bh) >= gap) & ((yy % bh) < gap + 5)
    base[below] *= 0.86

    # 风化：低频噪声处压暗 + 些许暖色
    wear = np.clip(coarse - 0.6, 0, 1) * 2.2
    base *= (1.0 - 0.22 * wear)[..., None]
    base[..., 0] += 0.035 * wear

    # 少量竖向水渍
    water = tile_noise(n, n, comps=10, seed=77, fx_max=24, fy_max=1)
    streak = np.clip(water - 0.72, 0, 1) * 2.5
    base *= (1.0 - 0.10 * streak)[..., None]

    return to_img(base)


# ----------------------------------------------------------------------------
# 3. 木箱（颜色 + 高度场 → 法线贴图）
# ----------------------------------------------------------------------------

def make_crate(size=512, normal_strength=9.0):
    n = size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    grain = np.sin((xx * 0.11 + 3.0 * np.sin(yy * 0.013))) * 0.5 + 0.5
    grain2 = np.sin((xx * 0.041 + 7.0 * np.sin(yy * 0.007 + 1.7))) * 0.5 + 0.5
    wood = np.zeros((n, n, 3), np.float32)
    wood[..., 0] = 0.50 + 0.10 * grain
    wood[..., 1] = 0.34 + 0.08 * grain
    wood[..., 2] = 0.19 + 0.05 * grain
    wood *= (0.86 + 0.16 * grain2)[..., None]

    img = Image.fromarray(np.clip(wood * 255, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(img)
    H = Image.new("L", (n, n), 128)          # 高度场：亮 = 凸起
    hd = ImageDraw.Draw(H)

    frame = 66
    planks = 5
    pw = n / planks

    # ---- 竖向木板 + 板缝 ----
    for i in range(planks):
        x0 = int(i * pw)
        x1 = int(x0 + pw)
        tone = 0.86 + 0.26 * hash01(i, 0, 3)
        for k in range(6):                    # 靠缝的两侧压暗，做出板面微弧
            a = int(26 * (1 - k / 8.0))
            d.line([(x0 + 3 + k, 0), (x0 + 3 + k, n)], fill=(a + 18, a + 10, a + 4), width=1)
            d.line([(x1 - 4 - k, 0), (x1 - 4 - k, n)], fill=(a + 18, a + 10, a + 4), width=1)
        # 板缝（深色凹槽）
        d.line([(x0, 0), (x0, n)], fill=(30, 20, 12), width=5)
        hd.line([(x0, 0), (x0, n)], fill=30, width=6)
        # 板面哑光过渡
        if tone != 1.0:
            pass

    # ---- 斜撑（在框下面，先画）----
    brace = 54
    pts = [(frame - 10, n - frame + 10), (frame + brace - 10, n - frame + 10),
           (n - frame + 10, frame + brace - 10), (n - frame + 10, frame - 10)]
    d.polygon(pts, fill=(86, 55, 30))
    hd.polygon(pts, fill=200)
    d.line([pts[0], pts[3]], fill=(64, 40, 22), width=3)
    d.line([pts[1], pts[2]], fill=(108, 72, 40), width=2)

    # ---- 外框（上下横板 + 左右竖板，压在斜撑上）----
    frame_col = (74, 47, 26)
    hi_col = (118, 78, 42)
    lo_col = (42, 26, 14)
    for rect in ([0, 0, n - 1, frame], [0, n - 1 - frame, n - 1, n - 1],
                 [0, 0, frame, n - 1], [n - 1 - frame, 0, n - 1, n - 1]):
        d.rectangle(rect, fill=frame_col)
        hd.rectangle(rect, fill=188)
    # 框的内边缘：上/左高光，下/右阴影
    d.line([(0, frame), (n - 1, frame)], fill=lo_col, width=4)
    d.line([(0, frame + 4), (n - 1, frame + 4)], fill=hi_col, width=1)
    d.line([(frame, 0), (frame, n - 1)], fill=lo_col, width=4)
    d.line([(frame + 4, 0), (frame + 4, n - 1)], fill=hi_col, width=1)
    d.line([(0, n - 1 - frame), (n - 1, n - 1 - frame)], fill=lo_col, width=4)
    d.line([(0, n - 1 - frame - 4), (n - 1, n - 1 - frame - 4)], fill=hi_col, width=1)
    d.line([(n - 1 - frame, 0), (n - 1 - frame, n - 1)], fill=lo_col, width=4)
    d.line([(n - 1 - frame - 4, 0), (n - 1 - frame - 4, n - 1)], fill=hi_col, width=1)

    # ---- 钉子（框上）----
    for (nx, ny) in ((frame / 2, frame / 2), (n - frame / 2, frame / 2),
                     (frame / 2, n - frame / 2), (n - frame / 2, n - frame / 2),
                     (n / 2, frame / 2), (n / 2, n - frame / 2)):
        r = 4
        d.ellipse([nx - r, ny - r, nx + r, ny + r], fill=(105, 100, 92))
        d.ellipse([nx - r + 1, ny - r + 1, nx + r - 2, ny + r - 2], fill=(186, 181, 170))
        hd.ellipse([nx - r, ny - r, nx + r, ny + r], fill=238)

    # ---- 木纹 / 磨损整体叠加（标量，铁件稍后再画以免被木色污染）----
    arr = np.asarray(img).astype(np.float32) / 255.0
    streak = grain * 0.09 + grain2 * 0.06
    arr *= (0.94 + streak[..., None])
    wear = tile_noise(n, n, comps=22, seed=91, fx_max=28, fy_max=28)
    arr *= (0.92 + 0.13 * wear)[..., None]
    arr = np.clip(arr, 0, 1)

    # ---- 铁角板 + 铆钉（放在最后，保留金属灰）----
    img = Image.fromarray((arr * 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(img)
    for (cx, cy, sx, sy) in ((0, 0, 1, 1), (n, 0, -1, 1), (0, n, 1, -1), (n, n, -1, -1)):
        p = [(cx, cy), (cx + sx * 104, cy), (cx + sx * 104, cy + sy * 34),
             (cx + sx * 34, cy + sy * 34), (cx + sx * 34, cy + sy * 104), (cx, cy + sy * 104)]
        d.polygon(p, fill=(60, 62, 66))
        d.line([p[0], p[1]], fill=(108, 110, 116), width=2)
        d.line([p[1], p[2]], fill=(38, 39, 42), width=2)
        hd.polygon(p, fill=238)
        for (px, py) in ((cx + sx * 18, cy + sy * 18), (cx + sx * 82, cy + sy * 18),
                         (cx + sx * 18, cy + sy * 82)):
            r = 5
            d.ellipse([px - r, py - r, px + r, py + r], fill=(130, 132, 137))
            d.ellipse([px - r + 1, py - r + 1, px + r - 2, py + r - 2], fill=(178, 180, 184))
            hd.ellipse([px - r, py - r, px + r, py + r], fill=254)

    # ---- 高度 → 法线（切线空间：+u 向右，+v 向上）----
    hm = np.asarray(H).astype(np.float32) / 255.0
    # 叠加木板微凸 + 手刨木纹起伏，让法线贴图在平整板面上也有可见的凹凸
    xx2 = np.arange(n, dtype=np.float32)[None, :]
    yy2 = np.arange(n, dtype=np.float32)[:, None]
    plank_u = ((xx2 % pw) / pw) * 2.0 - 1.0
    wave = (0.10 * np.sin(3.0 * np.pi * plank_u) +
            0.030 * np.sin(xx2 * 0.45 + 1.5 * np.sin(yy2 * 0.02)) +
            0.025 * (grain - 0.5))
    finish_h = 0.5 + wave
    hm = np.clip(hm * 0.55 + finish_h * 0.45, 0, 1)
    for _ in range(2):                        # 轻模糊，避免阶梯
        hm = (hm + np.roll(hm, 1, 0) + np.roll(hm, -1, 0) +
              np.roll(hm, 1, 1) + np.roll(hm, -1, 1)) / 5.0
    dh_di, dh_dj = np.gradient(hm)            # i = 行（向下），j = 列（向右）
    nx = -dh_dj * normal_strength
    ny = dh_di * normal_strength              # v 轴向上 → 行向下要取反
    nz = np.ones_like(hm)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    normal = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
    normal_img = Image.fromarray(((normal * 0.5 + 0.5) * 255).astype(np.uint8), "RGB")

    return img, normal_img, Image.fromarray((hm * 255).astype(np.uint8), "L")


# ----------------------------------------------------------------------------
# 4. 立方体环境贴图（按方向函数生成，六个面天然无缝）
# ----------------------------------------------------------------------------

def make_env(size=512, sun_az=-58.0, sun_el=45.0, probe=False, prefix='env'):
    # 场景太阳方向（与 config.js 中的默认值保持一致）
    sa, se = math.radians(sun_az), math.radians(sun_el)
    sun = np.array([math.sin(sa) * math.cos(se), math.sin(se), math.cos(sa) * math.cos(se)])

    zenith = np.array([0.16, 0.30, 0.60], np.float32)
    horizon = np.array([0.72, 0.80, 0.90], np.float32)
    ground_hi = np.array([0.42, 0.37, 0.30], np.float32)
    ground_lo = np.array([0.16, 0.14, 0.12], np.float32)
    wall_col = np.array([0.72, 0.63, 0.50], np.float32)

    def shade(d):
        # d: (..., 3) 单位方向
        y = d[..., 1]
        up = np.clip(y, 0, 1)
        sky = horizon[None, :] * (1 - up[..., None] ** 0.45) + zenith[None, :] * (up[..., None] ** 0.45)
        # 地平线附近的暖色散射
        glow_band = np.exp(-(y / 0.16) ** 2) * 0.22
        sky = sky + np.array([0.30, 0.20, 0.10], np.float32)[None, :] * glow_band[..., None]

        # 云：3 个八度的"正弦 fbm"，方向采样，无极点问题
        n = (np.sin(3.1 * d[..., 0] + 1.7) * np.sin(2.3 * d[..., 1] + 0.4) * np.sin(2.9 * d[..., 2] + 2.2) +
             0.55 * np.sin(6.7 * d[..., 0] + 0.2) * np.sin(5.1 * d[..., 1] + 1.1) * np.sin(4.3 * d[..., 2] + 0.9) +
             0.30 * np.sin(11.3 * d[..., 0] + 2.4) * np.sin(9.7 * d[..., 1] + 0.7) * np.sin(10.1 * d[..., 2] + 1.9))
        n = 0.5 + 0.24 * n
        cloud = np.clip((n - 0.52) / 0.30, 0, 1) ** 1.4
        cloud *= np.clip((y - 0.03) / 0.18, 0, 1) * (1 - np.clip((y - 0.55) / 0.35, 0, 1) * 0.7)
        sky = sky * (1 - 0.55 * cloud[..., None]) + np.array([0.86, 0.88, 0.92], np.float32)[None, :] * (0.55 * cloud[..., None])

        # 太阳盘 + 两层辉光
        cosang = np.clip(d @ sun, -1, 1)
        disc = np.clip((cosang - 0.99965) / 0.00035, 0, 1) ** 2
        glow1 = np.clip(cosang, 0, 1) ** 512 * 0.35
        glow2 = np.clip(cosang, 0, 1) ** 24 * 0.07
        sky = sky + np.array([1.0, 0.86, 0.62], np.float32)[None, :] * (disc * 1.6 + glow1 + glow2)[..., None]

        # 地面（含地平线渐变与轻微起伏）
        down = np.clip(-y, 0, 1)
        ground = ground_hi[None, :] * (1 - down[..., None] ** 0.55) + ground_lo[None, :] * (down[..., None] ** 0.55)
        mott = 0.92 + 0.16 * (np.sin(7.0 * d[..., 0] + 1.0) * np.sin(6.0 * d[..., 2] + 0.5))
        ground = ground * mott[..., None]

        # 远处围墙带：让环境贴图里出现一圈石墙，反射到金球上才是"金色金属"而不是暗色天空
        az = np.arctan2(d[..., 0], d[..., 2])
        wall_top = 0.34 + 0.035 * np.sin(1.6 * az + 0.5) + 0.012 * np.sin(4.7 * az + 1.9)
        wall_m = np.clip((wall_top - y) / 0.012, 0, 1) * np.clip((y + 0.02) / 0.02, 0, 1) * (0.94 if probe else 0.0)
        # 砌块缝（方位角方向 40 格、高度方向 12 行）
        mu = (az / (2 * math.pi) * 40.0) % 1.0
        mv = (y / 0.28) % 1.0
        seam = ((mu < 0.055) | (mv < 0.10)).astype(np.float32)
        sunSide = 0.78 + 0.26 * np.cos(az - math.radians(sun_az))
        wall = wall_col[None, None, :] * (sunSide[..., None] * (1.0 - 0.20 * seam[..., None]))
        # 墙顶压顶石高光
        wall = wall + np.array([0.18, 0.15, 0.11], np.float32)[None, None, :] * \
            np.exp(-((y - wall_top) / 0.012) ** 2)[..., None] * 0.6
        sky = sky * (1 - 0.92 * wall_m[..., None]) + wall * (0.92 * wall_m[..., None])

        # 地平线附近让地面过渡到雾色（远处的空气透视），避免一条生硬的地面色带
        haze = np.array([0.66, 0.72, 0.78], np.float32)
        haze_m = np.exp(-((y[..., None] + 0.02) / 0.13) ** 2) * 0.75
        ground = ground * (1 - haze_m) + haze[None, None, :] * haze_m

        # 地平线处融合
        blend = np.clip((y + 0.035) / 0.07, 0, 1)[..., None]
        col = ground * (1 - blend) + sky * blend
        return np.clip(col, 0, 1)

    faces = {
        "px": lambda u, v: np.stack([np.ones_like(u), -v, -u], axis=-1),
        "nx": lambda u, v: np.stack([-np.ones_like(u), -v, u], axis=-1),
        "py": lambda u, v: np.stack([u, np.ones_like(u), v], axis=-1),
        "ny": lambda u, v: np.stack([u, -np.ones_like(u), -v], axis=-1),
        "pz": lambda u, v: np.stack([u, -v, np.ones_like(u)], axis=-1),
        "nz": lambda u, v: np.stack([-u, -v, -np.ones_like(u)], axis=-1),
    }

    out = {}
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = (xx + 0.5) / size * 2 - 1
    v = (yy + 0.5) / size * 2 - 1
    for name, fn in faces.items():
        d = fn(u, v)
        d = d / np.linalg.norm(d, axis=-1, keepdims=True)
        col = shade(d)
        img = Image.fromarray((col * 255).astype(np.uint8), "RGB")
        out[name] = img
        save(img, "%s_%s.png" % (prefix, name))

    # 拼一张 3×2 的预览图（不参与运行，便于检查）
    prev = Image.new("RGB", (size * 3, size * 2))
    order = ["px", "nx", "py", "ny", "pz", "nz"]
    for i, name in enumerate(order):
        prev.paste(out[name], ((i % 3) * size, (i // 3) * size))
    prev.save(os.path.join(TEX, "_%s_preview.png" % prefix), optimize=True)
    return out


# ----------------------------------------------------------------------------
# 5. UV 展开示意图（README 用）
# ----------------------------------------------------------------------------

def font(size, bold=False):
    for name in (("msyhbd.ttc" if bold else "msyh.ttc"), "msyh.ttc", "simhei.ttf"):
        path = os.path.join("C:\\Windows\\Fonts", name)
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def make_uv_diagram(crate_img, size=(1400, 820)):
    W, H = size
    bg = (16, 22, 30)
    fg = (224, 232, 242)
    dim = (140, 156, 176)
    accent = (255, 179, 71)
    c2 = (79, 195, 247)
    img = Image.new("RGB", size, bg)
    d = ImageDraw.Draw(img)
    f20 = font(20)
    f18 = font(18)
    f16 = font(16)
    fb26 = font(26, True)

    d.text((40, 28), "木箱的 UV 展开（纹理坐标 → 纹理像素）", font=fb26, fill=fg)

    # ---- 左：立方体展开网（十字） ----
    cell = 150
    ox, oy = 110, 110
    crate_t = crate_img.resize((cell, cell), Image.LANCZOS)
    # 展开后每个面在纹理里都是 0..1 的同一张图（本项目的简化约定）
    layout = {
        "上 (+Y)":  (1, 0),
        "左 (-X)":  (0, 1),
        "前 (+Z)":  (1, 1),
        "右 (+X)":  (2, 1),
        "后 (-Z)":  (3, 1),
        "下 (-Y)":  (1, 2),
    }
    for label, (cx, cy) in layout.items():
        x, y = ox + cx * cell, oy + cy * cell
        img.paste(crate_t, (x, y))
        d.rectangle([x, y, x + cell - 1, y + cell - 1], outline=(90, 104, 122), width=2)
        tw = d.textlength(label, font=f16)
        d.rectangle([x + cell / 2 - tw / 2 - 6, y + cell / 2 - 13,
                     x + cell / 2 + tw / 2 + 6, y + cell / 2 + 13], fill=(10, 14, 20))
        d.text((x + cell / 2 - tw / 2, y + cell / 2 - 11), label, font=f16, fill=fg)

    # 前脸上的 UV 轴
    fx, fy = ox + cell, oy + cell
    d.line([(fx + 14, fy + cell - 18), (fx + cell - 18, fy + cell - 18)], fill=accent, width=3)
    d.polygon([(fx + cell - 18, fy + cell - 24), (fx + cell - 6, fy + cell - 18),
               (fx + cell - 18, fy + cell - 12)], fill=accent)
    d.text((fx + cell - 26, fy + cell - 52), "u", font=f18, fill=accent)
    d.line([(fx + 16, fy + cell - 14), (fx + 16, fy + 18)], fill=c2, width=3)
    d.polygon([(fx + 10, fy + 18), (fx + 16, fy + 5), (fx + 22, fy + 18)], fill=c2)
    d.text((fx + 22, fy + 20), "v", font=f18, fill=c2)

    d.text((ox - 60, oy + 3 * cell + 26),
           "立方体展开成 6 个正方形；本项目 6 个面共用同一张 512×512 木箱纹理，\n"
           "每个面的 4 个顶点依次给出 (0,0) (1,0) (1,1) (0,1)。",
           font=f16, fill=dim, spacing=6)

    # ---- 右：纹理与数据流 ----
    rx = 840
    d.text((rx, 96), "一张 2D 纹理（512×512）", font=f20, fill=fg)
    timg = crate_img.resize((300, 300), Image.LANCZOS)
    img.paste(timg, (rx, 130))
    d.rectangle([rx, 130, rx + 300, 430], outline=(90, 104, 122), width=2)
    # UV 坐标系（左下角为原点）
    d.line([(rx + 8, 430 - 8), (rx + 300 - 8, 430 - 8)], fill=accent, width=3)
    d.polygon([(rx + 300 - 8, 430 - 14), (rx + 300 + 4, 430 - 8), (rx + 300 - 8, 430 - 2)], fill=accent)
    d.text((rx + 302, 408), "u", font=f18, fill=accent)
    d.line([(rx + 8, 430 - 8), (rx + 8, 130 + 8)], fill=c2, width=3)
    d.polygon([(rx + 2, 130 + 8), (rx + 8, 130 - 4), (rx + 14, 130 + 8)], fill=c2)
    d.text((rx + 14, 128), "v", font=f18, fill=c2)
    d.text((rx + 6, 438), "(0,0)", font=font(14), fill=dim)
    d.text((rx + 248, 112), "(1,1)", font=font(14), fill=dim)

    # 数据流框
    steps = [
        ("顶点属性  aTexCoord", "(u, v) ∈ [0,1]²"),
        ("顶点着色器  vUV = aTexCoord", "插值到每个片元"),
        ("片元着色器  texture(uTex, vUV)", "双线性过滤 → RGBA"),
        ("片元颜色  base = tex.rgb", "再乘 Phong 光照"),
    ]
    by = 500
    for i, (t1, t2) in enumerate(steps):
        y = by + i * 58
        d.rounded_rectangle([rx - 4, y, rx + 430, y + 46], radius=8,
                            fill=(24, 32, 44), outline=(52, 66, 86), width=1)
        d.text((rx + 12, y + 5), t1, font=f16, fill=fg)
        d.text((rx + 12, y + 24), t2, font=font(13), fill=dim)
        if i < len(steps) - 1:
            d.line([(rx + 40, y + 46), (rx + 40, y + 58)], fill=accent, width=2)
            d.polygon([(rx + 36, y + 54), (rx + 40, y + 60), (rx + 44, y + 54)], fill=accent)

    # 左侧到右侧的箭头
    d.line([(720, 452), (828, 452)], fill=accent, width=3)
    d.polygon([(822, 445), (836, 452), (822, 459)], fill=accent)
    d.text((716, 424), "采样", font=f16, fill=accent)

    img.save(os.path.join(SHOT, "uv-unwrap.png"), optimize=True)
    print("  wrote", os.path.join(SHOT, "uv-unwrap.png"))


def main():
    print("生成地面…")
    save(make_floor(1024, 4), "floor_stone.png")
    print("生成石墙…")
    save(make_wall(1024), "wall_stone.png")
    print("生成木箱与法线贴图…")
    crate, normal, height = make_crate(512)
    save(crate, "crate_wood.png")
    save(normal, "crate_normal.png")
    print("生成环境立方体贴图（天空盒 + 反射探针）…")
    make_env(512, probe=False, prefix='env')
    make_env(512, probe=True, prefix='probe')
    print("生成 UV 示意图…")
    make_uv_diagram(crate)


if __name__ == "__main__":
    main()
