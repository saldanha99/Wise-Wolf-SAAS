// Cartão do professor: gera o link pessoal do aluno para o Forgotten Realms e
// abre o modo professor. O link vale só para aquele aluno e substitui o anterior.
// O link pessoal abre o jogo sem login (o aluno não precisa saber entrar no portal).
// Também aparece dentro do Modo professor (inGame), para gerar o link durante a aula.
import { GAME_NAME } from '../../lib/realms/brand';
import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface StudentRow { id: string; full_name: string | null }

const RealmsLinkCard: React.FC<{ inGame?: boolean }> = ({ inGame = false }) => {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [studentId, setStudentId] = useState('');
  const [link, setLink] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void supabase.rpc('my_planner_students').then(({ data }) => {
      if (!alive || !Array.isArray(data)) return;
      const rows = (data as StudentRow[]).filter((r, i, all) => all.findIndex(x => x.id === r.id) === i);
      setStudents(rows);
      if (rows[0]) setStudentId(rows[0].id);
    });
    return () => { alive = false; };
  }, []);

  const issue = async () => {
    if (!studentId) return;
    if (!window.confirm('Gerar o link deste aluno? Se ele já tinha um link, o antigo para de funcionar (o progresso continua salvo).')) return;
    setBusy(true); setMsg(''); setLink('');
    const { data, error } = await supabase.rpc('realm_issue_link', { p_student: studentId });
    setBusy(false);
    if (error || !data?.ok) { setMsg(data?.reason === 'aluno_inativo' ? 'Este aluno não está ativo.' : 'Não foi possível gerar o link.'); return; }
    const url = `${window.location.origin}/realms?t=${data.token}`;
    setLink(url);
    try { await navigator.clipboard.writeText(url); setMsg('Link copiado. Mande só para este aluno (ou a família dele): abre o jogo sem login.'); } catch { /* o botão Copiar continua */ }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setMsg('Link copiado. Mande só para este aluno (ou a família dele): abre o jogo sem login.'); } catch { window.prompt('Copie o link:', link); }
  };

  return (
    <div data-tour="realms-link" className={inGame ? 'rounded-2xl bg-sky-50 p-3 text-slate-900' : 'rounded-2xl border border-brand-border bg-gradient-to-r from-pink-200 via-rose-100 to-sky-200 p-5 text-slate-900'}>
      <p className="font-black">{inGame ? '🔗 Link para o aluno jogar' : `🌟 ${GAME_NAME}`}</p>
      <p className="text-xs text-slate-700">Para o aluno jogar: escolha o aluno, toque em <b>Gerar link do aluno</b> e mande o link copiado a ele (WhatsApp ou chat do Meet). Abre direto, <b>sem login e sem senha</b>, e o progresso fica salvo. O link é pessoal: não mande em grupo.{inGame ? ' O endereço desta tela (Modo professor) não funciona para o aluno.' : ' O "Modo professor" é só para você compartilhar a tela: não mande esse endereço ao aluno.'}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Aluno" value={studentId} onChange={e => { setStudentId(e.target.value); setLink(''); setMsg(''); }} className="min-w-[180px] rounded-lg bg-white px-2 py-1.5 text-sm font-bold">
          {students.length === 0 && <option value="">Nenhum aluno</option>}
          {students.map(s => <option key={s.id} value={s.id}>{s.full_name ?? 'Aluno'}</option>)}
        </select>
        <button type="button" onClick={() => void issue()} disabled={!studentId || busy} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50">{busy ? 'Gerando…' : 'Gerar link do aluno'}</button>
        {!inGame && <a href="/realms?mode=teacher" target="_blank" rel="noreferrer" className="rounded-lg bg-white px-3 py-1.5 text-sm font-bold">Modo professor ▶ (só para você)</a>}
      </div>
      {link && <div className="mt-2 flex flex-wrap items-center gap-2"><code className="max-w-full truncate rounded bg-white/70 px-2 py-1 text-xs">{link}</code><button type="button" onClick={() => void copy()} className="rounded-lg bg-teal-500 px-3 py-1 text-sm font-black text-white">Copiar</button></div>}
      {msg && <p className="mt-1 text-xs font-bold text-slate-700">{msg}</p>}
    </div>
  );
};

export default RealmsLinkCard;
