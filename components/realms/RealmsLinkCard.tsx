// Cartão do professor: gera o link pessoal do aluno para o Forgotten Realms e
// abre o modo professor. O link vale só para aquele aluno e substitui o anterior.
import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface StudentRow { id: string; full_name: string | null }

const RealmsLinkCard: React.FC = () => {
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
    if (!window.confirm('Gerar um link novo? O link anterior deste aluno para de funcionar (o progresso continua salvo).')) return;
    setBusy(true); setMsg(''); setLink('');
    const { data, error } = await supabase.rpc('realm_issue_link', { p_student: studentId });
    setBusy(false);
    if (error || !data?.ok) { setMsg(data?.reason === 'aluno_inativo' ? 'Este aluno não está ativo.' : 'Não foi possível gerar o link.'); return; }
    setLink(`${window.location.origin}/realms?t=${data.token}`);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setMsg('Link copiado. Mande só para a família deste aluno.'); } catch { window.prompt('Copie o link:', link); }
  };

  return (
    <div data-tour="realms-link" className="rounded-2xl border border-brand-border bg-gradient-to-r from-pink-200 via-rose-100 to-sky-200 p-5 text-slate-900">
      <p className="font-black">🐺🌸 Wise Wolves — The Forgotten Realms</p>
      <p className="text-xs text-slate-700">RPG em inglês só para alunos matriculados. Cada aluno entra pelo link pessoal (sem senha) e o progresso fica salvo na escola. O link é pessoal: não mande em grupo.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Aluno" value={studentId} onChange={e => { setStudentId(e.target.value); setLink(''); setMsg(''); }} className="min-w-[180px] rounded-lg bg-white px-2 py-1.5 text-sm font-bold">
          {students.length === 0 && <option value="">Nenhum aluno</option>}
          {students.map(s => <option key={s.id} value={s.id}>{s.full_name ?? 'Aluno'}</option>)}
        </select>
        <button type="button" onClick={() => void issue()} disabled={!studentId || busy} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-black text-white disabled:opacity-50">{busy ? 'Gerando…' : 'Gerar link do aluno'}</button>
        <a href="/realms?mode=teacher" target="_blank" rel="noreferrer" className="rounded-lg bg-white px-3 py-1.5 text-sm font-bold">Modo professor ▶</a>
      </div>
      {link && <div className="mt-2 flex flex-wrap items-center gap-2"><code className="max-w-full truncate rounded bg-white/70 px-2 py-1 text-xs">{link}</code><button type="button" onClick={() => void copy()} className="rounded-lg bg-teal-500 px-3 py-1 text-sm font-black text-white">Copiar</button></div>}
      {msg && <p className="mt-1 text-xs font-bold text-slate-700">{msg}</p>}
    </div>
  );
};

export default RealmsLinkCard;
