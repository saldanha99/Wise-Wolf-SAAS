#!/usr/bin/env python3
"""Testes do conversor de pronúncia (python3 scripts/hub/book/test_ipa_us.py)."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from ipa_us import to_american, convert_text

CASES = [
    ("from", "frɒm", "frʌm"), ("water", "ˈwɔːtə", "ˈwɑːt̬ɚ"), ("colleague", "ˈkɒliːɡ", "ˈkɑːliːɡ"),
    ("student", "ˈstjuːdənt", "ˈstuːdənt"), ("nurse", "nɜːs", "nɝːs"), ("nurse", "nɜːrs", "nɝːs"),
    ("hello", "həˈləʊ", "həˈloʊ"), ("teacher", "ˈtiːtʃə", "ˈtiːtʃɚ"), ("teacher", "ˈtiːtʃər", "ˈtiːtʃɚ"),
    ("car", "kɑː", "kɑːr"), ("more", "mɔː", "mɔːr"), ("door", "dɔː", "dɔːr"), ("here", "hɪə", "hɪr"),
    ("where", "weə", "wer"), ("can't", "kɑːnt", "kænt"), ("better", "ˈbetə", "ˈbet̬ɚ"), ("new", "njuː", "nuː"),
    ("hot", "hɒt", "hɑːt"), ("talk", "tɔːk", "tɑːk"), ("city", "ˈsɪti", "ˈsɪt̬i"), ("go", "ɡəʊ", "ɡoʊ"),
    ("happy", "ˈhæpi", "ˈhæpi"), ("please", "pliːz", "pliːz"), ("name", "neɪm", "neɪm"),
    ("goodbye", "ˌɡʊdˈbaɪ", "ˌɡʊdˈbaɪ"), ("tour", "tʊə", "tʊr"), ("party", "ˈpɑːti", "ˈpɑːrt̬i"),
    ("morning", "ˈmɔːnɪŋ", "ˈmɔːrnɪŋ"), ("doctor", "ˈdɒktə", "ˈdɑːktɚ"), ("music", "ˈmjuːzɪk", "ˈmjuːzɪk"),
    ("Tuesday", "ˈtjuːzdeɪ", "ˈtuːzdeɪ"), ("ask", "ɑːsk", "æsk"), ("water", "ˈwɔː.tə", "ˈwɑː.t̬ɚ"), ("computer", "kəmˈpjuː.tə", "kəmˈpjuː.t̬ɚ"),
    ("hotel", "həʊˈtel", "hoʊˈtel"), ("photo", "ˈfəʊtəʊ", "ˈfoʊt̬oʊ"),
    # Revisão de 01/12/2026: r só onde há r escrito, na sílaba certa; sem flap antes de "ən".
    ("idea", "aɪˈdɪə", "aɪˈdiːə"), ("really", "ˈrɪəli", "ˈriːəli"), ("theater", "ˈθɪətə", "ˈθiːət̬ɚ"),
    ("real", "rɪəl", "riːl"), ("usually", "ˈjuːʒʊəli", "ˈjuːʒuəli"), ("dollar", "ˈdɒlə", "ˈdɑːlɚ"),
    ("popular", "ˈpɒpjʊlə", "ˈpɑːpjʊlɚ"), ("author", "ˈɔːθə", "ˈɑːθɚ"), ("warm", "wɔːm", "wɔːrm"),
    ("quarter", "ˈkwɔːtə", "ˈkwɔːr.t̬ɚ"), ("restaurant", "ˈrestərɒnt", "ˈrestərɑːnt"),
    ("important", "ɪmˈpɔːtənt", "ɪmˈpɔːrtənt"), ("button", "ˈbʌtən", "ˈbʌtən"), ("hearing", "ˈhɪə.rɪŋ", "ˈhɪr.ɪŋ"),
    ("parent", "ˈpeə.rənt", "ˈper.ənt"), ("Saturday", "ˈsætədeɪ", "ˈsæt̬ɚdeɪ"), ("forget", "fəˈɡet", "fɚˈɡet"),
    ("fire", "ˈfaɪə", "ˈfaɪɚ"), ("airport", "ˈeəpɔːt", "ˈerpɔːrt"), ("north", "nɔːθ", "nɔːrθ"),
    ("afternoon", "ˌɑːftəˈnuːn", "ˌæf.tɚˈnuːn"), ("arrive", "əˈraɪv", "əˈraɪv"),
    ("career", "kəˈrɪə", "kəˈrɪr"), ("careful", "ˈkeəfəl", "ˈkerfəl"), ("barely", "ˈbeəli", "ˈberli"),
]


def main():
    bad = []
    for word, br, us in CASES:
        got = to_american(br, word)
        if got != us:
            bad.append(f"{word}: /{br}/ → /{got}/ (esperado /{us}/)")
        again = to_american(got, word)
        if again != got:
            bad.append(f"{word}: não é idempotente /{got}/ → /{again}/")
    text, rows = convert_text("Hello /həˈləʊ/! I'm from /frɒm/ Brazil.")
    if text != "Hello /həˈloʊ/! I'm from /frʌm/ Brazil." or len(rows) != 2:
        bad.append(f"convert_text: {text!r}")
    print("\n".join(bad) or f"ok ({len(CASES)} casos)")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
