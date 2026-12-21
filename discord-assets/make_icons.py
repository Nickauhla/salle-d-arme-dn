import math, sys, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

root = sys.argv[1]
out = os.path.join(root, "discord-assets")
os.makedirs(out, exist_ok=True)
logo = Image.open(os.path.join(root, "public/logo.png")).convert("RGBA")

NAVY = (30, 44, 81)
DARK = (16, 22, 42)
ORANGE = logo.getpixel((150, 100))[:3]
STEEL = (214, 220, 230)
STEEL_D = (150, 160, 178)
GRIP = (20, 20, 22)
S = 4  # supersampling


def sword(draw, cx, cy, ang, L, w):
    """Longsword centered at (cx,cy), pointing along ang (tip side)."""
    ux, uy = math.cos(ang), math.sin(ang)
    vx, vy = -uy, ux
    P = lambda a, b: (cx + ux * a + vx * b, cy + uy * a + vy * b)
    h = L / 2
    g0 = -h + L * 0.27  # crossguard position
    # blade
    draw.polygon([P(g0, -w / 2), P(h - w * 1.6, -w / 2), P(h, 0), P(h - w * 1.6, w / 2), P(g0, w / 2)], fill=STEEL)
    draw.polygon([P(g0, 0), P(h - w * 1.6, 0), P(h, 0), P(h - w * 1.6, w / 2), P(g0, w / 2)], fill=STEEL_D)
    draw.line([P(g0 + w, 0), P(h - w * 3, 0)], fill=(110, 120, 140), width=max(1, int(w * 0.18)))
    # grip
    draw.polygon([P(-h + L * 0.05, -w * 0.32), P(g0, -w * 0.32), P(g0, w * 0.32), P(-h + L * 0.05, w * 0.32)], fill=GRIP)
    for k in range(1, 6):  # leather wraps
        a = -h + L * 0.05 + (g0 + h - L * 0.05) * k / 6
        draw.line([P(a, -w * 0.32), P(a + w * 0.25, w * 0.32)], fill=ORANGE, width=max(1, int(w * 0.12)))
    # crossguard
    cg = w * 2.6
    draw.polygon([P(g0 - w * 0.22, -cg), P(g0 + w * 0.22, -cg), P(g0 + w * 0.22, cg), P(g0 - w * 0.22, cg)], fill=STEEL_D)
    for s in (-1, 1):
        px, py = P(g0, s * cg)
        draw.ellipse([px - w * 0.38, py - w * 0.38, px + w * 0.38, py + w * 0.38], fill=STEEL)
    # pommel
    px, py = P(-h + L * 0.03, 0)
    r = w * 0.62
    draw.ellipse([px - r, py - r, px + r, py + r], fill=STEEL)
    draw.ellipse([px - r * 0.45, py - r * 0.45, px + r * 0.45, py + r * 0.45], fill=ORANGE)


def crossed_swords(draw, cx, cy, L, w):
    sword(draw, cx, cy, math.radians(-50), L, w)   # tip up-right
    sword(draw, cx, cy, math.radians(-130), L, w)  # tip up-left


def paste_shield(img, cx, cy, height):
    sh = logo.resize((round(logo.width * height / logo.height), round(height)), Image.LANCZOS)
    # soft shadow so the shield detaches from the swords
    a = sh.split()[3].point(lambda v: v * 0.55)
    shadow = Image.new("RGBA", sh.size, (0, 0, 0, 0)); shadow.putalpha(a)
    pad = int(height * 0.08)
    sbig = Image.new("RGBA", (sh.width + 2 * pad, sh.height + 2 * pad), (0, 0, 0, 0))
    sbig.paste(shadow, (pad, pad))
    sbig = sbig.filter(ImageFilter.GaussianBlur(height * 0.025))
    x, y = round(cx - sh.width / 2), round(cy - sh.height / 2)
    img.alpha_composite(sbig, (x - pad, y - pad + int(height * 0.02)))
    # thin orange outline
    outline = Image.new("RGBA", sh.size, ORANGE + (0,))
    o = sh.split()[3].filter(ImageFilter.MaxFilter(17 if height > 1500 else 9))
    ring = Image.new("RGBA", (sh.width, sh.height), ORANGE + (255,)); ring.putalpha(o)
    img.alpha_composite(ring, (x, y))
    img.alpha_composite(sh, (x, y))


def radial_bg(size, c_in, c_out):
    W, H = size
    bg = Image.new("RGB", size, c_out)
    m = Image.radial_gradient("L").resize((W, H))
    return Image.composite(Image.new("RGB", size, c_out), Image.new("RGB", size, c_in), m).convert("RGBA")


# ---------- avatar 1024 ----------
N = 1024
img = radial_bg((N * S, N * S), NAVY, DARK)
d = ImageDraw.Draw(img)
crossed_swords(d, N * S / 2, N * S * 0.50, N * S * 0.96, N * S * 0.048)
paste_shield(img, N * S / 2, N * S * 0.51, N * S * 0.52)
avatar = img.resize((N, N), Image.LANCZOS)
avatar.save(os.path.join(out, "bot-avatar.png"))

# ---------- banner 1360x480 (Discord 680x240 @2x) ----------
W, H = 1360, 480
img = radial_bg((W * S, H * S), NAVY, DARK)
d = ImageDraw.Draw(img)
# orange bend, same direction as the shield's
bw = H * S * 0.42
x0 = W * S * 0.50
d.polygon([(x0, -10), (x0 + bw * 1.3, -10), (x0 + bw * 1.3 + H * S * 1.1, H * S + 10), (x0 + H * S * 1.1, H * S + 10)], fill=ORANGE + (255,))
# emblem on the right (left-bottom is covered by the avatar in Discord)
ex, ey = W * S * 0.80, H * S * 0.50
crossed_swords(d, ex, ey, H * S * 1.05, H * S * 0.05)
paste_shield(img, ex, ey + H * S * 0.01, H * S * 0.52)
# title
f1 = ImageFont.truetype("C:/Windows/Fonts/constanb.ttf", int(H * S * 0.155))
f2 = ImageFont.truetype("C:/Windows/Fonts/constani.ttf", int(H * S * 0.085))
tx, ty = W * S * 0.045, H * S * 0.20
for txt, f, yy, col in [("SALLE D'ARMES", f1, ty, (245, 240, 232)), ("Les Derniers Nés · entraînements", f2, ty + H * S * 0.20, (245, 240, 232))]:
    d.text((tx + S * 4, yy + S * 4), txt, font=f, fill=(0, 0, 0, 150))
    d.text((tx, yy), txt, font=f, fill=col)
banner = img.resize((W, H), Image.LANCZOS)
banner.save(os.path.join(out, "bot-banner.png"))

# preview: banner + circular avatar as Discord shows it
prev = banner.copy()
av = avatar.resize((200, 200), Image.LANCZOS)
mask = Image.new("L", (200, 200), 0); ImageDraw.Draw(mask).ellipse([0, 0, 199, 199], fill=255)
canvas = Image.new("RGBA", (W, H + 140), (49, 51, 56, 255)); canvas.paste(prev, (0, 0))
ImageDraw.Draw(canvas).ellipse([32, H - 112, 32 + 224, H + 112], fill=(49, 51, 56))
canvas.paste(av, (44, H - 100), mask)
canvas.save(os.path.join(out, "preview-discord.png"))
print("ok", ORANGE)
