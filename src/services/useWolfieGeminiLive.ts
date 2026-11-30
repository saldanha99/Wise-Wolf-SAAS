// Wolfie ao vivo pelo Gemini Live (decisão do Vinícius, 30/11/2026).
// Mesma interface do useWolfieRealtime (OpenAI/WebRTC), então o WolfieTutor não muda.
// Caminho: prepara a sessão pedagógica (wolfie-brain) → pede o bilhete à wolfie-realtime-session
// (corpo JSON; mesmas checagens, teto diário e reserva de minutos) → WebSocket no wolfie-voice-server
// → microfone em PCM16 16 kHz, voz de volta em PCM16 24 kHz.
// Meia via: enquanto o tutor fala o microfone não sobe (o eco do alto-falante não volta como fala
// do aluno). "Parar" (interrupt) corta a voz na hora.
import { useCallback, useEffect, useRef, useState } from "react";
import { FUNCTIONS_URL, supabase, SUPABASE_ANON_KEY } from "../../lib/supabase";
import { buildWolfieRealtimeSessionUrl } from "../../supabase/functions/wolfie-realtime-session/session-context";
import { floatToPcm16k, pcm16Base64ToFloat } from "../../lib/wolfieVoice/limits";
import type { WolfieRealtimePhase } from "./wolfieRealtimeProtocol";
import type {
  WolfieRealtimeCompletedTurn,
  WolfieRealtimeConnectResult,
  WolfieRealtimeController,
  WolfieRealtimeFallbackReason,
  WolfieRealtimeOptions,
  WolfieRealtimeServerGuidance,
} from "./useWolfieRealtime";

const FUNCTION_URL = `${FUNCTIONS_URL}/${(import.meta.env.VITE_WOLFIE_REALTIME_FUNCTION as string | undefined)?.trim() || "wolfie-realtime-session"}`;
const OUTPUT_RATE = 24_000;
const ECHO_TAIL_S = 0.35;
const SEND_EVERY_SAMPLES = 1_600; // 100 ms a 16 kHz
const SPEAKING_LEVEL = 0.04;

/** Resultado do connect com o código do servidor, para o embrulho decidir pela reserva (OpenAI). */
export interface GeminiConnectResult extends WolfieRealtimeConnectResult {
  code?: string;
  /** true: falha do provedor/ponte antes de conectar; vale tentar a OpenAI. */
  switchable?: boolean;
}

export interface WolfieGeminiController extends WolfieRealtimeController {
  connect: () => Promise<GeminiConnectResult>;
}

