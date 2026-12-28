"""Junta as imagens do Blender e grava os .webp da página. Uso: python gamer/arte/montar.py PASTA_DOS_PNG gamer/public"""
import sys
from pathlib import Path
from PIL import Image
de, para = map(Path, sys.argv[1:3]); G = 9
def grava(im, nome, q, lado=None): im = im.resize(lado, Image.LANCZOS) if lado else im; im.save(para / nome, 'WEBP', quality=q, alpha_quality=90, method=6)
grava(Image.open(de / 'hangar.png').convert('RGB'), 'hangar.webp', 80)
for n in ('base', 'aro'): grava(Image.open(de / f'{n}.png'), f'{n}.webp', 86)
grava(Image.open(de / 'controle.png'), 'controle.webp', 86)
folha = Image.new('RGBA', (8 * 330, 330))
for i in range(8):
    tira = Image.new('RGBA', (G * 520, 520))
    for k in range(G): tira.paste(Image.open(de / f'p{i}-{k}.png').resize((520, 520), Image.LANCZOS), (k * 520, 0))
    grava(tira, f'piloto-{i}.webp', 82); folha.paste(Image.open(de / f'p{i}-6.png').resize((330, 330), Image.LANCZOS), (i * 330, 0))
grava(folha, 'pilotos.webp', 84)
