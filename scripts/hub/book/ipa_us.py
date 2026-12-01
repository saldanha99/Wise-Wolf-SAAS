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
}

VOWELS = "iɪeɛæaɑɒɔoʊuʌəɚɝ"
STRESS = "ˈˌ"


def _norm(s):
    return unicodedata.normalize("NFC", s)


def _r_after_vowel(word):
    """A palavra escrita tem vogal + r (car, more, here, where, tour, teacher)?"""
    return bool(word) and re.search(r"[aeiouy]r", word.lower()) is not None


def to_american(ipa, headword=None):
    hw = (headword or "").strip()
    key = hw.lower()
    if key in LEXICON or hw in LEXICON:
        return LEXICON.get(hw, LEXICON.get(key))
    s = _norm(ipa)
    rhotic = _r_after_vowel(hw)
    ends_r = bool(re.search(r"(r|re)$", key))

    # Ditongos e vogais centralizadas do britânico.
    s = s.replace("əʊ", "oʊ")
    s = re.sub(r"eər?", "er", s)
    s = re.sub(r"ɪər?", "ɪr", s)
    s = re.sub(r"ʊər?", "ʊr", s)
    s = re.sub(r"aɪər?", "aɪɚ", s) if "aɪɚ" not in s else s
    s = re.sub(r"ɜːr?|ɝːr?|ɝr?", "ɝː", s)
    # ɒ (LOT) → ɑː ; ɔː (THOUGHT, sem r escrito) → ɑː ; com r escrito, ɔːr.
    s = s.replace("ɒ", "ɑː").replace("ɑːː", "ɑː")
    if rhotic and re.search(r"o(?:o|u|a)?r", key):
        s = re.sub(r"ɔː(?!r)", "ɔːr", s, count=1)
    else:
        s = s.replace("ɔː", "ɑː")
    # ɑː de START (car, park): ganha r quando a palavra escrita tem "ar".
    if rhotic and "ar" in key and "ɑːr" not in s:
        s = re.sub(r"ɑː(?!r)", "ɑːr", s, count=1)
    # Schwa + r → ɚ ; schwa final em palavra escrita com r/re no fim (teacher, doctor) → ɚ.
    s = s.replace("ər", "ɚ")
    if ends_r and s.endswith("ə"):
        s = s[:-1] + "ɚ"
    # Yod depois de t, d, n, θ, s, l antes de uː (student, new, Tuesday).
    s = re.sub(r"([tdnθsl])juː", r"\1uː", s)
    # Flap: t entre vogal (ou r/ɚ/ɝː) e vogal átona.
    s = re.sub(rf"([{VOWELS}ːr]\.?)t(?![̬ʃ])(?=\.?[{VOWELS}])", r"\1t̬", s)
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
