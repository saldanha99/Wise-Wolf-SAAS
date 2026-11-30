// Lista as falas dos jogos 3D (texto, voz, chave do arquivo) em JSON.
// Uso: npx tsx scripts/games3d/voice-lines.ts > /tmp/lines.json
// Os áudios são gerados uma vez por scripts/games3d/generate-voice.py (na VPS, onde está a chave).
import { allHouseLines } from '../../lib/games3d/house';
import { allCityLines } from '../../lib/games3d/city';
import { normalizeLine, voiceKey } from '../../lib/games3d/voice';

const lines = [...allHouseLines(), ...allCityLines()];
const seen = new Set<string>();
const out = lines
  .map(l => ({ key: voiceKey(l), voice: l.voice, text: normalizeLine(l.text) }))
  .filter(l => (seen.has(l.key) ? false : (seen.add(l.key), true)));
process.stdout.write(JSON.stringify(out, null, 1));
