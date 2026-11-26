/**
 * "Última aula": o botão em Aulas de Hoje abre Transcrições já filtrado no
 * aluno. Mesmo desenho do plannerIntent: sessionStorage, consumido uma vez.
 */
export interface TranscriptIntent {
  studentId: string;
  studentName?: string;
  /** Abre direto a aula mais recente do aluno. */
  openLatest?: boolean;
}

const KEY = 'wisewolf.transcripts.intent';

export function setTranscriptIntent(intent: TranscriptIntent): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(intent));
  } catch {
    // Sem storage: o professor escolhe o aluno na lista.
  }
}

export function takeTranscriptIntent(): TranscriptIntent | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const parsed = JSON.parse(raw) as Partial<TranscriptIntent>;
    if (!parsed || typeof parsed.studentId !== 'string' || !parsed.studentId) return null;
    return {
      studentId: parsed.studentId,
      studentName: typeof parsed.studentName === 'string' ? parsed.studentName : undefined,
      openLatest: parsed.openLatest === true,
    };
  } catch {
    return null;
  }
}
