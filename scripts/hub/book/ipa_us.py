#!/usr/bin/env python3
"""Pronúncia IPA em inglês AMERICANO para os livros do Hub (decisão do Vinícius, 01/12/2026).

Notação: a do Cambridge Dictionary (US), a mesma do exemplo aprovado /ˈwɑːt̬ɚ/:
  oʊ (go), ɑː (hot, talk), ɔːr (more), ɝː (nurse), ɚ (teacher), er (where), ɪr (here), ʊr (tour),
  æ nas palavras do grupo BATH (can't, ask), t̬ no "t" que vira flap (water, city), sem j em tuː/duː/nuː.

Uso como módulo: to_american(ipa, headword=None). A palavra escrita ao lado da transcrição decide
onde entra o "r" (car → kɑːr, more → mɔːr) e as exceções do LEXICON. Idempotente: forma americana
entra e sai igual.
Uso na linha de comando: python3 ipa_us.py livro.md > livro-us.md   (troca "palavra /ipa/" no texto)
                         python3 ipa_us.py --table livro.md         (tabela antes → depois, para revisão)
"""
import re
import sys
import unicodedata

# Palavras cuja forma americana não sai das regras (vogal de "from", grupo BATH, empréstimos).
LEXICON = {
    "from": "frʌm", "of": "ʌv", "what": "wʌt", "was": "wʌz", "because": "bɪˈkʌz", "nothing": "ˈnʌθ.ɪŋ",
    "can't": "kænt", "ask": "æsk", "after": "ˈæf.tɚ", "answer": "ˈæn.sɚ", "aunt": "ænt", "bath": "bæθ",
    "banana": "bəˈnæn.ə", "castle": "ˈkæs.əl", "chance": "tʃæns", "class": "klæs", "dance": "dæns",
    "example": "ɪɡˈzæm.pəl", "fast": "fæst", "glass": "ɡlæs", "grass": "ɡræs", "half": "hæf",
    "last": "læst", "laugh": "læf", "past": "pæst", "path": "pæθ", "plant": "plænt", "France": "fræns",
    "tomato": "təˈmeɪ.t̬oʊ", "schedule": "ˈskedʒ.uːl", "garage": "ɡəˈrɑːʒ", "either": "ˈiː.ðɚ",
    "neither": "ˈniː.ðɚ", "herb": "ɝːb", "vase": "veɪs", "privacy": "ˈpraɪ.və.si", "vitamin": "ˈvaɪ.t̬ə.mɪn",
    "mobile": "ˈmoʊ.bəl", "leisure": "ˈliː.ʒɚ", "zebra": "ˈziː.brə", "advertisement": "ˌæd.vɚˈtaɪz.mənt",
    "fragile": "ˈfrædʒ.əl", "yogurt": "ˈjoʊ.ɡɚt", "lieutenant": "luːˈten.ənt", "pajamas": "pəˈdʒæm.əz",
    # Grupo BATH e w + ar (revisão de 01/12/2026).
    "afternoon": "ˌæf.tɚˈnuːn", "bathroom": "ˈbæθ.ruːm", "basketball": "ˈbæs.kət.bɑːl", "staff": "stæf",
    "task": "tæsk", "pass": "pæs", "photograph": "ˈfoʊ.t̬ə.ɡræf", "warm": "wɔːrm", "quarter": "ˈkwɔːr.t̬ɚ",
    "war": "wɔːr", "toward": "tɔːrd", "award": "əˈwɔːrd", "real": "riːl", "yeah": "jeə",
}

VOWELS = "iɪeɛæaɑɒɔoʊuʌəɚɝ"
STRESS = "ˈˌ"

# Vogais do britânico que podem ganhar "r" no americano, com a forma COM e SEM r escrito.
# A ordem importa: as mais longas primeiro.
_RHOTIC = [
    ("aɪə", "aɪɚ", "aɪə"), ("aʊə", "aʊɚ", "aʊə"), ("ɪə", "ɪr", "iːə"), ("eə", "er", "eə"), ("ʊə", "ʊr", "uə"),
    ("ɑːr", "ɑːr", "ɑːr"), ("ɔːr", "ɔːr", "ɔːr"), ("ɑː", "ɑːr", "ɑː"), ("ɔː", "ɔːr", "ɑː"),
    ("ɜːr", "ɝː", "ɝː"), ("ɝːr", "ɝː", "ɝː"), ("ɜː", "ɝː", "ɝː"), ("ɝː", "ɝː", "ɝː"), ("ɚ", "ɚ", "ɚ"),
    ("ɪr", "ɪr", "ɪr"), ("ʊr", "ʊr", "ʊr"), ("ə", "ɚ", "ə"),
]
# Já têm r no som (consomem um "r" escrito, mas não mudam).
_FIXED = {"ɑːr", "ɔːr", "ɜːr", "ɝːr", "ɜː", "ɝː", "ɚ", "ɪr", "ʊr"}
_MARKS = set(STRESS + ".")


def _norm(s):
    return unicodedata.normalize("NFC", s)


