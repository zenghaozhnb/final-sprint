"""Generate the PWA icons, favicon and social preview from one visual language."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
PUBLIC.mkdir(exist_ok=True)
FONTS = Path("C:/Windows/Fonts")

PINE_TOP = (31, 88, 73)
PINE_BOTTOM = (14, 46, 38)
PINE = (21, 63, 53)
CREAM = (255, 248, 234)
CREAM_DARK = (231, 220, 197)
HONEY = (237, 165, 95)
HONEY_LIGHT = (255, 226, 190)
PAPER = (245, 241, 232)
INK = (30, 43, 37)
MUTED = (103, 118, 110)
LINE = (224, 216, 199)


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    for candidate in (FONTS / name, FONTS / "msyh.ttc", FONTS / "simhei.ttf"):
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default()


def vertical_gradient(width: int, height: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    image = Image.new("RGBA", (width, height))
    pixels = image.load()
    for y in range(height):
        ratio = y / max(1, height - 1)
        color = tuple(round(top[i] + (bottom[i] - top[i]) * ratio) for i in range(3)) + (255,)
        for x in range(width):
            pixels[x, y] = color
    return image


def draw_book(canvas: Image.Image, box: tuple[int, int, int, int]) -> None:
    """Draw the open-book + ribbon mark inside box=(x, y, width, height)."""
    bx, by, bw, bh = box
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    def p(x: float, y: float) -> tuple[float, float]:
        return bx + x * bw / 512, by + y * bh / 512

    def pts(values: list[tuple[float, float]]) -> list[tuple[float, float]]:
        return [p(x, y) for x, y in values]

    # soft shadow + pages
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.polygon(pts([(110, 183), (250, 214), (256, 394), (114, 356)]), fill=(0, 15, 12, 90))
    sd.polygon(pts([(264, 214), (402, 183), (400, 356), (256, 394)]), fill=(0, 15, 12, 90))
    shadow = shadow.filter(ImageFilter.GaussianBlur(bw * 0.022))
    canvas.alpha_composite(shadow)
    draw = ImageDraw.Draw(layer)

    draw.polygon(pts([(98, 158), (248, 192), (248, 376), (104, 338)]), fill=CREAM)
    draw.polygon(pts([(264, 192), (414, 158), (408, 338), (264, 376)]), fill=CREAM)
    draw.polygon(pts([(248, 192), (256, 198), (256, 384), (248, 376)]), fill=CREAM_DARK)
    draw.polygon(pts([(256, 198), (264, 192), (264, 376), (256, 384)]), fill=(214, 201, 176))

    # page lines
    line_color = (67, 99, 86)
    for start, end in [((131, 222), (220, 243)), ((131, 260), (220, 281)), ((131, 298), (195, 313))]:
        draw.line([p(*start), p(*end)], fill=line_color, width=max(3, round(bw * 0.017)))
    for start, end in [((288, 243), (343, 230)), ((288, 281), (343, 268)), ((288, 319), (335, 308))]:
        draw.line([p(*start), p(*end)], fill=line_color, width=max(3, round(bw * 0.017)))

    # apricot bookmark ribbon
    draw.polygon(pts([(357, 172), (401, 164), (404, 254), (384, 236), (361, 265)]), fill=HONEY)
    draw.polygon(pts([(357, 172), (364, 171), (368, 261), (361, 265)]), fill=(224, 144, 73))
    canvas.alpha_composite(layer)


def make_icon(size: int, *, rounded: bool, inset: float = 1.0) -> Image.Image:
    scale = 3
    work = size * scale
    base = vertical_gradient(work, work, PINE_TOP, PINE_BOTTOM)
    mask = Image.new("L", (work, work), 0)
    md = ImageDraw.Draw(mask)
    if rounded:
        md.rounded_rectangle((0, 0, work - 1, work - 1), radius=round(work * 0.225), fill=255)
    else:
        md.rectangle((0, 0, work, work), fill=255)
    icon = Image.new("RGBA", (work, work), (0, 0, 0, 0))
    icon.paste(base, (0, 0), mask)

    # subtle decorative arcs
    deco = Image.new("RGBA", (work, work), (0, 0, 0, 0))
    dd = ImageDraw.Draw(deco)
    dd.ellipse((work * 0.58, -work * 0.20, work * 1.35, work * 0.52), fill=(255, 255, 255, 12))
    dd.ellipse((-work * 0.25, work * 0.72, work * 0.40, work * 1.32), fill=(237, 165, 95, 16))
    icon.alpha_composite(Image.composite(deco, Image.new("RGBA", (work, work), (0, 0, 0, 0)), mask))

    draw_book(icon, (work * (1 - inset) / 2, work * (1 - inset) / 2 + work * 0.006, work * inset, work * inset))
    return icon.resize((size, size), Image.Resampling.LANCZOS)


def rounded_paste(base: Image.Image, layer: Image.Image, xy: tuple[int, int], radius: int, angle: float = 0) -> None:
    mask = Image.new("L", layer.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, layer.size[0] - 1, layer.size[1] - 1), radius=radius, fill=255)
    rotated = layer.convert("RGBA")
    if angle:
        rotated = rotated.rotate(angle, Image.Resampling.BICUBIC, expand=True)
    base.paste(rotated, xy, rotated)


def draw_quiz_card(base: Image.Image, x: int, y: int, scale: float = 1.0) -> None:
    card = Image.new("RGBA", (390, 440), (0, 0, 0, 0))
    c = ImageDraw.Draw(card)
    c.rounded_rectangle((0, 0, 389, 439), radius=34, fill=(255, 252, 245, 255))
    # top row
    c.rounded_rectangle((30, 28, 172, 68), radius=20, fill=(227, 241, 233, 255))
    c.text((49, 35), "单选题 · 3 / 12", font=font("msyhbd.ttc", 21), fill=PINE)
    c.text((294, 34), "12:48", font=font("georgia.ttf", 23), fill=MUTED)
    c.line((30, 92, 360, 92), fill=LINE, width=2)
    c.text((30, 116), "设函数在点 x0 处连续，", font=font("msyhbd.ttc", 27), fill=INK)
    c.text((30, 154), "下列哪项一定成立？", font=font("msyhbd.ttc", 27), fill=INK)
    options = [("A", "极限一定存在", False), ("B", "导数一定存在", False), ("C", "函数值等于极限值", True), ("D", "该点一定可导", False)]
    oy = 220
    for letter, text, chosen in options:
        if chosen:
            c.rounded_rectangle((30, oy, 360, oy + 45), radius=14, fill=(227, 241, 233, 255), outline=(83, 146, 114), width=2)
            c.ellipse((44, oy + 9, 72, oy + 37), fill=PINE)
            c.text((51, oy + 8), letter, font=font("msyhbd.ttc", 20), fill=CREAM)
            c.text((84, oy + 10), text, font=font("msyh.ttc", 20), fill=PINE)
            c.line((284, oy + 23, 297, oy + 35), fill=PINE, width=4)
            c.line((297, oy + 35, 320, oy + 10), fill=PINE, width=4)
        else:
            c.rounded_rectangle((30, oy, 360, oy + 45), radius=14, fill=(251, 248, 240, 255), outline=LINE, width=2)
            c.text((52, oy + 10), letter, font=font("msyhbd.ttc", 20), fill=MUTED)
            c.text((84, oy + 10), text, font=font("msyh.ttc", 20), fill=INK)
        oy += 53

    # shadow and rotation
    cw, ch = round(390 * scale), round(440 * scale)
    card = card.resize((cw, ch), Image.Resampling.LANCZOS)
    shadow = Image.new("RGBA", (cw + 100, ch + 100), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((50, 52, cw + 50, ch + 52), radius=round(34 * scale), fill=(0, 20, 14, 100))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18 * scale))
    base.alpha_composite(shadow, (x - 50, y - 38))
    rotated = card.rotate(-5.5, Image.Resampling.BICUBIC, expand=True)
    base.alpha_composite(rotated, (x - (rotated.width - cw) // 2, y - (rotated.height - ch) // 2))


def make_og() -> None:
    width, height = 1200, 630
    base = Image.new("RGBA", (width, height), PAPER + (255,))
    d = ImageDraw.Draw(base)
    # faint paper texture-like circles
    d.ellipse((840, -140, 1360, 380), fill=(251, 235, 216, 150))
    d.ellipse((-140, 470, 330, 760), fill=(232, 239, 230, 130))

    # brand row
    small = make_icon(78, rounded=True, inset=0.98)
    base.alpha_composite(small, (84, 58))
    d = ImageDraw.Draw(base)
    d.text((182, 67), "FINAL SPRINT", font=font("georgiab.ttf", 23), fill=PINE)
    d.text((182, 99), "大学生期末复习助手", font=font("msyh.ttc", 22), fill=MUTED)

    # headline
    title_font = font("msyhbd.ttc", 108)
    d.text((78, 150), "大学生期末", font=title_font, fill=INK)
    d.text((76, 268), "刷刷计划", font=font("msyhbd.ttc", 132), fill=PINE)
    d.rounded_rectangle((86, 437, 332, 452), radius=7, fill=HONEY)
    d.text((84, 477), "导入你的题库，把会做的题变成稳稳拿到的分。", font=font("msyh.ttc", 30), fill=INK)

    # feature chips
    chips = ["本地优先", "离线可用", "开源"]
    cx = 84
    for chip in chips:
        tw = d.textlength(chip, font=font("msyhbd.ttc", 23))
        d.rounded_rectangle((cx, 552, cx + tw + 38, 596), radius=22, fill=(227, 238, 229, 255), outline=(197, 216, 200), width=1)
        d.text((cx + 19, 558), chip, font=font("msyhbd.ttc", 23), fill=PINE)
        cx += int(tw + 54)

    # right illustration
    d.ellipse((745, 60, 1165, 480), fill=PINE)
    d.ellipse((770, 82, 1140, 452), outline=(72, 122, 105), width=2)
    # small floating accents
    d.rounded_rectangle((690, 70, 852, 114), radius=22, fill=(255, 240, 220), outline=(242, 207, 164), width=2)
    d.text((711, 78), "今日已刷 24 题", font=font("msyhbd.ttc", 20), fill=(150, 91, 42))
    draw_quiz_card(base, 790, 126, 0.86)

    # tiny footer
    d = ImageDraw.Draw(base)
    d.text((820, 592), "打开链接即用 · 数据只存在你的设备里", font=font("msyh.ttc", 20), fill=MUTED)
    base.convert("RGB").save(PUBLIC / "og-image.png", optimize=True)
    base.convert("RGB").resize((600, 315), Image.Resampling.LANCZOS).save(PUBLIC / "og-image-small.png", optimize=True)


def main() -> None:
    make_icon(192, rounded=True).save(PUBLIC / "pwa-192.png", optimize=True)
    make_icon(512, rounded=True).save(PUBLIC / "pwa-512.png", optimize=True)
    make_icon(512, rounded=False, inset=0.80).save(PUBLIC / "pwa-maskable-512.png", optimize=True)
    make_icon(180, rounded=False, inset=0.86).convert("RGB").save(PUBLIC / "apple-touch-icon.png", optimize=True)
    make_og()
    print("brand assets written to public/")


if __name__ == "__main__":
    main()
