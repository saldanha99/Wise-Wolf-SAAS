import type { FlatStep, TourRole, TourStep } from './tours';

/**
 * Como a escola autoriza o registro das aulas (migration 20260929100000):
 * SCHOOL_DEFAULT (a escola autoriza; cada pessoa pode pedir para não ser
 * registrada) ou INDIVIDUAL_CONSENT (aceite individual pelo termo).
 */
export type RecordingAuthorizationMode = 'SCHOOL_DEFAULT' | 'INDIVIDUAL_CONSENT';

/** Resposta de `my_lesson_recording_authorization_mode`; o resto é desconhecido. */
export function asRecordingAuthorizationMode(value: unknown): RecordingAuthorizationMode | null {
  return value === 'SCHOOL_DEFAULT' || value === 'INDIVIDUAL_CONSENT' ? value : null;
}

/** O que a tela sabe da escola de quem está logado para escolher os tours. */
export interface FeatureTourContext {
  /**
   * Modo da escola; nulo = desconhecido (a leitura falhou ou o servidor é
   * antigo): o tour que depende do modo não abre — mostrar o do termo a quem
   * está no modo da escola (ou o contrário) é pior do que não mostrar.
   */
  recordingMode: RecordingAuthorizationMode | null;
  linkedAffiliate?: boolean;
}

/**
 * Tours de novidade — TODA funcionalidade nova sobe com um tutorial guiado.
 *
 * Regra da direção (16/09/2026): quem abre a plataforma depois de uma
 * atualização é levado pela mão até a novidade, uma vez, e pode rever depois
 * em "Novidades" no menu do avatar. O motor é o mesmo do tour de boas-vindas
 * (`components/tour/GuidedTour`), e o "já vi" fica em `feature_tour_views`
 * (por usuário, vale em qualquer aparelho).
 *
 * Como adicionar o tour de uma release:
 *   1. Marque na tela o que o tour aponta com `data-tour="<alvo>"`.
 *   2. Acrescente uma entrada AO FIM desta lista, com id `AAAA-MM-DD-slug`
 *      (a data da release) e os papéis que ganham a novidade.
 *   3. `lib/featureTours.test.ts` recusa id repetido, fora de ordem e alvo que
 *      não existe no código — o tour nasce amarrado à tela.
 *
 * ⚠️ O motor pula passo cujo alvo não está na tela (celular, papel sem o
 * recurso, layout diferente). Escreva cada passo para se sustentar sozinho.
 */

export interface FeatureTour {
  /** `AAAA-MM-DD-slug` — a data é a da release; a lista fica em ordem cronológica. */
  id: string;
  /** Título curto, aparece no cabeçalho do balão e no menu "Novidades". */
  title: string;
  roles: (TourRole | 'SALESPERSON' | 'COORDINATOR' | 'COMMERCIAL')[];
  steps: TourStep[];
  /**
   * Só para escolas neste modo de autorização do registro das aulas. Os tours
   * do termo (link, código, "Li e autorizo", envio em lote) não valem para quem
   * está no modo da escola, e os do modo da escola não valem para quem segue no
   * aceite individual (migration 20260929100000).
   */
  recordingMode?: RecordingAuthorizationMode;
  linkedAffiliateOnly?: boolean;
}

