"""Usage: python make_icons.py "P:/Claude/Entraînements" """
from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent
S = 4
NAVY = (30, 44, 81)
IVORY = "#fff6df"
ORANGE = "#ff5f19"
LANCZOS = Image.Resampling.LANCZOS


def avatar(root):
    logo = Image.open(root / "public/logo.png").convert("RGBA")
    size = 1024 * S
    art = Image.new("RGBA", (size, size))
    ImageDraw.Draw(art).ellipse((0, 0, size-1, size-1), fill=IVORY)
    width = 686 * S
    shield = logo.resize((width, round(width * logo.height / logo.width)), LANCZOS)
    art.alpha_composite(shield, ((size-width)//2, 188*S))
    return art.resize((1024, 1024), LANCZOS)


def lettering(draw, words, center, size, spacing, italic=False):
    face = ImageFont.truetype("C:/Windows/Fonts/georgia" + ("i" if italic else "") + ".ttf", size*S)
    width = face.getlength(words) + spacing*S*(len(words)-1)
    x = center[0]*S - width/2
    for i, char in enumerate(words):
        offset = face.getlength(words[:i+1]) - face.getlength(char) + i*spacing*S
        draw.text((round(x+offset), center[1]*S), char, font=face,
                  anchor="ls", fill=ORANGE if char == "·" else IVORY)


def sword(draw, x, y):
    # Local coordinates from the guard. The two bevels share a central ridge.
    def poly(color, *points):
        draw.polygon([(round((x+a)*S), round((y+b)*S)) for a,b in points], fill=color)

    light, steel, dark = "#faf9ef", "#c5cfda", "#7989a2"
    poly(light, (0,-15), (515,-9), (707,-5), (805,0), (0,0))
    poly(steel, (0,0), (805,0), (707,5), (515,9), (0,15))
    poly(dark, (0,0), (730,0), (515,5), (0,10))
    poly("#acb9cb", (0,-9), (515,-5), (730,0), (0,0))
    poly(light, (0,-1), (721,0), (0,1))
    # Bound grip, with a steel collar at either end.
    poly(steel, (-162,-8), (-9,-11), (-9,11), (-162,8))
    poly("#111c35", (-150,-6), (-18,-9), (-18,9), (-150,6))
    for a in range(-149,-26,9):
        h = 6 + (a+149)/44
        poly("#8795ae", (a,-h), (a+2,-h), (a+9,h), (a+7,h))
    for a,h in [(-155,10), (-18,12)]:
        poly(light, (a,-h), (a+5,-h), (a+5,h), (a,h))
    # Wheel pommel with an enamel inset.
    for r,c in [(20, light), (17, dark), (15, steel), (12, NAVY)]:
        draw.ellipse(((x-175-r)*S,(y-r)*S,(x-175+r)*S,(y+r)*S),fill=c)
    poly(ORANGE, (-182,0), (-175,-8), (-168,0), (-175,8))
    # Mirrored, gently swept quillons with flared tips.
    for sign in (-1,1):
        def arm(c, *p):
            poly(c, *((a,sign*b) for a,b in p))
        arm(light, (-12,0), (-7,39), (-5,54), (-7,61), (9,65),
            (13,59), (6,48), (4,30), (8,13), (22,0))
        arm(steel, (-3,0), (-2,41), (4,63), (9,65), (13,59),
            (6,48), (4,30), (8,13), (22,0))
        arm(dark, (-6,56), (11,61), (10,63), (-6,58))
    poly(dark, (-10,0), (0,-13), (16,0), (0,13))
    poly(light, (-6,0), (0,-8), (10,0), (0,8))


def banner():
    art = Image.new("RGB", (1360*S,480*S), NAVY)
    d = ImageDraw.Draw(art)
    cx = 758
    for direction in (-1,1):
        d.polygon([((cx+direction*a)*S,b*S) for a,b in
                   [(0,57),(10,67),(0,77)]], fill=ORANGE)
        d.polygon([((cx+direction*a)*S,b*S) for a,b in
                   [(20,65.5),(164,67),(20,68.5)]], fill=ORANGE)
    lettering(d, "SALLE D'ARMES", (cx,184), 112, 5)
    sword(d, cx-305, 268)
    lettering(d, "Les Derniers Nés · entraînements", (cx,389), 48, 1, True)
    return art.resize((1360,480), LANCZOS)


def preview(cover, icon):
    panel = Image.new("RGB", (1360,640), "#232428")
    panel.paste(cover)
    ring = Image.new("RGBA",(256*S,256*S))
    ImageDraw.Draw(ring).ellipse((0,0,256*S-1,256*S-1),fill="#232428")
    ring.alpha_composite(icon.resize((232*S,232*S), LANCZOS),(12*S,12*S))
    badge = ring.resize((256,256), LANCZOS)
    panel.paste(badge,(32,352),badge)
    return panel


if __name__ == "__main__":
    icon = avatar(Path(sys.argv[1]))
    cover = banner()
    for name, result in [("bot-avatar",icon), ("bot-banner",cover),
                         ("preview-discord",preview(cover,icon))]:
        path = OUT / (name + ".png")
        result.save(path)
        with Image.open(path) as check:
            print(path.name, check.size)
            check.verify()