def _tokens(s):
    out, i = [], 0
    while i < len(s):
        for src, _, _ in _RHOTIC:
            if s.startswith(src, i):
                # "er" do americano (where) já é rótico; "eə" do britânico não.
                out.append(src)
                i += len(src)
                break
        else:
            if s.startswith("er", i) and (i + 2 == len(s) or s[i + 2] not in VOWELS + "ː"):
                out.append("er")
                i += 2
            else:
                out.append(s[i])
                i += 1
    return out


def _spelled_r_slots(word):
    """Posição relativa (0–1) de cada vogal + r escrito que não vem antes de vogal (car, more, teacher)."""
    w = word.lower()
    slots = []
    for m in re.finditer(r"[aeiouy]+r(?=$|[^aeiouyr]|e$|es$|ed$|e(?:ful|less|ly|ment|ness))", w):
        slots.append(m.start() / max(len(w), 1))
    return slots


def _rhoticize(s, word):
    toks = _tokens(s)
    seg = [k for k, t in enumerate(toks) if t not in _MARKS]
    pos = {k: n / max(len(seg), 1) for n, k in enumerate(seg)}
    rhotic_src = {src for src, _, _ in _RHOTIC} | {"er"}

    def nxt(k):
        j = k + 1
        while j < len(toks) and toks[j] in _MARKS:
            j += 1
        return toks[j] if j < len(toks) else ""

    cands = []
    for k, t in enumerate(toks):
        if t not in rhotic_src:
            continue
        # schwa + r antes de vogal (restaurant /ˈres.tə.rɑːnt/): r já escrito no som, fica.
        if t == "ə" and nxt(k) == "r":
            continue
        cands.append(k)
    # Cada r escrito escolhe a vogal candidata mais próxima, em ordem (sem cruzar).
    chosen, last = set(), -1
    for sp in _spelled_r_slots(word):
        pool = [k for k in cands if k > last]
        if not pool:
            break
        k = min(pool, key=lambda c: abs(pos[c] - sp))
        chosen.add(k)
        last = k
    out = []
    for k, t in enumerate(toks):
        if t not in rhotic_src or k not in cands:
            out.append(t)
            continue
        if t == "er" or t in _FIXED:
            out.append(dict((a, b) for a, b, _ in _RHOTIC).get(t, t))
            continue
        follows_r = nxt(k) == "r"
        if follows_r and t in ("ɪə", "eə", "ʊə", "ɑː", "ɔː"):
            # hearing /ˈhɪə.rɪŋ/ → /ˈhɪr.ɪŋ/: o r passa para a vogal.
            base = {"ɪə": "ɪ", "eə": "e", "ʊə": "ʊ", "ɑː": "ɑː", "ɔː": "ɔː"}[t]
            j = k + 1
            dot = j < len(toks) and toks[j] == "."
            out.append(base + "r" + ("." if dot else ""))
            toks[k + 1 + (1 if dot else 0)] = ""
            if dot:
                toks[k + 1] = ""
            continue
        rh, plain = next((b, c) for a, b, c in _RHOTIC if a == t)
        out.append(rh if k in chosen else plain)
    return "".join(out)


def to_american(ipa, headword=None):
    hw = (headword or "").strip()
    key = hw.lower()
    if key in LEXICON or hw in LEXICON:
        return LEXICON.get(hw, LEXICON.get(key))
    s = _norm(ipa)
    s = s.replace("əʊ", "oʊ")
    # ər antes de consoante ou no fim → ɚ; antes de vogal fica (restaurant /ˈres.tə.rɑːnt/).
    s = re.sub(rf"ər(?!\.?[{VOWELS}])", "ɚ", s)
    s = _rhoticize(s, hw)
    # ɒ (LOT) → ɑː.
    s = s.replace("ɒ", "ɑː").replace("ɑːː", "ɑː")
    # Yod depois de t, d, n, θ, s, l antes de uː (student, new, Tuesday).
    s = re.sub(r"([tdnθsl])juː", r"\1uː", s)
    # Flap: t entre vogal (ou r) e vogal átona; nunca antes de "ən" (button, important).
    s = re.sub(rf"([{VOWELS}ːr]\.?)t(?![̬ʃ])(?=\.?[{VOWELS}])(?!\.?ən)", r"\1t̬", s)
    return _norm(s)


PAIR = re.compile(r"([A-Za-z][A-Za-z'’-]*)\s+/([^/\s][^/\n]{0,40})/")


def convert_text(text):
    rows = []

    def sub(m):
        word, ipa = m.group(1), m.group(2)
        us = to_american(ipa, word)
        rows.append((word, ipa, us))
        return f"{word} /{us}/"

    return PAIR.sub(sub, text), rows


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    text = open(args[0], encoding="utf-8").read()
    out, rows = convert_text(text)
    if "--table" in sys.argv:
        print("| Palavra | Antes | Depois (US) |\n|---|---|---|")
        for w, a, b in rows:
            print(f"| {w} | /{a}/ | /{b}/ |")
    else:
        sys.stdout.write(out)
