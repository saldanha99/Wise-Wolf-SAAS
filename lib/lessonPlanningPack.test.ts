import { describe, expect, it } from 'vitest';
import { buildPlanningPack, sanitizeForExternalAi, TRANSCRIPT_PACK_LIMIT } from './lessonPlanningPack';

const people = { studentName: 'André de Souza Freitas', teacherName: 'Bruna Barros Feitosa' };

describe('sanitizeForExternalAi', () => {
  it('troca os nomes do aluno e do professor, com ou sem acento', () => {
    const out = sanitizeForExternalAi('Bruna Barros: Hi André! Andre Freitas: Hello Bruna.', people);
    expect(out).toBe('Professor: Hi Aluno! Aluno: Hello Professor.');
  });

  it('não troca pedaço de outra palavra nem preposição do nome', () => {
    const out = sanitizeForExternalAi('Andressa came from the de-facto area', people);
    expect(out).toBe('Andressa came from the de-facto area');
  });

  it('remove e-mail, link, telefone e números longos, mas mantém números curtos', () => {
    const out = sanitizeForExternalAi(
      'Mail aluno@exemplo.com, site https://x.com/a, phone (11) 98765-4321, CPF 123.456.789-09, card 4111111111111111, page 42',
      people,
    );
    expect(out).not.toMatch(/exemplo|x\.com|98765|456|4111/);
    expect(out).toContain('page 42');
  });
});

describe('buildPlanningPack', () => {
  it('monta o pacote sem nenhum nome e com o resumo e o material', () => {
    const pack = buildPlanningPack({
      ...people,
      level: 'B1',
      classDateLabel: 'qua 25/11/2026 às 20:00',
      summaryApproved: true,
      summary: {
        lesson_objective: 'Present perfect com André',
        recurring_errors: ['I have went', 'he go'],
        recommended_next_step: 'Revisar past participle',
      },
      material: { title: 'BOOK B1', part_number: 2, reference: 'Unit 4, p. 30' },
      transcript: 'Bruna: How was your weekend, André?\nAndré: I have went to the beach.',
    });
    expect(pack).not.toMatch(/Andr[ée]|Bruna/);
    expect(pack).toContain('Nível do aluno: B1');
    expect(pack).toContain('BOOK B1, parte 2 (parou em: Unit 4, p. 30)');
    expect(pack).toContain('Erros recorrentes: I have went; he go');
    expect(pack).toContain('Professor: How was your weekend, Aluno?');
    expect(pack).not.toContain('rascunho');
  });

  it('avisa quando o resumo é rascunho e corta transcrição longa pelo fim', () => {
    const pack = buildPlanningPack({
      ...people,
      classDateLabel: 'hoje',
      summaryApproved: false,
      transcript: 'x'.repeat(TRANSCRIPT_PACK_LIMIT + 500) + 'FIM',
    });
    expect(pack).toContain('rascunho, ainda não revisado');
    expect(pack).toContain('(trecho final)');
    expect(pack).toContain('FIM');
    expect(pack).toContain('sem resumo desta aula');
  });
});

describe('nomes da conta Google', () => {
  it('troca o nome de quem fala mesmo quando difere do cadastro', () => {
    const text = 'Íris Morena: Hi! Where is Bento?\nBento Ramos: Here.\n* [Íris Morena] Enviar a tarefa\nLia Paz: oi\nLia Paz: tchau';
    const out = sanitizeForExternalAi(text, { studentName: 'Bento Ramos da Silva', teacherName: 'Morena Pires Fixture' });
    expect(out).not.toMatch(/Íris|Iris|Morena|Bento|Ramos|Lia|Paz/);
    expect(out).toContain('Professor: Hi! Where is Aluno?');
    expect(out).toContain('Participante: oi');
  });
});

describe('títulos de seção', () => {
  it('não confunde título de seção com nome de quem fala', () => {
    const text = 'Revisão Gramatical: frases no presente.\nCompreensão de Áudio e Vocabulário: diálogo.\nAna Paula: hi\nAna Paula: bye';
    const out = sanitizeForExternalAi(text, { studentName: 'Joana', teacherName: 'Carla' });
    expect(out).toContain('Revisão Gramatical: frases no presente.');
    expect(out).toContain('Compreensão de Áudio e Vocabulário: diálogo.');
    expect(out).toContain('Participante: hi');
  });
});

describe('acentos', () => {
  it('acha o nome com acento diferente do cadastro', () => {
    const out = sanitizeForExternalAi('Débora and Joao and João', { studentName: 'João', teacherName: 'Debora' });
    expect(out).toBe('Professor and Aluno and Aluno');
  });
});