export const FEATURE_TOURS: FeatureTour[] = [
  {
    id: '2026-09-16-menu-no-topo',
    title: 'Menu no topo e atalhos',
    roles: ['SCHOOL_ADMIN', 'TEACHER'],
    steps: [
      {
        target: null,
        view: 'dashboard',
        title: 'Novidade: o menu mudou de lugar ✨',
        text: 'As telas agora ficam em categorias no topo, e um trilho à esquerda guarda seus atalhos. Leva 30 segundos para conhecer — dá para sair quando quiser e rever em "Novidades" no menu do seu avatar.',
      },
      {
        target: 'sidebar-nav',
        view: 'dashboard',
        title: 'Categorias no topo',
        text: 'Passe o mouse ou clique numa categoria para ver as telas dela. O que não couber na largura da sua tela vai para "Mais". Número vermelho na categoria é pendência esperando você.',
      },
      {
        target: 'shortcut-rail',
        view: 'dashboard',
        title: 'Seus atalhos',
        text: 'Este trilho é seu: arraste qualquer tela de uma categoria para cá, arraste os ladrilhos para reordenar, passe o mouse e use o "×" para tirar. O "+" no fim lista todas as telas para marcar. Cabem 10.',
      },
      {
        target: 'nav-layout-toggle',
        view: 'dashboard',
        title: 'Prefere o menu na lateral?',
        text: 'Este botão alterna entre o menu no topo e a lateral clássica. A escolha é sua e fica salva — cada pessoa monta o próprio jeito de trabalhar.',
      },
      {
        target: null,
        view: 'dashboard',
        title: 'Pronto! 🎉',
        text: 'Perfil, tour guiado, novidades e sair ficam no menu do seu avatar, no canto superior direito.',
      },
    ],
  },
  {
    id: '2026-09-17-ajuda-e-planner',
    title: 'Central de Ajuda e Planner IA',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'teacher-support',
        view: 'dashboard',
        title: 'Novidade: Ajuda sempre à mão 🛟',
        text: 'Este botão abre a Central de Ajuda: o que fazer em cada situação — avisar que não vai dar aula (o bot da escola cuida da cobertura), aceitar experimental, lançar aula, Smart, pagamento. Os botões de WhatsApp já abrem a conversa com a mensagem pronta.',
      },
      {
        target: 'lesson-plan-ai',
        view: 'dashboard',
        title: 'Planejar a aula com a IA ✨',
        text: 'Em cada aula de hoje há um botão de planejamento: ele abre o Planner IA já com o aluno escolhido. Diga o objetivo em uma frase e receba o plano de 30 minutos em blocos, com exemplos, vocabulário e perguntas. Salvar alimenta a memória do aluno para a próxima aula.',
      },
    ],
  },
  {
    id: '2026-09-17-faltas-e-reposicoes',
    title: 'Faltas e reposições',
    roles: ['STUDENT'],
    steps: [
      {
        target: 'student-reposicoes',
        view: 'schedule',
        title: 'Faltou? Você tem direito a repor 🐺',
        text: 'São 4 reposições por mês por direito. Quando você falta, a escola te chama no WhatsApp no dia seguinte com horários livres do seu professor — é só escolher. Reposição sem data não acontece, então marque logo. Se o professor precisar remarcar, não conta como falta sua.',
      },
    ],
  },
  {
    id: '2026-09-18-canais-de-aviso',
    title: 'Um grupo de WhatsApp por assunto',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'notice-channels',
        view: 'automation',
        title: 'Os avisos da gestão ganham endereço 📮',
        text: 'Dinheiro vai para Direção, agenda (cobertura, ausência, reposição, troca de horário) para Coordenação, funil (lead, experimental) para Comercial. Escolha o grupo de cada canal aqui, na conexão do WhatsApp. Canal sem grupo continua caindo no grupo da Gestão — nada se perde enquanto você cria os grupos.',
      },
    ],
  },
  {
    id: '2026-09-18-coberturas-na-agenda',
    title: 'Coberturas e reposições na sua agenda',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'today-lessons',
        view: 'dashboard',
        title: 'Aula que você cobre aparece aqui 🐺',
        text: 'Quando a direção registra que você vai cobrir a aula de outro professor, ela entra em "Aulas de Hoje" com o nome do aluno, o telefone e a sala — marcada como Cobertura, com o horário combinado. Reposição marcada com você também entra. Depois da aula, é só lançar em "Lançar Aula": ela conta no seu pagamento.',
      },
      {
        target: 'agenda-coverage-legend',
        view: 'schedule',
        title: 'Na Agenda, com a data',
        text: 'Cobertura e reposição dos próximos 7 dias aparecem na grade em âmbar, com a data ao lado do nome (COB / REPO). Elas não são horário fixo seu — por isso não abrem o cadastro do aluno e não mexem na sua disponibilidade.',
      },
    ],
  },
  {
    id: '2026-09-18-reposicao-com-trilha',
    title: 'Reposição: marque no sistema',
    roles: ['TEACHER', 'SCHOOL_ADMIN'],
    steps: [
      {
        target: 'reschedule-history',
        view: 'reschedules',
        title: 'Reposição só existe com data marcada aqui 🔁',
        text: 'Combinou com o aluno? Marque a data e a hora nesta tela. Remarcar pede um motivo, e cada mudança fica no histórico (este botão). A coordenação e a família recebem o aviso na hora — ninguém mais precisa perguntar "que horas ficou?". Em cima da hora pode, mas sai destacado. Reposição sem data não aparece para lançar e não conta.',
      },
    ],
  },
  {
    id: '2026-09-19-canal-financeiro-e-previa-da-folha',
    title: 'Grupo Financeiro e prévia da folha',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'notice-channel-financeiro',
        view: 'automation',
        title: 'Dinheiro tem grupo próprio 💸',
        text: 'Rateio de cada pagamento, DRE, folha do mês e caixinha vão para o grupo Financeiro — e o assistente lança despesa, ajuste de repasse e responde "folha de setembro" lá. Sem grupo escolhido, cai na Direção. Agenda (cobertura, reposição, troca de horário) continua na Coordenação.',
      },
      {
        target: 'payroll-preview',
        view: 'payments',
        title: 'O mês em aberto já aparece aqui 📊',
        text: 'Antes o mês corrente ficava em branco até o dia 1º. Agora cada professor sem fechamento mostra a prévia: aulas já lançadas (a mesma conta do Financeiro dele) + ajustes. Cobertura conta para quem deu a aula — e a que ainda não foi lançada fica sinalizada. O fechamento oficial continua nascendo no dia 1º.',
      },
    ],
  },
  {
    id: '2026-09-25-afiliados-por-cupom',
    title: 'Afiliados por cupom',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'affiliate-invite',
        view: 'vendors-mgmt',
        title: 'Cada afiliado tem o seu cupom 🎟️',
        text: 'Convide o afiliado já com o cupom (ex.: AFILIADA10) e a comissão por matrícula. O link de cadastro explica tudo a ele — cupom, liquidação e saque — e o painel dele mostra as indicações e o saldo. Os pedidos de saque você aprova na ficha do afiliado.',
      },
      {
        target: 'enrollment-link-tab',
        view: 'dashboard',
        title: 'Indicação no link de matrícula',
        text: 'Em "Link Matrícula", informe o cupom ou o nome de quem indicou: a taxa de matrícula sai isenta e a comissão fica vinculada ao afiliado. Ela só é liberada quando a 1ª mensalidade é liquidada — Pix na hora, boleto na compensação, cartão quando o valor cai.',
      },
    ],
  },
  {
    // Ordem alfabética dentro do mesmo dia (o teste exige a lista ordenada).
    id: '2026-09-26-cartao-do-aluno',
    title: 'Cartão do aluno',
    roles: ['SCHOOL_ADMIN', 'TEACHER'],
    steps: [
      {
        target: null,
        view: 'students',
        title: 'Novidade: o cartão do aluno 🗂️',
        text: 'Abra a ficha de um aluno e vá em "Continuidade pedagógica": o cartão guarda o objetivo real, os temas que engajam, como ele prefere ser corrigido, o que evitar e observações para quem der a aula. Quem escreve é o professor (ou a coordenação e a direção), sem IA — e o Planner passa a usar o cartão antes do que o Wolfie deduziu. Aluno menor de idade, com responsável cadastrado ou sem idade comprovada guarda só objetivo e temas. Não registre saúde, religião, política, família ou dinheiro.',
      },
    ],
  },
  {
    id: '2026-09-26-registro-das-aulas',
    title: 'Autorização do registro das aulas',
    roles: ['SCHOOL_ADMIN'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-consents',
        view: 'recording-consents',
        title: 'Quem autorizou o registro das aulas 🎙️',
        text: 'A aula só é transcrita no Meet da escola quando o aluno (ou o responsável, se for menor) e o professor autorizaram — uma vez, até revogar. Aqui você gera o link do termo para cada aluno, manda pelo WhatsApp e acompanha quem já respondeu. Os professores respondem na própria tela de "Salas e continuidade".',
      },
    ],
  },
  {
    id: '2026-09-26-registro-das-aulas-professor',
    title: 'Registro das suas aulas',
    roles: ['TEACHER'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-teacher-consent',
        view: 'lesson-sessions',
        title: 'Sua autorização para o registro das aulas 🎙️',
        text: 'Nas salas do Meet da escola, a aula pode ser transcrita para registrar o que foi trabalhado e dar continuidade ao aluno. Leia o termo e responda aqui — sem a sua autorização nenhuma aula sua é transcrita. Nada disso muda o seu pagamento automaticamente.',
      },
    ],
  },
  {
    id: '2026-09-26-termo-seguro',
    title: 'Termo das aulas com confirmação',
    roles: ['SCHOOL_ADMIN'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-consents',
        view: 'recording-consents',
        title: 'A família confirma pelo WhatsApp 🔐',
        text: 'A página do termo agora manda um código de 6 dígitos para o WhatsApp do cadastro antes de gravar a resposta. Sem data de nascimento confirmada pela escola, quem responde é o responsável — por segurança, idade desconhecida conta como menor. O código do responsável só vai para telefone confirmado pela escola (ficha do aluno ou “Contatos verificados”); o painel avisa quando falta.',
      },
      {
        target: 'recording-age-check',
        view: 'recording-consents',
        title: 'Confirme a data de nascimento',
        text: 'Para o aluno maior de idade responder sozinho, a escola confirma a data de nascimento aqui ou na ficha do aluno. Data digitada em outro lugar (formulário, o próprio aluno) não vale como prova.',
      },
    ],
  },
  {
    id: '2026-09-26-termo-seguro-envio',
    title: 'Termo enviado pela escola',
    roles: ['SCHOOL_ADMIN'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-consents-send',
        view: 'recording-consents',
        title: 'O termo sai pelo WhatsApp da escola 📨',
        text: 'Um clique em "Enviar termo aos alunos pendentes" mostra quantas mensagens saem e em que horário — uma a cada 3 minutos, de segunda a sábado, das 9h às 20h — e só envia depois que você confirma. Menor de idade ou idade não confirmada pela escola recebe pelo responsável. A lista mostra quem recebeu, abriu o link e respondeu; o reenvio libera 3 dias depois (na hora, se o telefone mudou).',
      },
    ],
  },
  {
    id: '2026-09-26-termo-seguro-professor',
    title: 'Conta Google da sala',
    roles: ['TEACHER'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-teacher-google',
        view: 'lesson-sessions',
        title: 'Confirme sua conta Google 🔑',
        text: 'Antes de autorizar o registro das aulas, entre com a conta Google que você usa nas aulas. É ela que a escola coloca como coanfitriã da sala — sem essa confirmação o botão de autorizar fica desligado.',
      },
    ],
  },
  {
    // O tour do cartão (2026-09-26) só explicava o cartão, sem apontar onde
    // ele fica para o professor: aqui o holofote vai no "Dossiê do aluno".
    id: '2026-09-27-cartao-no-dossie',
    title: 'Cartão do aluno no dossiê',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'lesson-session-handover',
        view: 'lesson-sessions',
        title: 'O cartão do aluno fica no dossiê 🗂️',
        text: 'Em cada aula desta lista, "Dossiê do aluno" abre o cartão que você escreve: objetivo real, temas que engajam, como o aluno prefere ser corrigido, o que evitar e observações para quem der a próxima aula. O Planner IA usa o cartão antes do que o Wolfie deduziu.',
      },
      {
        target: null,
        view: 'lesson-sessions',
        title: 'Onde achar o cartão',
        // Mesma regra do tour 2026-09-26-cartao-do-aluno: o servidor só limita
        // tamanho (não filtra assunto) e trata responsável cadastrado como menor.
        text: 'Pelo "Dossiê do aluno" de qualquer aula dos últimos ou dos próximos 7 dias, aqui em "Salas e continuidade", ou pela ficha do aluno em "Alunos" → "Continuidade pedagógica". Aluno menor de idade, com responsável cadastrado ou sem idade comprovada guarda só objetivo e temas. Não registre saúde, religião, política, família ou dinheiro.',
      },
    ],
  },
  {
    id: '2026-09-27-identidade-e-previas-dos-links',
    title: 'A identidade da escola nos seus links',
    roles: ['SCHOOL_ADMIN', 'TEACHER', 'STUDENT'],
    steps: [{
      target: 'user-menu',
      view: 'dashboard',
      title: 'Os links agora têm a marca da escola',
      text: 'A marca Wise Wolf aparece na aba do navegador, no aplicativo instalado e nas prévias dos links. Cada prévia indica se o acesso é para uma aula, matrícula ou contrato. Seus dados pessoais continuam disponíveis somente pelo acesso apropriado.',
    }],
  },
  {
    id: '2026-09-27-minhas-aulas-registradas',
    title: 'Minhas aulas registradas',
    roles: ['STUDENT'],
    steps: [
      {
        target: 'student-lesson-records',
        view: 'lesson-records',
        title: 'Novidade: o registro das suas aulas 📒',
        text: 'Aqui aparece o que o seu professor aprovou de cada aula na sala da escola no Google Meet: objetivo, o que foi praticado, próximo passo e lição. A transcrição completa não aparece — ela é vista só pelo professor da aula, pela coordenação e pela direção. Nesta tela você também vê o que é guardado e por quanto tempo, a situação do registro das suas aulas, como pedir para não ser registrado (ou revogar a autorização) e como pedir a exclusão pelo WhatsApp da escola.',
      },
    ],
  },
  {
    id: '2026-09-27-planner-aulas-aprovadas',
    title: 'Planner a partir das aulas aprovadas',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'planner-student-select',
        view: 'lesson-planner-ai',
        title: 'O aluno da cobertura também está aqui 🐺',
        text: 'Além dos seus alunos, a lista traz o aluno de quem você é segundo professor e, do dia anterior ao dia seguinte da aula, o aluno da cobertura confirmada ou da reposição marcada com você — com "cobertura até dd/mm" ao lado do nome. Depois disso ele sai da lista. O botão de planejar em Aulas de Hoje já abre o Planner com ele escolhido.',
      },
      {
        target: 'planner-lesson-basis',
        view: 'lesson-planner-ai',
        title: 'O plano diz de quais aulas saiu',
        text: 'Ao gerar, o Planner lê os resumos das aulas no Meet que o professor aprovou — até as 6 mais recentes — e mostra neste quadro: "Baseado nas aulas de 20/09 e 23/09". O plano continua do próximo passo aprovado, e a tarefa de casa ataca os erros recorrentes confirmados. Resumo que ninguém aprovou (ou que foi rejeitado depois) não entra, e se houve aula lançada depois da última aprovada, o plano parte dos lançamentos.',
      },
    ],
  },
  {
    id: '2026-09-27-resumo-automatico',
    title: 'Resumo da aula por IA',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'meet-summary-budget',
        view: 'google-meet',
        title: 'O rascunho da aula sai sozinho 🤖',
        text: 'Depois de cada aula documentada, a IA escreve o rascunho — objetivo, o que foi praticado, dificuldades e próximo passo, citando a transcrição — num fornecedor pago que não usa o conteúdo para treinar. Aqui você vê o gasto do mês e define o teto (padrão: US$ 20). Atingido o teto, o automático para; o botão manual da aula continua, com aviso de custo.',
      },
      {
        target: 'meet-review-queue',
        view: 'lesson-sessions',
        title: 'Aulas para revisar',
        text: 'Os rascunhos esperam o professor revisar e aprovar: só o aprovado vai para a memória do aluno. A lista mostra até quando cada um pode ser aprovado (depois disso as fontes são apagadas), e rascunho parado há 3 dias ou mais aparece nas suas pendências.',
      },
    ],
  },
  {
    id: '2026-09-27-resumo-automatico-professor',
    title: 'Aulas para revisar',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'meet-review-queue',
        view: 'lesson-sessions',
        title: 'Revise o rascunho das suas aulas 📝',
        text: 'Depois de cada aula documentada chegam as notas do Gemini (com o próximo passo e a lição já preenchidos) e um rascunho da IA com trechos da transcrição. Confira, complete o objetivo e aprove: só o que você aprova vai para a memória do aluno. Cada aula mostra até quando dá para aprovar.',
      },
    ],
  },
  {
    // "retencao" vem depois de "resumo" na ordem alfabética do mesmo dia.
    id: '2026-09-27-retencao-dos-originais',
    title: 'Originais na lixeira do Drive',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'meet-originals-retention',
        view: 'google-meet',
        // O tour sobe com o deploy, com a lixeira ainda desligada (padrão): o
        // texto não promete a lixeira nem manda reconectar — o cartão é que diz,
        // pela configuração de cada instalação, se ela está ligada e o que falta.
        title: 'Os originais das aulas no Drive 🗑️',
        text: 'O documento da transcrição, o das anotações do Gemini e a planilha de presença de cada aula ficam no Drive da conta central. Quando a lixeira automática está ligada, eles vão para a lixeira do Drive 90 dias depois da aula (ainda recuperáveis por 30 dias). Só vão os arquivos que o próprio Meet indicou e as planilhas que o sistema identificou pelo código da sala — nada é procurado por nome. Este cartão mostra se a lixeira está ligada, o que já foi, o que espera o prazo e o que precisa ser conferido à mão.',
      },
      {
        target: null,
        view: 'students',
        title: 'Aluno pediu para apagar? ✋',
        text: 'Abra a ficha do aluno e vá em "Continuidade pedagógica" → "Apagar registros das aulas deste aluno". A tela mostra antes o que será apagado — cópias da transcrição e das anotações, relatórios de presença, rascunhos e resumos, memória das aulas no Meet e o cartão do aluno — e o que acontece com os originais no Drive: com a lixeira ligada eles vão para ela na hora; o que ela não alcança, a tela manda apagar à mão. Presença lançada, pagamento e o aceite do termo não mudam. Só a direção vê o botão.',
      },
    ],
  },
  {
    id: '2026-09-27-termo-v3',
    title: 'Termo das aulas, versão 3',
    roles: ['SCHOOL_ADMIN'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-term-identity',
        view: 'recording-consents',
        title: 'O termo das aulas mudou 📄',
        text: 'A versão 3 conta tudo o que o sistema faz com o registro: resumo por IA que o professor aprova, planejamento, dossiê por link com login na troca de professor, cartão do aluno, quem vê (inclusive o suporte técnico do sistema), prazos de 90 dias e direitos. A escola aparece no termo como responsável pelos dados — confira aqui como ela aparece; se faltar razão social, CNPJ ou contato de privacidade, complete em Configurações → Escola e legal.',
      },
      {
        target: 'recording-consents',
        view: 'recording-consents',
        title: 'Aceite antigo não vale mais',
        text: 'Quem autorizou uma versão anterior precisa aceitar o texto novo: até lá as próximas aulas dessa pessoa não são transcritas e são desmarcadas sozinhas (aula que já aconteceu segue o aceite que valia nela). O envio em lote já conta esses alunos como pendentes; os professores respondem de novo na tela deles.',
      },
    ],
  },
  {
    id: '2026-09-27-termo-v3-professor',
    title: 'Termo das aulas, versão 3',
    roles: ['TEACHER'],
    recordingMode: 'INDIVIDUAL_CONSENT',
    steps: [
      {
        target: 'recording-teacher-consent',
        view: 'lesson-sessions',
        title: 'O termo do registro das aulas mudou 📄',
        text: 'A versão 3 explica o resumo por IA que você revisa antes de entrar na ficha, o planejamento com IA, o dossiê por link na troca de professor, o cartão do aluno e o extrato de pontualidade — sem nota, sem ranking e sem mexer no seu pagamento. Quem autorizou a versão anterior precisa ler e autorizar de novo: até lá suas aulas não são transcritas.',
      },
    ],
  },
  {
    // "versao" vem depois de "termo" na ordem alfabética do mesmo dia.
    id: '2026-09-27-versao-do-contrato-com-registro',
    title: 'Registro das aulas no contrato',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'contracts-recording-clause',
        view: 'contracts',
        title: 'Os contratos novos já trazem o registro das aulas 📄',
        text: 'Na escola que decidiu registrar as aulas, o contrato novo do aluno traz a Cláusula 8 — Do Registro das Aulas, e o do professor, a Cláusula 11ª: transcrição e anotações automáticas do Google Meet (sem vídeo), resumo com IA aprovado pelo professor, relatório de presença, quem processa, prazos de 90 dias e direitos. O registro faz parte do contrato, e quem assina fica ciente e pode pedir, pelo WhatsApp da escola, para não ser registrado — o mesmo que diz o aviso do registro no app. Contrato assinado antes continua com o texto que foi assinado — a coluna "Contrato" mostra a versão de cada aluno, e o aviso aqui diz o que os contratos novos desta escola trazem.',
      },
    ],
  },
  {
    id: '2026-09-28-dossie-do-substituto',
    title: 'Dossiê na cobertura e na transferência',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'lesson-session-handover',
        view: 'lesson-sessions',
        title: 'Vai cobrir uma aula? O dossiê chega por link 🗂️',
        text: 'Ao aceitar uma cobertura, o WhatsApp da escola manda o contato do aluno, as últimas aulas lançadas, a data da última aula com resumo aprovado, a sala da escola no Meet quando a aula tiver uma (se ela ainda não existir, o link chega depois, por aqui — não mande outro) e o link do dossiê. Abra com o seu login: ele vale do dia anterior ao dia seguinte da aula (também numa reposição marcada com você) e é lá que estão o próximo passo, os erros recorrentes e a lição do resumo aprovado, o histórico e o cartão do aluno. A transcrição completa fica só com quem deu cada aula.',
      },
      {
        target: null,
        view: 'lesson-sessions',
        title: 'Aluno novo por transferência',
        text: 'Quando a escola passa um aluno para você de vez, o link do dossiê dele chega pelo WhatsApp da escola — leia antes da primeira aula. Na transferência o cartão do aluno passa a ser seu também; quem só cobre uma aula lê o cartão, mas não o reescreve. Nada pessoal do aluno vai em texto no WhatsApp: fica tudo atrás do login.',
      },
    ],
  },
  {
    // Migration 20260928110000: a sessão congelada passa para quem dá a aula.
    id: '2026-09-28-sala-da-troca',
    title: 'A sala acompanha a troca de professor',
    roles: ['SCHOOL_ADMIN', 'TEACHER'],
    steps: [
      {
        target: 'meet-review-queue',
        view: 'lesson-sessions',
        title: 'Cobriu a aula? A sala da escola vai junto 🔁',
        text: 'Quando a cobertura de uma aula que tem sala da escola é confirmada, a aula passa para quem vai dá-la: a conta Google que o substituto confirmou vira a coanfitriã da sala e a do titular sai, o lançamento dele fecha a aula e é ele quem revisa o resumo — que aparece nesta lista. Enquanto a conta dele não entra, o link da sala não é mandado a ninguém; quando ela entra, o WhatsApp da escola manda o link a ele e à família (se não chegar até 30 min antes da aula, vale o link de sempre). Substituto sem conta Google confirmada ou sem o termo de registro autorizado: a aula passa para ele do mesmo jeito, mas a transcrição daquela sala fica desligada.',
      },
      {
        target: null,
        view: 'lesson-sessions',
        title: 'Remarcou ou cancelou? A sala antiga sai',
        text: 'Aula com sala da escola que sai da agenda antes de acontecer — reposição remarcada ou encerrada, antecipação, aula cancelada — é arquivada sozinha: o link antigo deixa de valer, a transcrição da sala é desligada e o novo horário ganha sessão própria. Não sobra pendência de lançamento de uma aula que não existe mais. Agendamento transferido de vez para outro professor continua pedindo que a escola replaneje a sessão futura; até lá, a sala antiga não é entregue.',
      },
    ],
  },
  {
    // Sugestões da IA para o cartão (migration 20260928130000). O painel só
    // existe com o dossiê aberto: o primeiro passo aponta o botão do dossiê e o
    // segundo se sustenta sem alvo; o terceiro é pulado se o dossiê estiver fechado.
    id: '2026-09-28-sugestoes-do-cartao',
    title: 'Sugestões da IA no cartão do aluno',
    roles: ['TEACHER'],
    steps: [
      {
        target: 'lesson-session-handover',
        view: 'lesson-sessions',
        title: 'A IA sugere, você decide ✍️',
        text: 'Com o recurso ligado na escola, depois que você aprova o resumo de uma aula a IA lê a aula e sugere itens para o cartão do aluno: objetivo real, temas que engajam, como ele prefere ser corrigido e o que evitar. Abra o "Dossiê do aluno": as sugestões ficam logo abaixo do cartão, cada uma com a frase da aula que a sustenta.',
      },
      {
        target: null,
        view: 'lesson-sessions',
        title: 'Nada entra no cartão sem você',
        text: '"Aceitar" grava no cartão (objetivo e estilo de correção substituem; temas e "o que evitar" entram na lista) e "Descartar" tira a sugestão (a IA não a repete por 90 dias). Você vê as sugestões das aulas que VOCÊ deu — as frases são da transcrição; as de aula dada por outro professor ficam com ele, a coordenação e a direção. A IA não sugere saúde, religião, política, família, dinheiro nem dados de outras pessoas — o que escapar é descartado antes de chegar a você. Aluno menor de idade, com responsável cadastrado ou sem idade comprovada ganha só sugestões de objetivo e temas. E só vale para aula em que o aluno (ou o responsável) e o professor aceitaram o termo versão 3.',
      },
      {
        target: 'learning-card-suggestions',
        view: 'lesson-sessions',
        title: 'Aqui ficam as sugestões',
        text: 'Se não houver nenhuma, o botão pede à IA que leia a aula aprovada mais recente que você deu a este aluno — dentro do teto mensal de IA da escola. Sem o botão, a frase embaixo diz o motivo (recurso desligado, termo sem aceite, aula já lida). A frase da aula fica guardada no máximo 90 dias depois da aula.',
      },
    ],
  },
  {
    // Migration 20260928120000: extrato construído e DESLIGADO por escola até o
    // jurídico liberar. O professor não vê nada enquanto estiver desligado (o
    // tour dele sai quando o extrato for ligado); a direção vê o aviso na aba.
    id: '2026-09-28-tempo-na-sala',
    title: 'Extrato de pontualidade (desligado)',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      {
        target: 'quality-punctuality-tab',
        view: 'lesson-quality',
        title: 'Extrato de pontualidade, pronto e desligado ⏱️',
        text: 'Esta aba traz o extrato de pontualidade de cada professor, mês a mês: o horário em que ele entrou na sala da escola em cada aula, pelo relatório de presença do Google Meet, e o motivo das aulas sem medição. Um professor por vez — sem nota, sem ranking, sem comparação entre professores e sem mexer no pagamento; o próprio professor vê o dele. Ele depende da liberação do jurídico: até lá está desligado, e nada é calculado nem mostrado a ninguém.',
      },
      {
        target: null,
        view: 'lesson-quality',
        title: 'Atraso do Meet não é relato da família',
        text: 'Na fila de casos, o atraso que o relatório de presença do Meet detecta passa a aparecer como "Atraso detectado pelo Meet"; "Atraso relatado" continua sendo o que a família contou. Os dois são aviso para conversar com o professor — nenhum altera o pagamento.',
      },
    ],
  },
  {
    id: '2026-09-28-tempo-na-sala-professor',
    title: 'Seu extrato de pontualidade',
    roles: ['TEACHER'],
    steps: [{
      target: 'teacher-punctuality',
      view: 'dashboard',
      title: 'Confira seu extrato mensal ⏱️',
      text: 'Quando a escola ativa o extrato após aprovação jurídica, este cartão mostra seus horários e minutos nas salas oficiais, pelo relatório de presença do Google Meet. A medição começa nas aulas posteriores à ativação, sem retroativo. Você vê apenas o seu extrato; direção e coordenação consultam um professor por vez. Não há nota, ranking, comparação entre professores nem alteração de pagamento.',
    }, {
      target: null,
      view: 'dashboard',
      title: 'Sem medição não significa falta',
      text: 'Aulas sem relatório ou sem identificação confiável mostram o motivo, não uma conclusão de falta ou atraso. Os registros ficam por até 90 dias depois da aula. Se encontrar uma divergência, peça à direção que confira a aula; o extrato não substitui seu lançamento de presença.',
    }],
  },
  {
    // Migration 20260929100000 — decisão da direção de 27/09/2026: a escola
    // autoriza o registro das aulas; cada pessoa pode pedir para não ser
    // registrada. A Wise Wolf entrou nesse modo pela própria migration.
    id: '2026-09-29-registro-autorizado-pela-escola',
    title: 'Registro das aulas autorizado pela escola',
    roles: ['SCHOOL_ADMIN'],
    recordingMode: 'SCHOOL_DEFAULT',
    steps: [
      {
        target: 'recording-authorization-mode',
        view: 'recording-consents',
        title: 'A escola autoriza o registro das aulas 🎙️',
        text: 'Quando a escola autoriza o registro (contrato ou decisão da direção), alunos e professores ativos — inclusive os menores de idade — têm as aulas registradas sem link, sem código e sem aceite. Este quadro mostra como a escola autoriza, quem decidiu, quando e por quê. Só a direção troca o modo, com confirmação na tela e motivo registrado.',
      },
      {
        target: 'recording-objection',
        view: 'recording-consents',
        title: 'Quem não quiser, pede',
        text: 'Chegou pelo WhatsApp um pedido para não registrar? Toque em "Registrar pedido para não registrar" no aluno (ou no professor) e escreva como o pedido chegou. Vale na hora: a sala da escola tem a transcrição desligada, nada da aula é importado e a IA não lê. "Desfazer pedido" devolve, também com motivo. No modo da escola não há envio do termo nem link por aluno.',
      },
      {
        target: 'recording-term-identity',
        view: 'recording-consents',
        title: 'A escola no aviso',
        text: 'O aviso do registro das aulas (o texto que alunos, famílias e professores leem no app) identifica a escola como responsável pelos dados. Confira aqui como ela aparece; se faltar razão social, CNPJ ou contato de privacidade, complete em Configurações → Escola e legal.',
      },
      {
        target: null,
        view: 'recording-consents',
        title: 'A conta Google continua obrigatória',
        text: 'A sala da escola só nasce para o professor que confirmou por login a conta Google com que entra nas aulas (em "Salas e continuidade"). Sem isso, a aula dele segue pelo link de sempre — a Central de Pendências mostra quem ainda não confirmou.',
      },
    ],
  },
  {
    id: '2026-09-29-registro-autorizado-pela-escola-professor',
    title: 'Registro das suas aulas pela escola',
    roles: ['TEACHER'],
    recordingMode: 'SCHOOL_DEFAULT',
    steps: [
      {
        target: 'recording-teacher-consent',
        view: 'lesson-sessions',
        title: 'Suas aulas são registradas pela escola 🎙️',
        text: 'Quando a escola autoriza o registro das aulas, você não precisa mais tocar em "Li e autorizo": as aulas na sala da escola são transcritas pelo Google Meet (sem vídeo). O aviso completo — para que serve, quem vê, prazos e direitos — está em "Ler o aviso".',
      },
      {
        target: 'recording-teacher-google',
        view: 'lesson-sessions',
        title: 'Confirme a sua conta Google',
        text: 'A sala da escola só nasce para as suas aulas depois que você confirma, por login, a conta Google com que entra nas aulas. Sem isso, a aula segue pelo link de sempre.',
      },
      {
        target: 'recording-teacher-objection',
        view: 'lesson-sessions',
        title: 'Se não quiser ser registrado',
        text: '"Não quero que minhas aulas sejam registradas" vale na hora: as suas aulas seguintes acontecem normalmente, sem transcrição, e nada muda no seu pagamento. Dá para voltar atrás no mesmo lugar.',
      },
    ],
  },
  {
    id: '2026-09-30-aluno-e-afiliado',
    title: 'Seu perfil de afiliada na conta de aluna',
    roles: ['STUDENT'],
    linkedAffiliateOnly: true,
    steps: [{
      target: 'linked-affiliate-panel',
      view: 'referral',
      title: 'Dois programas, um só acesso',
      text: 'Nesta aba você acompanha primeiro seu cupom, comissões e saques como afiliada. Mais abaixo ficam as indicações feitas como aluna; são programas diferentes. Sua agenda e suas aulas continuam na mesma conta.',
    }],
  },
  {
    id: '2026-09-30-conta-google-na-contratacao',
    title: 'Conta Google confirmada na contratação',
    roles: ['TEACHER'],
    recordingMode: 'SCHOOL_DEFAULT',
    steps: [{
      target: 'recording-teacher-google',
      view: 'lesson-sessions',
      title: 'Sua conta Google para as salas oficiais',
      text: 'O cadastro de novos professores agora confirma a conta Google antes da assinatura. Confira aqui qual conta entrará como coanfitriã nas suas aulas; se você mudar de conta, confirme a nova neste cartão.',
    }],
  },
  {
    id: '2026-09-30-google-e-contrato-do-professor',
    title: 'Google e contrato mais claros',
    roles: ['TEACHER'],
    recordingMode: 'SCHOOL_DEFAULT',
    steps: [{
      target: 'recording-teacher-google',
      view: 'lesson-sessions',
      title: 'O botão abre o login do Google',
      text: 'Toque em Confirmar conta Google para abrir o login em outra aba. Use a conta com que entrará nas aulas. Ao voltar, a plataforma confere a confirmação; se o navegador bloquear a aba, aparece um botão destacado para abrir o login.',
    }, {
      target: null,
      view: 'contract_teacher',
      title: 'Seu contrato no portal',
      text: 'Em Meu Contrato, quem ainda não assinou pode revisar os dados e assinar. Se o aceite já existe e a cópia não está arquivada, a tela explica como solicitar a via à escola.',
    }],
  },
  {
    id: '2026-09-30-meet-preenche-lancamento',
    title: 'Lançamento preenchido pelo Meet',
    roles: ['TEACHER'],
    steps: [{
      target: 'class-log-meet-prefill',
      view: 'lessons',
      title: 'Revise o resumo e registre a aula',
      text: 'Quando o resumo da sala oficial estiver disponível, objetivo, conteúdo, dificuldades, tarefa e próximo passo aparecem preenchidos. Confira o quadro, ajuste o que precisar e escolha o resultado da aula. Campos não identificados continuam em branco; Atualizar resumos busca o processamento mais recente. O motivo de um lançamento atrasado é informado por você.',
    }],
  },
  {
    id: '2026-09-30-portal-exige-google',
    title: 'Conta Google obrigatória para professores',
    roles: ['TEACHER'],
    recordingMode: 'SCHOOL_DEFAULT',
    steps: [{
      target: 'recording-teacher-google',
      view: 'lesson-sessions',
      title: 'Use a mesma conta Google nas aulas',
      text: 'Quem ainda não conectou a conta Google recebe uma configuração obrigatória ao entrar no portal. O botão abre o login, a confirmação é conferida ao voltar e a conta conectada aparece antes de continuar. Use essa mesma conta para entrar no link oficial de cada aula; você pode conferir ou trocar a conta neste cartão.',
    }],
  },
  {
    id: '2026-09-30-sala-oficial-para-os-dois',
    title: 'Professor e aluno na mesma sala oficial',
    roles: ['TEACHER'],
    steps: [{ target: 'teacher-official-meet-link', view: 'dashboard', title: 'Use o link oficial de cada aula',
      text: 'A sala oficial aparece no botão da aula no seu painel. Você também recebe no WhatsApp da escola um lembrete cerca de 30 minutos antes, com aluno, horário, link e conta Google confirmada. Professor e aluno devem usar o mesmo link; cada aula tem sua própria sala.' }],
  },
  {
    id: '2026-09-30-sala-oficial-para-os-dois-aluno',
    title: 'Seu link oficial para encontrar o professor',
    roles: ['STUDENT'],
    steps: [{ target: 'student-official-meet-link', view: 'dashboard', title: 'Entre na sala desta aula',
      text: 'Quando sua aula tem uma sala oficial, o botão Entrar na sala oficial abre o mesmo link enviado no lembrete e usado pelo professor. Cada aula tem seu próprio link; confira sempre o botão da aula ou a mensagem mais recente.' }],
  },
  {
    id: '2026-09-30-vincular-aluno-afiliado',
    title: 'Afiliado com conta de aluno',
    roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'affiliate-invite', view: 'vendors-mgmt', title: 'Escolha o tipo de acesso',
      text: 'No convite, escolha entre conta própria de afiliado e vincular uma conta de aluno existente pelo e-mail exato. No segundo caso, o aluno entra com o acesso que já usa e aceita as regras; comissões e créditos de indicação continuam separados na aba Indicações.' }],
  },
  {
    id: '2026-09-30-z-antecipacoes-ja-realizadas',
    title: 'Contabilizar antecipações já realizadas',
    roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'historical-lesson-advances', view: 'lesson-advances', title: 'A data realizada define o pagamento',
      text: 'Em Aulas → Antecipações, selecione as ocorrências futuras e informe as datas em que foram dadas. Marque que já foram realizadas somente com confirmação da direção: o registro entra no mês realizado e bloqueia as ocorrências originais, sem duplicar pagamento. Horário desconhecido permanece não informado. Aula futura deve continuar no modo de agendamento.' }],
  },
  {
    id: '2026-09-30-z-atendimento-humano',
    title: 'Encaminhamento à coordenação',
    roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'whatsapp-human-handoff', view: 'whatsapp', title: 'Conversa com a equipe', text: 'Quando o acompanhamento encaminha um assunto à coordenação, a IA pausa a conversa. Use Devolver para IA apenas quando a equipe decidir retomar o atendimento automático.' }],
  },
  {
    id: '2026-10-01-rateio-liquido-e-saques',
    title: 'Comissão, Turbo e avisos de saque',
    roles: ['SCHOOL_ADMIN'],
    steps: [
      { target: 'net-payment-split', view: 'dre', title: 'Rateio sobre a sobra operacional', text: 'O rateio desconta o salário previsto do professor, incluindo a tarifa Turbo, e a comissão do afiliado na primeira mensalidade vinculada. Sem sobra positiva, o dízimo é zero. Essa conta é uma prévia: confira as aulas lançadas e as demais despesas no DRE para apurar o lucro final.' },
      { target: 'affiliate-withdrawal-notice', view: 'vendors-mgmt', title: 'Pedido de saque avisa o Financeiro', text: 'Novos pedidos de saque entram na fila de avisos do canal Financeiro, com alternativa na Direção/Gestão. Abra a ficha do afiliado, confira o PIX e aprove. Aprovar não envia dinheiro: faça o repasse e depois marque pago.' },
    ],
  },
  {
    id: '2026-10-01-z-confirmacao-de-repasses', title: 'Pagamento confirmado avisa quem recebe', roles: ['SCHOOL_ADMIN'],
    steps: [
      { target: 'payout-confirmation', view: 'payments', title: 'Confirme o PIX já realizado', text: 'Depois de fazer o PIX do professor, use Confirmar PIX feito. A baixa registra a data e prepara o WhatsApp com valor e competência. No pagamento integrado, a confirmação depende da transferência concluída.' },
      { target: 'affiliate-withdrawal-notice', view: 'vendors-mgmt', title: 'O afiliado recebe a confirmação', text: 'Após efetuar o PIX do saque, abra a ficha do afiliado e marque pago. Essa baixa prepara o aviso privado no WhatsApp dele. Aprovar o pedido sozinho continua sem registrar pagamento.' },
    ],
  },
  {
    id: '2026-10-01-z-confirmacao-de-repasses-afiliado', title: 'Confirmação do saque no WhatsApp', roles: ['SALESPERSON'],
    steps: [{ target: 'affiliate-payout-confirmation', view: 'vendor_dashboard', title: 'Sua confirmação de saque', text: 'Quando a escola registrar o saque como pago, a confirmação será preparada para o seu WhatsApp cadastrado. O pedido também aparecerá como pago neste histórico.' }],
  },
  {
    id: '2026-10-01-z-confirmacao-de-repasses-aluno-afiliado', title: 'Seu saque confirmado no WhatsApp', roles: ['STUDENT'], linkedAffiliateOnly: true,
    steps: [{ target: 'affiliate-payout-confirmation', view: 'referral', title: 'Confirmação do pagamento do saque', text: 'Quando a escola registrar seu saque como pago, a confirmação será preparada para o WhatsApp cadastrado na sua conta de afiliado. O pedido também permanece no histórico do painel.' }],
  },
  {
    id: '2026-10-01-z-confirmacao-de-repasses-professor', title: 'Seu repasse confirmado no WhatsApp', roles: ['TEACHER'],
    steps: [{ target: 'teacher-payout-confirmation', view: 'teacher-financials', title: 'Confirmação do seu pagamento', text: 'Quando a direção registrar seu repasse como pago, você recebe no WhatsApp cadastrado a confirmação com valor e competência. O fechamento mensal e a revisão da nota fiscal continuam disponíveis no Financeiro.' }],
  },
  {
    id: '2026-10-02-cobranca-diaria', title: 'Cobrança diária nos dois canais', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'daily-collection', view: 'cashflow', title: 'Lembrete diário de mensalidade vencida', text: 'Com a rotina habilitada pela direção, a escola confere o Asaas antes de cobrar por WhatsApp e e-mail às 9h, todos os dias. Cada canal tem registro próprio; quem pagou ou teve a cobrança excluída não recebe. Dependentes são cobrados pelo responsável financeiro cadastrado.' }],
  },
  {
    id: '2026-10-02-teste-oral-com-agenda', title: 'Teste oral com reserva e avisos', roles: ['SCHOOL_ADMIN', 'TEACHER'],
    steps: [{ target: 'oral-test-scheduling', view: 'oral-tests', title: 'O teste ocupa um horário do examinador', text: 'O agendamento reserva 30 minutos somente na data escolhida e prepara avisos para aluno e examinador, com lembretes antes da prova. Confira a situação dos avisos no painel. Remarcar cancela mensagens pendentes antigas; desmarcar libera o horário. O examinador registra o resultado em Testes Orais.' }],
  },
  {
    id: '2026-10-02-teste-oral-na-agenda-aluno', title: 'Seu teste oral na agenda', roles: ['STUDENT'],
    steps: [{ target: 'student-oral-test-agenda', view: 'schedule', title: 'Confira a data do seu teste oral', text: 'Seu teste oral aparece na Agenda com data, horário e examinador. A escola prepara o aviso e o lembrete pelo WhatsApp cadastrado. Quando houver link, use Entrar no teste oral para conversar com o examinador.' }],
  },
  {
    id: '2026-10-02-z-matricula-com-acesso', title: 'Matrícula concluída entrega o acesso', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'contracts-recording-clause', view: 'contracts', title: 'Acesso junto das boas-vindas', text: 'Quando a matrícula termina com os pagamentos exigidos confirmados, o servidor prepara as boas-vindas com e-mail de login, endereço do portal e orientação de senha. O envio fica registrado mesmo que o aluno feche a página. O feedback pedagógico da experimental continua pendente para o professor, sem bloquear a conclusão financeira da matrícula.' }],
  },
  {
    id: '2026-10-06-acesso-experimental-atendimento', title: 'Pedido de link é atendimento de acesso', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'whatsapp-human-handoff', view: 'whatsapp', title: 'Acesso confirmado ou atendimento humano', text: 'Quando alguém pede o link da experimental, a IA consulta o agendamento e a sala cadastrada. Sem acesso confirmado, encaminha à equipe e para nesse contato. Confira o link com o professor; o pedido não cria outra experimental, visita presencial nem sala inventada.' }],
  },
  {
    id: '2026-10-06-acesso-experimental-professor', title: 'Confira o acesso da experimental', roles: ['TEACHER'],
    steps: [{ target: 'today-lessons', view: 'dashboard', title: 'Experimental precisa de um link real', text: 'A agenda usa primeiro a sala oficial disponível ou o link registrado para aquela experimental. Quando não houver acesso cadastrado, aparece um aviso: confirme com a coordenação e envie o link real ao aluno antes da aula. A confirmação da sua conta Google não cria uma sala para leads automaticamente.' }],
  },
  {
    id: '2026-10-06-antecipacoes-agenda-valida', title: 'Antecipações com datas válidas', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'historical-lesson-advances', view: 'lesson-advances', title: 'Escolha uma aula disponível', text: 'A lista consulta a agenda efetiva e mostra somente aulas originais posteriores a hoje, ainda disponíveis. A data realizada deve ser de um mês anterior ao da aula original. Use Atualizar após uma mudança de agenda.' }],
  },
  {
    id: '2026-10-07-troca-horario-direcao', title: 'Troca de horário pela direção', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'director-schedule-change', view: 'schedule_explorer', title: 'Aplique a troca na Agenda do aluno', text: 'No Mapa de Aulas, abra o aluno e a aba Agenda. Use Alterar horário, escolha o novo dia, horário, motivo e uma data a partir de amanhã, e clique em Aplicar troca. A mudança preserva as aulas anteriores, verifica conflitos e prepara o aviso à coordenação. A grade é atualizada após salvar. Salvar Perfil altera somente os dados cadastrais.' }],
  },
  {
    id: '2026-10-07-z-troca-horario-matricula', title: 'Troca de horário de aulas da matrícula', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'director-schedule-change', view: 'schedule_explorer', title: 'Altere o horário preservando a matrícula', text: 'Na Agenda do aluno, Alterar horário também permite trocar aulas criadas pela matrícula. Informe o novo horário, motivo e vigência futura; as aulas anteriores e a origem da matrícula ficam preservadas. Se houver uma reserva de matrícula em andamento, escolha outro horário ou aguarde sua conclusão. Uma falha mantém o formulário preenchido para tentar novamente.' }],
  },
  {
    id: '2026-10-07-z-troca-horario-matricula-professor', title: 'Troca de horário de aulas da matrícula', roles: ['TEACHER'],
    steps: [{ target: 'student-schedule-change', view: 'students', title: 'Use Agenda para aplicar a troca', text: 'Em Meus alunos, abra Agenda no cartão do aluno. A troca permanente também funciona para aulas criadas pela matrícula: informe novo dia, horário, motivo e vigência futura. As aulas anteriores ficam no horário antigo. Uma reserva de matrícula em andamento continua protegida; se a gravação falhar, os campos ficam preenchidos para tentar novamente.' }],
  },
  {
    id: '2026-10-10-historico-aulas-rastreavel', title: 'Histórico de aulas e conferência da prestação', roles: ['TEACHER', 'SCHOOL_ADMIN', 'COORDINATOR'],
    steps: [
      { target: 'lesson-history-panel', view: 'lesson-history', title: 'Consulte sua prestação', text: 'O Histórico de aulas reúne aulas realizadas, futuras e pendentes. As categorias separam faltas, reposições e feriados; cada total pode ser conferido pelas aulas abaixo. O teacher consulta somente a própria prestação, inclusive registros de alunos já transferidos.' },
      { target: 'lesson-history-filters', view: 'lesson-history', title: 'Filtre por aluno e período', text: 'Escolha o mês, um intervalo de datas ou Toda a prestação / encerramento. Abra Detalhes e alterações para conferir a trilha ou registrar uma contestação. A coordenação registra correções com justificativa e resolve a divergência preservando o original.' },
      { target: 'lesson-history-report', view: 'lesson-history', title: 'Arquive a conferência', text: 'Baixe o relatório ou use Imprimir / salvar PDF. O documento respeita os filtros e inclui alunos, última atividade, pendências, contestações e alterações. A conferência não conclui o encerramento nem altera o pagamento.' },
    ],
  },
  {
    id: '2026-10-12-avisos-respeitam-inatividade', title: 'Avisos respeitam a situação do aluno', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'student-schedule-change', view: 'students', title: 'Confira o cadastro antes de enviar', text: 'Lembretes e confirmações de aula passam a consultar também a situação acadêmica e financeira imediatamente antes do envio. Alunos inativos, suspensos ou desligados não recebem esses avisos. Mantenha o telefone correto na ficha: mensagens antigas não são reenviadas após uma correção. Pausa e encerramento continuam pelos procedimentos próprios, preservando o histórico.' }],
  },
  {
    id: '2026-10-12-z-transferencia-com-nova-agenda', title: 'Transferência definitiva com nova agenda', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'student-schedule-change', view: 'students', title: 'Escolha como transferir', text: 'Na Agenda do aluno, abra Transferência definitiva. Informe a data de início, escolha manter os mesmos horários ou selecionar novos horários e depois o professor. A lista consulta as vagas cadastradas e reservas existentes; mantenha a quantidade de aulas contratada. A troca fica programada para a data escolhida e preserva o histórico, valores e contrato.' }],
  },
  {
    id: '2026-10-12-zz-triagem-sem-pedidos-extras', title: 'Triagem com continuidade', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'sidebar-nav', view: 'hr', title: 'Uma pergunta por resposta', text: 'A triagem de professores passa a enviar a próxima pergunta junto do agradecimento, sem exigir que o candidato peça para continuar. O progresso só avança após salvar a resposta. Perguntas já respondidas não são repetidas, e o atendimento humano continua protegido. Confira as candidaturas no RH; não há retomada em lote de conversas antigas.' }],
  },
  {
    id: '2026-10-16-cobertura-agenda-e-valor', title: 'Cobertura com agenda vigente e valor por aula', roles: ['SCHOOL_ADMIN', 'COORDINATOR'],
    steps: [{ target: 'coverage-effective-schedule', view: 'coverage', title: 'Confira as aulas e a oferta de cobertura', text: 'Escolha o professor e o período da ausência. A lista usa os dias e horários vigentes em cada data, incluindo mudanças de agenda, sem aulas antecipadas, excluídas ou já cobertas. Cada linha representa 30 minutos. Somente o diretor pode informar um valor por aula antes de enviar o convite; em branco, vale a tarifa normal do substituto. O valor informado fica fixado no convite, aparece antes do aceite e entra no pagamento após o lançamento da aula pagável. Confira eventuais pendências de envio na própria tela.' }],
  },
  {
    id: '2026-10-16-cobertura-valor-professor', title: 'Confira o valor antes de aceitar a cobertura', roles: ['TEACHER'],
    steps: [{ target: 'sidebar-nav', view: 'teacher-financials', title: 'Oferta por aula de 30 minutos', text: 'O convite de cobertura informa o valor escolhido pela direção ou a aplicação da sua tarifa normal. Confira antes de aceitar. Cada parte de 30 minutos tem seu convite e seu valor; uma aula de 1 hora ocupa duas partes. Após dar e lançar a aula, o valor combinado entra no Financeiro, sujeito às verificações normais de presença. A cobertura mantém o horário daquela data, mesmo quando o aluno passou por uma mudança de agenda.' }],
  },
  {
    id: '2026-10-20-reserva-de-agenda-inicio-futuro', title: 'Reserva de agenda para quem começa depois', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'enrollment-link-tab', view: 'dashboard', title: 'Segure o horário até o início', text: 'Em "Link Matrícula", quando o aluno começa numa data futura, marque "Reservar estes horários na agenda do professor até o início" e digite o valor combinado com o professor e o nome do aluno. O link, a reserva e o lançamento na folha do professor nascem juntos. É pagamento interno da escola: o aluno não paga e a taxa de matrícula continua sendo uma decisão à parte. Até o início, nenhuma outra matrícula, troca de horário ou sugestão da atendente usa esse horário.' }],
  },
  {
    id: '2026-10-20-reserva-de-agenda-professor', title: 'Horário reservado para aluno novo', roles: ['TEACHER'],
    steps: [{ target: 'agenda-future-start-hold-legend', view: 'schedule', title: 'Reservado até o aluno começar', text: 'Quando um aluno fecha agora e começa numa data futura, o horário dele aparece na sua Agenda tracejado em verde-azulado (RES), com a data de início. A escola paga a reserva na sua folha do mês. Mantenha o horário livre até lá; quando o aluno assina, a aula fixa dele passa a ocupar o mesmo lugar.' }],
  },
  {
    id: '2026-10-26-contrato-professor-pj', title: 'Novo contrato de prestação por PJ', roles: ['SCHOOL_ADMIN', 'TEACHER'],
    steps: [{ target: 'sidebar-nav', view: 'dashboard', title: 'Contratos novos e saída organizada', text: 'Quando a escola oferecer a versão 3, o novo contrato do professor identificará a empresa e preverá autonomia e comunicação de saída com 30 dias corridos de transição, com hipóteses de redução e encerramento antecipado. Na assinatura, confira CNPJ, razão social, endereço e representação. Contratos anteriormente assinados mantêm o texto original; qualquer alteração deles exige instrumento próprio. A assinatura individual por aluno ainda depende de implementação.' }],
  },
  {
    id: '2026-10-27-matricula-e-cobranca-juntas', title: 'Pausa e encerramento com financeiro conferido', roles: ['SCHOOL_ADMIN'],
    steps: [{ target: 'sidebar-nav', view: 'students', title: 'Aguarde a confirmação da matrícula', text: 'Ao pausar ou encerrar uma matrícula, o sistema confere a assinatura e as cobranças no Asaas antes de confirmar o novo status. Isso também vale ao editar o cadastro pela lista de alunos ou pela agenda. Se houver divergência ou falha de comunicação, a tela mostra a pendência para conferência e não confirma a mudança. Pagamentos recebidos e documentos assinados são preservados. Use Pausar para interrupção temporária e Encerrar para saída definitiva.' }],
  },
  {
    id: '2026-10-27-registros-de-aula-e-origem', title: 'Registros de aula e origem dos leads', roles: ['SCHOOL_ADMIN', 'COORDINATOR'],
    steps: [{ target: 'sidebar-nav', view: 'lesson-quality', title: 'Confira os registros e os alertas', text: 'Na Central de Qualidade, abra Registros e origens para consultar os horários observados no relatório nativo do Meet e a origem dos novos contatos. Os grupos privados recebem alertas de atraso a partir de 5 minutos e novos leads com sua campanha quando identificada. Dados sem identidade ou origem comprovadas continuam sinalizados; não há multa, desconto ou confirmação automática de aula. Professores suspensos ou desligados ficam fora dos convites individuais e dos novos aceites.' }],
  },
  {
    id:'2026-10-27-termo-individual-por-aluno',title:'Aceite individual de cada atendimento',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[{target:'sidebar-nav',view:'lesson-quality',title:'Acompanhe os termos por aluno',text:'Na Central de Qualidade, ou em Contratos para a direção, confira as propostas por aluno. O professor confirma sua empresa; a direção lê e assina a versão, e o próprio professor pode assinar ou recusar. A família confirma a agenda em registro separado. Novas cobranças e atribuições só avançam com os aceites exigidos; contratos e aulas antigos permanecem preservados. Mudança de agenda exige nova versão. A coordenação pode preparar e acompanhar, mas não assina pela direção ou pelo professor.'}],
  },
  {
    id:'2026-10-27-termo-individual-professor',title:'Confira cada atendimento antes de assumir',roles:['TEACHER'],
    steps:[{target:'sidebar-nav',view:'contract_teacher',title:'Leia e assine cada termo por aluno',text:'Em Meu Contrato, abra Termos por aluno. Confirme os dados da empresa e leia a agenda, a vigência e as condições reservadas antes de assinar com seu nome. Você pode recusar a proposta. A escola também precisa manifestar sua concordância; ninguém assina por você. Atendimentos antigos não recebem assinatura retroativa. O termo fica disponível em PDF, com o histórico da versão.'}],
  },
  {
    id:'2026-10-27-termo-individual-z-agenda-familia',title:'Confirme sua agenda com a escola',roles:['STUDENT'],
    steps:[{target:'sidebar-nav',view:'dashboard',title:'Confira professor e horários',text:'Quando houver nova proposta de atendimento ou alteração, a confirmação de agenda aparece no início do portal. Seu contrato continua com a escola. Você confere professor, horários e vigência; essa confirmação não assina o contrato profissional, não revela os honorários do professor e não cria cobrança adicional. Na matrícula por link, a grade confirmada no seu contrato é registrada separadamente.'}],
  },
  {
    id:'2026-10-27-zz-avisos-e-cobertura-pontual',title:'Termos por aluno: avisos e cobertura pontual',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[{target:'sidebar-nav',view:'lesson-quality',title:'O que exige termo e o que não exige',text:'Quando nasce uma proposta de termo, o grupo da Direção recebe um aviso no WhatsApp; depois que a escola assina, o professor recebe o dele. Alunos que já estudavam com o mesmo professor seguem sem termo para falta, reposição e troca de horário. Cobertura pontual de aluno atual, feita por professor com contrato geral aceito, também dispensa termo: vale o link de aceite. Aluno novo, transferência e troca de titular continuam exigindo os aceites.'}],
  },
  {
    id:'2026-10-27-zz-professor-autonomo',title:'Sem CNPJ? Você também pode assinar',roles:['TEACHER'],
    steps:[{target:'sidebar-nav',view:'contract_teacher',title:'Empresa ou autônomo',text:'No contrato geral e nos termos por aluno, escolha se presta o serviço com CNPJ (empresa ou MEI) ou como autônomo, com seu CPF. Sem CNPJ, o contrato geral é o de prestação como pessoa física. Quando a escola assinar um termo para você, chega um aviso no seu WhatsApp para conferir e assinar ou recusar.'}],
  },
  {
    id:'2026-10-28-painel-da-direcao',title:'Painel da direção de cara nova',roles:['SCHOOL_ADMIN'],
    steps:[{target:'pending-center',view:'dashboard',title:'Os números são os das telas de origem',text:'O início foi redesenhado. Recebido, a receber e inadimplência saem do Fluxo de Caixa; a folha do mês sai do Repasse a Profs, e a receita dos últimos 6 meses é a mesma do caixa. Antes o painel somava a receita pela data de lançamento e estimava a folha no navegador, e os valores não batiam com as outras telas. Clique em qualquer cartão para abrir a tela de onde ele vem.'}],
  },
  {
    id:'2026-10-28-z-identidade-visual',title:'O sistema com as cores da Wise Wolf',roles:['SCHOOL_ADMIN'],
    steps:[{target:'sidebar-nav',view:'dashboard',title:'Azul-marinho e vermelho da marca',text:'Os tons roxos e rosados saíram: todas as telas passaram a usar o azul-marinho e o vermelho do logo oficial, com o W do lobo como marca d\'água discreta no fundo. O login traz o logo da escola, o ícone da aba é o lobo, e os grupos da Direção, Financeiro, Coordenação, Aulas e Comercial, Atrasos e Origem dos Leads ganharam foto com a marca.'}],
  },
  {
    id:'2026-10-28-zz-manual-do-professor',title:'Manual do Professor: treinamento obrigatório',roles:['TEACHER'],
    steps:[{target:'teacher-handbook',view:'teacher-handbook',title:'Leia e confirme o manual',text:'Os pilares da escola em uma tela: seu papel, contrato de prestação de serviços, pagamento e Turbo, Teacher Exchange, gravação, avisos de ausência (mínimo 24 horas), cobertura, feriados nacionais, as 4 reposições obrigatórias, aula experimental com o Guia Gramatical e por que o professor nunca cobra o aluno. Leia tudo e confirme no final; o manual fica no menu em Pedagógico para você consultar sempre que precisar.'}],
  },
  {
    id:'2026-10-28-zzz-feriado-nacional',title:'Feriado nacional: aviso automático',roles:['SCHOOL_ADMIN'],
    steps:[{target:'sidebar-nav',view:'dashboard',title:'Sem aula em feriado nacional, com aviso',text:'Nos feriados nacionais não há aula. A plataforma agora avisa sozinha, pelo WhatsApp da escola, os alunos e professores que têm aula no dia: 7 dias antes e na véspera. Na semana do feriado, quem entra no portal vê um aviso na tela. Nesse dia o lembrete de 30 minutos e a confirmação de presença não saem para as aulas da agenda. Ponto facultativo (Carnaval, Corpus Christi) continua com aula normal.'}],
  },
  {
    id:'2026-10-28-zzzz-tela-de-alunos',title:'Alunos: atalhos, saúde e lista',roles:['SCHOOL_ADMIN'],
    steps:[{target:'student-schedule-change',view:'students',title:'Encontre quem precisa de você',text:'A tela de Alunos abre nos ativos. Os atalhos do topo filtram e contam: precisam de atenção, sem aula há 30+ dias, sem horário fixo, com atraso, em pausa e encerrados. Cada cartão mostra a frequência dos últimos 90 dias, a última aula, os horários fixos e o motivo do alerta. Use Lista para ver a escola inteira numa tabela, filtre por professor e busque também pelo nome do professor. Pausar e Encerrar continuam conferindo o Asaas.'}],
  },
  {
    id:'2026-10-28-zzzz-tela-de-alunos-professor',title:'Meus alunos de cara nova',roles:['TEACHER'],
    steps:[{target:'student-schedule-change',view:'students',title:'Seus alunos num olhar',text:'Cada cartão mostra a frequência dos últimos 90 dias, a última aula, os horários fixos e por que o aluno pede atenção (faltas seguidas, muito tempo sem aula). Use os atalhos do topo para filtrar. Agenda troca o horário combinado; Editar muda os dados pedagógicos. Valores, pausa e encerramento ficam com a direção.'}],
  },

  {
    id:'2026-10-29-cancelar-experimental',title:'Cancelar uma experimental',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'trial-cancel',view:'trials',title:'Cancelar experimental',text:'Experimental duplicada ou marcada por engano agora se cancela aqui: a aula sai da agenda do professor, ele recebe um aviso no WhatsApp com o motivo e ela não aparece mais para lançar. O aluno não recebe mensagem e o lead continua no funil. E quando alguém da equipe assume a conversa de um lead, o leilão que a IA tinha aberto e ninguém aceitou é encerrado sozinho.'},
    ],
  },
  {
    id:'2026-10-29-matricula-ate-o-fim',title:'Matrícula não para mais esperando o termo',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'sidebar-nav',view:'contracts',title:'O aluno vai até o fim',text:'O link de matrícula não para mais esperando o termo individual: o aluno preenche, assina o contrato e paga até o fim, e vê "Matrícula recebida — aguardando liberação". O horário fica segurado para ele. Assim que a direção e o professor assinarem o termo em Contratos → Termos por aluno, a agenda é criada e a matrícula é concluída sozinha, com o aviso de boas-vindas no WhatsApp.'},
    ],
  },
  {
    id:'2026-10-29-termo-obrigatorio-professor',title:'Aluno novo pede o seu termo',roles:['TEACHER'],
    steps:[
      {target:'teacher-student-terms',view:'contract_teacher',title:'Termo por aluno virou obrigatório',text:'Quando chega um aluno novo para você, o portal abre um aviso que só fecha depois que você fizer a sua parte: preencher seus dados de prestador (com CNPJ ou como autônomo, uma vez só) e, depois que a escola assinar, assinar o termo daquele aluno. Sem isso as aulas dele não entram na sua agenda. Os termos ficam aqui, em Meu Contrato → Termos por aluno.'},
    ],
  },
  {
    id:'2026-10-31-cupom-so-pela-escola',title:'Cupom de afiliado é só pela escola',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'enrollment-link-tab',view:'dashboard',title:'O aluno não digita mais cupom',text:'A página de matrícula não tem mais campo de cupom: quem não tem um não fica achando que pagou a mais. Se o aluno veio por um afiliado, informe o cupom ou o nome de quem indicou aqui em "Link Matrícula" ao gerar o link — a taxa sai isenta e a comissão fica vinculada, como antes. E se o aluno recarregar a página no meio da matrícula, o que ele já digitou volta sozinho (menos senha e cartão).'},
    ],
  },
  {
    id:'2026-11-01-termo-por-link-direcao',title:'Termo por aluno pelo WhatsApp',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'sidebar-nav',view:'contracts',title:'Ninguém mais precisa entrar no portal para assinar',text:'Quando nasce um termo por aluno, o professor e o diretor recebem cada um um link pessoal no WhatsApp e assinam em qualquer ordem, digitando o nome. Sem assinatura em 24 h sai um lembrete; parado há 2 dias, a coordenação é avisada. Os termos novos usam a versão 2: multa de 10 vezes por aula lançada sem ter sido dada (mais devolução e fim dos atendimentos), 2 meses de honorários por abandono sem o aviso de 30 dias e 2 aulas por falta sem justificativa.'},
    ],
  },
  {
    id:'2026-11-01-termo-por-link-professor',title:'Aluno novo: aceite pelo WhatsApp',roles:['TEACHER'],
    steps:[
      {target:'teacher-student-terms',view:'contract_teacher',title:'Aceite em 1 minuto pelo celular',text:'Quando chega um aluno novo para você, a escola manda um link no seu WhatsApp. Abra, confira o aluno, os dias e o seu valor, e assine digitando o seu nome — não precisa entrar no portal. Você pode assinar antes ou depois da escola. Ao aceitar, você assume o aluno nesses horários: falta sem justificativa, aula lançada sem ter sido dada e saída sem os 30 dias de aviso têm multa, sempre depois de você ser ouvido(a). A via fica aqui, em Termos por aluno.'},
    ],
  },
  {
    id:'2026-11-01-zz-experimental-pelo-meet',title:'Experimental conferida pelo Meet',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'trial-meet-settlement',view:'trial-settlement',title:'Você não precisa mais aprovar cada experimental',text:'A experimental agora acontece numa sala da escola no Google Meet, criada sozinha quando o professor aceita a aula (sem transcrição: só o relatório de presença). O aluno recebe o link no WhatsApp até 6 horas antes. Depois da aula, se professor e aluno ficaram juntos pelo menos 10 minutos, a aula é lançada e paga sozinha; se o professor esperou e o aluno não entrou, fica como "não veio". Aqui só aparece o que o Google não conseguiu comprovar, com o motivo.'},
    ],
  },
  {
    id:'2026-11-01-zz-experimental-pelo-meet-professor',title:'Experimental na sala da escola',roles:['TEACHER'],
    steps:[
      {target:'sidebar-nav',view:'dashboard',title:'A presença na sala confirma a experimental',text:'Quando você aceita uma experimental, a escola cria uma sala no Google Meet e manda o link para você (no aviso antes da aula) e para o aluno. Entre com a conta Google que você confirmou na plataforma e aceite o aluno quando ele pedir para entrar. Se vocês ficarem juntos pelo menos 10 minutos, a aula é lançada e paga sozinha. Use sempre esse link: aula por outro link não é vista e volta para a direção conferir.'},
    ],
  },
  {
    id:'2026-11-01-zz-turbo-em-reais-direcao',title:'Quanto o Turbo custa, por professor',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'payroll-preview',view:'payments',title:'O Turbo aparece em reais',text:'Na prévia do mês, cada professor com Turbo ligado mostra quanto do valor veio dele: as aulas do 7º aluno em diante pagas com a tarifa de Turbo, menos o que elas pagariam sem ele. A folha que chega no grupo do Financeiro traz a mesma linha e o total do Turbo no mês. O número sai da mesma conta do pagamento, não de estimativa.'},
    ],
  },
  {
    id:'2026-11-01-zz-turbo-em-reais-professor',title:'Quanto o Turbo te rendeu',roles:['TEACHER'],
    steps:[
      {target:'teacher-turbo-earnings',view:'dashboard',title:'Turbo neste mês: +R$',text:'No card do Turbo você vê agora quanto recebeu a mais por ter o Turbo ligado: quantas aulas foram pagas com a tarifa de Turbo, de quais alunos e quanto isso somou. Esse valor já está dentro do total lançado — não é um pagamento à parte. Uma falta sua reinicia a contagem de 30 dias; falta do aluno não interfere.'},
    ],
  },
  {
    id:'2026-11-01-zzz-funil-das-experimentais',title:'Experimentais em forma de funil',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'trial-funnel',view:'trials',title:'Cada etapa é um filtro',text:'As experimentais agora aparecem como um funil: agendada, aula feita, link enviado, matrícula ou perdido. O número de cada etapa é quantos leads estão nela agora; toque numa etapa para ver só ela e toque de novo para voltar a todos. O anel mostra a conversão de quem fez a aula.'},
      {target:'trial-attention',view:'trials',title:'Precisa de você',text:'Aqui ficam os leads parados: aula que passou há mais de 2 horas sem resultado, falta sem remarcação, aula feita há mais de um dia sem link e link enviado há 3 dias sem matrícula. Eles também sobem para o topo da lista com um aviso amarelo.'},
      {target:'trial-next-action',view:'trials',title:'Uma ação por lead',text:'Cada lead mostra só o próximo passo da etapa dele: marcar a aula como realizada, remarcar, gerar ou reenviar o link de matrícula. Antes da aula, o botão é remarcar — o resultado só é marcado depois dela.'},
      {target:'trial-more-actions',view:'trials',title:'O resto está em Mais ações',text:'Aluno faltou, professor faltou, cancelar a experimental, copiar o link e marcar como perdido continuam todos aqui, no botão Mais ações de cada lead. Nada mudou nas regras: só a arrumação da tela.'},
    ],
  },
  {
    id:'2026-11-01-zzz-trilhas-com-mapa',title:'Trilhas mais fáceis de achar',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'paths-levels',view:'learning_paths_builder',title:'Trilhas por nível',text:'O gráfico mostra quantas trilhas ativas existem em cada nível, de A1 a C2 — dá para ver na hora onde falta conteúdo. Toque num nível para ver só as trilhas dele; toque de novo para voltar a todas. Abaixo, a busca e as categorias filtram a lista.'},
      {target:'paths-breadcrumb',view:'learning_paths_builder',title:'Onde você está',text:'No topo aparece o caminho: todas as trilhas, a trilha, a unidade e a atividade. Toque em qualquer nível para voltar direto a ele. Dentro da trilha, as unidades aparecem numeradas na ordem em que o aluno percorre; arraste para reordenar enquanto ninguém começou a trilha.'},
    ],
  },
  {
    id:'2026-11-01-zzz-u-pedagogico-em-numeros',title:'Pedagógico em números',roles:['SCHOOL_ADMIN','TEACHER'],
    steps:[
      {target:'pedagogy-overview',view:'pedagogical',title:'O retrato da biblioteca',text:'No topo da Gestão Pedagógica ficam quantos alunos, materiais e livros a escola tem, e logo abaixo quantos materiais existem em cada nível. Nível sem material aparece em amarelo: é onde vale subir conteúdo ou gerar um livro.'},
      {target:'pedagogy-module-filter',view:'pedagogical',title:'Alunos por módulo',text:'A lista de alunos virou cartões com o módulo e a parte do livro de cada um. Filtre pelo módulo (A1 a C2, ou quem está sem módulo) e use Gerenciar para atribuir material, como antes.'},
    ],
  },
  {
    id:'2026-11-01-zzz-v-crm-em-um-olhar',title:'CRM em um olhar',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'crm-pulse',view:'crm',title:'O pulso do funil',text:'No topo do CRM ficam os números que importam: leads dos últimos 30 dias (com o gráfico de cada dia), quantos estão em andamento, matrículas, conversão, quantos estão parados há mais de 3 dias e quantos estão com a equipe (a Bia pausada). Toque em Parados para ver só esses leads no quadro.'},
      {target:'crm-tabs',view:'crm',title:'Relatórios',text:'Na aba Relatórios você vê o funil de conversão etapa por etapa, os leads por dia, de onde vêm os leads (com a conversão de cada origem) e em que etapa eles estão parando. Tudo calculado dos mesmos leads do quadro. O quadro de arrastar continua igual, com as mesmas travas.'},
    ],
  },
  {
    id:'2026-11-01-zzz-w-agenda-e-dinheiro-em-3d',title:'Agenda, dinheiro e professores de cara nova',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'schedule-teacher-loads',view:'schedule_explorer',title:'Quem tem espaço',text:'Na lista de professores do Mapa de Aulas, cada um mostra quantas aulas fixas tem e quantos horários livres sobram, com a barra de ocupação. Ordene por "Mais horários livres" para achar rápido quem pode receber aluno novo.'},
      {target:'schedule-week-portrait',view:'schedule_explorer',title:'O retrato da semana',text:'Em cima da grade ficam a ocupação, as aulas de cada dia (torre vermelha = dia quase cheio) e "Onde cabe aluno novo": os blocos de 1 h ou mais livres. Toque num bloco para ele acender na grade. As horas em que ninguém trabalha ficam recolhidas — desmarque "Esconder horas sem agenda" para ver tudo. A linha vermelha marca o horário de agora.'},
      {target:'payments-month-portrait',view:'student-payments',title:'O mês em quatro números',text:'Em Mensalidades você vê o que já entrou no caixa, o cartão aprovado que ainda não caiu, o que vence nos próximos 7 dias e o que está atrasado. Os botões abaixo filtram a lista sem recarregar, e cada cobrança em aberto diz em quantos dias vence ou há quantos dias está atrasada.'},
      {target:'dre-cascade',view:'dre',title:'Do faturamento ao resultado',text:'No DRE, as torres mostram quanto sobra em cada etapa do mês — receita, custo com professores, lucro bruto, despesas e resultado — e, ao lado, o resultado dos últimos 6 meses. A conta é a mesma do demonstrativo logo abaixo.'},
      {target:'teachers-cards',view:'teachers',title:'Professores em cartões',text:'Cada professor virou um cartão com alunos, ofensiva e situação do Turbo. Esses números agora vêm da mesma regra da Ofensiva do Turbo — antes o topo contava professores "em Turbo" que a regra oficial não reconhecia. As ações (agenda, editar, financeiro, ausência, suspender) continuam no pé do cartão.'},
    ],
  },
  {
    id:'2026-11-01-zzz-x-minha-agenda-nova',title:'Sua agenda de cara nova',roles:['TEACHER'],
    steps:[
      {target:'agenda-week-towers',view:'schedule',title:'Sua semana num olhar',text:'Em Gestão de horários as torres mostram quantas aulas você tem em cada dia e quantos horários livres sobram. Ao lado, "Repetir seg–sex" copia os horários do dia escolhido para os outros dias úteis, e "Fechar o dia" limpa um dia inteiro. Nada vale até você tocar em Salvar agenda — o cartão Alterações avisa quando falta salvar.'},
    ],
  },
  {
    id:'2026-11-02-ao-vivo-e-links-das-aulas',title:'Ao vivo: as aulas de hoje com o link',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'live-lessons-kpis',view:'live-lessons',title:'Quem está em aula agora',text:'Em Ao vivo aparecem as aulas de hoje: as que estão acontecendo, as dos próximos 30 minutos e as de mais tarde, com professor, aluno e o link de cada uma — o mesmo que professor e aluno recebem. As experimentais entram também.'},
      {target:'live-lessons-list',view:'live-lessons',title:'Entrar sem atrapalhar',text:'Na sala da escola, "Entrar agora" abre o Meet na conta central, dona da sala: você entra direto, sem pedir para participar. Desligue câmera e microfone ao abrir. O Meet não tem participante invisível: seu nome aparece na lista. Em link pessoal é preciso ser admitido.'},
    ],
  },
  {
    id:'2026-11-02-links-das-aulas-e-aviso',title:'O link de cada aula, e um aviso 10 minutos antes',roles:['TEACHER','STUDENT'],
    steps:[
      {target:'lesson-links-today',view:'meeting_links',title:'O link certo de cada aula',text:'Em Links aparecem as aulas de hoje e amanhã com o link de cada uma. Na sala da escola, aluno e professor usam o mesmo link. Se a sala ainda está sendo preparada, o link aparece ali sozinho — não use outro. Dez minutos antes da aula, a plataforma abre um aviso com o botão para entrar.'},
    ],
  },
  {
    id:'2026-11-04-aluno-pago-acesso-liberado',title:'Aluno que pagou já entra na plataforma',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'sidebar-nav',view:'contracts',title:'O pagamento libera o acesso; o termo libera a agenda',text:'O aluno que pagou entra na plataforma mesmo com o termo do professor pendente: vê um aviso de pagamento confirmado e já usa os materiais e o Wolfie. As aulas só entram na agenda depois que a escola e o professor assinarem. Por isso, com o aluno já pago, o lembrete de assinatura sai em 2 horas em vez de 24 (entre 9h e 21h). Assine logo para ele não perder a primeira aula.'},
    ],
  },
  {
    id:'2026-11-04-termo-pendente-na-ficha',title:'Aluno sem horário fixo: a ficha diz por quê',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'student-schedule-change',view:'students',title:'O termo pendente aparece na ficha',text:'Quando um aluno pago aparece em "Sem horário fixo", abra a Ficha 360°. Se falta concluir o termo com o professor, ele aparece no topo, com o que está pendente e a grade combinada, e a direção assina ali mesmo. Assinado por todos, as aulas entram na agenda em até 2 minutos e a aula do dia pode ser lançada. Na aba Aulas, o histórico agora abre no professor do aluno.'},
      {target:'schedule-week-portrait',view:'schedule_explorer',title:'O Mapa de Aulas rola inteiro',text:'Ao descer a página, o retrato da semana sobe junto e a grade ocupa a tela. Os dias da semana ficam grudados no topo e a lista de professores continua ao lado.'},
    ],
  },
  {
    id:'2026-11-04-zz-agenda-rola-inteira',title:'Sua agenda rola inteira',roles:['TEACHER'],
    steps:[
      {target:'agenda-week-towers',view:'schedule',title:'Mais espaço para o calendário',text:'Em Gestão de horários, ao descer a página, os indicadores sobem junto e o calendário ocupa a tela, com os dias da semana grudados no topo. No celular, quem fica grudado é o seletor de dia. Se você tiver alterações não salvas, o botão Salvar Agenda continua à vista.'},
    ],
  },
  {
    id:'2026-11-05-whatsapp-para-assinar',title:'O link de assinatura chega no seu celular',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'term-signature-phone',view:'contracts',title:'Cadastre seu WhatsApp',text:'O link para a escola assinar os termos por aluno ia para o próprio número da escola, e ninguém recebia o aviso. Cadastre aqui um celular seu: os termos pendentes chegam nele e os próximos também. Sem assinatura da escola, a agenda do aluno não nasce. Os termos pendentes agora também contam na Central de Pendências.'},
    ],
  },
  {
    id:'2026-11-05-zz-horario-reservado-na-agenda',title:'Horário reservado não aparece mais como livre',roles:['TEACHER'],
    steps:[
      {target:'agenda-future-start-hold-legend',view:'schedule',title:'Reservado à espera do termo',text:'Quando um aluno novo está com o termo em andamento, o horário dele aparece na sua agenda com o nome do aluno e a marca "aguarda termo". Esse horário já está segurado para ele. A aula entra na agenda e pode ser lançada quando o termo for concluído.'},
    ],
  },
  {
    id:'2026-11-05-zzz-alertas-nos-grupos',title:'Alertas da escola agora chegam nos grupos',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'notice-channel-financeiro',view:'automation',title:'Alertas que ninguém via',text:'Quatro avisos saíam do número da escola para ele mesmo, sem notificar ninguém. Agora os alertas do Asaas chegam no grupo Financeiro, e a rotina automática com falha e o resumo diário da IA chegam no grupo Direção. Os grupos são os que estão configurados aqui, nesta tela.'},
    ],
  },
  {
    id:'2026-11-06-atribuicao-temporaria',title:'Outro professor assume reposições por um período',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'temporary-assignments',view:'temporary-assignments',title:'A grade do aluno não muda',text:'Escolha o aluno, quem deixou as aulas, quem assume, os dias, o horário e o período. O sistema mostra aula por aula o que vai para a agenda, pula feriado e avisa quando o professor ou o aluno está ocupado. Cada aula vira uma reposição na agenda de quem assumiu e entra na folha dele quando for dada. O titular e a grade fixa continuam iguais.'},
      {target:'temporary-assignments',view:'temporary-assignments',title:'O saldo fica à vista',text:'Informe o total de aulas pendentes, em aulas de 30 minutos. Cada atribuição mostra quantas foram realizadas, quantas estão agendadas e quantas ainda não têm professor, e a próxima atribuição desconta do mesmo saldo. Ela encerra sozinha depois da última aula, ou aqui, com o motivo. Também dá para criar pela ficha do aluno.'},
    ],
  },
  {
    id:'2026-11-06-atribuicao-temporaria-professor',title:'Reposições atribuídas a você por um período',roles:['TEACHER'],
    steps:[
      {target:'agenda-week-towers',view:'schedule',title:'Elas aparecem na sua agenda',text:'A escola pode te atribuir reposições de um aluno de outro professor por um período. Você recebe o aviso no WhatsApp, e as aulas aparecem na agenda como "Reposição · atribuição temporária". Depois de cada aula, lance em Lançar Aula: ela entra no seu pagamento como reposição. O aluno continua na carteira do professor titular.'},
    ],
  },
  {
    id:'2026-11-06-z-renovacao-na-ficha',title:'Renove o contrato pela ficha do aluno',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'student-schedule-change',view:'students',title:'Abra a ficha do aluno',text:'Na ficha, o botão Renovar mostra até quando o período atual vale e o valor do catálogo. Escolha 6 ou 12 meses. Valor fora do catálogo pede quem autorizou e por quê.'},
      {target:'student-schedule-change',view:'students',title:'Pagamento integral adiantado',text:'Você pode cobrar o valor total de uma vez no Asaas ou registrar que já recebeu por fora. O aluno assina pelo link e nada muda antes disso. Cobrança no Asaas: os meses ficam cobertos quando o dinheiro entra, com rateio mês a mês. Recebido por fora: cobre na assinatura, sem caixa e sem rateio.'},
    ],
  },
  {
    id:'2026-11-10-baixa-manual-de-aulas',title:'Baixa manual de aulas, com motivo',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'manual-lessons-form',view:'manual-lessons',title:'A aula que ficou fora dos fluxos',text:'Teste oral de quem não é aluno, experimental fora do sistema ou reposição deixada por outro professor: escolha o professor, o tipo, a data e a hora, e o aluno ou o nome de quem fez a aula. O motivo é obrigatório. A aula entra na folha do professor como um lançamento, pela tarifa dele, ou pelo valor por 30 min que você informar.'},
      {target:'manual-lessons-list',view:'manual-lessons',title:'Quem lançou e por quê',text:'Cada baixa mostra quem lançou, quando, o motivo e quanto entra na folha. Mês já fechado não aceita baixa nova nem cancelamento. Cancelar pede motivo e tira o lançamento da folha. Reposição que ainda vai acontecer se agenda em Atribuição temporária.'},
    ],
  },
  {
    id:'2026-11-12-preparar-aula-com-a-ia',title:'Preparar aula com a IA, a partir da aula anterior',roles:['TEACHER'],
    steps:[
      {target:'lesson-plan-ai',view:'dashboard',title:'Preparar aula ✨',text:'Em cada aula de hoje há o botão Preparar aula. Um toque abre o Planner IA com o aluno já escolhido e o plano já sendo gerado: revisão da última aula, pontos de atenção, objetivo de hoje, roteiro com pergunta de abertura e exercícios, e próximos passos. A base são as aulas que você lançou: lançar a aula com o resumo do Meet é o que alimenta o próximo plano.'},
      {target:'plan-suggestion-toggle',view:'lesson-planner-ai',title:'Sugestão antes de cada aula',text:'Entre 1 hora e 10 minutos antes de cada aula aparece a sugestão do plano daquele aluno, com o próximo passo da última aula. Ver o plano abre tudo pronto; Agora não fecha só aquela aula; Não mostrar mais desliga. Para ligar ou desligar de novo, use esta opção aqui no Planner.'},
      {target:'teacher-month-absences',view:'dashboard',title:'Reposições do mês, com você',text:'Quando um aluno falta, ele recebe só: "Não conseguiu comparecer? Combine sua reposição diretamente com seu professor." Este cartão lista as faltas do mês que ainda pedem reposição para você organizar. Falta de mês anterior lançada depois não gera reposição nem aviso.'},
    ],
  },
  {
    id:'2026-11-16-prorata-so-ate-o-fim-do-mes',title:'Pró-rata só até o fim do mês',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'trial-funnel',view:'trials',title:'Pró-rata mais justo',text:'Ao gerar o link de matrícula com pró-rata, a cobrança proporcional agora vai do início das aulas até o fim do mês anterior ao da 1ª mensalidade. Exemplo: início 17/11 e vencimento dia 05/12 cobra só as aulas de novembro, porque a mensalidade de 05/12 já paga dezembro inteiro. Quem começa no mesmo mês da 1ª mensalidade não paga pró-rata. Links já gerados mantêm o valor que mostraram.'},
    ],
  },
  {
    id:'2026-11-21-cobranca-visualizada',title:'Quem abriu a cobrança',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'payments-view-signal',view:'student-payments',title:'Cobrança visualizada',text:'Em Mensalidades, abaixo do status, aparece "Visualizada em" quando o aluno ou responsável abre a fatura ou o boleto no Asaas, pelo link do WhatsApp ou do e-mail. No mesmo dia, o grupo do Financeiro recebe um aviso por fatura. "E-mail aberto (provável)" é só um indício: alguns aplicativos de e-mail abrem a mensagem sozinhos.'},
    ],
  },
  {
    id:'2026-11-22-wolfie-trilha-da-aula',title:'Trilha da sua aula no Wolfie',roles:['STUDENT'],
    steps:[
      {target:'wolfie-lesson-track',view:'ai-tutor',title:'Novidade: a trilha da sua aula',text:'Depois de cada aula que o seu professor registrar, o Wolfie monta uma prática de 12 a 15 minutos com o que vocês viram: as palavras da aula, as frases que você errou para você mesmo corrigir, exercícios do tema no contexto da sua rotina e uma conversa com o Wolfie com 3 objetivos. Nos dias seguintes aparecem revisões curtas de 3 minutos. Ninguém além de você vê os seus erros.'},
    ],
  },
  {
    id:'2026-11-22-wolfie-trilha-professor-checkin',title:'Check-in do Wolfie antes da aula',roles:['TEACHER'],
    steps:[
      {target:'wolfie-checkin-note',view:'dashboard',title:'Novidade: o check-in do aluno',text:'Na véspera da aula, o aluno faz um check-in de 3 minutos no Wolfie sobre a aula anterior. Em Aulas de Hoje aparece o resultado: quanto acertou, o que ainda errou e a prioridade que o Wolfie percebeu na conversa. É só leitura e aparece apenas para os seus alunos.'},
    ],
  },
  {
    id:'2026-11-22-wolfie-trilha-revisar-resumos',title:'Lançar a aula aprova o resumo',roles:['TEACHER'],
    steps:[
      {target:'teacher-review-summaries',view:'dashboard',title:'Novidade: lançar a aula aprova o resumo',text:'Novidade: ao lançar a aula, o resumo da aula gravada é aprovado com o que você confirmar no lançamento (objetivo, próximo passo e lição) e passa a alimentar a memória do aluno, o Planner e a trilha do Wolfie. Este botão mostra só o que ainda falta: aulas não lançadas ou rascunhos sem objetivo e próximo passo. Revisar por aqui é opcional.'},
    ],
  },
  {
    id:'2026-11-23-margem-precos-equilibrio',title:'Margem por plano, preços e ponto de equilíbrio',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'unit-economics-kpis',view:'unit-economics',title:'Novidade: quanto cada plano deixa',text:'Em Relatórios → Margem por plano, cada mensalidade aparece descontada do professor, da IA do Wolfie, da taxa do Asaas e do imposto. Dá para ver por plano, por professor e por aluno, e achar quem dá prejuízo. No mês em andamento, os custos são projetados pelo ritmo dos dias que já passaram.'},
      {target:'finance-settings',view:'unit-economics',title:'Informe o imposto',text:'Em Configurar, informe o regime de imposto da escola (DAS fixo do MEI ou % da receita) e os custos fixos pagos por fora do sistema. Enquanto o imposto não for informado, a margem aparece sem ele e o painel avisa.'},
      {target:'pricing-plans',view:'pricing',title:'Simule um preço novo',text:'Em Preços e equilíbrio, cada plano do catálogo mostra custo, margem e preço mínimo. Digite um preço para ver na hora se dá lucro ou prejuízo. A simulação não muda o preço de verdade.'},
      {target:'break-even',view:'pricing',title:'Ponto de equilíbrio',text:'Quantos alunos pagantes cobrem os custos fixos do mês e quanto sobra com os alunos de hoje. Os custos fixos saem das despesas lançadas no caixa nos últimos 3 meses, mais os extras informados em Configurar.'},
      {target:'cashflow-projection',view:'cashflow-projection',title:'Caixa dos próximos meses',text:'Em Caixa projetado, o mês atual soma o que já entrou e saiu com o que ainda falta, e os meses seguintes usam as cobranças já geradas, as assinaturas dos alunos ativos e a média de professores e despesas. Inadimplência vencida fica fora das entradas.'},
      {target:'dre-12-meses',view:'dre-12m',title:'DRE de 12 meses',text:'O DRE 12 meses mostra o resultado de cada mês já descontando as taxas do Asaas, o imposto (estimado pela configuração quando não foi lançado) e o custo de IA do Wolfie. Exporte em CSV para a contabilidade.'},
    ],
  },
  {
    id:'2026-11-23-voz-do-tutor',title:'A escola escolhe a voz do tutor',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'settings-branding',view:'settings_school',title:'Novidade: voz do tutor',text:'Em Configurações da escola → Marca, a escola escolhe a voz do tutor entre vozes femininas e masculinas, com uma prévia de 5 segundos de cada. A voz escolhida vale para a conversa ao vivo e para as respostas faladas, depois de salvar. Sem escolha, fica a voz de sempre.'},
    ],
  },
  {
    id:'2026-11-24-lancador-escolher-professor',title:'Lançador: escolher o professor ou só gerar o link',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'smart-finder-launch',view:'dashboard',title:'Novidade no Lançador',text:'No botão laranja do raio, em Aula experimental → Como disparar, agora há três jeitos: convite para todos os professores ativos, convite só para o professor que você escolher (com busca) ou só gerar o link, sem mandar nada, para você copiar e colar na conversa com um professor. Em todos, só professor ativo e logado aceita, e o primeiro que aceitar leva a aula.'},
    ],
  },
  {
    id:'2026-11-24-zz-feriado-e-recesso-remunerados',title:'Feriado nacional e recesso: aula remunerada sem lançar',roles:['SCHOOL_ADMIN','COORDINATOR','TEACHER'],
    steps:[
      {target:'sidebar-nav',view:'dashboard',title:'Novidade: feriado e recesso',text:'Nos feriados nacionais e no recesso de fim de ano não há aula. Na escola que adotou a regra, cada aula que estava na agenda nesses dias entra sozinha como "Feriado (remunerada)" ou "Recesso (remunerada)": o professor não lança nada e recebe por ela. Ela aparece separada de aula dada e de falta, não gera reposição, lembrete nem confirmação, e conta como aula do período do aluno.'},
    ],
  },
  {
    id:'2026-11-25-familia-confirma-pelo-whatsapp',title:'Troca de professor: família confirma pelo WhatsApp',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'sidebar-nav',view:'dashboard',title:'Novidade: troca sem passo manual',text:'Quando o novo professor assina o termo do aluno, a família recebe um link no WhatsApp para confirmar a agenda, sem precisar entrar no portal (e um lembrete em 24 h). Com escola, professor e família de acordo, a troca se aplica sozinha na data marcada e os dois professores são avisados: não é mais preciso tocar em "Concluir atribuição da transferência".'},
    ],
  },
  {
    id:'2026-11-26-material-da-aula',title:'Lançamento mais rápido e material da aula',roles:['TEACHER'],
    steps:[
      {target:'class-log-meet-prefill',view:'lessons',title:'Novidade: lançar ficou mais rápido',text:'O resultado de cada aula agora é um toque ("Aula ocorreu", "Aluno faltou", "Professor faltou"), e "Todas ocorreram" marca a lista inteira. Se você lança logo depois da aula e o resumo ainda não chegou do Google, toque em "Buscar o resumo agora": ele vem em poucos minutos, já preenchido.'},
      {target:'class-log-meet-prefill',view:'lessons',title:'Onde o aluno parou no material',text:'Em "Material da aula", informe o livro (da biblioteca ou escrito) e onde parou: unidade, página ou exercício. O livro da última aula já vem preenchido, e a IA sugere a página quando ela foi citada na aula. É o que o próximo professor vê no dossiê e no aviso de uma troca.'},
    ],
  },
  {
    id:'2026-11-26-material-no-dossie',title:'Onde o aluno parou no material',roles:['SCHOOL_ADMIN','COORDINATOR'],
    steps:[
      {target:'sidebar-nav',view:'dashboard',title:'Novidade: material de cada aula',text:'O professor agora informa no lançamento o livro e onde parou (unidade, página). O último registro aparece no dossiê do aluno ("Onde parou no material") e vai junto no aviso ao professor novo de uma troca. O resumo do Meet também chega mais rápido: a busca no Google passou de 15 para 5 minutos.'},
    ],
  },
  {
    id:'2026-11-26-zz-contrato-para-aluno-antigo',title:'Contrato para quem estuda sem contrato no sistema',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'contracts-without-contract',view:'contracts',title:'Quem estuda sem contrato',text:'Esta lista mostra os alunos com aula na agenda que nunca assinaram contrato no sistema, e o que falta em cada um. Se todos já têm contrato, ela não aparece. Na ficha do aluno há o mesmo botão: Contrato.'},
      {target:'contracts-without-contract',view:'contracts',title:'Ele assina por um link',text:'Escolha o prazo e o início. O contrato repete a mensalidade, o vencimento e as aulas que estão na ficha, e o aluno ou o responsável assina por um link no WhatsApp, sem login. Nenhuma cobrança é criada. Depois de assinado, o aluno entra nas regras de cobrança como qualquer outro, e a renovação pela ficha não pede mais documento externo.'},
    ],
  },
  {
    id:'2026-11-26-zzz-biblioteca-em-cartoes',title:'Biblioteca mais fácil de achar',roles:['SCHOOL_ADMIN','TEACHER'],
    steps:[
      {target:'pedagogy-library-tab',view:'pedagogical',title:'A biblioteca virou cartões',text:'Em Biblioteca, cada material é um cartão com a capa da primeira página. Busque pelo título e filtre por nível e nicho; a ordem padrão vai do A1 ao C2. Livro com várias partes é um cartão só: toque nele para ver as partes.'},
      {target:'pedagogy-library-tab',view:'pedagogical',title:'Sem material repetido',text:'Quando o mesmo material foi subido mais de uma vez, o cartão mostra a cópia aprovada mais nova. As outras ficam no número ao lado do lápis (por exemplo, +1), para editar ou excluir.'},
    ],
  },
  {
    id:'2026-11-27-transcricoes-para-planejar',title:'Transcrições para planejar a próxima aula',roles:['TEACHER'],
    steps:[
      {target:'lesson-last-transcript',view:'dashboard',title:'Última aula de cada aluno',text:'Em Aulas de Hoje, "Última aula" abre a transcrição e o resumo da aula anterior do aluno, com o título Teacher · Aluno · dia e horário. Ela também fica no menu Transcrições, por 90 dias depois da aula.'},
      {target:'lesson-plan-ai',view:'dashboard',title:'Duas formas de planejar',text:'"Preparar aula" monta o plano aqui mesmo, com a IA da escola. Se preferir a sua IA, abra a transcrição e toque em "Planejar com minha IA": o pacote vai sem o nome, o telefone e o e-mail do aluno, pronto para colar. Não cole o texto original fora da plataforma.'},
    ],
  },
  {
    id:'2026-11-27-z-regua-de-cobranca-e-contrato-v4',title:'Nova régua de cobrança e contrato com a pausa',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'sidebar-nav',view:'dashboard',title:'A cobrança muda com o atraso',text:'A cobrança automática deixou de sair todo dia: vai nos dias 1, 3, 5, 7, 10 e 14 de atraso e depois uma vez por semana. O texto muda com o atraso: lembrete, aviso da pausa (a partir do 7º dia útil, como diz a Cláusula 3 de todos os contratos), pausa possível e, depois de 30 dias, encerramento.'},
      {target:'sidebar-nav',view:'dashboard',title:'Contrato v4: pausa e horário liberado',text:'Os contratos NOVOS trazem a Cláusula 10: pausa a partir do 7º dia útil com aviso, horário e professor reservados por 15 dias e depois liberados, e negativação após 30 dias com aviso por escrito. Só quem assinar a v4 recebe na cobrança o aviso de que pode ficar sem o professor. A pausa em si continua sendo feita pela direção, pela pausa oficial.'},
    ],
  },
  {
    id:'2026-11-28-izolve-kids',title:'iZolve Kids: jogo de inglês para crianças no Meet',roles:['TEACHER'],
    steps:[
      {target:'kids-link',view:'dashboard',title:'Link do jogo, sem login',text:'Escolha o nível (1 a 5), copie o link e mande no chat do Meet. A criança abre no celular ou no computador, escreve o primeiro nome e o WISE a cumprimenta pelo nome. Não precisa de conta: o progresso fica no aparelho da criança.'},
      {target:'kids-link',view:'dashboard',title:'O botão Teacher é seu',text:'Dentro do jogo, o botão "Teacher" troca o nível e os objetivos, liga o apoio em português e o modo conversa (silencia a música enquanto vocês conversam), ajusta a pronúncia do nome e lança o desafio-relâmpago quando a atenção cair. A fala do aluno só conta quando você confirma.'},
    ],
  },
  {
    id:'2026-11-29-little-chef',title:'Little Chef: a pizzaria em inglês',roles:['TEACHER'],
    steps:[
      {target:'kids-link',view:'dashboard',title:'Novo jogo: Little Chef',text:'No cartão do iZolve Kids, escolha "Little Chef" e copie o link. O cliente pede a pizza em inglês ("two tomatoes and cheese, please!") e a criança monta e entrega com "Here you are!". Se errar, o cliente reclama em inglês e ela conserta. No nível 1 é um ingrediente; no 3 entram tamanho e "no onions"; no 4 o pedido é só falado; no 5 tem bebida.'},
    ],
  },
  {
    id:'2026-11-29-shadow-sneak',title:'Shadow Sneak: stealth com verbos em inglês',roles:['TEACHER'],
    steps:[
      {target:'kids-link',view:'dashboard',title:'Novo jogo: Shadow Sneak',text:'No cartão do iZolve Kids, escolha "Shadow Sneak". A criança atravessa o castelo sem o guarda ver, e os botões são os verbos: sneak, wait, hide, crouch, run, jump. O guarda avisa em inglês ("I hear something!", "I\'m turning around!") e ela reage. Nos níveis 1 e 2 o WISE sopra o verbo certo; no 4 entram hide behind/under/inside; no 5, pick up the key e open the door.'},
    ],
  },
  {
    id:'2026-11-29-zz-forgotten-realms',title:'Wise Wolves — The Forgotten Realms',roles:['TEACHER'],
    steps:[
      {target:'realms-link',view:'dashboard',title:'Um RPG em inglês para seus alunos',text:'Escolha o aluno e toque em "Gerar link do aluno". O link é pessoal e não pede senha: mande só para a família daquele aluno. A criança cria o personagem, explora Sakura Valley com o lobo WISE e faz missões em inglês; o progresso fica salvo na escola.'},
      {target:'realms-link',view:'dashboard',title:'Modo professor',text:'"Modo professor" abre o jogo no seu login, com a lista de missões, a gramática e o vocabulário de cada uma e perguntas para fazer. Escolha uma missão de 3 a 10 minutos e compartilhe a tela no Meet. Nada é salvo nesse modo.'},
    ],
  },
  {
    id:'2026-11-30-izolve-kids-temas-e-sozinho',title:'iZolve Kids: temas do livro, jogo sozinho e cartas que aparecem',roles:['TEACHER'],
    steps:[
      {target:'kids-topics',view:'dashboard',title:'Escolha a etapa e os temas do livro',text:'O nível agora segue o livro Kids: A1 (etapas 1 a 3) e A2 (etapas 1 e 2). Marque os temas da aula, por exemplo emoções, dias da semana, cômodos da casa e rotina, e o jogo monta a aula com eles. Sem tema marcado, vale o nível inteiro.'},
      {target:'kids-topics',view:'dashboard',title:'Aluno sozinho na Roda das Perguntas',text:'Marque "Aluno joga sozinho" e, na vez de o aluno perguntar, o WISE responde com respostas prontas do nível. Dá para trocar dentro do jogo, no botão Teacher. Sozinho, a fala do aluno conta como prática com apoio, não como domínio.'},
      {target:'kids-link',view:'dashboard',title:'Mais desafio, menos resposta óbvia',text:'O Memory Temple mostra as cartas por alguns segundos antes de virar, e o par errado fica vermelho com o porquê. Ao errar, o WISE explica por que aquela palavra não serve. Quando a criança acerta de primeira várias vezes, aparecem mais opções da mesma família (am/is/are, his/her…).'},
    ],
  },
  {
    id:'2026-11-30-zz-financeiro-contas-e-valor-da-empresa',title:'Financeiro: contas a pagar e receber e valor da empresa',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'finance-accounts',view:'finance-accounts',title:'Contas a pagar e receber',text:'Mensalidades em aberto no Asaas, repasses de professores sem baixa e custos fixos dos próximos meses numa tela só. Toque num cartão (vencido, hoje, a vencer) para filtrar; a grade mostra os próximos 6 meses. Em "Novo custo" você lança tráfego, imposto, contador e outros custos avulsos: ao marcar "Pago", entram no caixa e no DRE.'},
      {target:'finance-valuation',view:'valuation',title:'Quanto vale a escola',text:'Valor da empresa junta o que o sistema mede (receita, lucro, leads por dia, conversão, churn, LTV e o CAC do tráfego pago) com premissas de mercado que você edita. Mostra o valor por 3 métodos, os cenários pessimista, base e otimista e a projeção de 1, 3 e 5 anos. Dado real e premissa aparecem marcados.'},
      {target:'dre-trafego',view:'dre-12m',title:'Tráfego no DRE',text:'O DRE 12 meses agora desconta o tráfego pago do Meta, separado em aquisição de alunos e recrutamento de professores, e mostra o resultado depois do tráfego. Impostos, pró-labore e servidor ainda precisam ser lançados.'},
    ],
  },
  {
    id:'2026-11-30-zzz-contabilidade-mei',title:'Financeiro: contabilidade do MEI',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'mei-das',view:'mei-accounting',title:'DAS mês a mês',text:'Cada competência do DAS com valor, vencimento e situação, e o botão para abrir o PGMEI. Quando pagar no PGMEI, toque em "Marcar pago" com a data: o DAS entra no DRE como imposto. Jul/2024 a out/2026 já aparecem pagos, conferidos no e-CAC, e as declarações de 2024 e 2025 entregues. A tela não gera nem paga DAS.'},
      {target:'mei-relatorio',view:'mei-accounting',title:'Relatório mensal e declaração',text:'O Relatório Mensal das Receitas Brutas sai em PDF no modelo oficial, um por mês, com a receita do sistema. Logo abaixo fica o rascunho da DASN-SIMEI 2026, com o prazo de 31/05/2027.'},
      {target:'mei-limite',view:'mei-accounting',title:'Limite do MEI',text:'Projeção até 31/12 com o que falta receber em dezembro e as 3 faixas do limite (até R$ 81 mil, até 20% a mais, acima de 20%), com o que acontece em cada uma, e a simulação da LC 238/2026 (R$ 110 mil em 2027). Confira com o contador.'},
      {target:'mei-extrato',view:'mei-accounting',title:'Extrato do banco',text:'Envie o OFX ou o CSV do Nubank PJ: a tela separa o que é da empresa do que é pessoal, sócios, investimento, fatura do cartão e repasse a professor (conferido com o fechamento). Nada vem marcado: você confirma linha a linha, e só o que tem conta do DRE vira custo. Não há acesso à conta do banco.'},
    ],
  },
  {
    id:'2026-11-30-zzzz-wolfie-ao-vivo-travas',title:'Wolfie ao vivo de volta, mais barato e com travas',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'wolfie-live-settings',view:'ai-costs',title:'Modelo e travas da voz ao vivo',text:'A conversa ao vivo do Wolfie voltou pelo Gemini, cerca de 74% mais barato; se ele falhar, a conversa cai sozinha na OpenAI. Aqui você troca o provedor na hora (Gemini, OpenAI mini ou o modelo anterior) e define o teto de minutos por aluno por dia (padrão 20), quando a conversa sem fala é encerrada e o tamanho máximo da resposta.'},
    ],
  },
  {
    id:'2026-11-30-zzzzzz-taxa-real-do-asaas',title:'Financeiro: taxa real do Asaas e imposto do MEI',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'dre-12-meses',view:'dre-12m',title:'Taxas reais do Asaas',text:'O DRE 12 meses passou a usar o extrato do Asaas, buscado todo dia: taxa de cobrança, de mensagens e de antecipação de verdade, desde janeiro. O imposto agora é o DAS do MEI (R$ 86,05), estimado só no mês sem DAS lançado.'},
      {target:'dre-a-classificar',view:'dre-12m',title:'Cartão Asaas a classificar',text:'Faturas do Cartão Asaas e contas pagas pela conta Asaas aparecem aqui e ficam fora do resultado até serem classificadas. O tráfego pago lançado (Meta e Google) já está nas despesas e não é somado duas vezes.'},
    ],
  },
  {
    id:'2026-12-04-central-de-vendedores',title:'Central de vendedores no WhatsApp',roles:['SCHOOL_ADMIN'],
    steps:[
      {target:'desk-team',view:'desk-team',title:'Monte a equipe de atendimento',text:'Aqui você cria o acesso dos vendedores (eles veem só as conversas deles e a fila do setor), escolhe quem atende Vendas, Suporte e Financeiro, quantas conversas cada um segura por vez e o prazo da primeira resposta de cada setor. A IA continua no primeiro contato do lead: quando ela passa para humano, a conversa cai na fila.'},
      {target:'desk-views',view:'whatsapp',title:'Minhas, Fila e Todas',text:'Nas conversas, "Minhas" mostra o que está com você, "Fila" o que ainda não tem dono e "Todas" o histórico completo. O ponto colorido é o prazo: verde no prazo, amarelo perto de vencer, vermelho atrasado.'},
      {target:'desk-report',view:'desk-report',title:'Produção de cada vendedor',text:'Tempo até a primeira resposta, prazo cumprido, leads, experimentais e matrículas por pessoa e por setor. Em "Avaliar conversas agora" a IA dá nota às conversas resolvidas (cordialidade, clareza, resolução e tom).'},
    ],
  },
  {
    id:'2026-12-04-central-de-vendedores-vendedor',title:'Seu painel de atendimento',roles:['COMMERCIAL'],
    steps:[
      {target:'desk-views',view:'whatsapp',title:'Suas conversas e a fila',text:'"Minhas" são as conversas com você; "Fila" são as que esperam alguém do seu setor. Use "Pegar próximo da fila" quando estiver livre e o botão Disponível/Pausado para parar de receber na pausa.'},
      {target:'desk-actions',view:'whatsapp',title:'Assumir, transferir e resolver',text:'Na conversa aberta, "Assumir" tira a IA do caminho por 72 h para você responder. Dá para transferir para outra pessoa ou setor, adiar até o cliente voltar e resolver quando terminar. Digite "/" para as respostas rápidas e use o botão roxo para a IA sugerir um texto, que você revisa antes de enviar.'},
      {target:'desk-agenda',view:'desk-agenda',title:'Agenda de retornos',text:'Ligações, tarefas e reuniões com seus leads, com o que está atrasado no topo. Em "Meus leads" ficam os leads da sua carteira.'},
    ],
  },
  {
    id: '2026-12-05-ajustes-do-fechamento',
    title: 'Ajustes no relatório de pagamento',
    roles: ['TEACHER'],
    steps: [{
      target: 'teacher-closing-details', view: 'teacher-financials',
      title: 'Confira a composição do pagamento',
      text: 'Abra o detalhamento oficial para conferir os valores de aulas e ajustes, como treinamentos, bônus e descontos. Os ajustes também aparecem no relatório impresso e no card Ganhos (Mês).',
    }],
  },
];

