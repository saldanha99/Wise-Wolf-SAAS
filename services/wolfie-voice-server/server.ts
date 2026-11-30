// Servidor de voz do Wolfie: ponte navegador ⇄ Gemini Live (decisão do Vinícius, 30/11/2026).
// Roda num container próprio (as edge functions morrem em 150 s; a conversa vai até 10 min),
// atrás do Caddy em wss://<sistema>/wolfie-voice-ws. A chave do Gemini nunca sai daqui.
//
// Fluxo: o app pede um bilhete à wolfie-realtime-session (mesmas checagens da OpenAI: acesso,
// teto diário, reserva de minutos) → abre este WebSocket com o bilhete → aqui o bilhete vira
// instruções + travas (uso único, 60 s) → ponte até o fim da concessão, da ociosidade ou do aluno.
// No fim: fecha e liquida a concessão (minutos e duração) e grava o uso em ai_usage_events.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { geminiMaxOutputTokens, idleExpired, type VoiceCloseReason } from '../../lib/wolfieVoice/limits';

const PORT = Number(process.env.PORT ?? 8788);
const SUPABASE_URL = process.env.SUPABASE_URL ?? '';
const SERVICE_KEY = process.env.SERVICE_ROLE_KEY ?? '';
const GEMINI_KEY = process.env.GEMINI_API_KEY ?? '';
const MODEL = (process.env.GEMINI_LIVE_MODEL ?? 'gemini-3.1-flash-live-preview').replace(/^models\//, '');
const ORIGINS = new Set((process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
// Escolas white label abrem no próprio subdomínio (*.wisewolflanguage.com.br). O bilhete (uso único, 60 s,
// emitido com o login do aluno) é a autorização; a origem só barra página de terceiros.
const ORIGIN_SUFFIXES = (process.env.ALLOWED_ORIGIN_SUFFIXES ?? '.wisewolflanguage.com.br').split(',').map((s) => s.trim()).filter(Boolean);
function originAllowed(origin: string): boolean {
  if (ORIGINS.size === 0) return true;
  if (ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    return u.protocol === 'https:' && ORIGIN_SUFFIXES.some((suffix) => u.hostname.endsWith(suffix));
  } catch { return false; }
}
const GEMINI_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const MAX_AUDIO_FRAME = 64_000; // ~2 s de PCM16 16 kHz por mensagem
const MAX_MSGS_PER_SEC = 60;

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) { console.error('[voice] rpc', fn, r.status); return null; }
    return await r.json() as T;
  } catch (e) {
    console.error('[voice] rpc', fn, e instanceof Error ? e.name : 'erro');
    return null;
  }
}

