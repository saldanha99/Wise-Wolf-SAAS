// Missões em DADOS (etapa 1 da revisão pedagógica, 02/12/2026). Toda instrução tem inglês e português;
// o teste `missions.test.ts` reprova missão com campo bilíngue vazio.
import type { NpcId } from '../data';

/** Texto obrigatório nas duas línguas. `{name}` vira o apelido do cartão. */
export interface Bi { en: string; pt: string }

/** Como a criança respondeu (guardado por item; nunca áudio nem transcrição). */
export type AnswerMode = 'audio' | 'text' | 'tiles' | 'typed';

export interface ChooseOption { id: string; label: Bi; icon: string; /** Retrato/ilustração (arte do Codex); o emoji fica de reserva. */ image?: string }

export interface FeedbackRule {
  /** A resposta (normalizada) não contém esta palavra. */
  missing?: string;
  /** A resposta não começa com estas palavras. */
  startsNotWith?: string[];
  /** A palavra `a` aparece depois da `b` (ou falta). */
  before?: [string, string];
  feedback: Bi;
}

export type Activity =
  | { kind: 'name'; names: string[] }
  | {
    kind: 'choose';
    /** Fala ouvida e avaliada: o texto só aparece por "Prefiro ler" e a tradução só depois do envio. */
    listen?: { who: NpcId; line: Bi };
    options: ChooseOption[];
    answer: string;
    readInstead?: boolean;
  }
  | {
    kind: 'build';
    /** Modelo (frase-alvo) mostrado e tocado no "Mostre para mim" ou depois de 2 erros. */
    model: Bi;
    /** Peças (a peça `{name}` é o cartão do apelido, uma peça só). */
    tiles: string[];
    /** Sequências aceitas como ALVO (normalizadas; contrações já expandidas). */
    targets: string[][];
    /** Aceito em conversa, mas não demonstra o alvo: devolve o retorno e pede de novo. */
    alsoValid?: { tokens: string[]; feedback: Bi }[];
    hints: FeedbackRule[];
    /** R1/R2: repetição (frase visível desde o início). Q1/Q2: produção (frase escondida). */
    repeat: boolean;
    typing: boolean;
  }
  | { kind: 'gap'; before: string; after: string; options: string[]; answer: string; wrong: Bi }
  | {
    /** Separar itens nas quantidades pedidas (M06). A resposta é `id:n` em ordem alfabética, sem zeros. */
    kind: 'basket';
    listen?: { who: NpcId; line: Bi };
    items: ChooseOption[];
    answer: Record<string, number>;
    max: number;
    wrong: Bi;
    readInstead?: boolean;
  };

/** Quem aparece falando quando não é um morador (companheiros e o guia). */
export type Speaker = 'WISE' | 'lumi' | 'pebble' | 'sprout';

export interface StepDef {
  id: string;
  /** Com quem a criança fala nesta etapa (destino no diário e na seta). */
  npc: NpcId;
  /** Fala do personagem antes da atividade. */
  says?: Bi;
  /** Destino no diário quando a etapa muda de morador (padrão: "Talk to …"). */
  goTo?: Bi;
  instruction: Bi;
  activity: Activity;
  right: Bi;
  wrong?: Bi;
  /** Etapa de saída: aceita "Mostre para mim" e exige transferência sem modelo depois de ajuda. */
  output?: boolean;
  /** Personagens das variantes de transferência (a primeira é a etapa original). */
  variants?: { npc: NpcId; says: Bi; picture?: Picture }[];
  /** Quem fala na tela (o morador continua sendo o destino no mapa). */
  speaker?: Speaker;
  /** Cena mostrada na etapa (retrato com cartão de nome, animal, flor). Nunca traz a frase pronta. */
  picture?: Picture;
}

export interface Picture { image: string; caption?: Bi }

/** Missões do currículo (doc 02): M01–M09 obrigatórias, E01–E02 opcionais. */
export type MissionKey = 'M01' | 'M02' | 'M03' | 'M04' | 'M05' | 'M06' | 'M07' | 'M08' | 'M09' | 'E01' | 'E02' | 'C01' | 'C02';

/** Lugar do mapa onde a missão acontece em vez de um morador (M09: a ponte). */
export type MissionSpot = 'crystalBridge';

/** Achado do percurso: mostrado na mochila como lembrança, fora do inventário antigo (que quebra com item novo). */
export interface Keepsake { id: string; label: Bi; image: string }

export interface MissionDef {
  id: MissionKey;
  /** Cenário do painel (arte do Codex, REGION_IMAGE). */
  region?: import('../portraits').RegionId;
  /** Quem abre a missão (destino antes de começar). */
  giver: NpcId;
  /** A missão abre num lugar do mapa, não num morador. */
  at?: MissionSpot;
  /** Destino do diário antes de começar (padrão: "Talk to <giver>."). */
  startGoTo?: Bi;
  /** Baú lateral (C01, C02): fora da campanha, abre pelo mapa da aventura. */
  chest?: boolean;
  /** O avatar recebe um cartão de idade fictício (6–9) ao começar (M02). */
  ageCard?: boolean;
  title: Bi;
  objective: Bi;
  steps: StepDef[];
  /** Etapas que precisam de resultado válido para concluir. */
  required: string[];
  /** Etapas que precisam de resultado válido SEM ajuda. */
  independent: string[];
  reward: { coins: number; item?: 'map'; keepsake?: Keepsake };
  closing: { who: NpcId | 'WISE'; line: Bi }[];
  next: { npc: NpcId | 'gate'; instruction: Bi };
}

export interface ItemResult {
  ok: boolean;
  mode: AnswerMode;
  /** O acerto registrado veio com o modelo à vista (treino). */
  helped: boolean;
  attempts: number;
  /** Houve ajuda em alguma tentativa anterior deste item (o acerto final pode ser independente). */
  usedHelp?: boolean;
}

export interface MissionProgress {
  id: MissionKey;
  started: boolean;
  /** Índice da etapa atual em `steps`. */
  step: number;
  /** Variante de transferência ativa (0 = original). */
  variant: number;
  /** Quantas transferências já houve (reembaralha as peças a cada uma). */
  round?: number;
  attempts: number;
  /** Modelo mostrado na tentativa ATUAL. */
  helped: boolean;
  /** Apelido escolhido no cartão (só nas falas do piloto). */
  name: string;
  /** Idade FICTÍCIA do cartão do avatar (6–9), nunca a da criança (M02). */
  age?: number;
  results: Record<string, ItemResult>;
  done: boolean;
  rewarded: boolean;
  /** Save antigo que já tinha a apresentação: piloto como revisão, sem recompensa repetida. */
  review: boolean;
}
