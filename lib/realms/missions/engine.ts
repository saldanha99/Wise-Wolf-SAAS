// Executor de missões em dados: regras puras (sem React, sem rede), testadas em `missions.test.ts`.
// Nada avança por clique, caminhada ou "Next": só uma resposta conferida aqui libera a próxima etapa.
import type { Activity, AnswerMode, Bi, MissionDef, MissionProgress, StepDef } from './types';

export const OUTPUT_ERRORS_BEFORE_MODEL = 2;

export function newProgress(id: MissionDef['id'], review = false): MissionProgress {
  return { id, started: false, step: 0, variant: 0, round: 0, attempts: 0, helped: false, name: '', results: {}, done: false, rewarded: false, review };
}

/** Números por extenso (cartões de idade, quantidades). */
export const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const numberWord = (n?: number) => (n !== undefined && NUMBER_WORDS[n]) || '';

/** `{name}` = apelido do cartão; `{age}` = idade do cartão em palavra (EN) e em número (PT). */
export const fill = (text: string, name: string, age?: number, lang: 'en' | 'pt' = 'en') =>
  text.replace(/\{name\}/g, name || 'Sky').replace(/\{age\}/g, age === undefined ? '' : lang === 'en' ? numberWord(age) : String(age));
export const fillBi = (b: Bi, name: string, age?: number): Bi => ({ en: fill(b.en, name, age, 'en'), pt: fill(b.pt, name, age, 'pt') });

export const currentStep = (m: MissionDef, p: MissionProgress): StepDef | null => (p.done ? null : m.steps[p.step] ?? null);

/** Com quem a criança fala agora (a variante de transferência troca o interlocutor). */
export function currentNpc(m: MissionDef, p: MissionProgress) {
  const st = currentStep(m, p);
  if (!st) return null;
  return st.variants?.[p.variant]?.npc ?? st.npc;
}

export function currentSays(m: MissionDef, p: MissionProgress): Bi | undefined {
  const st = currentStep(m, p);
  return st?.variants?.[p.variant]?.says ?? st?.says;
}

// --- normalização ------------------------------------------------------------------------

const GREETINGS = new Set(['hello', 'hi', 'hey']);

/**
 * Palavras da resposta digitada ou montada: caixa, espaços, pontuação, apóstrofo tipográfico, cumprimento
 * inicial e contrações ("I'm" → "i am", "he's" → "he is") não mudam o resultado. O apelido é UMA peça.
 */