async function insertUsage(row: Record<string, unknown>): Promise<void> {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/ai_usage_events`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    });
  } catch { /* uso é medição; nunca derruba o encerramento */ }
}

interface Ticket {
  ok: boolean; reason?: string; grant_id: string; tenant_id: string; student_id: string; session_id: string;
  instructions: string; config: { voice?: string; maxOutputTokens?: number; idleSeconds?: number }; max_seconds: number;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
let active = 0;

const http = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(`ok ${active}`); return; }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_AUDIO_FRAME * 2,
  handleProtocols: (protocols) => (protocols.has('wolfie-voice') ? 'wolfie-voice' : false),
});

http.on('upgrade', (req, socket, head) => {
  const path = (req.url ?? '').split('?')[0];
  const origin = String(req.headers.origin ?? '');
  if (!path.startsWith('/wolfie-voice-ws') || !originAllowed(origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
  }
  const protocols = String(req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim());
  const ticket = protocols[0] === 'wolfie-voice' ? protocols[1] ?? '' : '';
  if (!/^[0-9a-f]{64}$/.test(ticket)) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => void startSession(ws, ticket));
});

async function startSession(client: WebSocket, ticketToken: string): Promise<void> {
  const send = (msg: object) => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(msg)); };
  const t = await rpc<Ticket>('wolfie_voice_ticket_claim', { p_token_hash: sha256(ticketToken) });
  if (!t || t.ok !== true || !t.grant_id) {
    send({ type: 'error', code: t?.reason ?? 'ticket_invalid', message: 'A conversa expirou antes de começar. Tente de novo.' });
    client.close(4401, 'ticket'); return;
  }
  if (!GEMINI_KEY) { send({ type: 'error', code: 'provider_unavailable', message: 'Voz ao vivo indisponível.' }); client.close(4503); return; }
  active += 1;
  const startedAt = Date.now();
  const idleMs = Math.max(30, Math.min(600, t.config.idleSeconds ?? 75)) * 1000;
  const maxMs = Math.max(10, t.max_seconds) * 1000;
  let lastActivity = Date.now();
  let closed = false;
  let ready = false;
  const usage = { input: 0, output: 0, cached: 0, inputAudio: 0, outputAudio: 0 };
  const msgTimes: number[] = [];

  const gemini = new WebSocket(`${GEMINI_URL}?key=${encodeURIComponent(GEMINI_KEY)}`);

  const finish = async (reason: VoiceCloseReason) => {
    if (closed) return; closed = true; active -= 1;
    clearInterval(idleTimer); clearTimeout(maxTimer);
    send({ type: 'closing', reason });
    try { gemini.close(); } catch { /* já fechado */ }
    if (client.readyState === WebSocket.OPEN) client.close(1000, reason);
    const seconds = Math.min(600, Math.round((Date.now() - startedAt) / 1000));
    const closeReq = await rpc<{ ok?: boolean }>('request_wolfie_live_grant_close', {
      p_tenant_id: t.tenant_id, p_student_id: t.student_id, p_grant_id: t.grant_id, p_session_id: t.session_id,
      p_client_seconds: seconds, p_reason: 'CLIENT',
    });
    if (closeReq) {
      await rpc('settle_wolfie_live_grant', { p_tenant_id: t.tenant_id, p_student_id: t.student_id, p_grant_id: t.grant_id, p_client_seconds: seconds });
    }
    if (usage.input + usage.output > 0) {
      await insertUsage({
        tenant_id: t.tenant_id, user_id: t.student_id, feature: 'wolfie_realtime_gemini', provider: 'google', model: MODEL,
        input_tokens: usage.input, output_tokens: usage.output, cached_tokens: usage.cached,
      });
    }
    console.log('[voice] fim', { reason, seconds, in: usage.input, out: usage.output, inAudio: usage.inputAudio, outAudio: usage.outputAudio });
  };

  const idleTimer = setInterval(() => { if (idleExpired(lastActivity, Date.now(), idleMs)) void finish('idle'); }, 5_000);
  const maxTimer = setTimeout(() => void finish('max'), maxMs);

  gemini.on('open', () => {
    gemini.send(JSON.stringify({
      setup: {
        model: `models/${MODEL}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          maxOutputTokens: geminiMaxOutputTokens(t.config.maxOutputTokens),
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: t.config.voice ?? 'Puck' } } },
        },
        systemInstruction: { parts: [{ text: t.instructions }] },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        // Janela deslizante: a conversa longa não recobra o histórico inteiro a cada resposta.
        contextWindowCompression: { slidingWindow: {} },
        realtimeInputConfig: {
          automaticActivityDetection: { disabled: false, endOfSpeechSensitivity: 'END_SENSITIVITY_LOW', silenceDurationMs: 800, prefixPaddingMs: 200 },
        },
      },
    }));
  });

  gemini.on('message', (raw) => {
    let m: Record<string, any>;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (m.setupComplete) { ready = true; send({ type: 'ready', maxSeconds: Math.round(maxMs / 1000), idleSeconds: Math.round(idleMs / 1000) }); return; }
    if (m.usageMetadata) {
      const u = m.usageMetadata;
      usage.input += Number(u.promptTokenCount ?? 0); usage.output += Number(u.responseTokenCount ?? 0);
      usage.cached += Number(u.cachedContentTokenCount ?? 0);
      for (const d of u.promptTokensDetails ?? []) if (d.modality === 'AUDIO') usage.inputAudio += Number(d.tokenCount ?? 0);
      for (const d of u.responseTokensDetails ?? []) if (d.modality === 'AUDIO') usage.outputAudio += Number(d.tokenCount ?? 0);
    }
    if (m.goAway) { void finish('provider'); return; }
    const sc = m.serverContent;
    if (!sc) return;
    for (const p of sc.modelTurn?.parts ?? []) {
      if (p.inlineData?.data && String(p.inlineData.mimeType ?? '').startsWith('audio/pcm')) {
        lastActivity = Date.now();
        send({ type: 'audio', data: p.inlineData.data });
      }
    }
    if (sc.inputTranscription?.text) { lastActivity = Date.now(); send({ type: 'input_text', text: sc.inputTranscription.text }); }
    if (sc.outputTranscription?.text) send({ type: 'output_text', text: sc.outputTranscription.text });
    if (sc.interrupted) send({ type: 'interrupted' });
    if (sc.turnComplete) { lastActivity = Date.now(); send({ type: 'turn_complete' }); }
  });

  gemini.on('close', (code) => { if (!closed) { console.error('[voice] gemini fechou', code); void finish(ready ? 'provider' : 'provider_setup'); } });
  gemini.on('error', () => { if (!closed) void finish('provider_setup'); });

  client.on('message', (data, isBinary) => {
    const now = Date.now();
    while (msgTimes.length && now - msgTimes[0] > 1000) msgTimes.shift();
    msgTimes.push(now);
    if (msgTimes.length > MAX_MSGS_PER_SEC || !ready || gemini.readyState !== WebSocket.OPEN) return;
    if (isBinary) {
      const buf = data as Buffer;
      if (buf.length === 0 || buf.length > MAX_AUDIO_FRAME || buf.length % 2 !== 0) return;
      gemini.send(JSON.stringify({ realtimeInput: { audio: { data: buf.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }));
      return;
    }
    let msg: { type?: string; text?: string };
    try { msg = JSON.parse(String(data)); } catch { return; }
    const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
    if (msg.type === 'end_turn') {
      gemini.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    } else if (msg.type === 'text' && text) {
      lastActivity = now;
      gemini.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }));
    } else if (msg.type === 'opening' && text) {
      lastActivity = now;
      gemini.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: `[The call just started. Greet the learner by saying exactly this, then stop and wait for them: ${JSON.stringify(text)}]` }] }], turnComplete: true } }));
    } else if (msg.type === 'guidance' && text) {
      gemini.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: `[Tutor note, do not read aloud: ${text}]` }] }], turnComplete: false } }));
    } else if (msg.type === 'stop') {
      void finish('client');
    }
  });
  client.on('close', () => void finish('client'));
  client.on('error', () => void finish('client'));
}

http.listen(PORT, () => console.log(`[voice] ouvindo na porta ${PORT}, modelo ${MODEL}`));
