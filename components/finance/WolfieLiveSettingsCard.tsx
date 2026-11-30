import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Mic } from 'lucide-react';
import { supabase } from '../../lib/supabase';

// Wolfie ao vivo: modelo e travas de custo (decisão do Vinícius, 30/11/2026). Só direção.
// O interruptor vale na próxima conversa que o aluno abrir (a que está em andamento segue).
// Migration 20261130170000 (wolfie_realtime_settings_get/_save).

type Provider = 'GEMINI' | 'OPENAI_MINI' | 'OPENAI_FULL';
interface LiveSettings { provider: Provider; model_mode?: 'MINI' | 'FULL'; daily_cap_minutes: number; idle_seconds: number; max_output_tokens: number }

const PROVIDERS: { id: Provider; label: string; hint: string }[] = [
  { id: 'GEMINI', label: 'Gemini 3.1 Flash Live', hint: 'Principal · ~74% mais barato · se falhar, cai sozinho na OpenAI' },
  { id: 'OPENAI_MINI', label: 'OpenAI mini', hint: 'gpt-realtime-2.1-mini · precisa de crédito na OpenAI' },
  { id: 'OPENAI_FULL', label: 'OpenAI completo', hint: 'gpt-realtime-2.1 · o modelo anterior, mais caro' },
];

const FIELDS: { key: 'daily_cap_minutes' | 'idle_seconds' | 'max_output_tokens'; label: string; hint: string; min: number; max: number }[] = [
  { key: 'daily_cap_minutes', label: 'Teto por aluno por dia (min)', hint: '0 = sem teto. Ao bater, o aluno segue no modo clássico até o dia seguinte.', min: 0, max: 240 },
  { key: 'idle_seconds', label: 'Encerrar sem fala depois de (s)', hint: 'A conversa ao vivo é desligada sozinha quando ninguém fala por esse tempo (60–90 s recomendado).', min: 30, max: 600 },
  { key: 'max_output_tokens', label: 'Tamanho máximo da resposta (tokens)', hint: '200 ≈ 10 s de fala (no Gemini o servidor dobra, porque o áudio conta mais tokens).', min: 100, max: 1024 },
];

const WolfieLiveSettingsCard: React.FC = () => {
  const [s, setS] = useState<LiveSettings | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('wolfie_realtime_settings_get', {});
    if (error) { setMissing(true); return; }
    setMissing(false); setS(data as LiveSettings);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (next: LiveSettings) => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('wolfie_realtime_settings_save', { p_settings: next });
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setS(next);
    setMsg('Salvo. Vale na próxima conversa ao vivo que o aluno abrir.');
  };

  if (missing) return null;
  return (
    <div data-tour="wolfie-live-settings" className="bg-brand-surface border border-brand-border rounded-2xl p-5">
      <h3 className="text-sm font-bold text-brand-text flex items-center gap-2"><Mic size={16} /> Wolfie ao vivo: provedor e travas de custo</h3>
      {!s ? (
        <div className="flex items-center gap-2 text-brand-muted text-sm py-3"><Loader2 className="animate-spin" size={16} /> Carregando…</div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {PROVIDERS.map(p => (
              <button key={p.id} type="button" disabled={busy} onClick={() => void save({ ...s, provider: p.id })}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs text-left ${s.provider === p.id ? 'bg-brand-accent/10 text-brand-accent border-brand-accent' : 'border-brand-border text-brand-text'}`}>
                <span className="font-bold block">{p.label}</span><span className="text-[10px] opacity-80">{p.hint}</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-brand-muted mt-1">Trocar aqui vale na hora para a próxima conversa; não precisa publicar nada.</p>
          <div className="grid sm:grid-cols-3 gap-3 mt-3">
            {FIELDS.map(f => (
              <label key={f.key} className="text-xs">
                <span className="font-bold text-brand-text">{f.label}</span>
                <input type="number" min={f.min} max={f.max} value={s[f.key]}
                  onChange={e => setS({ ...s, [f.key]: Number(e.target.value) })}
                  className="mt-1 w-full border border-brand-border rounded-lg px-2 py-2 bg-brand-surface text-brand-text" />
                <span className="text-[10px] text-brand-muted">{f.hint}</span>
              </label>
            ))}
          </div>
          <div className="flex items-center gap-3 mt-3 flex-wrap">
            <button type="button" disabled={busy} onClick={() => void save(s)} className="min-h-[44px] px-4 rounded-xl bg-brand-accent text-white text-xs font-bold disabled:opacity-50">Salvar travas</button>
            {msg && <span className="text-xs text-brand-muted flex items-center gap-1"><CheckCircle2 size={14} /> {msg}</span>}
          </div>
        </>
      )}
    </div>
  );
};

export default WolfieLiveSettingsCard;
