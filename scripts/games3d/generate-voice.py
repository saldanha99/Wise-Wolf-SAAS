#!/usr/bin/env python3
"""Gera os áudios dos jogos 3D (uma vez) com o mesmo TTS do `wolfie-tts`.

Roda NA VPS, onde está a OPENAI_API_KEY (lida do .env, nunca impressa):
  python3 generate-voice.py lines.json saida/   [ENV=/opt/wisewolf/supabase-docker/.env]
Pula o que já existe. Escreve saida/manifest.json (chaves prontas, lido pelo jogo) e saida/_cost.json com os caracteres e a duração somada.
"""
import json, os, sys, time, urllib.request, urllib.error

INSTRUCTIONS = {
    "cedar": "You are Wolfie, a warm, friendly wolf who teaches English to children. Speak slowly and clearly "
             "in natural American English, cheerful and encouraging, with short pauses between phrases. "
             "Do not add or change words.",
}
NPC = ("Speak as a friendly local person in a small town, in clear, natural American English at a slightly slow "
       "pace for a teenage learner. Do not add or change words.")


def read_key(env_path):
    with open(env_path) as f:
        for line in f:
            if line.startswith("OPENAI_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("OPENAI_API_KEY ausente")


def main():
    lines_path, out_dir = sys.argv[1], sys.argv[2]
    key = read_key(os.environ.get("ENV", "/opt/wisewolf/supabase-docker/.env"))
    os.makedirs(out_dir, exist_ok=True)
    lines = json.load(open(lines_path))
    failed, counters = [], {"made": 0, "chars": 0}
    try:
        generate(lines, out_dir, key, failed, counters)
    finally:
        # manifest sempre reflete o que existe, mesmo se parou no meio (ex.: 429 sem crédito)
        keys = sorted(f[:-4] for f in os.listdir(out_dir) if f.endswith(".mp3") and os.path.getsize(os.path.join(out_dir, f)) > 0)
        json.dump(keys, open(os.path.join(out_dir, "manifest.json"), "w"))
        made, chars = counters["made"], counters["chars"]
        json.dump({"generated": made, "chars": chars, "failed": failed, "total": len(lines)},
                  open(os.path.join(out_dir, "_cost.json"), "w"))
        print(json.dumps({"generated": made, "chars": chars, "failed": len(failed), "total": len(lines), "ready": len(keys)}))


def generate(lines, out_dir, key, failed, counters):
    for item in lines:
        path = os.path.join(out_dir, item["key"] + ".mp3")
        if os.path.exists(path) and os.path.getsize(path) > 0:
            continue
        body = json.dumps({
            "model": "gpt-4o-mini-tts", "voice": item["voice"], "input": item["text"],
            "instructions": INSTRUCTIONS.get(item["voice"], NPC), "response_format": "mp3",
            "speed": 0.95 if item["voice"] == "cedar" else 1.0,
        }).encode()
        for attempt in range(3):
            req = urllib.request.Request("https://api.openai.com/v1/audio/speech", data=body, headers={
                "Authorization": "Bearer " + key, "Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    data = r.read()
                with open(path, "wb") as f:
                    f.write(data)
                counters["made"] += 1
                counters["chars"] += len(item["text"])
                break
            except urllib.error.HTTPError as e:
                detail = e.read().decode("utf-8", "replace")
                if e.code == 429 and ("insufficient_quota" in detail or "credits" in detail):
                    raise SystemExit("OpenAI sem créditos (429 insufficient_quota): nada mais será gerado")
                if e.code in (429, 500, 502, 503) and attempt < 2:
                    time.sleep(2 + attempt * 3)
                    continue
                failed.append({"key": item["key"], "status": e.code})
                break
            except Exception as e:  # rede
                if attempt < 2:
                    time.sleep(3)
                    continue
                failed.append({"key": item["key"], "error": type(e).__name__})


if __name__ == "__main__":
    main()
