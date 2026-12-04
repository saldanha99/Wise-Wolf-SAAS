import { describe, expect, it } from 'vitest';
import {
  compareDeskUrgency,
  conversionPct,
  deskErrorMessage,
  fillQuickReply,
  filterQuickReplies,
  formatDuration,
  groupAgenda,
  matchesDeskView,
  queueLabel,
  quickReplyQuery,
  scoreTone,
  slaCountdown,
  slaState,
  validateQuickReplies,
  type LeadActivity,
} from './desk';

const NOW = Date.parse('2026-12-04T15:00:00.000Z'); // 12:00 em São Paulo

describe('prazo de resposta', () => {
  it('sem prazo não sinaliza nada', () => {
    expect(slaState({ sla_due_at: null, sla_breached: false, waiting_since: null }, NOW)).toBe('none');
  });

  it('fica "soon" nos últimos 20% e "late" quando vence', () => {
    const waiting = new Date(NOW - 8 * 60_000).toISOString();
    expect(slaState({ sla_due_at: new Date(NOW + 30 * 60_000).toISOString(), waiting_since: waiting }, NOW)).toBe('ok');
    expect(slaState({ sla_due_at: new Date(NOW + 60_000).toISOString(), waiting_since: waiting }, NOW)).toBe('soon');
    expect(slaState({ sla_due_at: new Date(NOW - 1000).toISOString(), waiting_since: waiting }, NOW)).toBe('late');
  });

  it('o estouro marcado pelo banco vale mesmo sem data', () => {
    expect(slaState({ sla_due_at: null, sla_breached: true }, NOW)).toBe('late');
  });

  it('contagem em texto curto', () => {
    expect(slaCountdown(new Date(NOW + 5 * 60_000).toISOString(), NOW)).toBe('vence em 5 min');
    expect(slaCountdown(new Date(NOW - 90 * 60_000).toISOString(), NOW)).toBe('atrasada 1 h 30');
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(42)).toBe('42 s');
    expect(formatDuration(3 * 86_400)).toBe('3 d');
  });
});

describe('recortes da lista', () => {
  const mine = { assigned_to: 'eu', desk_status: 'ABERTA' as const };
  const queued = { assigned_to: null, desk_status: 'ABERTA' as const };
  const ai = { assigned_to: null, desk_status: 'IA' as const };
  const resolvedMine = { assigned_to: 'eu', desk_status: 'RESOLVIDA' as const };

  it('"Minhas" mostra só as abertas/aguardando comigo', () => {
    expect(matchesDeskView(mine, 'mine', 'eu')).toBe(true);
    expect(matchesDeskView(resolvedMine, 'mine', 'eu')).toBe(false);
    expect(matchesDeskView(queued, 'mine', 'eu')).toBe(false);
  });

  it('"Fila" é aberta sem dono; IA não entra', () => {
    expect(matchesDeskView(queued, 'queue', 'eu')).toBe(true);
    expect(matchesDeskView(ai, 'queue', 'eu')).toBe(false);
  });

  it('urgência: prioridade e depois o prazo mais próximo', () => {
    const rows = [
      { assigned_to: null, priority: 'NORMAL' as const, sla_due_at: '2026-12-04T15:10:00Z' },
      { assigned_to: null, priority: 'URGENTE' as const, sla_due_at: null },
      { assigned_to: null, priority: 'NORMAL' as const, sla_due_at: '2026-12-04T15:05:00Z' },
    ];
    const sorted = [...rows].sort(compareDeskUrgency);
    expect(sorted.map((r) => `${r.priority}:${r.sla_due_at}`)).toEqual([
      'URGENTE:null',
      'NORMAL:2026-12-04T15:05:00Z',
      'NORMAL:2026-12-04T15:10:00Z',
    ]);
  });

  it('rótulo de setor usa o cadastro da escola e cai no padrão', () => {
    expect(queueLabel('VENDAS')).toBe('Vendas');
    expect(queueLabel('POS', [{ key: 'POS', label: 'Pós-venda', sla_min: 60 }])).toBe('Pós-venda');
    expect(queueLabel(null)).toBe('Sem setor');
  });
});

