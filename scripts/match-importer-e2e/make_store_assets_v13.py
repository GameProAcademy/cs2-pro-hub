import os, sys
from PIL import Image, ImageDraw, ImageFont
REPO = sys.argv[1]
E2E = f"{REPO}/docs/match-importer/store/1.3.0/e2e"
OUT = f"{REPO}/docs/match-importer/store/1.3.0"
BOLD = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
REG = "/usr/share/fonts/opentype/inter/Inter-Regular.otf"
BG, LIME, FG, MUTED = (13, 17, 23), (180, 242, 91), (230, 237, 243), (150, 160, 170)
CAP = {
 "en": [("Pick your demos. Import with one click.", "Select matches on Steam, Gamers Club or FACEIT and send them to your signed-in CS2 PRO account."),
        ("Real progress, even with the popup closed.", "Acquiring, uploading and processing are reported by CS2 PRO itself.")],
 "pt-BR": [("Escolha suas demos. Importe com um clique.", "Selecione partidas na Steam, Gamers Club ou FACEIT e envie para sua conta do CS2 PRO."),
           ("Progresso real, mesmo com o popup fechado.", "Obtenção, envio e análise são informados pelo próprio CS2 PRO.")],
 "pt-PT": [("Escolha as suas demos. Importe num clique.", "Selecione partidas na Steam, Gamers Club ou FACEIT e envie-as para a sua conta do CS2 PRO."),
           ("Progresso real, mesmo com o popup fechado.", "Obtenção, envio e análise são indicados pelo próprio CS2 PRO.")],
 "es": [("Elige tus demos. Importa con un clic.", "Selecciona partidas en Steam, Gamers Club o FACEIT y envíalas a tu cuenta de CS2 PRO."),
        ("Progreso real, incluso con el popup cerrado.", "La obtención, la subida y el análisis los informa el propio CS2 PRO.")],
 "fr": [("Choisissez vos démos. Importez en un clic.", "Sélectionnez des matchs sur Steam, Gamers Club ou FACEIT et envoyez-les vers votre compte CS2 PRO."),
        ("Une vraie progression, même popup fermé.", "Récupération, envoi et analyse sont indiqués par CS2 PRO lui-même.")],
}
SHOTS = {"en": ["gc-imports-en"], "pt-BR": ["gc-list-ptBR", "gc-progress-ptBR", "gc-imports-ptBR"], "pt-PT": ["gc-imports-ptPT"], "es": ["gc-imports-es"], "fr": ["gc-imports-fr"]}

def wrap(d, text, font, width):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=font) <= width: cur = t
        else: lines.append(cur); cur = w
    lines.append(cur); return lines

def screenshot(loc, shot, cap):
    img = Image.new("RGB", (1280, 800), BG)
    d = ImageDraw.Draw(img)
    for x in range(0, 1280, 40): d.line([(x, 0), (x, 800)], fill=(20, 26, 33))
    for y in range(0, 800, 40): d.line([(0, y), (1280, y)], fill=(20, 26, 33))
    icon = Image.open(f"{REPO}/extensions/match-importer/icons/icon128.png").convert("RGBA").resize((72, 72))
    img.paste(icon, (80, 90), icon)
    d.text((170, 98), "CS2 PRO", font=ImageFont.truetype(BOLD, 30), fill=FG)
    d.text((170, 134), "MATCH IMPORTER 1.3.0", font=ImageFont.truetype(BOLD, 18), fill=LIME)
    y = 240
    for line in wrap(d, cap[0], ImageFont.truetype(BOLD, 44), 600):
        d.text((80, y), line, font=ImageFont.truetype(BOLD, 44), fill=FG); y += 56
    y += 16
    for line in wrap(d, cap[1], ImageFont.truetype(REG, 24), 580):
        d.text((80, y), line, font=ImageFont.truetype(REG, 24), fill=MUTED); y += 34
    d.text((80, 700), "Steam · Gamers Club · FACEIT", font=ImageFont.truetype(BOLD, 20), fill=LIME)
    pop = Image.open(f"{E2E}/popup-{shot}.png").convert("RGB")
    pop = pop.crop((0, 0, pop.width, min(pop.height, 690)))  # readable: never shrink below ~100 %
    scale = min(700 / pop.height, 400 / pop.width)
    pop = pop.resize((int(pop.width * scale), int(pop.height * scale)), Image.LANCZOS)
    x0, y0 = 1280 - 80 - pop.width, (800 - pop.height) // 2
    d.rounded_rectangle([x0 - 10, y0 - 10, x0 + pop.width + 10, y0 + pop.height + 10], 16, outline=(60, 75, 50), width=2)
    img.paste(pop, (x0, y0))
    return img

for loc, shots in SHOTS.items():
    os.makedirs(f"{OUT}/{loc}", exist_ok=True)
    for i, shot in enumerate(shots, 1):
        cap = CAP[loc][0 if (i == 1 and "imports" not in shot) or "list" in shot else 1] if len(shots) > 1 else CAP[loc][0]
        screenshot(loc, shot, cap).save(f"{OUT}/{loc}/screenshot-{i}-1280x800.png", optimize=True)

# promo tile 440x280 (language-neutral)
os.makedirs(f"{OUT}/promo", exist_ok=True)
t = Image.new("RGB", (440, 280), BG); d = ImageDraw.Draw(t)
for x in range(0, 440, 22): d.line([(x, 0), (x, 280)], fill=(20, 26, 33))
icon = Image.open(f"{REPO}/extensions/match-importer/icons/icon128.png").convert("RGBA").resize((88, 88))
t.paste(icon, (40, 54), icon)
d.text((146, 64), "CS2 PRO", font=ImageFont.truetype(BOLD, 40), fill=FG)
d.text((148, 114), "MATCH IMPORTER", font=ImageFont.truetype(BOLD, 20), fill=LIME)
d.text((40, 192), "Steam · Gamers Club · FACEIT", font=ImageFont.truetype(BOLD, 22), fill=FG)
d.text((40, 228), "Pick demos. Import in one click.", font=ImageFont.truetype(REG, 18), fill=MUTED)
t.save(f"{OUT}/promo/promo-small-440x280.png", optimize=True)
Image.open(f"{REPO}/extensions/match-importer/icons/icon128.png").save(f"{OUT}/promo/store-icon-128x128.png")
print("ok")
