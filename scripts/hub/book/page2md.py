#!/usr/bin/env python3
"""Texto posicionado (pdftext.cjs) -> markdown limpo por página, respeitando colunas.
Uso: page2md.py text.json out.md"""
import json, re, sys, collections
P = json.load(open(sys.argv[1]))
# Ligaduras (fi, fl, ff) saem como pedaço separado: "signi fi cado", "I'm fi ne". O pedaço sempre gruda na
# palavra seguinte; só gruda na anterior quando a anterior não termina em palavra completa (apóstrofo, artigo...).
STOP = {"i'm", "i", "a", "an", "the", "is", "are", "and", "or", "of", "to", "in", "on", "for", "so", "my", "you", "be",
        "very", "o", "a", "e", "de", "do", "da", "um", "uma", "no", "na", "que", "em", "para", "por", "com", "it's", "he's", "she's", "we're", "they're", "you're"}
def lig(m):
    left, l, right = m.group(1), m.group(2), m.group(3)
    word = left.split()[-1].lower() if left.split() else ''
    return f"{left} {l}{right}" if word in STOP else f"{left}{l}{right}"
LIG = re.compile(r"([\w'’]+) (ffi|ffl|fi|fl|ff) (\w)")
def clean(s):
    s = re.sub(r'^(ffi|ffl|fi|fl|ff) (\w)', r'\1\2', s)
    s = LIG.sub(lig, s)
    s = re.sub(r'\s+([,.;:!?)])', r'\1', s)
    return re.sub(r'\s{2,}', ' ', s).strip()
out = []
for p in P:
    W, H = p['w'], p['h']
    items = [i for i in p['items'] if 0.06 * H < i['y'] < 0.94 * H]  # fora cabeçalho/rodapé repetidos
    if not items: out.append(f"\n<!-- p{p['n']} (só imagem) -->\n"); continue
    # colunas: há duas se muitos itens começam depois da metade e poucos atravessam o meio
    left = [i for i in items if i['x'] < W * 0.48]; right = [i for i in items if i['x'] >= W * 0.5]
    two = len(right) > 4 and len(left) > 4 and not any(i['x'] < W * 0.45 and i['x'] + len(i['s']) * i['size'] * 0.5 > W * 0.55 for i in items if i['size'] < 14)
    cols = [left, right] if two else [items]
    body = []
    for col in cols:
        lines = collections.OrderedDict()
        for i in sorted(col, key=lambda i: (round(i['y'] / 2.5), i['x'])):
            lines.setdefault(round(i['y'] / 2.5), []).append(i)
        for ln in lines.values():
            size = max(i['size'] for i in ln); txt = clean(' '.join(i['s'] for i in ln))
            if not txt: continue
            words = len(txt.split())
            if size >= 18: body.append(f'# {txt}')
            elif size >= 13 and words <= 8 and len(ln) == 1: body.append(f'## {txt}')
            else: body.append(txt)
        if two: body.append('<!-- coluna -->')
    out.append(f"\n<!-- p{p['n']} -->\n" + '\n'.join(body))
open(sys.argv[2], 'w').write('\n'.join(out))
print('ok', len(P))