describe('respostas rápidas', () => {
  const mine = [{ shortcut: 'preco', title: 'Preço', text: 'Oi {nome}, o plano é...' }];
  const team = [
    { shortcut: 'preco', title: 'Preço (equipe)', text: 'outro' },
    { shortcut: 'horario', title: 'Horários', text: 'Temos aulas...' },
    { shortcut: 'experimental', title: 'Aula experimental de preço zero', text: 'A aula...' },
  ];

  it('só abre com "/" no começo', () => {
    expect(quickReplyQuery('/pre')).toBe('pre');
    expect(quickReplyQuery('/')).toBe('');
    expect(quickReplyQuery('oi /pre')).toBeNull();
  });

  it('a minha vence a da equipe com o mesmo atalho; começo do atalho antes', () => {
    const found = filterQuickReplies(mine, team, 'pre');
    expect(found.map((item) => item.title)).toEqual(['Preço', 'Aula experimental de preço zero']);
  });

  it('{nome} vira o primeiro nome', () => {
    expect(fillQuickReply('Oi {nome}, tudo bem?', 'Maria Clara Souza')).toBe('Oi Maria, tudo bem?');
    expect(fillQuickReply('Oi {nome}, tudo bem?', null)).toBe('Oi, tudo bem?');
  });

  it('valida como o banco', () => {
    expect(validateQuickReplies(mine)).toBeNull();
    expect(validateQuickReplies([...mine, { shortcut: '/preco', title: '', text: 'x' }])).toContain('duas vezes');
    expect(validateQuickReplies([{ shortcut: 'com espaço', title: '', text: 'x' }])).toContain('inválido');
    expect(validateQuickReplies([{ shortcut: 'ok', title: '', text: '  ' }])).toContain('sem texto');
  });
});

describe('agenda', () => {
  const base: Omit<LeadActivity, 'id' | 'due_at' | 'done_at' | 'kind'> = {
    tenant_id: 't', lead_id: null, title: 'x', details: '', owner_id: 'eu',
    duration_min: null, link: null, created_at: '2026-12-01T00:00:00Z',
  };
  const item = (id: string, kind: LeadActivity['kind'], due: string | null, done: string | null = null): LeadActivity =>
    ({ ...base, id, kind, due_at: due, done_at: done });

  it('agrupa por dia no fuso de São Paulo', () => {
    const groups = groupAgenda([
      item('ontem', 'TAREFA', '2026-12-03T20:00:00Z'),
      item('hoje-cedo', 'TAREFA', '2026-12-04T12:00:00Z'), // 9h, já passou
      item('hoje-tarde', 'LIGACAO', '2026-12-04T19:00:00Z'),
      item('noite', 'REUNIAO', '2026-12-05T01:30:00Z'), // 22h30 de hoje em SP
      item('amanha', 'REUNIAO', '2026-12-05T14:00:00Z'),
      item('semana', 'TAREFA', '2026-12-09T14:00:00Z'),
      item('depois', 'TAREFA', '2026-12-30T14:00:00Z'),
      item('sem-data', 'NOTA', null),
      item('feita', 'TAREFA', '2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z'),
    ], NOW);
    const byBucket = Object.fromEntries(groups.map((g) => [g.bucket, g.items.map((i) => i.id)]));
    expect(byBucket).toEqual({
      late: ['ontem', 'hoje-cedo'],
      today: ['hoje-tarde', 'noite'],
      tomorrow: ['amanha'],
      week: ['semana'],
      later: ['depois'],
      undated: ['sem-data'],
      done: ['feita'],
    });
    expect(groups[0].label).toBe('Atrasadas');
  });
});

describe('relatório', () => {
  it('faixa da nota e conversão', () => {
    expect(scoreTone(8.4)).toBe('good');
    expect(scoreTone(6)).toBe('ok');
    expect(scoreTone(3)).toBe('bad');
    expect(scoreTone(null)).toBe('none');
    expect(conversionPct(3, 12)).toBe(25);
    expect(conversionPct(0, 0)).toBeNull();
  });

  it('erro do banco vira frase', () => {
    expect(deskErrorMessage(new Error('desk_contact_has_no_ai'))).toContain('não é lead');
    expect(deskErrorMessage({ message: 'desk_quick_reply_invalid: x y' })).toContain('item inválido');
    expect(deskErrorMessage(new Error('falha qualquer'))).toBe('falha qualquer');
  });
});
