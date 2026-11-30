// Voz ao vivo do Wolfie com dois provedores (decisão do Vinícius, 30/11/2026):
// Gemini Live primeiro; se a escola escolheu a OpenAI no interruptor, ou o Gemini/servidor de voz
// falhar antes de conectar, cai sozinho no WebRTC da OpenAI (gpt-realtime-2.1-mini ou o completo,
// conforme a tela da direção). Sem crédito na OpenAI, o aluno segue no modo clássico como antes.
import { useCallback, useRef, useState } from "react";
import { useWolfieRealtime, type WolfieRealtimeController, type WolfieRealtimeOptions } from "./useWolfieRealtime";
import { useWolfieGeminiLive } from "./useWolfieGeminiLive";

export type WolfieLiveProvider = "gemini" | "openai";

export function useWolfieLiveVoice(options: WolfieRealtimeOptions): WolfieRealtimeController & { provider: WolfieLiveProvider } {
  const [provider, setProvider] = useState<WolfieLiveProvider>("gemini");
  // Escola que escolheu a OpenAI: depois da 1ª resposta, vai direto (sem preparar duas vezes).
  const schoolUsesOpenAiRef = useRef(false);
  const openai = useWolfieRealtime(options);
  const gemini = useWolfieGeminiLive(options);
  const geminiConnect = gemini.connect;
  const openaiConnect = openai.connect;

  const connect = useCallback(async () => {
    if (!schoolUsesOpenAiRef.current) {
      const r = await geminiConnect();
      if (r.ok || !r.switchable) { setProvider("gemini"); return r; }
      if (r.code === "REALTIME_PROVIDER_OPENAI") schoolUsesOpenAiRef.current = true;
      else console.warn("[wolfie] Gemini indisponível; tentando a reserva", { code: r.code });
    }
    setProvider("openai");
    return await openaiConnect();
  }, [geminiConnect, openaiConnect]);

  const active = provider === "gemini" ? gemini : openai;
  return { ...active, connect, provider };
}