function voiceWsUrl(): string {
  const configured = (import.meta.env.VITE_WOLFIE_VOICE_WS_URL as string | undefined)?.trim();
  if (configured) return configured;
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${window.location.host}/wolfie-voice-ws`;
}

// O servidor exige UUID no clientSessionId (wolfie-brain, UUID_PATTERN).
const localId = (_p: string): string => {
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const rms = (a: Uint8Array) => {
  let s = 0;
  for (const v of a) { const x = (v - 128) / 128; s += x * x; }
  return Math.sqrt(s / Math.max(1, a.length));
};

export function useWolfieGeminiLive(options: WolfieRealtimeOptions): WolfieGeminiController {
  const optsRef = useRef(options);
  optsRef.current = options;

  const [phase, setPhase] = useState<WolfieRealtimePhase>("idle");
  const [userTranscript, setUserTranscript] = useState("");
  const [assistantTranscript, setAssistantTranscript] = useState("");
  const [lastUserTranscript, setLastUser] = useState("");
  const [lastAssistantTranscript, setLastAssistant] = useState("");
  const [lastCompletedTurn, setLastTurn] = useState<WolfieRealtimeCompletedTurn | null>(null);
  const [localAudioLevel, setLocalLevel] = useState(0);
  const [remoteAudioLevel, setRemoteLevel] = useState(0);
  const [muted, setMutedState] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackReason, setFallbackReason] = useState<WolfieRealtimeFallbackReason | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const outGainRef = useRef<GainNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const outAnalyserRef = useRef<AnalyserNode | null>(null);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextPlayRef = useRef(0);
  const pendingRef = useRef<Int16Array[]>([]);
  const pendingLenRef = useRef(0);
  const mutedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const userTextRef = useRef("");
  const assistantTextRef = useRef("");
  const typedRef = useRef(false);
  const connectingRef = useRef(false);
  const mountedRef = useRef(true);
  const prepRef = useRef<{ scope: string; clientSessionId: string; conversationId: string | null } | null>(null);
  const closeCtxRef = useRef<{ url: string; token: string; grantId: string; startedAt: number } | null>(null);
  const readyRef = useRef(false);
  const warnTimerRef = useRef<number | null>(null);

  useEffect(() => () => { mountedRef.current = false; }, []);

  const releaseGrant = useCallback(() => {
    const c = closeCtxRef.current;
    closeCtxRef.current = null;
    if (!c) return;
    void fetch(c.url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${c.token}`, apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ grantId: c.grantId, clientSeconds: Math.round((Date.now() - c.startedAt) / 1000) }),
      keepalive: true,
    }).catch(() => undefined);
  }, []);

  const stopPlayback = useCallback(() => {
    for (const s of sourcesRef.current) { try { s.stop(); } catch { /* já parou */ } }
    sourcesRef.current = [];
    nextPlayRef.current = ctxRef.current?.currentTime ?? 0;
  }, []);

  const cleanup = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (warnTimerRef.current !== null) window.clearTimeout(warnTimerRef.current);
    warnTimerRef.current = null;
    stopPlayback();
    try { procRef.current?.disconnect(); } catch { /* ok */ }
    procRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws && ws.readyState <= WebSocket.OPEN) {
      try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "stop" })); ws.close(1000); } catch { /* ok */ }
    }
    void ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
    readyRef.current = false;
    pendingRef.current = []; pendingLenRef.current = 0;
    if (mountedRef.current) { setLocalLevel(0); setRemoteLevel(0); }
  }, [stopPlayback]);

  const markFallback = useCallback((reason: WolfieRealtimeFallbackReason, message: string, notify = true): GeminiConnectResult => {
    cleanup();
    if (mountedRef.current) { setFallbackReason(reason); setPhase("fallback"); setError(message); }
    if (notify) optsRef.current.onFallback?.(reason, message);
    return { ok: false, fallback: true, reason, message };
  }, [cleanup]);

  const flushTurn = useCallback(() => {
    const user = userTextRef.current.trim();
    const assistant = assistantTextRef.current.trim();
    userTextRef.current = ""; assistantTextRef.current = "";
    if (!assistant && !user) return;
    const turn: WolfieRealtimeCompletedTurn = {
      id: localId("gemini-turn"),
      userTranscript: user,
      assistantTranscript: assistant,
      inputMethod: typedRef.current ? "text" : "audio_transcription",
      asrConfidence: null,
      transcriptIsRoughGuide: true,
      completedAt: new Date().toISOString(),
      usage: null,
    };
    typedRef.current = false;
    if (mountedRef.current) {
      setLastUser(user); setLastAssistant(assistant); setLastTurn(turn);
      setUserTranscript(""); setAssistantTranscript("");
    }
    if (user && assistant) optsRef.current.onTurnComplete?.(turn);
  }, []);

  const playChunk = useCallback((b64: string) => {
    const ctx = ctxRef.current; const out = outGainRef.current;
    if (!ctx || !out) return;
    const samples = pcm16Base64ToFloat(b64);
    if (!samples.length) return;
    const buffer = ctx.createBuffer(1, samples.length, OUTPUT_RATE);
    buffer.copyToChannel(samples, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer; src.connect(out);
    const at = Math.max(ctx.currentTime + 0.02, nextPlayRef.current);
    src.start(at);
    nextPlayRef.current = at + buffer.duration;
    sourcesRef.current.push(src);
    src.onended = () => { sourcesRef.current = sourcesRef.current.filter((s) => s !== src); };
  }, []);

  const assistantPlaying = () => {
    const ctx = ctxRef.current;
    return !!ctx && ctx.currentTime < nextPlayRef.current + ECHO_TAIL_S;
  };

  const prepareSession = useCallback(async (): Promise<string> => {
    const o = optsRef.current;
    const scope = String(o.sessionPreparationKey ?? "default");
    if (!prepRef.current || prepRef.current.scope !== scope) {
      prepRef.current = { scope, clientSessionId: localId("realtime-session"), conversationId: null };
    }
    const prep = prepRef.current;
    if (o.conversationId?.trim()) prep.conversationId = o.conversationId.trim();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { data, error: invokeError } = await supabase.functions.invoke("wolfie-brain", {
        body: {
          action: "prepare_realtime_session",
          conversationId: prep.conversationId,
          clientSessionId: prep.clientSessionId,
          studentLevel: o.studentLevel, topic: o.topic, experienceMode: o.experienceMode,
          correctionMode: o.correctionMode, languageMode: o.languageMode, difficulty: o.difficulty,
          scenario: o.scenario, studentGoal: o.studentGoal, targetSkill: o.targetSkill,
          experienceId: o.experienceId, experienceUniverse: o.experienceUniverse, experienceAudiences: o.experienceAudiences,
        },
      });
      const payload = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
      const id = String(payload.conversationId ?? payload.conversation_id ?? "");
      if (!invokeError && payload.success === true && id) {
        prep.conversationId = id;
        optsRef.current.onSessionPrepared?.({
          conversationId: id,
          currentStage: String(payload.currentStage ?? payload.current_stage ?? "briefing"),
          scenarioStatus: String(payload.scenarioStatus ?? payload.scenario_status ?? "active"),
          retryCount: Math.max(0, Math.trunc(Number(payload.retryCount ?? payload.retry_count ?? 0)) || 0),
          requiresRetry: payload.requiresRetry === true || payload.requires_retry === true,
          reused: payload.reused === true,
        });
        return id;
      }
      if (attempt === 0 && prep.conversationId) {
        prep.conversationId = null; prep.clientSessionId = localId("realtime-session");
        continue;
      }
      throw new Error("REALTIME_SESSION_PREPARATION_FAILED");
    }
    throw new Error("REALTIME_SESSION_PREPARATION_FAILED");
  }, []);

  const connect = useCallback(async (): Promise<GeminiConnectResult> => {
    if (!optsRef.current.enabled) return { ok: false, fallback: true, reason: "disabled", message: "Voz ao vivo desligada." };
    if (connectingRef.current || wsRef.current) return { ok: false, fallback: false, message: "Já conectando." };
    if (!navigator.mediaDevices?.getUserMedia || typeof WebSocket === "undefined" || typeof AudioContext === "undefined") {
      return markFallback("unsupported_browser", "Este navegador não permite a conversa ao vivo.");
    }
    connectingRef.current = true;
    setError(null); setFallbackReason(null); setPhase("requesting_permission");
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
      } catch {
        return markFallback("microphone_unavailable", "Não consegui acessar o microfone.");
      }
      streamRef.current = stream;
      setPhase("connecting");

      let conversationId: string;
      try { conversationId = await prepareSession(); } catch {
        stream.getTracks().forEach((t) => t.stop()); streamRef.current = null;
        return markFallback("service_unavailable", "Não foi possível preparar a conversa do Wolfie.");
      }
      const { data: auth } = await supabase.auth.getSession();
      const token = auth.session?.access_token;
      if (!token) {
        stream.getTracks().forEach((t) => t.stop()); streamRef.current = null;
        return markFallback("authentication_required", "Entre de novo para conversar ao vivo.");
      }
      const url = buildWolfieRealtimeSessionUrl(optsRef.current.functionUrl ?? FUNCTION_URL, conversationId);
      let resp: Response;
      try {
        resp = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ provider: "gemini" }),
        });
      } catch {
        stream.getTracks().forEach((t) => t.stop()); streamRef.current = null;
        cleanup(); setPhase("idle");
        return { ok: false, fallback: false, switchable: true, code: "NETWORK", message: "Falha de rede." };
      }
      const body = await resp.json().catch(() => ({})) as Record<string, unknown>;
      const code = String(body.code ?? body.error ?? "");
      if (!resp.ok || typeof body.ticket !== "string") {
        stream.getTracks().forEach((t) => t.stop()); streamRef.current = null;
        const message = String(body.message ?? "A conversa ao vivo não abriu agora.");
        if (code === "REALTIME_PROVIDER_OPENAI" || code === "REALTIME_PROVIDER_UNAVAILABLE" || code === "REALTIME_RESERVATION_EXPIRED" || resp.status >= 500) {
          cleanup(); setPhase("idle");
          return { ok: false, fallback: false, switchable: true, code, message };
        }
        const reason: WolfieRealtimeFallbackReason = code === "REALTIME_QUOTA_EXCEEDED" ? "quota_exceeded" : "service_unavailable";
        return { ...markFallback(reason, message), code };
      }
      const grantId = String(body.grantId ?? "");
      const maxSeconds = Number(body.maxSeconds ?? 600);
      closeCtxRef.current = { url, token, grantId, startedAt: Date.now() };

      const ctx = new AudioContext();
      ctxRef.current = ctx;
      await ctx.resume().catch(() => undefined);
      const micSource = ctx.createMediaStreamSource(stream);
      const micAnalyser = ctx.createAnalyser(); micAnalyser.fftSize = 512;
      micSource.connect(micAnalyser); micAnalyserRef.current = micAnalyser;
      const outGain = ctx.createGain();
      const outAnalyser = ctx.createAnalyser(); outAnalyser.fftSize = 512;
      outGain.connect(outAnalyser); outAnalyser.connect(ctx.destination);
      outGainRef.current = outGain; outAnalyserRef.current = outAnalyser;
      nextPlayRef.current = ctx.currentTime;

      const ws = new WebSocket(voiceWsUrl(), ["wolfie-voice", body.ticket]);
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      const opened = await new Promise<boolean>((resolve) => {
        const timer = window.setTimeout(() => resolve(false), 12_000);
        ws.onmessage = (ev) => {
          let m: Record<string, unknown>;
          try { m = JSON.parse(String(ev.data)); } catch { return; }
          if (m.type === "ready") { window.clearTimeout(timer); resolve(true); return; }
          if (m.type === "error" || m.type === "closing") { window.clearTimeout(timer); resolve(false); }
        };
        ws.onclose = () => { window.clearTimeout(timer); resolve(false); };
        ws.onerror = () => undefined;
      });
      if (!opened || wsRef.current !== ws) {
        releaseGrant(); cleanup(); setPhase("idle");
        return { ok: false, fallback: false, switchable: true, code: "VOICE_SERVER_UNAVAILABLE", message: "O servidor de voz não respondeu." };
      }
      readyRef.current = true;

      // Microfone → PCM16 16 kHz em pacotes de 100 ms (meia via enquanto o tutor fala).
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = (e) => {
        const sock = wsRef.current;
        if (!sock || sock.readyState !== WebSocket.OPEN || mutedRef.current || assistantPlaying()) return;
        const pcm = floatToPcm16k(e.inputBuffer.getChannelData(0), ctx.sampleRate);
        pendingRef.current.push(pcm); pendingLenRef.current += pcm.length;
        if (pendingLenRef.current >= SEND_EVERY_SAMPLES) {
          const all = new Int16Array(pendingLenRef.current);
          let o = 0; for (const p of pendingRef.current) { all.set(p, o); o += p.length; }
          pendingRef.current = []; pendingLenRef.current = 0;
          sock.send(all.buffer);
        }
      };
      const sink = ctx.createGain(); sink.gain.value = 0;
      micSource.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
      procRef.current = proc;

      ws.onmessage = (ev) => {
        let m: Record<string, unknown>;
        try { m = JSON.parse(String(ev.data)); } catch { return; }
        switch (m.type) {
          case "audio": playChunk(String(m.data ?? "")); setPhase("speaking"); break;
          case "input_text":
            userTextRef.current += String(m.text ?? "");
            setUserTranscript(userTextRef.current);
            break;
          case "output_text":
            assistantTextRef.current += String(m.text ?? "");
            setAssistantTranscript(assistantTextRef.current);
            break;
          case "interrupted": stopPlayback(); break;
          case "turn_complete": flushTurn(); break;
          case "closing": {
            const reason = String(m.reason ?? "");
            releaseGrant();
            if (reason === "idle") markFallback("idle_timeout", "A conversa ao vivo foi encerrada depois de um tempo sem fala.");
            else if (reason === "max") markFallback("session_limit_reached", "Chegamos ao tempo máximo desta conversa ao vivo.");
            else if (reason === "provider" || reason === "provider_setup") markFallback("service_unavailable", "A conversa ao vivo caiu.");
            else { cleanup(); setPhase("idle"); }
            break;
          }
          case "error": setError(String(m.message ?? "Erro na voz ao vivo.")); break;
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) { releaseGrant(); markFallback("connection_failed", "A conexão da conversa ao vivo caiu."); }
      };

      // Medidores e fase (fala do aluno × voz do tutor).
      const micBuf = new Uint8Array(micAnalyser.fftSize); const outBuf = new Uint8Array(outAnalyser.fftSize);
      let lastSet = 0;
      const tick = () => {
        rafRef.current = requestAnimationFrame(tick);
        const now = performance.now();
        if (now - lastSet < 100) return;
        lastSet = now;
        micAnalyser.getByteTimeDomainData(micBuf); outAnalyser.getByteTimeDomainData(outBuf);
        const l = mutedRef.current ? 0 : rms(micBuf); const r = rms(outBuf);
        setLocalLevel(l); setRemoteLevel(r);
        setPhase(assistantPlaying() ? "speaking" : "listening");
      };
      rafRef.current = requestAnimationFrame(tick);

      const warnAt = (maxSeconds - 120) * 1000;
      if (warnAt > 0) warnTimerRef.current = window.setTimeout(() => optsRef.current.onSessionWarning?.(2), warnAt);
      setPhase("listening");
      return { ok: true, fallback: false, conversationId };
    } finally {
      connectingRef.current = false;
    }
  }, [cleanup, flushTurn, markFallback, playChunk, prepareSession, releaseGrant, stopPlayback]);

  const disconnect = useCallback(() => {
    cleanup();
    if (mountedRef.current) { setPhase("idle"); setUserTranscript(""); setAssistantTranscript(""); }
  }, [cleanup]);

  const sendJson = (msg: object) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !readyRef.current) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };

  const setMuted = useCallback((value: boolean) => {
    mutedRef.current = value;
    streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !value; });
    setMutedState(value);
  }, []);

  useEffect(() => () => { cleanup(); }, [cleanup]);

  const connected = phase === "listening" || phase === "speaking" || phase === "thinking" || phase === "connected";
  return {
    phase,
    connected,
    isUserSpeaking: connected && !muted && localAudioLevel > SPEAKING_LEVEL && phase !== "speaking",
    isAssistantSpeaking: phase === "speaking",
    userTranscript,
    assistantTranscript,
    lastUserTranscript,
    lastAssistantTranscript,
    lastCompletedTurn,
    userTranscriptConfidence: null,
    inputTranscriptIsRoughGuide: true,
    localAudioLevel,
    remoteAudioLevel,
    muted,
    error,
    fallbackReason,
    connect,
    disconnect,
    interrupt: () => { stopPlayback(); return connected; },
    finishSpeaking: () => sendJson({ type: "end_turn" }),
    sendText: (text: string) => {
      const t = text.trim().slice(0, 2000);
      if (!t) return false;
      typedRef.current = true; userTextRef.current = t; setUserTranscript(t);
      return sendJson({ type: "text", text: t });
    },
    speakOpening: (text: string) => sendJson({ type: "opening", text: text.slice(0, 500) }),
    applyServerGuidance: (g: WolfieRealtimeServerGuidance) => Promise.resolve(sendJson({
      type: "guidance",
      text: [`stage: ${g.currentStage}`, g.nextAction && `next: ${g.nextAction}`, g.pendingQuestion && `ask: ${g.pendingQuestion}`,
        g.requiresRetry ? "the learner should retry the last answer" : ""].filter(Boolean).join("; ").slice(0, 600),
    })),
    setMuted,
    toggleMuted: () => setMuted(!mutedRef.current),
    resumeAudio: async () => { try { await ctxRef.current?.resume(); return true; } catch { return false; } },
  };
}