/**
 * O tour vale para a escola de quem está logado? Sem contexto (marcar tudo
 * como visto no fim do tour de boas-vindas), vale tudo.
 */
function fitsContext(tour: FeatureTour, context?: FeatureTourContext): boolean {
  if (!context) return true;
  if (tour.linkedAffiliateOnly && context.linkedAffiliate !== true) return false;
  return !tour.recordingMode || context.recordingMode === tour.recordingMode;
}

/** Tours do papel que a pessoa ainda não viu, na ordem em que saíram. */
export function pendingFeatureTours(
  role: string,
  seenIds: Iterable<string>,
  context?: FeatureTourContext,
): FeatureTour[] {
  const seen = new Set(seenIds);
  return FEATURE_TOURS.filter(t => t.roles.includes(role as TourRole | 'SALESPERSON' | 'COORDINATOR' | 'COMMERCIAL') && !seen.has(t.id) && fitsContext(t, context));
}

/** Tour mais recente do papel — é o que "Novidades" reabre. */
export function latestFeatureTourFor(role: string, context?: FeatureTourContext): FeatureTour | undefined {
  return [...FEATURE_TOURS].reverse().find(t => t.roles.includes(role as TourRole | 'SALESPERSON' | 'COORDINATOR' | 'COMMERCIAL') && fitsContext(t, context));
}

/** Passos achatados para o motor, todos sob o capítulo "Novidade". */
export const flattenFeatureTour = (tour: FeatureTour): FlatStep[] =>
  tour.steps.map(s => ({ ...s, chapterTitle: 'Novidade' }));