export function normalizeTokens(raw: string, name: string): string[] {
  // Chaves digitadas não viram o cartão do apelido ("My name is {name}" não passa) — Revisor 02/12.
  let text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[{}]/g, ' ')
    // Algarismo digitado vale o número por extenso ("8" = "eight").
    .replace(/\b(10|[0-9])\b/g, d => ` ${NUMBER_WORDS[Number(d)]} `);
  const nm = name.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Só a palavra inteira ("issky" não vira "is {name}").
  if (nm) text = text.replace(new RegExp(`(^|[^a-z])${nm}(?=$|[^a-z])`, 'g'), '$1 {name} ');
  text = text
    .replace(/\b(i)'m\b/g, '$1 am')
    .replace(/\b(he|she|it|what|that)'s\b/g, '$1 is')
    .replace(/\b(you|we|they)'re\b/g, '$1 are')
    .replace(/[^a-z{}' ]+/g, ' ');
  const tokens = text.split(/\s+/).filter(Boolean);
  while (tokens.length > 1 && GREETINGS.has(tokens[0])) tokens.shift();
  return tokens;
}

/** Peça do cartão de apelido vira `{name}`; a da idade, a palavra do número; as outras, minúsculas. */
export const tileToken = (tile: string, age?: number) => (tile === '{name}' ? '{name}' : tile === '{age}' ? numberWord(age) : tile.toLowerCase());

/** Alvos com `{age}` viram a palavra da idade do cartão. */
const withVars = (tokens: string[], age?: number) => tokens.map(t => (t === '{age}' ? numberWord(age) : t));

const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);

/** Cesta como texto estável: `apple:3,egg:2` (ordem alfabética, sem zeros). */
export const basketKey = (counts: Record<string, number>) =>
  Object.keys(counts).filter(k => counts[k] > 0).sort().map(k => `${k}:${counts[k]}`).join(',');

export type Verdict =
  | { kind: 'correct' }
  | { kind: 'alsoValid'; feedback: Bi }
  | { kind: 'wrong'; feedback?: Bi };

export function checkAnswer(activity: Activity, answer: string | string[], age?: number): Verdict {
  switch (activity.kind) {
    case 'name':
      return typeof answer === 'string' && activity.names.includes(answer) ? { kind: 'correct' } : { kind: 'wrong' };
    case 'choose':
      return answer === activity.answer ? { kind: 'correct' } : { kind: 'wrong' };
    case 'gap':
      return answer === activity.answer ? { kind: 'correct' } : { kind: 'wrong', feedback: activity.wrong };
    case 'basket':
      return typeof answer === 'string' && answer === basketKey(activity.answer) ? { kind: 'correct' } : { kind: 'wrong', feedback: activity.wrong };
    case 'build': {
      const tokens = Array.isArray(answer) ? answer : [];
      if (activity.targets.some(t => same(tokens, withVars(t, age)))) return { kind: 'correct' };
      const also = activity.alsoValid?.find(a => same(tokens, withVars(a.tokens, age)));
      if (also) return { kind: 'alsoValid', feedback: also.feedback };
      const v = (t: string) => (t === '{age}' && age !== undefined ? numberWord(age) : t);
      for (const h of activity.hints) {
        if (h.missing && !tokens.includes(v(h.missing))) return { kind: 'wrong', feedback: h.feedback };
        if (h.startsNotWith && !same(tokens.slice(0, h.startsNotWith.length), h.startsNotWith)) return { kind: 'wrong', feedback: h.feedback };
        if (h.before) {
          const a = tokens.indexOf(v(h.before[0])), b = tokens.indexOf(v(h.before[1]));
          if (a < 0 || b < 0 || a > b) return { kind: 'wrong', feedback: h.feedback };
        }
      }
      return { kind: 'wrong' };
    }
  }
}

// --- progresso ----------------------------------------------------------------------------

export interface SubmitResult {
  progress: MissionProgress;
  verdict: Verdict;
  /** Mostrar e tocar o modelo agora (2 erros no mesmo item de saída). */
  showModel: boolean;
  /** Acertou com ajuda: segue para um item equivalente sem o modelo (transferência). */
  transfer: boolean;
  /** Etapa liberada (o executor muda de etapa). */
  advanced: boolean;
  /** Missão concluída nesta resposta (todas as provas válidas). */
  completed: boolean;
}

/**
 * Confere uma resposta da etapa atual. `mode` é o canal (toque, digitação, leitura em vez de áudio).
 * Acerto sem ajuda libera a etapa; acerto depois do modelo conta como treino e pede transferência
 * (outra variante, peças reembaralhadas, modelo escondido) até sair um acerto independente.
 */
export function submit(m: MissionDef, p: MissionProgress, answer: string | string[], mode: AnswerMode): SubmitResult {
  const st = currentStep(m, p);
  if (!st) return { progress: p, verdict: { kind: 'wrong' }, showModel: false, transfer: false, advanced: false, completed: false };
  const verdict = checkAnswer(st.activity, answer, p.age);
  const base = { verdict, showModel: false, transfer: false, advanced: false, completed: false };

  if (verdict.kind !== 'correct') {
    const attempts = p.attempts + 1;
    const showModel = !!st.output && !p.helped && attempts >= OUTPUT_ERRORS_BEFORE_MODEL;
    return { ...base, progress: { ...p, attempts, helped: p.helped || showModel }, showModel };
  }

  let next: MissionProgress = { ...p };
  if (st.activity.kind === 'name' && typeof answer === 'string') next = { ...next, name: answer, started: true };

  if (st.output && p.helped) {
    // Treino com modelo: registra e oferece a transferência (variante seguinte, sem modelo).
    const variants = st.variants?.length ?? 1;
    next = {
      ...next,
      results: { ...next.results, [st.id]: { ok: true, mode, helped: true, attempts: p.attempts + 1, usedHelp: true } },
      variant: (p.variant + 1) % variants,
      round: (p.round ?? 0) + 1,
      attempts: 0,
      helped: false,
    };
    return { ...base, progress: next, transfer: true };
  }

  next = {
    ...next,
    results: { ...next.results, [st.id]: { ok: true, mode, helped: false, attempts: p.attempts + 1, usedHelp: !!p.results[st.id]?.usedHelp } },
    step: p.step + 1,
    variant: 0,
    attempts: 0,
    helped: false,
  };
  const completed = next.step >= m.steps.length && missionPassed(m, next);
  if (completed) next = { ...next, done: true };
  return { ...base, progress: next, advanced: true, completed };
}

/** "Show me / Mostre para mim": mostra e toca o modelo; o próximo acerto conta como treino. */
export function requestModel(m: MissionDef, p: MissionProgress): MissionProgress {
  const st = currentStep(m, p);
  return st?.output ? { ...p, helped: true } : p;
}

/** Concluída só com todas as provas válidas e as de produção sem ajuda. */
export function missionPassed(m: MissionDef, p: MissionProgress): boolean {
  return m.required.every(id => p.results[id]?.ok) && m.independent.every(id => p.results[id]?.ok && !p.results[id]?.helped);
}

/** Embaralha de forma estável por etapa e variante (recarregar mostra a mesma ordem). */
export function shuffled<T>(items: readonly T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const j = Math.abs(h) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Confere que todo texto exibido da missão tem as duas línguas (usado no teste). */
export function missingTranslations(m: MissionDef): string[] {
  const bad: string[] = [];
  const chk = (b: Bi | undefined, where: string) => { if (b && (!b.en.trim() || !b.pt.trim())) bad.push(where); };
  chk(m.title, 'title'); chk(m.objective, 'objective'); chk(m.next.instruction, 'next'); chk(m.startGoTo, 'startGoTo'); chk(m.reward.keepsake?.label, 'keepsake');
  m.closing.forEach((c, i) => chk(c.line, `closing.${i}`));
  m.steps.forEach(st => {
    chk(st.says, `${st.id}.says`); chk(st.goTo, `${st.id}.goTo`); chk(st.instruction, `${st.id}.instruction`); chk(st.right, `${st.id}.right`); chk(st.wrong, `${st.id}.wrong`);
    st.variants?.forEach((v, i) => { chk(v.says, `${st.id}.variant${i}`); chk(v.picture?.caption, `${st.id}.variant${i}.picture`); });
    chk(st.picture?.caption, `${st.id}.picture`);
    const a = st.activity;
    if (a.kind === 'choose') { chk(a.listen?.line, `${st.id}.listen`); a.options.forEach(o => chk(o.label, `${st.id}.option.${o.id}`)); }
    if (a.kind === 'gap') chk(a.wrong, `${st.id}.gap.wrong`);
    if (a.kind === 'basket') { chk(a.wrong, `${st.id}.basket.wrong`); chk(a.listen?.line, `${st.id}.listen`); a.items.forEach(o => chk(o.label, `${st.id}.item.${o.id}`)); }
    if (a.kind === 'build') { chk(a.model, `${st.id}.model`); a.hints.forEach((h, i) => chk(h.feedback, `${st.id}.hint${i}`)); a.alsoValid?.forEach((v, i) => chk(v.feedback, `${st.id}.also${i}`)); }
  });
  return bad;
}

/** Cena da etapa (a variante de transferência pode trocar a imagem). */
export function currentPicture(m: MissionDef, p: MissionProgress) {
  const st = currentStep(m, p);
  return st?.variants?.[p.variant]?.picture ?? st?.picture;
}
