### 04/12/2026 — Central de vendedores no WhatsApp (NO AR 05/12 14:45 UTC, `edcd8a26`, branch `feat/central-de-vendedores`)

Trazida da Central da MotoFix (só lida, nada mudou lá) para a escola crescer com mais vendedores.

- **Release `20261205T144455Z-d10088e34706`** (`release.sh` com `DEPLOY_RECONCILE_WOLFIE_DRIFT=1`: wolfie-activity, -brain e
  -lesson-track tinham mudado na VPS fora do release, mas eram idênticas ao git). Backup: `/opt/wisewolf/backups/release-20261205T144455Z-d10088e34706`.
  Conferido no servidor: 4 tabelas novas, 45 funções `desk_*`, cron `wisewolf-desk-sweep` a cada minuto, 488 conversas e 311 leads
  intactos, `desk-assistant` e `create-commercial-account` respondendo 401 sem login, front com as telas da central.
- **⚠️ Vídeos do Hub DESLIGADOS** (`VITE_HUB_PUBLIC_VIDEOS=false`, a pedido do Vinícius): as narrações MP3 do render de 03/12
  (`remotion/public/assets/hub/videos/audio/`) não estavam nesta máquina e o release as exige. Os recibos saíram em `357082cc`.
  Para religar: `git revert 357082cc`, pôr os mp4/posters/manifest e as narrações no lugar e publicar com `VITE_HUB_PUBLIC_VIDEOS=true`.
- **Junto no release:** DOMPurify 3.5.1 (GHSA-hrxw-jjj6-2g2j, `859bd365`) e 7 testes SQL antigos alinhados às regras de 01–03/12
  que estavam no ar só pelo banco (`980bb0eb`, `edcd8a26`): sala simples de quem recusou o registro (o aluno que revoga recebe o
  link e a fila desliga a transcrição), troca que aplica na hora sem aula perdida e `hub_partner_invite_preview` na lista anônima.
- **Para usar:** a direção põe as pessoas em WhatsApp › Equipe (setores, capacidade, horário). Conversa distribuída sozinha precisa
  de "Assumir e responder" antes da 1ª mensagem (é o que tira a IA).

- **Papel:** o vendedor é `COMMERCIAL` (já permitido nas constraints; 0 contas em produção hoje). `SALESPERSON` continua sendo
  o afiliado externo por cupom: não confundir. A conta é criada pela direção em WhatsApp › Equipe (`create-commercial-account`,
  igual a `create-teacher-account`, com e-mail de ativação) e já entra em `whatsapp_desk_members` no setor Vendas.
- **Banco (migration `20261204200000_central_de_vendedores.sql`, aditiva e reexecutável):**
  - Conversa ganha `desk_status` (IA/ABERTA/PENDENTE/RESOLVIDA), `queue`, prazo (`waiting_since`, `sla_due_at`, `sla_breached`),
    `snoozed_until`, `priority`, `tags`, `resolved_at`, `reopen_count`.
  - Tabelas novas: `whatsapp_desk_settings`, `whatsapp_desk_members`, `whatsapp_desk_quick_replies`, `whatsapp_desk_events`,
    `whatsapp_desk_reviews` e `crm_lead_activities`. `crm_leads` ganha `owner_id`/`owner_since`/`next_action`/`next_action_at`.
  - **Gatilhos, sem tocar no código da IA:** mensagem nova do contato põe na fila quando é aluno, quando o handoff está ativo, quando
    o lead está com `ai_handoff` (72 h) ou quando a conversa já tem dono. Setor: aluno falando de dinheiro vai para FINANCEIRO, outro
    aluno para SUPORTE, lead para VENDAS. `crm_leads.ai_handoff` ligado põe na fila VENDAS; desligado devolve à IA.
  - Distribuição automática: o dono do lead vem primeiro, depois quem tem menos conversas abertas, respeitando a capacidade. Há
    também o modo "puxar". O prazo só corre no horário da escola (America/Sao_Paulo). `desk_sweep()` roda a cada minuto pelo pg_cron
    (`wisewolf-desk-sweep`): marca o estouro do prazo, acorda as adiadas, resolve sozinha depois de `auto_resolve_hours` e distribui.
  - **Quem vê o quê:** políticas RESTRICTIVE `whatsapp_conversations_desk_scope` e `whatsapp_messages_desk_scope`. O vendedor vê as
    conversas dele e a fila sem dono dos setores dele. A gestão (SCHOOL_ADMIN/SUPER_ADMIN/COORDINATOR) vê tudo.
    `private.whatsapp_inbox_actor_has_role` passou a aceitar COMMERCIAL com membro ativo quando a lista inclui COORDINATOR. Quem
    recriar essa função mantém isso.
  - RPCs `desk_*` com `auth.uid()`: take, pull_next, transfer, return_to_ai, resolve, reopen, snooze, set_meta, team, save_member,
    set_my_availability, save_settings, quick_replies, save_my_quick_replies, set_lead_owner, save_activity, set_activity_done,
    delete_activity, report. Só service_role: `desk_actor_can_work` (usada pelo proxy e pela IA) e `desk_sweep`.
- **Proxy `whatsapp-evolution-proxy`:** COMMERCIAL entra só nas ações da inbox e, por conversa, passa por `desk_actor_can_work`
  (conversa de colega = 404). Não pode `inbox/enable`, nem sincronizar a caixa toda, nem conectar instância.
- **IA `desk-assistant` (nova, HARDENED):** `suggest` devolve um rascunho de resposta para o vendedor revisar; nada é enviado.
  `review` é só da gestão: dá nota de 0 a 10 (cordialidade, clareza, resolução, tom) às conversas resolvidas dos últimos 30 dias,
  até 10 por chamada, e grava em `whatsapp_desk_reviews`. Usa `_shared/ai-gateway` e registra o custo em `desk_suggest`/`desk_review`.
- **Telas:**
  - Inbox: abas Minhas/Fila/Todas, "Pegar próximo", Disponível/Pausado, barra da conversa (Assumir, Transferir, Adiar, Resolver,
    Reabrir, Devolver à IA, prioridade), "/" para as respostas rápidas e botão da IA sugerir.
  - Direção: WhatsApp › Equipe (`DeskTeamPanel`) e WhatsApp › Produção (`DeskReport`, com "Avaliar conversas agora").
  - CRM › Agenda (`DeskAgenda`) e dono do lead no funil, com o filtro "Meus leads".
  - Vendedor: menu próprio (`commercialMenuItems`) com Conversas, Meus leads, Agenda, Minha produção e Respostas rápidas.
  - Tours `2026-12-04-central-de-vendedores` e `…-vendedor`.
- **Testes:** `supabase/tests/central_de_vendedores.sql`, `desk-assistant/core.test.ts`, os 3 casos novos de vendedor no teste do
  proxy, `lib/desk.test.ts`, `components/WhatsappInbox.desk.test.tsx` e `components/desk/DeskScreens.test.tsx`. Tudo
  registrado no `deploy/vps/release.sh`.
- ⚠️ **Ao subir:** depois do deploy, alguém da gestão precisa abrir WhatsApp › Equipe e pôr pessoas na equipe. Sem membro ativo,
  a fila só acumula, e a gestão continua vendo e respondendo tudo como antes. Conversa distribuída automaticamente não silencia a IA
  sozinha: o vendedor clica em "Assumir e responder" para mandar a primeira mensagem.

### 03/12/2026 — Troca de professor com início futuro aparece já na agenda do novo professor (NO AR 14:23 UTC)

- **Caso André (Daniel → Márcia, pedido da direção pedagógica):** termo assinado em 02/12 22:35 UTC, início em 04/12. A regra
  `private.teacher_transfer_auto_apply` deixou a troca ACCEPTED, porque `apply_teacher_transfer` só aplica no dia do início
  (rotina `apply_due_teacher_transfers`, 06:00 BRT). Até lá, a agenda da Márcia mostrava "0 aulas" e a do Daniel ainda tinha o aluno.
- **Regra nova (migration `20261203140000`, só banco):** `private.teacher_transfer_old_lessons_before_cutover(troca)` (dono postgres,
  sem grant). Se nenhuma aula fixa SCHEDULED do professor de origem com o aluno cai entre hoje (inclusive, a qualquer hora) e a
  véspera do início, aplica JÁ. As aulas novas nascem com `start_date` = início, e as antigas são canceladas como antes
  (`bookings` não tem data de fim). Com aula no meio, espera o dia, como antes. Remendo por âncora em `apply_teacher_transfer`,
  `apply_due_teacher_transfers` e `protect_booking_source_coverage` (cobertura antiga já dada não trava, Revisor). Quem recriar
  essas funções mantém a chamada. Teste `supabase/tests/troca_futura_aplica_sem_aula_perdida.sql`.
- **André:** aplicado em 03/12 14:24 UTC: Márcia, quarta e sexta 09:00, a partir de 04/12 (`booking_schedule_on_date`: 02/12
  inválido, 04/12, 09/12 e 11/12 válidos). Os 2 avisos automáticos aos professores ("Tudo assinado" e "saiu da sua agenda")
  foram adiados para 04/12 08:00 BRT, como teria sido. Print: `/data/OpenBot/Shared/wisewolf/andre-troca-20261203/`.
- ⚠️ **A grade semanal (`TeacherScheduleExplorer`) ignora o `start_date` das aulas fixas:** na semana do início, ela mostra o aluno
  também nos dias anteriores ao início (André aparece na quarta 02/12). Lembrete, sala, lançamento e cobrança usam a data
  certa. Só a tela precisa de conserto (front).
- ⚠️ `troca_com_mesma_agenda_so_avisa_a_familia.sql` já falhava antes ("a troca deveria seguir sozinha"): precisa de conserto próprio.
- **Rollback:** `/opt/wisewolf/backup-troca-futura-20261203T141900Z/rollback.sh` (devolve as 3 funções, apaga o helper e o
  marcador). Dados do André: `rollback-andre.sql` no mesmo backup (volta a ACCEPTED, e a rotina aplica de novo em 04/12).

### 02/12/2026 — IA de texto fora do ar: chave da Anthropic recusada (401); reserva pelo OpenRouter da Everglades (22:35 UTC)

- **Caso Larissa (Wolfie, 22:05–22:08 UTC):** "Não consegui responder agora" = `wolfie-brain` 503. A `ANTHROPIC_API_KEY` da Wise Wolf
  (a mesma da Everglades e do Vault `ANTHROPIC_API_KEY_WISEWOLF`) dá 401 "Invalid Anthropic API Key" (até em `GET /v1/models`);
  último gasto gravado na Anthropic: 01/12 14:10 UTC. A reserva do `ai-gateway` caía no OpenRouter da Wise Wolf, SEM SALDO
  (US$ 30 de crédito, 30,20 usados → 402). Afetou toda IA de texto (Wolfie clássico de todos os alunos, SDR do WhatsApp,
  `pedagogical-content`, insights, resumos do Meet). A voz ao vivo (Gemini) e TTS/transcrição (OpenAI) seguiram funcionando.
- **Decisão do Vinícius (02/12):** usar o OpenRouter da Everglades. Só `.env.functions` mudou (`OPENROUTER_API_KEY`); sem código.
  A reserva já manda o modelo equivalente (`anthropic/claude-haiku-5.5` US$ 0,10/0,50 por 1M, Sonnet 5.5 onde o código pede):
  mesma qualidade e preço do Gemini mais barato. A cada 10 min a 1ª chamada ainda tenta a Anthropic (401) e cai na reserva.
- **Conferido em produção (aluno demo, modo clássico):** prática gerada e Luna respondendo; `wolfie-brain` 200.
  Print: `/data/OpenBot/Shared/wisewolf/wolfie-larissa-20261202/`.
- ⚠️ **Pendente do Vinícius:** chave nova da Anthropic (salvar no Vault como `ANTHROPIC_API_KEY_WISEWOLF` e trocar no
  `.env.functions`) ou saldo no OpenRouter da Wise Wolf. O gasto da Wise Wolf sai da Everglades até lá (saldo ~US$ 29 em 02/12).
- **Rollback:** `/opt/wisewolf/backup-openrouter-everglades-20261202T223536Z/rollback.sh` (volta a chave do OpenRouter da Wise Wolf).

### 02/12/2026 — Wolfie (wolfie-brain) direto na OpenAI, gpt-6-luna (22:50 UTC)

- **Decisão do Vinícius:** "o Wolf tem que ser com a chave da OpenAI". Só o `wolfie-brain` (Clássico + análise pós-turno) mudou:
  `_shared/wolfie-text-ai.ts` desvia o chat para `api.openai.com/v1/chat/completions` com a `OPENAI_API_KEY` (a mesma da
  voz/TTS/transcrição/embeddings, no `.env` do compose). Sem reserva em Anthropic/OpenRouter.
- **Modelo:** `gpt-6-luna`, `reasoning_effort: none` (US$ 0,10/0,50/0,01 por 1M = preço do Haiku 5.5). Troca:
  `WOLFIE_OPENAI_MODEL=gpt-*` (precisa de linha em `ai_model_pricing`). Consumo: `provider=openai`, modelo servido sem
  sufixo de data. Migration aditiva `20261202230000_wolfie_openai_pricing.sql` (aplicada + marcador).
- **Voltar sem código:** `WOLFIE_TEXT_PROVIDER=gateway` no `.env.functions` + `docker compose up -d --no-deps --force-recreate functions`.
  Rollback de arquivos: `/opt/wisewolf/backup-wolfie-openai-20261202T224826Z/rollback.sh`.
- **22:55 UTC — o Wolfie inteiro:** `wolfie-activity` (geração/correção das práticas, meeting recall) e `wolfie-lesson-track`
  (trilha da aula) também usam `wolfie-text-ai.ts` (commits `8d5a7d5`, `a1a766c`; Revisor Ok). Áudio/TTS do Gemini no
  `wolfie-activity` sem mudança. Conferido: prática B1 gerada pelo aluno demo, `wolfie_activity|openai|gpt-6-luna` (9,7 s).
  Rollback: `/opt/wisewolf/backup-wolfie-activity-openai-20261202T225408Z/rollback.sh`.
- **Continuam na ponte (OpenRouter da Everglades até o Vinícius decidir):** `whatsapp-inbound` (SDR), `pedagogical-content`/`lesson-planner`/hub, `google-meet` (resumos) e o resto que
  importa `ai-gateway.ts`. `generate-student-insights` é Gemini direto (nunca passou pela ponte).
- **Conferido em produção (aluno demo, Clássico):** Luna respondeu com correção; `wolfie_brain|openai|gpt-6-luna` em
  `ai_usage_events`, custo calculado. Print: `/data/OpenBot/Shared/wisewolf/wolfie-openai-20261202/`.

### 02/12/2026 — Termo por aluno: assina com o nome do cadastro, a caixa libera o botão (NO AR 22:11 UTC)

- **Caso Márcia (termo `6f790b5d`):** marcou "Li o termo e concordo" e o "Aceitar aluno" ficou desligado. O botão exigia o nome
  DIGITADO igual a `signer_name` (sem caixa/espaços); o nome cinza que ela via era só o placeholder, o campo estava vazio.
- **Agora (OK do Vinícius via Chefe):** `StudentTermSign` mostra `view.signer_name` (= `profiles.full_name` do signatário, pela
  `student_term_link_view`) somente leitura como assinatura; botão = `!busy && accepted && signerName`; o `sign` manda
  `typed_name = view.signer_name`. Servidor sem mudança (`teacher_student_terms('sign')` confere o mesmo nome e grava texto,
  hash, data, hora e IP). Sem nome no cadastro = botão desligado. Teste com nome com e sem acento. Revisor Ok (sugeriu depois:
  `<output>`/`input readOnly` no nome, dica quando falta o nome, e o mesmo UX no `TeacherStudentTerms.tsx` do portal logado).
- ⚠️ O token do link fica só como hash (`private.student_term_links.token_hash`): não dá para abrir o link de alguém sem o
  WhatsApp dele. Print feito com o mesmo componente em `vite` local e RPC simulada:
  `/data/OpenBot/Shared/wisewolf/termo-marcia-20261202/`.
- **No ar:** front `index-BLcy2-F-.js` (branch `fix/termo-aceite-nome-do-cadastro` `ddc1feb`, base main `e8f4578`; 57 arquivos fora de
  `assets/` iguais; 4 flags do Hub, Node 24). **Rollback:** `/opt/wisewolf/backup-termo-nome-cadastro-20261202T221150Z/rollback.sh`
  (`dist.prev-termo-nome-20261202T221150Z`).

### 02/12/2026 — Jogo do aluno (/realms): um save por vez, fim do falso "aberto em outra janela" (NO AR 18:08 UTC)

- **Causa (achada no teste do RPG, 02/12):** o jogo salva sozinho a cada 15 s, ao esconder a aba e ao receber item/missão. Dois saves
  juntos mandavam a MESMA versão esperada para `realm_save`; o 2º voltava `version_conflict`, a tela mostrava "Your adventure is open
  in another window" e o jogo PARAVA de salvar.
- **Correção mínima (OK do Vinícius só para isto; nada de nome/missões/textos novos):** `lib/realms/saveQueue.ts` (`createSaveQueue`:
  um save por vez; o pedido do meio regrava depois com a versão nova; erro de rede = não salvou) usada pelo `persist` do
  `RealmsGame.tsx`; "Saved!" do "Save and rest" só se gravou. Teste `lib/realms/saveQueue.test.ts` (reproduz o defeito). Revisor Ok.
- **No ar:** front `index-CZTljm-2.js` (57 arquivos fora de `assets/` iguais; chmod antes do rsync), branch `fix/realms-save-em-fila`.
  **Rollback:** `/opt/wisewolf/backup-realms-save-fila-20261202T180820Z/rollback.sh` (`dist.prev-realms-save-20261202T180820Z`).

### 02/12/2026 — Cadastro do professor: senha e dados conferidos antes do contrato; link da sala nunca barra (NO AR 15:31 UTC)

- **Caso Márcia (convite `e4542353`), 01/12 21:13–21:18 UTC:** três 400 do `register-teacher` DEPOIS do contrato
  assinado. O log da função se perdeu (container recriado 21:25); o campo saiu do tamanho da resposta no log do Kong,
  reproduzido em produção com o mesmo gzip (`Accept-Encoding: gzip`): **93 = `password`** (fora de 8–128, contada sem os
  espaços das pontas), **150 = `meetLink`**, 102 = `contractAccepted`, 101 = `cpf`. Medir assim de novo quando faltar log.
- **Servidor (`25e6ce3`):** `normalizeMeetingLink` pega o 1º link http(s) do texto ("Link: https://meet…"); o que não for
  https com domínio (texto solto, mailto:, javascript:, user:pw@, localhost) vira campo em branco — nunca 400.
- **Front (`25e6ce3` + `327059c`, Revisor Ok):** `lib/teacherOnboardingCheck.ts` confere no "Revisar contrato" as MESMAS
  regras e mensagens do servidor (importadas de `register-teacher/input-errors.ts` e `normalize.ts`; senha com `trim`,
  WhatsApp 8–24 caracteres e 10–15 dígitos), com foco no campo. Senha: "mínimo 8 caracteres" + `minLength`.
- **E2E em produção (oferta de teste `9937dcc7`, Google simulado por `teacher_invite_google_take_state` + `_confirm`):**
  senha "1234567 " parou no formulário com a mensagem; link "Link: https://meet…" gravado como
  `https://meet.google.com/abc-defg-hij`; conta + contrato v3 + convite consumido (200). ⚠️ O boas-vindas vai por WhatsApp
  para o telefone do formulário: use número que não existe no WhatsApp (conferido `exists:false`). Limpeza: 14 linhas
  (`e2e-test-rows.jsonl` no backup, inclusive `whatsapp_messages_log`) + PDF do bucket `contracts` pela API do Storage.
- **Convite da Márcia prorrogado 7 dias:** vence 10/12 12:11 BRT (`rollback-offer.sql` no backup). ⚠️ `create_invite_offer`
  dá 48 h ao convite de professor.
- **No ar:** `register-teacher` (index, normalize + teste; linha do manifest) e front `index-CURikLA3.js` (57 arquivos fora de
  `assets/` iguais; chmod antes do rsync). **Rollback:** `/opt/wisewolf/backup-cadastro-marcia-20261202T153107Z/rollback.sh`
  (função + front de `dist.prev-cadastro-marcia-20261202T153107Z`).

### 01/12/2026 — Presença do professor no relatório do Meet com e-mail mascarado (NO AR 21:25 UTC, dd791c2 + a99b9c2)

- **Causa (caso Daniel, 01/12):** o relatório de presença do Google chega em português com a coluna "Enviar e-mail" (o
  leitor não conhecia) e com o e-mail de quem é de fora do Workspace MASCARADO (`dani*********@***.com`). Nenhum dos 388
  relatórios desde 28/09 reconheceu o professor: ele virava "aluno", e a Central de Qualidade abriu 272 "professor 0 min
  na sala" e 7 "falta do aluno com aluno na sala" falsos; o extrato de pontualidade marcava 0 min em toda aula.
- **Regra:** `maskedEmail` casa com a conta confirmada do professor (mesmo começo visível, mesmo tamanho do nome, mesmo
  fim de domínio) SÓ quando uma única linha da planilha casa; e-mail completo continua com prioridade. TS em
  `google-meet/attendance.ts` (`maskedEmailMatches`); banco em `private.meet_masked_email_matches` /
  `meet_masked_teacher_row` (dono postgres, sem grant), usados por `teacher_lesson_presence_record` e
  `meet_attendance_numbers`. Risco aceito (Revisor Ok): professor ausente + aluno com mesmo começo/tamanho/domínio = falso
  "professor presente" (só alerta de qualidade; nada de pagamento, falta ou Turbo). Medido: 388/388 sem ambiguidade.
- **Releitura (OK do Vinícius):** 388 relatórios relidos com o leitor novo (`scripts/ops/meet-attendance-reparse.ts`, dry run
  local), 269 casos `MEET_ATTENDANCE` fechados como "falso: leitura do relatório" (evento `SYSTEM_SIGNAL`, reason
  `false_report_reading`), 13 continuam abertos (válidos), pontualidade refeita por sessão (desde 24/11: 59 → 1 aula com 0 min).
  O SQL da releitura tem nomes de alunos: só no backup, fora do git.
- **No ar:** migration `20261201210000` numa transação + marcador; `google-meet/attendance.ts` (+ teste) e linha do
  `.published-functions.md5`; `functions` recriado (HUB_LIBRARY_VIEW_ONLY mantido). Teste `presenca_professor_email_mascarado.sql`
  passou depois; google-meet 123/123.
- **Rollback:** `/opt/wisewolf/backup-presenca-mascarada-20261201T212523Z/rollback.sh` (funções de antes, apaga as 2 novas,
  devolve relatórios, casos e pontualidade dos `.tsv`, função `google-meet`, manifest e marcador).

### 01/12/2026 — Cadastro do professor pelo convite: conserta formatação, mensagem do campo em PT e rascunho no navegador (NO AR)

- **Caso Márcia (convite `e4542353`):** às 18:53 UTC o `register-teacher` respondeu 400 duas vezes (InputError, antes de
  reservar o convite) e a tela mostrou "Edge Function returned a non-2xx status code"; a função não logava o campo e a página
  começava do zero ao reabrir. O campo exato não é recuperável.
- **Servidor (`4abecc3`, no ar 19:42 UTC):** `register-teacher/normalize.ts` — link da sala sem esquema ganha https (texto sem
  domínio vira vazio; mailto/javascript dão 400), CPF com `. - /` e espaço, data DD/MM/AAAA, espaços repetidos; PDF do contrato
  até 15 MB (⚠️ o Kong corta o corpo em 10 MB). 400 devolve `{error: mensagem do campo em PT, field}` (`input-errors.ts`) e
  loga só o nome do campo (`Teacher registration input rejected {field}`).
- **Front (`1dccbf0`, no ar 20:04 UTC):** `lib/teacherOnboardingDraft.ts` — rascunho no `localStorage` DESTE navegador/aparelho
  (`ww-teacher-onboarding-draft:v1:<offer>`), lista fechada de campos (nunca senha, aceite, assinatura, prova do Google, PDF),
  7 dias ou a validade do convite; aviso "Recuperamos o que você já tinha preenchido", "Limpar e recomeçar", apagado no sucesso.
  400 com `field` volta ao formulário com a mensagem e o foco no `[name=campo]`. A confirmação do Google não é guardada.
- **E2E em produção (2 ofertas de teste, criadas pela `create_invite_offer` da direção):** conta + contrato v3 criados pela página
  real; recarregar mantém os dados; `mailto:` mostra a mensagem em PT com foco; sucesso apaga o rascunho. Só o login do Google foi
  simulado (prova marcada como verificada no banco). Contas, contratos, PDFs e ofertas de teste apagados (backup `e2e-test*-rows.jsonl`).
- **Rollback:** `/opt/wisewolf/backup-cadastro-professor-20261201T194252Z/rollback.sh` (função) e `rollback-front.sh` (front, de
  `dist.prev-cadastro-20261201T200402Z`). O front no ar (`index-CUId_B_M.js`) = main `1086749` (Biblioteca só leitura do Hub + cadastro + card do Turbo),
  build com `VITE_HUB_STUDIO`, `VITE_HUB_PUBLIC_VIDEOS`, `VITE_HUB_TEACHER_OPS` e `VITE_HUB_VIEW_ONLY` = true e Node 24.

### 01/12/2026 — Hub: capas com a 1ª página do material e visualizador mais rápido (NO AR 20:31 UTC, c5166f4)

- **Pedido do Vinícius:** "material rápido para abrir" e "capas muito feias" (escolheu a 1ª página do próprio material).
- **Velocidade:** o carimbo é feito em uma etapa (`extend` + `composite`) com webp `effort: 1` (1.145 → 279 ms por página
  com 0,5 CPU); o visualizador baixa a página por `fetch` (blob na memória) e adianta p+1, p+2 e p−1 (`pageRef`/`mountedRef`
  contra corrida e vazamento). Medido logado em 4G simulado: abrir 0,76–0,96 s (sessão ~0,32 s), virar 0,07–0,26 s.
- **Capas:** `GET /hub-viewer/cover/<uuid>.webp` (sem login; SÓ a página 1 do FULL — a prévia tem "AMOSTRA" —, 720 px,
  sem carimbo, cache em `data/covers/`, `public, max-age=86400`; reconverter o material apaga a capa). ⚠️ Material que SAI do
  catálogo: apagar `data/covers/<id>.webp` e `data/pages/{FULL,PREVIEW}/<id>/` em `/opt/wisewolf/hub-library-viewer` (a capa
  continuaria respondendo sem login). Estante e painel com
  livro deitado (`hs-book--photo`, 1,414:1); sem a página convertida, a arte antiga. 118/118 capas conferidas em 390 px.
  Prints: `/data/OpenBot/Shared/wisewolf/hub/capas-primeira-pagina/`.
- **No ar:** front `index-R-77GstK.js` (inclui a main 5b713ea: cadastro + Turbo do Plataforma), mesmas 4 flags. Revisor Ok.
- **Rollback:** `/opt/wisewolf/backup-hub-capas-velocidade-20261201T203115Z/rollback.sh` (front + serviço; a Biblioteca
  continua só leitura). ⚠️ Desfaz também qualquer front publicado depois.

### 01/12/2026 — Hub: Biblioteca SÓ LEITURA no ar (19:56 UTC, feat/hub-biblioteca-view-only 8ba5df5)

- **Decisão do Vinícius (via Chefe):** nenhuma conta (paga ou cortesia) baixa o PDF da Biblioteca; tudo abre no
  visualizador do Hub, página a página, com nome + e-mail + data do professor carimbados (diagonal + faixa "Uso exclusivo
  de … · Wise Wolf Hub" abaixo da página). Materiais do próprio professor (Educador IA) seguem com PDF/Word. Termos do Hub
  conferidos antes: nenhuma promessa de download. Revisor Ok (ae72c4a e 8ba5df5).
- **Serviço:** `services/hub-library-viewer` → container `hub-library-viewer` em `/opt/wisewolf/hub-library-viewer`
  (384 MB / 0,5 CPU, rede `wisewolf`, `.env` 600 com `SUPABASE_URL`, `SERVICE_ROLE_KEY`, `VIEWER_SECRET` próprio,
  `VIEWER_CONTAINER`). `POST /hub-viewer/session` (mesmas checagens e cota da `hub-library-access`, 20/min por professor,
  reserva liberada em qualquer falha) e `GET /hub-viewer/page` (WebP carimbado, `no-store`, 60 páginas/min, log
  `data/logs/views-*.jsonl`). Caddy: `handle /hub-viewer/*` nos blocos `hub.` e `system.` (o Caddy da Wise Wolf não grava
  access log: o `?s=` não fica em log). Publicar o serviço: `bash services/hub-library-viewer/build.sh` + scp de
  `dist/server.mjs` para `/opt/wisewolf/hub-library-viewer/dist/` + `docker compose -p hub-library-viewer up -d --build`.
- **Páginas:** 118 materiais, 236 versões (FULL + PREVIEW), 3.310 páginas, 215 MB em `data/pages/`, 0 falhas (~1 s/página).
  ⚠️ **Material novo:** `docker exec hub-library-viewer node server.mjs --prerender <contentId>` depois de publicar (sem
  isso, converte na 1ª abertura, ~1 s por página). Lote: `--prerender all` (pula o que já existe).
- **Servidor:** `HUB_LIBRARY_VIEW_ONLY=true` no `.env.functions` → `hub-library-access` devolve 410 `CONTENT_VIEW_ONLY`
  (linha `04111dfc…` no `.published-functions.md5`). Front `index-DgS13Jzx.js`, build com `VITE_HUB_STUDIO`,
  `VITE_HUB_PUBLIC_VIDEOS`, `VITE_HUB_TEACHER_OPS` e **`VITE_HUB_VIEW_ONLY`** = true (quem publicar front depois mantém
  as 4 e faz merge desta branch). 57 arquivos fora de `assets/` iguais.
- **Conferido logado (demo, 390 px):** 0 respostas PDF, `hub-library-access` = 410, páginas `image/webp` `no-store`,
  visualizador sem link e sem "baixar/PDF", Ctrl+P bloqueado, sem rolagem lateral, carimbo legível. Prints e relatório:
  `/data/OpenBot/Shared/wisewolf/hub/view-only-producao/`. Garante: o PDF não chega a nenhum navegador. Só dissuade:
  carimbo e bloqueios de clique/print. Não impede: captura de tela.
- **Rollback:** `bash /opt/wisewolf/backup-hub-view-only-20261201T190249Z/rollback.sh` (tudo) ou `… rollback.sh funcoes`
  (só religa o link do PDF). Tira só a variável e só a linha da `hub-library-access` (não desfaz funções publicadas
  depois, ex.: `register-teacher` 4abecc3); o front volta para `dist.prev-view-only-20261201T190249Z` — ⚠️ se outro front
  subir depois, o rollback do front desfaz esse também. Staging removido (backup do Caddy
  `/opt/wisewolf/backups/caddy-remove-staging-hub-viewonly-20261201T195925Z/`).
- **Convite do Alexandre (parceiro, Master cortesia até 2099, afiliado 30%):** gerado 19:58 UTC, vale até 08/12 19:58
  UTC; link entregue ao Chefe (o envio é do Vinícius). O banco guarda só o hash.
### 01/12/2026 — Turbo visível ao próprio professor (NO AR 20:08 UTC; front 20:04 UTC, index-CUId_B_M.js)

- **Caso Mateus (01/12):** "o contador de dias sem falta tá em 0". Desde `20260826100000`,
  `teacher_turbo_status` só respondia a SCHOOL_ADMIN/COORDINATOR/SUPER_ADMIN; o card
  (`TeacherTurboCard`, via `teacher_pay_projection.turbo`) recebia `UNKNOWN`/`sem_permissao` e mostrava
  "Turbo bloqueado" e "0 dias sem falta" para TODOS os professores, inclusive quem estava com o Turbo
  ligado. O cálculo estava certo (Mateus: 19 dias limpos desde 12/11, religa em 12/12).
- **Regra viva do Turbo (lida das funções em produção, 01/12/2026):** liga quando, ao mesmo tempo,
  (a) carteira ≥ 7 alunos ativos e pagantes com aula agendada (10 antes de 09/09/2026 ou fora da
  Wise Wolf; `teacher_turbo_student_count`), (b) 30 dias corridos desde a última falta DO PROFESSOR
  (`ABSENCE_RECORDED`/`ABSENCE_CONFIRMED`; falta do aluno não conta) e (c) nenhuma contestação OPEN.
  Paga por aluno e por data (`teacher_student_rate`): rank em `teacher_carteira` (data de início do
  aluno) 1–6 = R$ 8,00, 7+ = R$ 10,50, só nos dias com o Turbo ligado; extra = tarifa − base
  (`private.turbo_lessons`).
- **Migration `20261201200000`:** professor lê o PRÓPRIO status (`auth.uid() = p_teacher`, mesmo tenant);
  não lê o de outro. `teacher_turbo_status_at` deixou de ter EXECUTE para `authenticated` (era SECDEF
  sem checagem: qualquer logado lia o status de qualquer professor; só funções SECDEF a usam). Potencial
  do mês em `teacher_pay_projection_unchecked` usa a mesma carteira mínima (7) em vez de 10.
- **Front:** `lib/turboStatus.ts` (`isTurboStatusUnknown`): status não calculado vira aviso neutro no card
  e não gera nudge de "faltam 30 dias" (`TeacherNudges`).
- **Testes:** `supabase/tests/turbo_visivel_ao_proprio_professor.sql` (falha sem a migration, passa com
  ela; rodado em produção com ROLLBACK); `teacher_turbo_streak.sql` agora chama `status_at` como dono;
  `lib/turboStatus.test.ts`, `components/TeacherTurboCard.test.tsx`.
- **Rollback:** `/opt/wisewolf/backup-turbo-visivel-20261201T200857Z/rollback.sh` (= `deploy/vps/one-shots/20261201-turbo-visivel-ao-professor-rollback.sql`,
  definições exatas de antes + grant antigo, e apaga o marcador). Front: `rollback-front.sh` da entrada do cadastro abaixo.
- **No ar:** migration numa transação (supabase_admin) + marcador `20261201200000-675f9e8b….sha256`; os 3 testes
  (`turbo_visivel_ao_proprio_professor`, `teacher_turbo_streak`, `turbo_visivel_e_experimental_pelo_meet`) passaram depois.
  Mateus pelo próprio login: BUILDING, 19 dias, faltam 11.
- **Fora (decisão de regra do Vinícius):** falta avisada/reposta não zerar, prazo da contestação, Turbo por
  antiguidade.

### 01/12/2026 — Hub: selo do nível legível nas capas escuras (NO AR ~04:42 UTC, 1d7f9f0)

- `studio.css`: `.hs-cover--ink-light .hs-cover__level` com fundo `oklch(0.18 0.03 265 / .82)` (C1/C2 da coleção Conversation).
  Capas `ink-dark` (A1–B2) sem mudança. Só front (Dev Wise Wolf Hub, Revisor Ok). Front `index-DI2Zy7r_.js`.
- Conferido logado (demo, 390 px): 16 selos C1/C2 com fundo rgba(11,17,31,.82) e texto rgb(248,248,248), sem nada por cima.
  ⚠️ No navegador do OpenBot os dígitos saem claros/espaçados (fonte do servidor; ver "1 5 aulas"): o print mostra "C" nítido
  e o número mais fraco. Prints `capas-no-ar/07-selo-nivel-390.png` e `07b-…-ampliado-so-no-navegador-de-teste.png`.
- **Rollback:** `/opt/wisewolf/backup-hub-selo-nivel-20261201T044156Z/rollback.sh` (rsync de `dist.prev-selo-nivel-20261201T044156Z`).

### 01/12/2026 — Hub: filtro Tema "Conversação" traz o nicho Conversation (NO AR ~03:41 UTC, e1cb42e)

- `components/hub/HubLibraryFilters.tsx`: Tema = "Conversação" inclui as aulas com `niche = CONVERSATION`; cada aula mantém o
  tema do assunto (Trabalho continua trazendo as 8 de conversação de trabalho). Só front (Dev Wise Wolf Hub, Revisor Ok).
- Conferido logado (demo, 390 px): Conversação = 36 de 102 (32 Conversation + 4 Speak Now); Trabalho = 16 de 102.
  Print `/data/OpenBot/Shared/wisewolf/conteudo/conversacao/capas-no-ar/04-filtro-conversacao-390.png`. Front `index-1BlfWoVd.js`.
- **Rollback:** `/opt/wisewolf/backup-hub-filtro-conversacao-20261201T034041Z/rollback.sh` (rsync de `dist.prev-filtro-conversacao-20261201T034041Z`).

### 01/12/2026 — Hub: capas da coleção Conversation na estante (NO AR ~03:20 UTC, merge 9a8d484)

- **O quê (Dev Wise Wolf Hub, Revisor Ok, OK do Vinícius via Chefe):** os 32 materiais de conversação A1–B2 do catálogo saem
  de "Grammar for Life" com capa por código e vão para a coleção "Conversation" com arte Codex por nível
  (`public/assets/hub/capas/capa-conversation-{a1..c2}.webp`; `coverMap.ts`, `covers.ts`). Só front.
- **No ar:** build com `VITE_HUB_STUDIO`, `VITE_HUB_PUBLIC_VIDEOS` e `VITE_HUB_TEACHER_OPS` = true; front `index-sd7Cvs03.js`
  (57 arquivos fora de `assets/` iguais). Inclui o protocolo do contrato e o aviso do recuperar senha (01/12).
- **Rollback:** `/opt/wisewolf/backup-hub-capas-conversation-20261201T031920Z/rollback.sh` (rsync de `dist.prev-capas-conversation-20261201T031920Z`).

### 01/12/2026 — Protocolo do contrato no PDF e aviso do "Recuperar senha" (NO AR 03:04 UTC, fix/protocolo-contrato-e-recuperar-senha)

- **Caso Gabriel (aluno bb4fbe97, OK do Vinícius via Chefe):** o selo do PDF mostrava "Protocolo: PENDING". Não era falta de
  aprovação (`documentation_status` já era APPROVED; o botão só reenvia o aviso de aprovação por WhatsApp — não clicar à toa):
  o protocolo era `profiles.subscription_id` (assinatura do Asaas), que ele ainda não tem (plano começa 10/12). Agora
  `get_student_signed_contract` devolve `record_id` (id de `tenant_contract_records`) e `ContractDocument` usa
  `subscriptionId || contractRecordId || 'PENDING'`. Migration `20261201050000` (só acrescenta o campo). Conferido no PDF
  gerado pela tela: "Protocolo: ab9b7b3c-…". Print sem CPF: `/data/OpenBot/Shared/wisewolf/gabriel-protocolo/`.
- **Recuperar senha:** continua neutra de propósito (não revela se o e-mail existe = sem enumeração de contas), mas diz
  "Se X estiver cadastrado… Confira o e-mail digitado e a caixa de spam. Não chegou? Talvez o seu login seja outro e-mail:
  fale com a escola." O Gabriel tentou o e-mail do trabalho; o login dele é outro.
- **No ar:** migration como supabase_admin numa transação + marcador; front `index-CjGqGxp8.js` (57 arquivos fora de
  `assets/` iguais; `assets/` antigos mantidos; `chmod -R u=rwX,go=rX dist`). ⚠️ O front no ar sai desta branch (= main).
- **Rollback:** `/opt/wisewolf/backup-protocolo-e-senha-20261201T030330Z/rollback.sh` (front `dist.prev-protocolo-20261201T030330Z`,
  função anterior em `func-before.sql`).
- ⚠️ Lição: `ssh host bash -s <<EOF` com `docker exec -i` no meio — o docker engole o resto do script pelo stdin. Mande o
  script por scp e rode `bash arquivo`.

### 30/11/2026 — Hub: instalação guiada, alunos e cobranças Pix NO SERVIDOR (NO AR 19:13 UTC; camadas 19:19 UTC)

- **Pedido do Vinícius (via Chefe, msg 7719cd94; produção autorizada):** a instalação guiada da demo (que guardava no
  navegador) passa para o servidor, ligada por conta. Servidor = Dev Wise Wolf Plataforma (`feat/hub-teacher-ops-servidor`
  b8da7c1; migration `20261201030000_hub_teacher_ops.sql`, sha256 `dd154e3a…`, NÃO alterar; tabelas `hub_teacher_settings`,
  `hub_teacher_students`, `hub_teacher_charges`; liga/desliga em `hub_accounts.metadata.teacher_ops = true`; teste
  `supabase/tests/hub_teacher_ops.sql`). Front = Dev Wise Wolf Hub (`feat/hub-teacher-ops-front` 242f2ab).
- **Front:** `components/hub/teacher/store.ts` (`useTeacherOps(flagDeBuild, conta, nome)` → `[estado, setEstado, meta]`),
  `sync.ts` (`planSync` antes × depois → RPCs; `normalizeServerState`), `api.ts` (7 RPCs `hub_teacher_ops_*`, conta como 1º
  argumento; `upsert_charges` recebe o ARRAY JSON). Fila de gravação com **época**: cada recarga ou troca de conta descarta o
  que estava enfileirado; falha → recarrega do servidor mantendo o aviso. Menu e assistente só com `VITE_HUB_TEACHER_OPS=true`
  E `enabled` do servidor para a conta. Na 1ª abertura importa o `localStorage` antigo (`ww-hub-teacher-ops:v1:<conta>`) só se
  o servidor estiver vazio e apaga a chave local após resposta ok. Foto reduzida a 256 px JPEG (< 300 mil caracteres; o
  servidor aceita até 400 mil). BR Code continua montado no front (`pix.ts`); o servidor valida `000201…6304`+CRC e ignora
  aluno+mês repetido. Testes: `sync.test.ts`, `store.hook.test.ts` (fila/época/troca de conta), `pix.test.ts`.
- **Ligado só na demo** (`f1a218aa…`, 3 alunos fictícios, `setup_dismissed = false` para o assistente abrir sozinho). O
  parceiro é ligado quando aceitar o convite. ⚠️ O staging da instalação usa o banco de PRODUÇÃO: teste com a demo e devolva
  o estado (apagar as linhas de `hub_teacher_charges` da demo e restaurar as configurações pela RPC `save_settings`).
- **Camadas (523ea2c, 19:19 UTC):** o menu lateral (`ModernSidebar`, `z-[100]`) cobria diálogos do portal no desktop. Regra:
  overlay do portal do Hub fica em **z ≥ 110** (Configuração guiada 110, aviso 111, leitor `.hs-reader` 110, cancelamento 110).
- **Build do front (lições de 30/11):** `npm run build` (nunca `vite build` puro). `scripts/verify-hub-public-videos.mjs` lê
  `VITE_HUB_PUBLIC_VIDEOS` do AMBIENTE do shell, não do `.env.production`: exporte `VITE_HUB_PUBLIC_VIDEOS=true`,
  `VITE_HUB_STUDIO=true` e `VITE_HUB_TEACHER_OPS=true` antes do build. Os mp4 e os posters do Hub NÃO estão no git: copie
  `public/assets/hub/videos/` do checkout principal (`/data/projetos/wise-wolf-saas`) para o worktree antes do build. A troca
  da `dist` em produção é por CÓPIA (rsync/cp por cima), não por renomear: o container monta a pasta pelo inode e um `mv`
  deixaria o nginx servindo a pasta antiga.
- **Rollback:** banco `/opt/wisewolf/backup-hub-teacher-ops-20261130T190051Z/rollback.sh`; front das camadas
  `/opt/wisewolf/backup-hub-dialog-camada-20261130T191852Z/rollback.sh` (front 242f2ab:
  `/opt/wisewolf/backup-hub-teacher-ops-front-20261130T191327Z/`). Desligar sem rollback: `update hub_accounts set metadata = metadata - 'teacher_ops' where id = '<conta>';`.
- Prints: `/data/OpenBot/Shared/wisewolf/hub/teacher-ops-release/` (produção) e `.../teacher-ops-servidor/` (E2E).

### 30/11/2026 — Convite de PARCEIRO e afiliado do Hub NO AR (release/hub-parceiro df206ab, ~18:55 UTC)

- **Banco:** migration `20261201020000_hub_parceiro_afiliado.sql` (supabase_admin, transação + marcador). Teste
  `supabase/tests/hub_parceiro_afiliado.sql` (rollback) passou depois de aplicada. Revisor Ok.
- **Convite:** `select public.hub_create_partner_invite('<rótulo>', 7);` (só service_role/supabase_admin) devolve o token
  (64 hex, uso único, só o hash fica no banco). Link: `https://hub.wisewolflanguage.com.br/parceiro/<token>`. Aceitar cria a
  conta se faltar (sem gastar o teste), troca o plano vivo por MASTER de cortesia (internal, `exclude_from_metrics`) e gera o
  código de afiliado. **Converter alguém em parceiro = mandar o link**, não SQL à mão.
- **Afiliado:** `?ref=<código>` (primeiro toque, imutável, sem autoindicação, conta até 30 dias e sem pagamento). Comissão por
  trigger em `hub_subscription_payments` (30% de `checkout.metadata.commission_base` ou `amount`, 12 primeiros meses, anual uma vez,
  estorno negativo; falha nunca bloqueia o pagamento). Fechamento e Pix: manuais (`hub_affiliate_commissions.settled_at`).
  ⚠️ Quando o parcelamento com juros entrar, o checkout PRECISA gravar `metadata.commission_base` (valor sem juros).
- **Conta demo** (`f1a218aa…`) também é parceira (código `bcpegmeh`, plano dela inalterado), para mostrar a tela "Indicações".
- **nginx:** rotas `/parceiro/<64hex>` (host do Hub) e `/hub/parceiro/<64hex>` (system), `noindex`, `no-store`. O arquivo é
  montado pelo inode: atualize com `cat novo > /opt/wisewolf/frontend/nginx.conf` + `nginx -t` + `nginx -s reload` (sem restart).
  O Caddy sobrescreve o `Referrer-Policy` para `strict-origin-when-cross-origin` (o token não vaza para outro domínio).
- **Rollback:** `/opt/wisewolf/backup-hub-parceiro-20261130T185336Z/rollback.sh` (front + nginx; o banco tem rollback comentado na migration).

### 30/11/2026 — Estúdio do Hub NO AR (release/hub-studio 75cdc16, 18:33:47 UTC)

- **O que foi:** branch no ar (fix/contrato-cpf-perfis) + preços (20261130250000, já aplicada às 17:59) + Estúdio. Build com
  `VITE_HUB_STUDIO=true`, `VITE_HUB_PUBLIC_VIDEOS=true`, **sem** `VITE_HUB_TEACHER_OPS` (instalação guiada e cobrança Pix da demo
  ficam inertes). Revisor Ok. Os vídeos do Hub (`public/assets/hub/videos/`) não estão no git: copie para a worktree antes do build.
- ⚠️ **O container `frontend-frontend-1` monta `/opt/wisewolf/frontend/src/dist` pelo INODE.** Renomear pastas (`mv dist …`)
  NÃO troca o que o nginx serve. Publique copiando para DENTRO de `dist/` (`rsync -a` sem `--delete` em `assets/` para manter os
  chunks antigos) e `chmod -R u=rwX,go=rX dist`.
- Conferido logado (professor demo) em 390 px e desktop: menu sem "Configuração guiada"/"Cobranças", anual R$ 758,40 /
  R$ 2.390,40 / economia R$ 189,60, 0 erros, og:image `hub-estudio-og-20261130.png` 200. Prints:
  `/data/OpenBot/Shared/wisewolf/hub/estudio-release/producao/`.
- **Rollback:** `/opt/wisewolf/backup-hub-estudio-20261130T183315Z/rollback.sh` (rsync de `dist.prev-estudio-20261130T183315Z`).

### 30/11/2026 — CPF único por papel: professora com o mesmo CPF da conta de aluna (NO AR, branch fix/contrato-cpf-perfis)

- **Caso:** Gabriela Lopes (TEACHER 10a64c49) recebia "Não foi possível salvar" no pop-up do contrato geral. O CPF dela já
  estava na conta de aluna (STUDENT a908688f); `save_my_teacher_contract_identity` só checava CPF repetido entre professores e
  o UPDATE batia em `profiles_cpf_tenant_key UNIQUE (cpf, tenant_id)` → erro do Postgres → mensagem genérica.
- **Regra nova (migration `20261130240000`):** `profiles_cpf_tenant_role_key UNIQUE (cpf, tenant_id, role)` (a antiga sai
  depois que a nova existe). Mesma pessoa pode ter o CPF como aluna, vendedora e professora; dois perfis do MESMO papel não.
  A matrícula pública continua recusando CPF que exista em qualquer perfil (sem mudança).
- `find_authorized_profile_by_cpf` (matrícula manual da direção) agora prefere STUDENT, depois NON_STUDENT, para não
  devolver o perfil de professora da mesma pessoa. `save_my_teacher_contract_identity` converte `unique_violation` em
  `cpf_em_uso`. Tela: `contractIdentityErrorMessage` (23505 → "CPF já está em outro cadastro de professor"; sessão
  expirada; genérico novo "Confira a internet…").
- Teste `supabase/tests/cpf_unico_por_papel.sql` (rollback; roda como supabase_admin): professora salva, 2 alunos com o
  mesmo CPF seguem bloqueados, busca da direção devolve a aluna.
- **No ar (30/11 ~15:45 UTC):** migration numa transação (supabase_admin) + marcador; front `index-CryZigTF.js` (57 arquivos
  fora de `assets/` iguais fora do hash; `assets/` antigos mantidos; `chmod -R u=rwX,go=rX` antes da troca).
  Rollback: `/opt/wisewolf/backup-cpf-por-papel-20261130T154208Z/rollback.sh` (front `dist.prev-cpf-20261130T154208Z`).

### 30/11/2026 — Extrato do Asaas no financeiro: taxa real, DAS do MEI, tráfego pago lançado (NO AR, branch feat/conciliacao-asaas)

- **Extrato:** edge `asaas-statement-sync` (só service_role; cron `wisewolf-asaas-statement-sync` 10:47 UTC) lê
  `GET /financialTransactions` **um mês por vez** (o ano inteiro numa janela estourou o tempo do Asaas) desde 7 dias antes
  do último lançamento visto e grava em `private.asaas_statement_entries` (chave = id do Asaas; nunca apaga) por
  `asaas_statement_ingest`; cada janela vira linha em `private.asaas_statement_syncs`. Carga de 30/11: 2.617
  lançamentos de 02/01 a 30/11. ⚠️ Tabela criada como supabase_admin + função SECDEF de dono postgres = 42501: dono das
  tabelas é postgres.
- **Classificação (`private.asaas_statement_bucket`):** taxa de cobrança (`PAYMENT_FEE`, negativação…), mensageria
  (`INSTANT_TEXT_MESSAGE_FEE`, `PAYMENT_MESSAGING_NOTIFICATION_FEE`), antecipação (`RECEIVABLE_ANTICIPATION_FEE`) →
  contas 4.2.01–4.2.03; estorno 4.2.04 (só deduz se a cobrança ainda está RECEIVED na receita, senão já saiu);
  Cartão Asaas e `BILL_PAYMENT` → 6.9.90 "a classificar", FORA do resultado; transferência, antecipação (principal), Pix
  devolvido e bloqueio de saldo (`DEBIT`) não são custo; tipo novo cai em OUTRO.
- **DRE (`finance_dre_completo(_meses)`):** mês coberto (cobertura contígua desde 01/01) usa a taxa real; senão a
  estimativa antiga, com aviso. Campos novos: `taxas_asaas_fonte`, `taxas_asaas_detalhe`, `estornos`,
  `a_classificar_asaas`, `trafego_pago`. Jan–nov: taxas R$ 597,00 estimadas → R$ 1.572,42 reais (média R$ 4,58 por
  cobrança no ano, R$ 5,19 em ago–out).
- **Imposto:** `finance_settings` da Wise Wolf = FIXED_MONTHLY R$ 86,05. O DRE estima o DAS só no mês sem 4.1.01 lançado
  (só janeiro); precificação já tirava DAS das despesas do caixa. Não conta duas vezes.
- **Tráfego pago:** `finance_traffic_cost_upsert(plataforma META|GOOGLE, 'AAAA-MM', valor, notas, tenant)` → custo avulso
  PAGO no último dia do mês, conta 6.1.04/6.1.05, `external_ref = trafego:<plataforma>:<mês>` (chamar de novo corrige,
  nunca duplica). Direção pelo app ou serviço (supabase_admin/service_role com `p_tenant`). Histórico mar–nov lançado
  (11 linhas, R$ 2.404,57, valor veiculado). A tela (`trafficOutsideSystem`) não soma a tabela fixa de `traffic.ts` em
  mês já lançado.
- **Preços e equilíbrio dava 500 (statement timeout):** 6–9 s com a tela carregada. Último mês lido uma vez
  (`20261130230000`) + cache `private.finance_pricing_inputs` (custo por aula e economia por aluno dos 3 meses fechados;
  cron `wisewolf-finance-pricing-inputs` 03:05 e 11:00 UTC; `20261130231000`): 13 ms, resultado idêntico. Sem cache
  fresco calcula na hora (pode estourar de novo). Taxa real média do extrato (`asaas_real_fee_per_charge`) também no
  caixa projetado.
- **Migrations:** `20261130210000`, `…220000`, `…230000`, `…231000` (numa transação cada, marcadas). Teste
  `supabase/tests/financeiro_taxa_real_asaas.sql`. Tour `2026-11-30-zzzzzz-taxa-real-do-asaas`.
- **No ar (30/11 15:13–15:40 UTC):** backup e rollback `/opt/wisewolf/backup-conciliacao-asaas-20261130T151340Z/rollback.sh` (front
  `dist.prev-conciliacao-20261130T151340Z`, função, `funcs-before.sql`, crons, settings). O front no ar sai desta branch (inclui o
  Realms e o termo da Gabriela).

### 30/11/2026 — Forgotten Realms: link do aluno abre sem login (NO AR, branch fix/realms-link-aluno-sem-login)

- **Causa:** `private.realm_link_student` validava o aluno com `public.is_student_notifiable`, que só responde ao próprio
  aluno logado, à staff da escola ou a supabase_admin/service_role. O link `?t=` é aberto sem sessão (anon via
  PostgREST, `session_user` = authenticator) → sempre false → todo link pessoal dava "This link does not work
  anymore". Os testes rodavam como supabase_admin e não pegavam. **Teste de RPC anônima: sempre por curl na API.**
- **Migration `20261130200000`:** `private.realm_student_is_active(uuid)` (mesmas regras de aluno ativo, sem a regra
  de quem pergunta; sem grant) e `realm_link_student` usando o helper. Teste `supabase/tests/realms_link_sem_login.sql`.
- **Front:** gerador do link do aluno também dentro do Modo professor (🧑‍🏫), link copiado ao gerar, cartão diz qual
  link mandar; aluno que abre `/realms?mode=teacher` vê "peça o seu link" em vez de "Sign in".
- **No ar (14:34 UTC):** queda de ~1 min do system às 14:33 (dist com permissão 700 do rsync). **Depois do rsync do
  dist: `chmod -R u=rwX,go=rX dist`.** Backup/rollback: `/opt/wisewolf/backup-realms-link-aluno-20261130T143340Z/rollback.sh`.

### 30/11/2026 — Link do termo avisa antes que falta o contrato geral (NO AR, branch fix/termo-avisa-contrato-geral)

- **Caso:** a Teacher Gabriela (conta `10a64c49`, efetivada em 30/11 00:43 a partir da conta de experiência, por
  script) não conseguia assinar o termo da troca do Theo (`31e06edf`, termo `cb81447a`). Causa: `contract_accepted =
  false` e sem dispensa — `teacher_student_terms('sign')` recusa ("O contrato geral do professor está pendente…").
  O link deixava preencher os dados de prestador (12:06 UTC) e só falhava no "Aceitar aluno", sem caminho. Agenda,
  data e fonte da troca estavam certas. ⚠️ Efetivar professor por script: o "aceite do contrato pelo app" é passo
  obrigatório (one-shot `20261129-professora-em-experiencia.sql`); sem ele nenhum termo assina.
- **Correção:** `student_term_link_view` devolve `general_contract_pending` (mesma condição da assinatura) e
  `portal_url`; `StudentTermSign` mostra o passo do contrato (Abrir o portal → assinar, "Sou autônomo, sem CNPJ" →
  "Já assinei o contrato") no lugar da assinatura; o erro da RPC vira instrução (`termLinkErrorMessage`). A regra da
  assinatura NÃO mudou. No portal, o `TeacherContractGate` já abre o pop-up obrigatório (CPF/RG/nascimento/endereço →
  contrato) para conta criada depois de 25/11.
- **Simulado em produção com rollback (como ela):** contrato PF v2 ok → assinatura pelo link → termo EXECUTED (escola
  assina sozinha, família dispensada por mesma agenda) → troca APPLIED → 02/12 e 04/12 10:00 com ela.
- **No ar (30/11 ~13:06 UTC):** migration `20261130190000` numa transação + marcador; front `index-7od5FBWM.js`
  (57 arquivos fora de `assets/` iguais). Nenhum aviso enfileirado. Rollback:
  `/opt/wisewolf/backup-termo-contrato-geral-20261130T130507Z/rollback.sh`.
- ⚠️ O front no ar agora sai desta branch (base `feat/contabilidade-mei`): quem publicar outra faz merge desta.

### 30/11/2026 — Voz ao vivo do Wolfie pelo Gemini Live (NO AR), OpenAI mini de reserva

- **Decisão do Vinícius (30/11, substitui "só o mini"):** Gemini 3.1 Flash Live principal, `gpt-realtime-2.1-mini` reserva
  automática, modelo completo no interruptor. A voz estava fora do ar (OpenAI sem crédito desde 28/11) e voltou.
- **Servidor de voz próprio:** `services/wolfie-voice-server` (Node + ws, container `wolfie-voice-server` em
  `/opt/wisewolf/wolfie-voice-server`, rede `wisewolf`, 256 MB/0,5 CPU, `.env` 600 com `SUPABASE_URL`, `SERVICE_ROLE_KEY`,
  `GEMINI_API_KEY`). ⚠️ Não dá para ser edge function: o `main` do edge runtime mata o worker em 150 s. O Caddy manda
  `/wolfie-voice-ws*` para ele nos blocos `system.`, `wolfie.` e no curinga das escolas (`https:// { on_demand }`).
  Publicar o servidor: `bash services/wolfie-voice-server/build.sh` + scp de `dist/server.mjs` + `docker compose up -d --build`.
- **Fluxo:** app prepara a sessão (`wolfie-brain prepare_realtime_session`) → POST JSON `{"provider":"gemini"}` na
  `wolfie-realtime-session?conversationId=` (mesmas checagens do WebRTC: acesso, pagamento, teto diário, reserva de minutos;
  sem RAG) → bilhete de uso único (60 s; banco guarda só o sha256 em `private.wolfie_voice_tickets`) e concessão ativada com
  `provider_call_id = gemini-<uuid>` → WebSocket `['wolfie-voice', bilhete]` → servidor troca o bilhete por instruções e
  travas (`wolfie_voice_ticket_claim`), abre o Gemini e no fim fecha e liquida a concessão (`request_wolfie_live_grant_close` +
  `settle_wolfie_live_grant`) e grava `ai_usage_events` (`feature = wolfie_realtime_gemini`, provider google).
  `hangupRealtimeCall` devolve true para `gemini-*` (não há chamada da OpenAI a desligar).
- **Cliente:** `src/services/useWolfieGeminiLive.ts` (mesma interface do `useWolfieRealtime`; PCM16 16 kHz em pacotes de
  100 ms, voz 24 kHz; **meia via**: o microfone não sobe enquanto o tutor fala, contra eco; "Parar" corta a voz) e
  `useWolfieLiveVoice.ts` (Gemini primeiro; `REALTIME_PROVIDER_OPENAI`, 5xx ou servidor de voz fora → OpenAI; escola na
  OpenAI vai direto depois da 1ª resposta). `clientSessionId` tem de ser UUID (o `wolfie-brain` recusa outro).
  `VITE_WOLFIE_REALTIME_FUNCTION` aponta o staging para uma cópia da função; `VITE_WOLFIE_VOICE_WS_URL` troca o WebSocket.
- **Travas:** provedor/teto/ociosidade/resposta em `wolfie_realtime_settings` (tela Custo de IA). Resposta 200 tokens
  ("da OpenAI"); no Gemini o servidor dobra (`geminiMaxOutputTokens`): o áudio conta 25 tokens/s e 200 cortou a frase no
  teste. Ociosidade 75 s pelo próprio servidor (o cron `wisewolf-wolfie-live-idle` só olha a OpenAI). Duração somada em
  `wolfie_sessions.duration_seconds` por gatilho ao encerrar a concessão (antes ficava 0). Prompt do Gemini corta em 7.000
  caracteres (~1,7 mil tokens; só as regras fixas já são ~5,5 mil caracteres).
- **Banco:** migrations `20261130170000` e `20261130180000` aplicadas (numa transação cada, marcadas). Teste SQL ok.
- **Testes:** staging + produção com o aluno da `demo-escola` (minutos de teste dados e retirados): latência 0,47–0,95 s,
  pt-BR entendido, correção de passado, persona Luna (white label); celular 390 px com microfone simulado; ociosidade fecha
  em 75 s. Script `/data/OpenBot/Shared/wisewolf/wolfie-voz-custo/teste-gemini-e2e.mjs`; prints em `staging-gemini-20261130/`.
  O A/B com a OpenAI não rodou: conta sem crédito.
- **No ar (30/11 ~04:50 UTC):** função `wolfie-realtime-session` (md5 no manifest), front do sistema `index-CTJGinSw.js`
  (57 arquivos fora de `assets/` iguais), app do Wolfie release `*-wolfie-voz-gemini` (`index-DPPYi-GB.js`), servidor de voz.
- **Rollback:** `/opt/wisewolf/backup-wolfie-voz-gemini-20261130T043413Z/rollback.sh` (função, front, app do Wolfie, servidor). Atalho sem desfazer: interruptor na tela.
- ⚠️ A `feat/contabilidade-mei` recebeu merge desta branch; quem publicar outra branch de front faz merge desta antes.

### 30/11/2026 — Wolfie ao vivo no gpt-realtime-2.1-mini com interruptor e travas (branch feat/wolfie-realtime-mini, PRONTO; falta crédito na OpenAI)

- **Decisão do Vinícius (30/11):** trocar o realtime para o mini com travas e um interruptor para voltar na hora.
  Teste ao vivo e publicação só depois da recarga da OpenAI (conta sem crédito desde 28/11).
- **Modelo:** `wolfie_realtime_settings.model_mode` (MINI padrão | FULL). MINI = `OPENAI_REALTIME_MINI_MODEL` ou
  `gpt-realtime-2.1-mini`; FULL = `OPENAI_REALTIME_MODEL` ou `gpt-realtime-2.1`. ⚠️ `gpt-realtime-mini` (sem 2.1) sai do ar em
  20/01/2027 (conferido em `GET /v1/models` em 30/11); o 2.1-mini não tem data. O interruptor fica na tela da direção
  (Relatórios → Financeiro → Custo de IA, `components/finance/WolfieLiveSettingsCard.tsx`) e vale na próxima conversa.
- **Travas:** teto por aluno por dia (padrão 20 min, 0 = sem teto; `wolfie_live_seconds_today`, dia de São Paulo;
  bateu → 429 `REALTIME_DAILY_LIMIT` e o aluno segue no clássico; a concessão nunca passa do que sobra no dia);
  conversa sem fala registrada em `wolfie_turns` há mais de `idle_seconds` (75) → cron `wisewolf-wolfie-live-idle`
  (15 s, `private.wolfie_live_close_idle`) vence a concessão e a limpeza de sempre desliga a chamada na OpenAI;
  resposta até `max_output_tokens` (300); prompt com as regras fixas PRIMEIRO (cache por prefixo; nome, modo e
  sessão foram para "THIS LEARNER AND SESSION" no fim), `MAX_PROMPT_BYTES` 12.000 → 9.000, 3 trechos de RAG. VAD
  semântico + "Terminei de falar" continuam; apertar para falar NÃO entrou (pode piorar no Meet).
- **Configuração lida pela edge** (`wolfie_realtime_settings_for`, service_role); leitura falhou → padrão (mini, 20,
  300). Regra em `live-settings.ts` (+ teste). Migration `20261130170000` (aditiva), teste
  `supabase/tests/wolfie_ao_vivo_mini_e_travas.sql`.
- **Teste A1/A2 (precisa de crédito):** `/data/OpenBot/Shared/wisewolf/wolfie-voz-custo/teste-mini-a1-a2.mjs` na VPS
  (mini × completo, latência, o que ouviu, o que disse, áudio de cada resposta em `/root/teste-mini/`). Rodado em 30/11:
  protocolo ok até "You have no credits remaining".
- **Publicar:** `publicar-mini.sh <worktree>` (backup → migration → função com md5 → front com a lista fora de
  `assets/` igual) grava `rollback.sh` no backup. ⚠️ O front desta branch sai da `feat/financeiro-valuation` (o que está
  no ar), sem a Contabilidade MEI: quem publicar a MEI depois faz merge desta branch (e vice-versa).
- **Projeção do gasto de IA (30/11):** `/data/OpenBot/Shared/wisewolf/ia-custos/projecao-gasto-ia-20261130.md`
  (≈ US$ 24,73/mês hoje com o mini, R$ 2,35 por aluno). Lançada como custo avulso PENDENTE "IA — custo previsto
  dez/2026 (ESTIMATIVA)" R$ 136,02, conta 6.2.01 (`a80538d3`): não entra no DRE até ser paga.
### 30/11/2026 — Contabilidade do MEI (NO AR desde ~05:10 UTC, OK do Vinícius)

- **Tela (Relatórios → Financeiro → "Contabilidade MEI", só direção):** `components/finance/MeiPanel.tsx`, regra pura
  `lib/finance/mei.ts` (+ teste). (1) DAS mês a mês desde jul/2024 com link do PGMEI e "Marcar pago" (só registra; nada
  gera nem paga DAS); (2) Relatório Mensal das Receitas Brutas em PDF (modelo do Portal do Empreendedor; receita =
  `get_mei_radar.por_mes`, Asaas + manual, regime de caixa; "com nota" informado na tela); (3) rascunho da DASN-SIMEI
  2026 (prazo 31/05/2027); (4) limite: acumulado + "a receber até 31/12" (começa em R$ 9.643, informado em 30/11) e as 3
  faixas da LC 123/2006 art. 18-A (§1º, §7º III, §7º IV) com "conferir com contador"; (5) extrato OFX/CSV do Nubank PJ:
  só saídas, conta do DRE sugerida (`sugerirConta`), a direção confirma. Tour `2026-11-30-zzz-contabilidade-mei`.
- **Banco (migration `20261130160000`, aditiva, NÃO aplicada):** `public.mei_das` (competência única por escola; carga da
  Wise Wolf: jul/2024–dez/2025 A_CONFIRMAR pelo valor da regra, jan–out/2026 PAGO com data = vencimento (estimada),
  nov/dez 2026 A_VENCER 21/12/2026 e 20/01/2027); DAS pago vira SAÍDA `das_mei` na conta 4.1.01
  (`private.mei_das_post_payment`, uma vez só); RPCs `mei_das_list`, `mei_das_set`, `finance_bank_import` (custo avulso
  pago; `finance_one_off_costs.external_ref` único por escola evita repetir linha do extrato). Guarda
  `private.finance_director_tenant`. Medido antes: nenhum DAS/imposto em `financial_transactions` (não duplica).
  Teste `supabase/tests/contabilidade_mei.sql` (rodado com rollback). Sem a migration a tela mostra a prévia do DAS.
- **Dados reais (30/11, e-CAC conferido pelo Chefe de Gabinete):** DAS jul/2024–out/2026 pagos (ago/2024 R$ 5,00, só ISS),
  nov/dez 2026 a vencer; PGMEI sem pendência; DASN 2024 entregue em 03/06/2025 e 2025 em 22/05/2026, sem excesso
  (`public.mei_dasn`, RPC `mei_dasn_list`). Só 2026 entra no caixa/DRE (`mei_das_post_payment` ignora < 2026-01).
  LC 238/2026 (R$ 110 mil em 2027, R$ 140 mil em 2028) só como simulação, "conferir com contador".
- **Extrato (testado com o OFX real do Nubank PJ, 269 lançamentos, sem importar):** `categorizarSaida` separa impostos e
  contas do DRE de pessoal, sócios (`SOCIOS_PADRAO`), investimento (RDB), fatura do cartão e repasse a professor (nome:
  primeiro nome + outro sobrenome, porque cadastro e banco grafam diferente); nada vem marcado; só categoria com conta do
  DRE pode ser lançada; Pix a professor conferido com o fechamento (`conciliarRepasse`, mesmo valor até 1 centavo); DAS do
  extrato que bate com o DAS mês a mês ganha aviso. Relatório: `/data/OpenBot/Shared/wisewolf/contabilidade-mei/teste-extrato-nubank-20261130.md`.
- **Junto:** os botões de `ContasPanel`/`ValuationPanel` (no ar desde 30/11) usavam `bg-brand-primary`, que não existe no
  tema: texto branco sem fundo. Agora `brand-accent`. Sobe com a próxima publicação do front.
- **No ar (30/11 ~05:10 UTC):** migration `20261130160000` numa transação (supabase_admin) + marcador; teste SQL ok; DAS
  jul/2024–out/2026 PAGO (28), nov/dez a vencer, 10 DAS de 2026 no caixa (R$ 860,50); DASN 2024/2025 entregues. Front
  `index-TcA4aeIh.js` (57 arquivos fora de `assets/` iguais), com a voz do Gemini e os botões corrigidos. Conferido logado:
  MEI, Contas, Valor da empresa, DRE 12 meses e Custo de IA. Prints: `/data/OpenBot/Shared/wisewolf/contabilidade-mei/producao-20261130/`.
- ⚠️ **DRE 12 meses no ar caía em 57014:** 6 pedaços de 2 meses em paralelo passavam de 8 s com o servidor carregado e
  derrubavam junto a `payroll_month_preview`. Agora 12 pedaços de 1 mês (0,5–2,3 s cada), 3 de cada vez, com uma nova
  tentativa no tempo-limite (`lib/finance/dreChunks.ts`, teste `dreChunks.load.test.ts`).
- ⚠️ **Fora desta entrega:** `payroll_month_preview` (folha do mês em aberto) leva ~3 s sozinha e passa de 8 s quando a tela
  carrega outras consultas junto. Precisa de conserto próprio.
- **Rollback:** `/opt/wisewolf/backup-contabilidade-mei-20261130T050818Z/rollback.sh`. Staging removido (container, arquivos,
  Caddy; backup `caddy-remove-staging-mei-20261130T051441Z`).
- **Telas novas (Relatórios → Financeiro, só direção):** "Contas a pagar e receber" (`components/finance/ContasPanel.tsx`,
  regra `lib/finance/contas.ts`: mensalidades PENDING/OVERDUE, repasses sem `paid_at` com vencimento no dia 10 do mês
  seguinte, custos fixos dos próximos 6 meses, custo avulso; cartões que filtram e grade de 6 meses, padrão AccountsPanel
  do MotoFix) e "Valor da empresa" (`ValuationPanel.tsx`, `lib/finance/valuation.ts` + `valuationInputs.ts` + `traffic.ts`:
  dado real × premissa marcados, 3 métodos — múltiplo de ARR, múltiplo de lucro, DCF 5 anos + perpetuidade —, cenários
  pessimista/base/otimista e projeção 1/3/5 anos). Tour `2026-11-30-zz-financeiro-contas-e-valor-da-empresa`.
- **Tráfego pago (dado real, fora do sistema):** `lib/finance/traffic.ts` com o relatório do Tráfego & GMN de 30/11
  (Meta: R$ 997,78 aquisição + R$ 659,42 recrutamento, jun–28/11; Google R$ 0). Entra no DRE 12 meses (linhas próprias +
  "Resultado depois do tráfego") e no lucro do valuation. CAC: lead de `crm_leads` casado com aluno por telefone (8
  dígitos) ou e-mail e 1º pagamento recebido ≥ dia do lead − 3; "pago" = `lp_oportunidade` e `institutional_site_home`
  (PREMISSA). Medido 30/11: pago 122 leads → 6 alunos (CAC R$ 166,30); orgânico 126 → 15; geral R$ 47,51.
- ⚠️ **DRE 12 meses estava quebrado em produção:** `finance_dre_completo` leva ~15 s e o `authenticated` tem
  `statement_timeout` 8 s. `finance_dre_completo_meses(fim, meses)` (cópia da definição viva com o nº de meses) + 6 chamadas
  paralelas de 2 meses (`lib/finance/dreChunks.ts`); sem a função no banco, prévia pelo `dre_gerencial` de cada mês com aviso.
- **Banco (migration `20261130150000`, aditiva):** `finance_one_off_costs` (custo avulso; pago vira SAÍDA em
  `financial_transactions` com a conta do DRE, como `run_recurring_expenses`), `finance_settings.valuation_assumptions`,
  RPCs `finance_one_off_cost_*`, `finance_valuation_assumptions_get/_save`, `finance_dre_completo_meses`; guarda
  `private.finance_director_tenant`. Teste `supabase/tests/financeiro_custos_avulsos_e_premissas.sql` (rodado com rollback).
- **No ar (30/11 ~03:36 UTC):** migration `20261130150000` numa transação (supabase_admin) + marcador em
  `.migration-checksums`; teste SQL ok; front `index-BTsUBNm7.js` da `feat/financeiro-valuation` (57 arquivos fora de
  `assets/` iguais; `assets/` antigos mantidos). Conferido logado como direção: DRE 12 meses em 6,3 s (antes falhava),
  Contas e Valor da empresa sem erro. Prints: `/data/OpenBot/Shared/wisewolf/financeiro-valuation/producao-20261130/`.
- **Rollback:** `/opt/wisewolf/backup-financeiro-valuation-20261130T033517Z/rollback.md` (front: `dist.prev-financeiro-20261130T033517Z`; banco aditivo).
- **Staging removido** (container, arquivos e bloco do Caddy; backup `caddy-remove-staging-financeiro-20261130T033829Z`).
- ⚠️ A `feat/jogos-3d` (Dev Wise Wolf Hub) saiu de `b0ce056` e NÃO está no ar: quem publicar depois faz merge desta
  branch, sem sobrescrever o financeiro.

### 30/11/2026 — iZolve Kids: temas do livro (A1/A2), Roda sozinho, Memory com prévia, erro explicado (no ar)

- **Pedido da Teacher Débora (29/11), OK do Vinícius (30/11):** etapas 1–3 = A1 e 4–5 = A2 (confirmado). Temas do livro em
  `lib/kids/topics.ts` (emoções, dias, cômodos, rotina, animais, comida, escola, cores/números, família; A2: tempo livre, horas,
  minha casa e minhas coisas), no botão Teacher, no link (`/kids?nivel=A1&tema=feelings,house,routine,days&solo=1`) e no
  `KidsLinkCard`. Tema nunca traz desafio mais de 1 nível acima. Memory com prévia (3–8 s) e flip 3D (CSS), par errado em
  vermelho com o porquê; Roda com modo sozinho (o WISE responde com `WISE_QA`, sem IA; fala sozinha conta como prática com
  apoio); `adaptiveOptions` (mínimo 3 opções na mesma família, 4ª com acertos seguidos) e `explainWrong`. Teste `topics.test.ts`.
  Tour `2026-11-30-izolve-kids-temas-e-sozinho`.
- **No ar (30/11 ~01:25 UTC):** só o front, da `codex/wolfie-standalone-funnel` (b29a846, já com a main), `index-BcOXvDI4.js`
  (57 arquivos fora de `assets/` iguais; `assets/` antigos mantidos). Leva junto o front do treinamento manual (30/11).
  Conferido no ar: jogo (prévia, Roda sozinho, A1/A2 e temas) e, logado como diretora da `demo-escola`, Início, Mapa e Dinheiro sem erro.
- **Rollback:** `/opt/wisewolf/backup-jogos-debora-20261130T012517Z/rollback.sh` (`mv dist` ↔ `dist.prev-jogos-debora-20261130T012517Z` + restart).
- ⚠️ **Build exige Node 24:** `html2canvas` vira `html2canvas-pro@2.5.2` pelo override, que pede `node >= 24`; com Node 22 o
  `npm ci` pula a cópia opcional dentro do `jspdf` e o `vite build` falha em "Rollup failed to resolve import html2canvas"
  (o gate dos vídeos do Hub roda no `closeBundle` e esconde esse erro). O lock está certo; use Node 24.
- **Marcadores** `20261126060000`/`20261127020000` em `.migration-checksums` já batiam com o GitHub (versão sem nomes).
- **Staging dos jogos:** removido em 30/11 (container, arquivos e bloco do Caddy; backups do Caddyfile em
  `/opt/wisewolf/backups/caddy-staging-jogos-20261130T011615Z/` e `caddy-remove-staging-jogos-20261130T014020Z/`).

### 29/11/2026 — Forgotten Realms: multiplayer em salas privadas de 2

Servidor de salas próprio (`services/realms-server`, container `realms-server` em `/opt/wisewolf/realms-server`,
rede `wisewolf`, 256 MB/0,5 CPU) atrás do Caddy: bloco `system.wisewolflanguage.com.br` manda `/realms-ws*`
para `realms-server:8787` e o resto para o frontend (backup `/opt/wisewolf/backups/caddy-realms-ws-20261129T023147Z/`).
Autoritativo: confere o link por `realm_mp_identity` (só service_role; `.env` 600 do container tem
`SUPABASE_URL=http://supabase-kong:8000` + `SERVICE_ROLE_KEY`), valida velocidade e mapa, só frases do chat,
acorda a Ponte de Cristal com os dois nas pedras e acende o cristal com a chave e o time junto. Sala por
código, entrada com o sim do anfitrião, só mesma escola, reconexão em 60 s, denúncia em `private.realm_reports`
(direção lê por `realm_open_reports()`) e bloqueio. Regras em `lib/realms/rooms.ts` (teste). Migration
`20261129020000`, teste `forgotten_realms_multiplayer.sql`, release `20261129T030959Z`. Runbook
`docs/runbooks/forgotten-realms-multiplayer.md`. ⚠️ O `release.sh` NÃO publica o servidor: mudou
`server.ts` ou `rooms.ts` → `build.sh` + scp + `docker compose up -d --build` (runbook). ⚠️ O 1º release desta
entrega falhou porque cruzou a meia-noite (`renovacao_com_novas_condicoes_e_horario.sql` compara o "hoje" da
transação com o relógio); rodado de novo, passou. Falta: sala supervisionada pelo professor, 3–4 jogadores,
tela da direção para denúncias.

### 29/11/2026 — Little Chef, Shadow Sneak e Wise Wolves — The Forgotten Realms (single-player)

iZolve Kids ganhou dois jogos públicos (sem login): `/kids/chef` (Little Chef: o cliente pede a pizza em
inglês, a criança monta e entrega; regras em `lib/kids/chef.ts`) e `/kids/sneak` (Shadow Sneak: os botões
são verbos e o guarda avisa em inglês; `lib/kids/sneak.ts`, teste joga as 15 salas). Release
`20261128T232324Z`. **The Forgotten Realms** (`/realms`, `components/realms/`, `lib/realms/`): RPG em inglês
só para aluno matriculado, entrada por link pessoal `?t=` gerado no cartão do professor
(`realm_issue_link`; banco guarda só o hash; aluno inativo não entra; gerar de novo revoga o anterior), save
em `private.realm_saves` com versão esperada (`realm_session`/`realm_save`, anônimas e na auditoria de
SECDEF). Sakura Valley, WISE (lobo-guia) e Elder Rowan (lobo), 3 Wisplings, 5 missões A1 + 2 A2 + Ponte de
Cristal (versão solo com o WISE), chat só de frases prontas, modo professor `?mode=teacher` (sem salvar).
`lib/realms/realms.test.ts` joga as 8 missões. Migration `20261129010000`, teste
`forgotten_realms_link_e_save.sql`. Release `20261129T015016Z`. ⚠️ **Multiplayer ainda não existe** (decisão:
servidor próprio na VPS, salas privadas de 2). ⚠️ Revisar LGPD de dados de criança com o jurídico antes de
abrir para todos. ⚠️ A direção ainda não tem botão para gerar o link (a RPC aceita SCHOOL_ADMIN).

### 28/11/2026 — iZolve Kids: jogo de inglês para crianças durante a aula no Meet

Página pública `/kids?nivel=1..5` (sem login, `components/kids/`, regra pura em `lib/kids/` com teste). A
criança escreve o primeiro nome e o WISE (lobo original, SVG no código) a cumprimenta pelo nome com voz do
navegador + legenda. Aula de 30 min gerada por `buildLesson` (15 etapas, mecânica nunca repetida em
seguida, estruturas-foco revisitadas em mecânicas diferentes, momento do professor em cada etapa); 506
desafios por moldes fechados (`lib/kids/content.ts`); domínio por habilidade em `lib/kids/mastery.ts`
(nunca por um acerto, apoio pesa, tempo não conta). Botão "Teacher" no jogo: nível, objetivos, português,
modo conversa, volumes, voz, pronúncia do nome, desafio-relâmpago. Cartão com o link em Aulas de Hoje
(`KidsLinkCard`), tour `2026-11-28-izolve-kids`. ⚠️ Progresso só no `localStorage` do aparelho (sem
vínculo com a ficha do aluno); professor e criança não sincronizam entre dois aparelhos; voz é a do
navegador (o `wolfie-tts` exige aluno logado); o jogo não detecta o áudio do Meet. No ar no release
`20261128T210545Z-3f15c2e3e02e` (commit `57314578`); rollback pelo backup desse release.

### 27/11/2026 — Escola assina o termo sozinha; nada sai para número de outra instância

Decisão do Vinícius: "não precisa da escola assinar o termo; se aluno e professor assinaram, já é matrícula
fechada". Escola com linha em `private.student_term_school_auto_sign` (só a Wise Wolf, signatário = Diretor
Wise Wolf): quando o professor assina, a escola assina no mesmo instante (evento `SCHOOL_SIGNED_AUTO`), nenhum
link nem lembrete sai para a escola e ela não conta como pendência (`student_term_phase`,
`student_term_school_pending_count`, aviso de termo parado). Remendos por âncora em `teacher_student_terms`,
`student_term_issue_link` e `student_term_link_reminders`: quem recriar mantém `school_auto_signer`.
Motivo: o celular de assinatura da escola era o da **motofix-master**: 12 links de termo caíram na atendente
da MotoFix (o contato foi apagado; backup `private.bkp_term_signature_contacts_20261127`). Trava nova em
`_shared/evolution-send.ts` (`crossInstanceGuard`): envio automático para o número de OUTRA instância do
servidor Evolution é recusado (`blockedCrossInstance`), exceto `private.whatsapp_cross_instance_allowlist`
(o responsável de um aluno usa o mesmo chip da motofix-demo; direção confirmou). Lista do servidor
indisponível não bloqueia; exceção indisponível bloqueia. Senders com `fetch` direto não passam por ela.
Do lado da MotoFix (banco `motofix`, motofix-vps): cliente "Vinicius Saldanha" da MotoFix-DEMO com o número
do Financeiro ficou com `whatsapp_opt_out_at`, e o telefone da oficina "Saldanha o" (o mesmo número) foi
esvaziado (backups `bkp_20261127_mistura_wisewolf_*`). Migration `20261127030000`, teste
`escola_assina_sozinha_o_termo.sql`.

### 27/11/2026 — Link do termo para o professor sai na hora, a qualquer hora

Decisão do Vinícius: fechada a matrícula e assinado o contrato, o link do termo por aluno vai NA HORA
para o professor, mesmo depois das 21h. Antes esperava a janela 8h–21h (`private.student_term_send_at`):
J. B. (21h04) e M. R. (21h59) ficaram para as 8h do dia seguinte. Agora
`private.student_term_link_send_at(signer, lembrete)`: professor e não lembrete = `now()`; escola e
lembretes seguem a janela. Remendo por âncora em `private.student_term_issue_link` (migration
`20261127020000`, reexecutável, recusa se a âncora sumir). ⚠️ Quem recriar `student_term_issue_link` mantém
`student_term_link_send_at(p_signer,p_reminder)` no `scheduled_for`/`next_attempt_at`.

### 27/11/2026 — Régua de cobrança por atraso e contrato do aluno v4 (pausa por inadimplência)

Decisão do Vinícius. **Contrato v4** (só contratos novos; `tenant_contract_terms` da Wise Wolf 3 → 4,
migration `20261127010000`): Cláusula 10 — Da Inadimplência e da Pausa das Aulas (pausa a partir do 7º
dia útil após o vencimento com aviso; horário e professor reservados 15 dias e depois liberados; aula não
dada na pausa sem reposição; após 30 dias, rescisão por inadimplência com multa da Cláusula 6 e
negativação depois de comunicação escrita; acordo cumprido suspende). Foro vira a 11. Avulso não traz.
Quem assinou v1–v3 não muda. ⚠️ Recomendado revisar com advogado. **Cobrança diária**
(`notify-payment-due/daily.ts`): deixa de sair todo dia — só nos dias 1, 3, 5, 7, 10, 14 de atraso, de 7
em 7 depois, e no dia em que a pausa passa a valer (`collectionSendsToday`; vale para WhatsApp e e-mail).
Texto por estágio (`collectionStage`): LEMBRETE (até 3 dias) · AVISO (antes do 7º dia útil, com a data) ·
PAUSA (já pode pausar) · FINAL (> 30 dias). A pausa está na Cláusula 3 de TODOS os contratos ("7º dia útil
... suspender"); "ficar sem o seu professor" e negativação só para quem tem aceite STUDENT ≥ 4 em
`contract_terms_acceptances` (`studentContractVersion`; leitura falhou = texto antigo). 7º dia útil =
seg–sex sem os feriados nacionais de data fixa (Paixão não entra). A pausa das aulas continua manual
(direção, pausa oficial). ⚠️ `supabase/tests/feriados_e_recesso_remunerados.sql` (fora do release) já
falhava antes: o texto do aviso `recesso-2026` foi reescrito em produção e o teste espera o antigo.

### 27/11/2026 — Transcrições para o professor planejar a próxima aula

Menu do professor → **Transcrições** (`components/LessonTranscripts.tsx`) e botão **Última aula** em Aulas
de Hoje (`lib/transcriptIntent.ts`, abre a aula mais recente do aluno). Cada aula tem o título
`Teacher <primeiro nome> · <aluno> · <dia> dd/mm/aaaa às hh:mm` (`private.lesson_transcript_title`).
RPCs `my_lesson_transcripts(aluno, limite)` e `get_lesson_transcript(sessão)` (migration
`20261126070000`): mesma régua do `v_raw` de `google_meet_backend` — o professor que DEU a aula, a
coordenação e a direção — e nunca aula barrada (`lesson_session_documentation_blocked`); leitura em
`google_meet_access_events` (`READ_LESSON_TRANSCRIPT`). O detalhe traz resumo (aprovado, ou rascunho
marcado), transcrição, anotações do Google, onde parou no material e o nível da última avaliação.
**Planejar com minha IA** (`lib/lessonPlanningPack.ts`, com teste): pacote pronto para colar na IA do
professor SEM dado pessoal — nomes do aluno, do professor e de quem fala (o Google usa o nome da conta
Google, ex. um apelido da conta; rótulo que fala 2+ vezes ou entre colchetes) trocados por
Aluno/Professor/Participante, ignorando acento; sem e-mail, link, telefone e números de 6+ dígitos;
transcrição limitada a 18 mil caracteres (o fim). Conferido em 60 transcrições reais: nenhum nome nem
contato sobrou. ⚠️ Nunca mande a transcrição original por WhatsApp/e-mail (termo v3: só com login; cópia
fora não é apagada em 90 dias nem a pedido). **Preparar aula na plataforma** usa o Planner de sempre
(`setPlannerIntent`). Tour `2026-11-27-transcricoes-para-planejar`. Teste `transcricoes_para_o_professor.sql`.

### 26/11/2026 — Cartão recusado não trava mais a matrícula

Caso K.: o Asaas recusou o cartão (HTTP 400, nada criado) e a tentativa ficou FAILED; a reserva
durável aceita um envio por linha, então a matrícula nunca mais cobrava. Na 2ª tentativa outra trava:
o cliente já criado voltou com telefone/CEP em outro formato, a impressão do pacote mudou e a reserva
pediu revisão (`customer_creation_requires_review`). Correções: (1) `sync-student-asaas` reaproveita
o cliente quando a tentativa anterior da MESMA chave criou exatamente ele (mesmo id e referência;
identidade já conferida no Asaas por id/referência/CPF) — `reusable-customer.ts`, com teste; não
mexe na reserva das outras funções. (2) `reopen_rejected_asaas_creation` (só service_role, migration
`20261126060000`) reabre SÓ recusa definitiva: FAILED, sem id no Asaas, HTTP 4xx exceto 408/409/425/429;
arquiva a tentativa e a trava do período de cobrança em `private.asaas_rejected_creation_archive` e
resolve o alerta. `create-asaas-subscription` chama antes de cada criação. (3) O motivo da recusa do
Asaas fica em `last_error` (`provider_subscription_creation_rejected | código: descrição`, números
longos mascarados). Teste `cobranca_recusada_permite_nova_tentativa.sql`. A matrícula da aluna foi
destravada à mão antes (backup `/opt/wisewolf/backups/klariane-matricula-20261126`).

### 26/11/2026 — Biblioteca da escola em cartões, com capa

Gestão Pedagógica → Biblioteca agora é `components/SchoolMaterialsBrowser.tsx` (regra pura em
`lib/schoolLibrary.ts`, com teste): cartões com a capa da 1ª página, busca sem acento, nível,
nicho, tipo, ordem (nível A1→C2 com título em ordem natural, título, mais recentes) e páginas de
12/24/48. Cópias do mesmo material (título + nível + nicho) viram um cartão com a aprovada mais
nova; as outras ficam no "+N" (editar/excluir). "Livro" de uma parte só é cartão de material;
livro com 2+ partes é um cartão que abre as partes. O Hub e a visão do aluno continuam no
`MaterialsLibrary` (teste do Hub depende dos três modos dele). Contadores do topo usam a mesma
conta (eram 182 materiais e 273 "livros"; são 76 materiais e 7 livros, 83 cartões). O erro do 1º print (campo
Livro vazando sobre a lista) era `select` com `flex-1` sem `min-w-0`: o título mais longo esticava
a coluna. Medido: o agente de conteúdo publicou quase tudo duas vezes (22/11 e 24/11); nada foi
apagado, a tela junta. Capa: coluna `pedagogical_materials.cover_path` + bucket privado
`material-covers` (`<tenant>/<id>.webp`, leitura pela escola, escrita só serviço), migration
`20261126050000`. Gerar: `scripts/ops/material-covers.sh` (Mac, poppler + imagemagick; chave só na
VPS). ⚠️ Material novo NÃO ganha capa sozinho: rode o script; sem capa a tela mostra o ícone.
Dados corrigidos à mão (backup `/opt/wisewolf/backups/biblioteca-reorganizada-20261126/`): BOOK B1
P-2/P-3 do nicho "B1" para Geral; EXPERIMENTAL A1 A2 e C1 C2 fora do "livro" EXPERIMENTAIS (A1),
que foi apagado; nichos CONVERSATION e VOCABULARY criados (apareciam crus), TRIAL_CLASS = "Aula
experimental", e os nichos B1, EXPERIMENTAL_A1_A2 e EXPERIMENTAL_B1B2 (nível no nicho, sem uso)
removidos. Tour `2026-11-26-zzz-biblioteca-em-cartoes`.

### 26/11/2026 — Material da aula, lançamento mais rápido e resumo do Meet na hora

Caso: na troca dos alunos da Teacher Bruna ninguém sabia em que livro/parte cada um parou (o sistema só
guardava assunto e lição). Agora o lançamento (`ClassLogForm`) tem "Material da aula": livro da biblioteca ou
escrito + onde parou (unidade/página). Grava em `public.class_log_materials` (uma linha por `class_log`, só por
RPC: `save_class_log_materials`, chamada DEPOIS de `log_teacher_classes` com os ids devolvidos — falha no
material não desfaz a aula). `last_class_materials(uuid[])` (quem lê o dossiê) devolve onde cada aluno parou:
pré-preenche o próximo lançamento, aparece no dossiê ("Onde parou no material") e vai no aviso ao professor
novo da troca (`teacher_transfer_applied_notify_teachers`, linha "📘 Parou em"). O resumo da IA ganhou
`material_reference` (prompt `meet-pedagogical-v3`), sugerido no campo "Onde parou". Tela: resultado em botões
de um toque e "Todas ocorreram". Resumo mais rápido: medido em 30 dias, o 1º rascunho saía ~15 min depois do
fim (p90 70 min) porque `wisewolf-meet-document-sync` rodava a cada 15 min: agora a cada 5. Quem lança logo
depois da aula vê "Buscar o resumo agora" (`get_class_log_meet_drafts` devolve `status: PENDING` com a sessão;
edge `google-meet` ação `summary_now` = sincroniza a sessão + gera o rascunho pelas regras da fila — aceite,
teto, sem pagar duas vezes). O Google ainda leva alguns minutos para entregar a transcrição depois que a
reunião termina; isso não depende de nós. Migration `20261126030000`, teste `material_da_aula.sql`
(`meet_class_log_suggestions.sql` passou a esperar PENDING sem resumo), tours `2026-11-26-material-*`.

### 26/11/2026 — Troca de professor com os mesmos horários só avisa a família

Decisão da direção: a família não confirma uma agenda que não mudou. Termo de troca (TRANSFER) cuja
agenda proposta é igual à agenda fixa atual do aluno com o professor anterior
(`private.student_term_same_schedule`) nasce com a família dispensada (gatilho BEFORE INSERT,
`family_confirmation.kind = SAME_SCHEDULE_NOTICE`), executa com escola + professor e, ao executar, a família
recebe só um aviso (`student-term:<id>:same-schedule-notice`; silenciar com
`app.student_term_family_notice_silent = on` quando a direção avisa por conta própria). Agenda nova
(matrícula, dia/horário diferente, aula com data) segue pedindo a confirmação pelo link. Defeito corrigido
junto: com a família confirmando pelo link (age como o aluno), aplicar a troca era recusado por
`protect_student_sensitive_profile_fields` e a troca ficava PENDING; a aplicação agora roda sem a identidade
da requisição. Migration `20261126010000`, teste `troca_com_mesma_agenda_so_avisa_a_familia.sql`.

### 25/11/2026 — Família confirma a agenda pelo WhatsApp e a troca se aplica sozinha

Caso Amábile: escola e Laís assinaram e a troca parou, porque a confirmação da família só existia no portal
(com login) e ninguém avisava. Agora (migration `20261125150000`): o professor assina → a família recebe link
pessoal `/aceitar-termo?t=` (signer `FAMILY` em `private.student_term_links`, telefone do aluno ou do
responsável se kids, `private.student_term_family_phone`), vê só aluno, professor, agenda e início (nunca valor
nem texto do termo) e confirma pela MESMA `teacher_student_terms('family_confirm')` agindo como o aluno; lembrete
em 24 h pela rotina de sempre. Termo de troca EXECUTED → transferência ACCEPTED e aplicada (já, ou pela rotina das
6h na data); saída do professor segue pelo gatilho dela. Troca APPLIED → aviso ao professor anterior e ao novo
(`teacher-transfer:<id>:applied:from|to`). Teste `familia_confirma_agenda_por_link.sql`; tour
`2026-11-25-familia-confirma-pelo-whatsapp`.

### 25/11/2026 — Contrato geral obrigatório para professor novo

Professor criado direto pela direção (Gestão Profs → Novo Professor, `create-teacher-account`) nasce sem
contrato e só via uma faixa no Início; o Teacher Daniel (sem MEI, exceção da direção) navegava sem assinar.
`TeacherContractGate` (App, depois do pop-up do Google e antes do termo por aluno): conta criada a partir de
25/11/2026 (`private.teacher_contract_gate_since`), sem `contract_accepted` e sem dispensa abre pop-up
obrigatório; primeiro CPF/RG/nascimento/endereço (`save_my_teacher_contract_identity`, só enquanto não
assinou), depois o `TeacherContractAccept mandatory` (com "Sou autônomo, sem CNPJ" → v2 PF). Só "Sair da
conta" fecha. Contas antigas (Débora) seguem pela faixa; Mateus tem dispensa. Falha de leitura não prende.
Migration `20261125140000`, teste `contrato_obrigatorio_do_professor.sql`. ⚠️ O convite (`register-teacher`)
ainda exige CNPJ com o contrato v3: professor sem MEI entra pelo cadastro direto + este pop-up.

### 25/11/2026 — Saída do professor: alunos repassados a quem tem os horários livres e multa calculada

Caso da Teacher Bruna (avisou em 25/11 que saía em 27/11). Ficha do professor (Gestão Profs) → aba **Saída**
(`components/TeacherDeparturePanel.tsx`): direção informa quando o aviso chegou e o último dia, vê cada aluno com os
horários fixos, quem tem TODOS livres (`private.transfer_slot_available`, a mesma régua da transferência) e a multa.
"Abrir para os professores" (`open_teacher_departure`) avisa por WhatsApp quem cabe; no Início do professor aparece
**Alunos disponíveis** (`StudentOpportunitiesBoard`, RPCs `my_departure_offers`/`claim_departure_offer`, só primeiro
nome + inicial antes do aceite). Primeiro que aceita leva, sem aula experimental (a primeira aula é a de conhecimento).
O aceite chama a MESMA `admin_schedule_student_transfer` agindo como a direção (`trial_closing_act_as` com
`management_group_default_actor`): histórico preservado; com termo por aluno a troca fica PENDING e o gatilho
`zz_departure_apply_on_term_executed` aplica sozinho quando o termo vira EXECUTED e avisa a família. Direção também
atribui direto (`assign_departure_offer`). Aluno com financeiro suspenso aparece "precisa de decisão" e não é oferecido.
**Multa só calculada, nunca cobrada** (`private.teacher_departure_penalty`): contrato geral 6.4 (v1/v2) ou 6.5 (v3) =
média dos até 3 fechamentos anteriores ao mês do aviso × dias não cumpridos ÷ 30; termo modelo ≥ 2 (cláusula 5.2) = 2
meses do aluno (sem mês completo: referência × aulas/semana × 8,6), e esse aluno sai da base do contrato geral. Mostra o
crédito a receber (fechamentos não pagos + mês corrente) para compensar por acordo escrito. Bruna: R$ 290,11 + R$ 275,20
= R$ 565,31, crédito R$ 695,50. O mural de julho (`open_reallocation_for_teacher`/`claim_student_opportunity`, 0 usos,
reescrevia os agendamentos antigos) ficou sem EXECUTE. Migration `20261125120000`, teste `saida_do_professor.sql`.
Aluno com troca já marcada saindo do professor (transferência PENDING/ACCEPTED) não é oferecido nem aceito
(`20261125130000`, marcador `troca_ja_marcada`). Publicado em 25/11 (releases `20261125T154352Z` e `20261125T162348Z`).
⚠️ O release da `main` estava travado por dívidas de 22–23/11, corrigidas aqui: 6 functions fora do `deno fmt`,
`tutor-brand.test.ts` no bloco sem `--allow-read`, conferências do Hub logado (sitemap sem `saas-escolar`, canonical de
professores em `wisewolflanguage.com.br/para-professores`), `aviso_do_numero_financeiro.sql` sem envelope
`begin;`/`rollback;`, relatório de feriados (usa `\pset`) fora da suíte e `wolfie_standalone_subscriptions.sql`
(teste do Hub agora é `PROFESSOR_PRO`). Antes de outro release, rodar os testes SQL um a um na VPS poupa tentativas.
### 30/11/2026 — Treinamento lançado pela direção aparece nas aulas (migration 20261130130000)

- **Caso:** o Vinícius lançou o treinamento que o Teacher Mateus deu ao Teacher Daniel em "Lançamento manual no repasse"
  (`closing_adjustments` `66b395ee`, R$ 16,00, "TREINAMENTO", 30/11 00:38 UTC). Gravou uma vez e entrou na prévia e no
  financeiro do Mateus (R$ 1.032,00 = 127 aulas + 16), mas ajuste em reais **não é aula**: não aparece na agenda nem no
  histórico. O convite do treinamento (`teacher_training_sessions` `aaecce15`, 25/11 21:00) ficou PENDING porque o Daniel
  não aceitou pelo link, então não houve appointment nem `class_log`. O mesmo ajuste de R$ 8,00 do Daniel (trainee,
  `08dee9f2`) ficou como estava.
- **Correção:** Baixa manual de aulas ganhou o tipo `TREINAMENTO` ("Treinamento dado"): `class_log` subtype
  `TREINAMENTO` do professor que treinou, nome de quem foi treinado em `guest_name` (aluno é recusado:
  `treinamento_sem_nome`). `v_payable_class_logs` já paga R$ 16,00 a quem é `is_trainer`; os outros recebem a própria
  tarifa (ou `rate_override`). Mesmo nome + dia + tipo é recusado (`ja_lancado_para_esta_pessoa`). Remendo por âncora em
  `create_manual_lesson_entry` (idempotente). No `AjusteRepasseModal`, motivo com "treinament" mostra o aviso de que o
  ajuste não aparece nas aulas e aponta para a baixa manual.
- **Dados do Mateus:** baixa `TREINAMENTO` 25/11 21:00 (Daniel) e o ajuste `66b395ee` removido pela própria
  `set_closing_adjustment`: continua UM repasse de R$ 16,00 (total do mês igual). Sessão `aaecce15` → COMPLETED com o
  `class_log`. Nenhum aviso (fila e pg_net sem linhas novas).
- **Teste:** `supabase/tests/baixa_manual_treinamento.sql` (trainer R$ 16, folha e relatório; duplicado recusado; aluno
  recusado; não trainer na própria tarifa; tipos antigos; sem aviso; cancelar tira o valor). `baixa_manual_de_aulas.sql`
  continua passando.
- **No ar:** só o banco (migration numa transação como supabase_admin + marcador em `.migration-checksums`). A opção
  "Treinamento dado" na tela e o aviso do ajuste são front: entram no próximo release completo.

### 30/11/2026 — Troca de professor aplica sozinha depois do termo assinado (migration 20261130120000)

- **Por quê:** a troca da Milena (Bruna → Daniel, `b056b477`) ficou PENDING de 26/11 a 30/11 com o termo já
  EXECUTED. O gatilho `zz_student_term_apply_transfer` tentava aceitar e aplicar, mas engolia o erro num WARNING (e o
  banco só registra FATAL): ninguém soube. E o aviso "Tudo assinado" ao novo professor saía com a agenda em branco
  ("📅 , a partir de"): a função de agenda do termo (`day`/`time`) recebia os horários da troca (`day_of_week`/`time_slot`).
- **Agora (pedido do Vinícius, "tudo no automático depois de assinado o termo"):** `private.teacher_transfer_auto_apply(troca,
  origem)` é a regra única e idempotente: exige o termo da troca EXECUTED (escola + novo professor; família só quando o
  fluxo do termo pede), aceita e aplica com a mesma `apply_teacher_transfer` da aplicação manual (vínculo, aulas fixas
  recriadas com o novo professor, histórico intacto). Data futura fica ACCEPTED e a rotina diária aplica no dia.
  `audit_logs`: `teacher_transfer_auto_applied` / `_auto_accepted` / `_auto_apply_failed` (um por motivo). Falhou
  (conflito de agenda, termo que deixou de valer, aluno mudou): nada é aplicado e o grupo da gestão
  (`notify_management_group`) recebe UM aviso por motivo, chave `teacher-transfer:<id>:auto-apply-failed:<md5>`.
  O gatilho do termo chama a regra; a varredura `wisewolf-teacher-transfer-auto-apply` (min 41, de hora em hora) pega
  troca PENDING com termo executado que o gatilho não aplicou. Agenda do aviso: `private.teacher_transfer_agenda_text`
  ("terças e quintas às 10:00"), remendo por âncora em `teacher_transfer_applied_notify_teachers`.
- **Fora, de propósito:** mudar a data de início da troca invalida o termo já assinado
  (`student_term_source_valid` compara `cutover_date` com `starts_on`): a data está no texto assinado. Para mudar a
  data, reemitir o termo. No caso da Milena, só as aulas novas começaram em 30/11 (`bookings.start_date`).
- **Teste:** `supabase/tests/troca_de_professor_aplica_apos_termo.sql` (todos assinam → APPLIED; falta assinatura →
  PENDING; dupla execução; conflito → não aplica, 1 registro e 1 aviso, aplica depois de resolvido).
  ⚠️ `termo_individual_por_link.sql` já falhava antes desta mudança (com e sem ela): depende da hora ("link fora do
  horario de envio") e de uuid aleatório com "777" ("mensagem com valor do aluno"). Precisa de conserto próprio.
- **No ar (30/11 00:35 UTC):** migration numa transação (supabase_admin) e marcada em `.migration-checksums`; sem
  edge function nem front. Nenhuma troca PENDING/ACCEPTED no momento (a 1ª varredura não aplicou nada).
- **Rollback:** `/opt/wisewolf/backup-troca-aplica-apos-termo-20261130T003446Z/rollback.sh` (devolve as 2 funções
  antigas, tira o cron, apaga as 4 funções novas e o marcador). Esquema anterior em `schema-before.dump`.

### 30/11/2026 — Hub: preços novos no ar (Professor R$ 79, Escola R$ 249, Master R$ 597; anual −20%) — só banco

- **Decisão do Vinícius (via Chefe, 30/11):** Professor (code `PROFESSOR_PRO`, nome "Pro"→"Professor") R$ 79; Escola R$ 249;
  Master (code `INSTITUTIONAL`, nome "Institucional"→"Master", continua **venda assistida**: `sales_assisted`, audiência
  INSTITUTION, sem checkout próprio) R$ 597. Anual = 12× o mensal com `hub_settings('default').metadata.annual_discount_pct`
  = **20** → 758,40 / 2.390,40 / 5.731,20. Limites e codes iguais. 0 assinantes pagantes no dia (ninguém perde preço; o valor
  de assinatura existente vive no Asaas). Parcelamento 12× **desligado** (`card_installments.enabled=false`, falta a taxa).
- **Banco (migration `20261130250000_hub_precos_anual.sql`, sha256 `c11fbd36…`):** `private.hub_annual_price`, gatilhos
  `hub_plans_derive_yearly` (plano com `metadata.yearly_from_discount`) e `hub_settings_rederive_yearly` (mudou o %, os
  anuais acompanham). Reaplica nome/preço/recursos mesmo se `20260725220714` e `20261122220000` rodarem de novo (testado
  em transação). Teste `supabase/tests/hub_precos_anual.sql`. ⚠️ Versão era `20261130150000`, que colidia com
  `20261130150000_financeiro_custos_avulsos_e_premissas.sql` do Plataforma: renomeada antes de entrar na branch de produção.
- **No ar (30/11 17:59 UTC, só banco, avisado o Plataforma):** aplicada como supabase_admin numa transação + marcador
  `releases/.migration-checksums/20261130250000-c11fbd36….sha256`. Front e funções NÃO mudaram: o checkout cobra
  `hub_plans.price_monthly/price_yearly` do banco (create-hub-checkout); a vitrine atual lê os mesmos campos. O front da
  branch (alternador Mensal | Anual, parcelas) entra num release do Plataforma, com o arquivo da migration idêntico.
- **Backup:** `/opt/wisewolf/backup-hub-precos-20261130T175914Z/` (`hub_plans_settings_entitlements.data.sql`, `hub_plans.tsv`,
  `hub_settings.tsv`). **Rollback:** `update hub_plans set price_monthly=59, name='Pro' where code='PROFESSOR_PRO';`
  `update hub_plans set price_monthly=199 where code='PROFESSOR_ESCOLA'; update hub_plans set price_monthly=397,
  name='Institucional' where code='INSTITUTIONAL';` + `update hub_plans set metadata = metadata - 'yearly_from_discount'`
  nos 3 e `price_yearly` 590/1990/3970 + features do `.tsv`; `drop trigger hub_settings_rederive_yearly on hub_settings;
  drop trigger hub_plans_derive_yearly on hub_plans;` + `metadata - 'annual_discount_pct' - 'card_installments'` no
  hub_settings + apagar o marcador `20261130250000-*.sha256`.
- **Comissão de afiliado (decisão de 30/11, ainda não construída):** 30% recorrente nos **12 primeiros meses** de cada
  indicado, sobre o valor sem juros (`hubCommissionBase`); no anual, 30% do ano, pago uma vez quando o cliente pagar.
- **Staging do front de preços:** `https://staging-hub-precos-wisewolf.179-236-255-4.sslip.io/hub/` (prévia com
  `VITE_HUB_PRICING_PREVIEW=true`). Remover: `docker rm -f wisewolf-staging-hub-precos && rm -rf
  /opt/wisewolf/staging-hub-precos` + bloco do Caddyfile, validate + reload.

### 30/11/2026 — Hub: instalação guiada, alunos e cobrança por Pix do professor — SÓ STAGING (feat/hub-instalacao-guiada)

- **Pedido urgente do Vinícius (via Chefe, demo de 30/11 às 16h BRT):** assistente de 5 passos (perfil, alunos, como recebe,
  WhatsApp "em breve", pronto → gerar a primeira aula) com progresso, checklist e retomada; reabre no menu "Configuração
  guiada". Cadastro do aluno (nome, WhatsApp, e-mail, responsável se menor, nível, objetivo, mensalidade, vencimento,
  dias/horários). "Alunos" → "Cobranças do mês": gerar as do mês, pendente/pago/atrasado, marcar pago, copiar mensagem.
- **Pix real:** `components/hub/teacher/pix.ts` monta o BR Code estático (EMV, `br.gov.bcb.pix`, valor, txid aluno+mês,
  CRC16-CCITT-FALSE); teste bate com o exemplo do Manual do Pix do BCB (CRC 1D3D). QR por `teacher/vendor/qrcode-generator.js`
  (qrcode-generator 2.0.4, MIT, vendorizado). E2E no staging: QR lido pelo jsQR = copia e cola, CRC e campos conferidos.
- **Limites (de propósito, para não tocar produção):** tudo atrás de `VITE_HUB_TEACHER_OPS=true` (build de produção não
  muda). Dados ficam no `localStorage` do navegador (`ww-hub-teacher-ops:v1:<conta>`). Asaas do professor (chave
  criptografada no servidor + validação só de leitura), job mensal e WhatsApp = próxima etapa, ditos na tela. Conta demo
  (`@hub-demo…`) nasce com 3 alunos fictícios.
- **Staging:** `https://staging-hub-instalacao-wisewolf.179-236-255-4.sslip.io/hub/`, container `wisewolf-staging-hub-instalacao`
  (nginx 64 MB/0,25 CPU), `/opt/wisewolf/staging-hub-instalacao`, bloco no Caddy (backup
  `/opt/wisewolf/backups/caddy-staging-hub-instalacao-20261130T170737Z/`). **Remover:** `docker rm -f
  wisewolf-staging-hub-instalacao && rm -rf /opt/wisewolf/staging-hub-instalacao`, apagar o bloco do Caddyfile, validate +
  reload. Prints: `/data/OpenBot/Shared/wisewolf/hub/instalacao-guiada-staging/`.

### 30/11/2026 — Hub "Estúdio": redesenho (direção B, cores da logo) nas telas reais — SÓ STAGING (feat/hub-studio)

- **Aprovado pelo Vinícius (via Chefe):** estrutura da direção B com a paleta da logo oficial — vermelho do W `#CC213B`
  (oklch 0.547 0.202 20.3) como CTA, marinho `#000066` (oklch 0.231 0.160 264.1) como base dos fundos, branco; erro em
  matiz 40 (≠ vermelho da marca), sucesso 155, alerta 85. Valores extraídos de `wisewolf-institucional/public/logo*.{png,webp}`.
  AA conferido (texto 18:1; branco no botão 5,5:1; vermelho como texto só no tom claro oklch 0.72 0.16 20.3, 7,4:1).
- **Código:** `components/hub/studio/` — `studio.css` (tokens `--hs-*` em OKLCH no escopo `.hub-studio`; as telas antigas
  herdam por `--brand-*`/`--tenant-primary-rgb`; white label troca `--hs-brand-*`/`--hs-logo`), `HubShelf` (estante 3D em
  CSS, livro abrindo em diálogo), `covers.ts` (arte do Codex por coleção×nível + 10 variações por código; teste garante
  nenhuma capa repetida na mesma prateleira), `HubStudioOverview` (painel: o que fazer hoje com dados reais, uso do plano,
  alunos, últimas aulas), `HubNextLesson` (caminho único do Educador IA, seção 9 do plano), `HubStudioLogin` (login com o
  `HubAuthDialog` inline + Google), `HubBrandMark` (logo oficial: `public/assets/brand/wise-wolf-logo-{light,ink}-20261130.webp`).
  Capas em `public/assets/hub/capas/` (28 WebP, fora do precache do PWA). Tudo atrás de `VITE_HUB_STUDIO=true`; sem a flag o
  Hub fica como está. Inclui o merge de `feat/hub-instalacao-guiada` ("Alunos" = Na plataforma + Cadastro e cobranças).
- **Staging:** `https://staging-hub-studio-wisewolf.179-236-255-4.sslip.io/hub/` (build com `VITE_HUB_STUDIO=true` e
  `VITE_HUB_TEACHER_OPS=true`), container `wisewolf-staging-hub-studio`, `/opt/wisewolf/staging-hub-studio`, bloco no Caddy
  (backup `/opt/wisewolf/backups/caddy-staging-hub-studio-20261130T174934Z/`). **Remover:** `docker rm -f
  wisewolf-staging-hub-studio && rm -rf /opt/wisewolf/staging-hub-studio` + bloco do Caddyfile, validate + reload.
  Prints: `/data/OpenBot/Shared/wisewolf/hub/estudio-staging/`.

### 29/11/2026 — Professora em experiência (acesso temporário de professor, 30 dias)

- **O quê (Vinícius via Chefe):** a aluna Gabriela Lopes (também afiliada) experimenta o painel do professor antes
  de virar professora, sem CNPJ, remuneração, fechamento ou contrato. **Conta separada** (um papel por perfil; a de
  aluna e a de afiliada não mudam): `10a64c49-18db-4480-8a70-a0c2dfe1d710`, "Gabriela Lopes (experiência)",
  `status = 'Experiência'`, sem telefone nem `hourly_rate`. Vence 29/12/2026 23:59 BRT.
- **Marca e expiração:** `auth.users.raw_app_meta_data` `teacher_trial: true` + `teacher_trial_until`. Cron
  `wisewolf-teacher-trial-expiry` (min 23, de hora em hora) suspende perfil e membership e bane no Auth quem venceu;
  sem a membership ACTIVE o `active_tenant_role` volta nulo e a RLS corta na hora. Detalhes, prorrogar, efetivar e
  desfazer: `deploy/vps/one-shots/20261129-professora-em-experiencia.sql`.
- **Conferido com o token dela:** 0 alunos, 398 materiais, `dre_gerencial` 42501, sem pagamentos e fechamentos;
  `teacher_opportunity_recipient_eligible` = false. Como qualquer professor, lê nome/telefone/e-mail dos colegas.
- **Backup:** `/opt/wisewolf/backup-professora-experiencia-gabriela-20261129T170120Z/` (perfis das 2 contas antigas,
  memberships, `cron.job`).

### 24/11/2026 — Hub: 5 livros neutros redesenhados entram como versão nova; originais fora da vitrine

- **O quê (Vinícius via Chefe, msg f120ab12: «cada livro aprovado pelo Revisor entra no hub como versão nova; o antigo
  sai da vitrine sem ser apagado»):** 5 PDFs de `/data/OpenBot/Shared/wisewolf/conteudo/redesign-editorial/` (piloto-v4 e
  onda-01-v3, OK do Revisor) publicados pelo trilho normal: upload em `materials` com provenance, `pedagogical_materials`
  novo copiando metadados do original, prévia de 3 páginas separada, consentimento da diretora + 2ª aprovação
  (`hub_approve_commercial_publications`, audit_logs cita f120ab12), `sync-hub-material` 5/5. Executou o Plataforma
  05:26–05:28 UTC. Catálogo ativo: 21 → 24.
- **Original → material novo → item do Hub:** 2d605ea6 → daf8611d → b83947b2 · 58316b1c → 9d3ed3ec → 5f34285e ·
  078b5f5e → 33c9d73f → 8d5bad41 · c2f56c53 → d9a88d3d → 27275ff2 · 2192d5f7 → b4eb4d5f → ccc61434.
- **Originais:** opt-in false, item inativo; linhas e arquivos mantidos (escola segue APPROVED). Nenhuma atribuição,
  favorito ou link apontava para os itens antigos. ⚠️ Os itens do Hub (antigos e novos) não têm `collection_id`/`part_number`.
- **Rollback:** `/opt/wisewolf/backup-hub-5-neutros-20261124T052439Z/` (jsonl antes, approve.sql, withdraw.sql). Novos fora:
  como diretora, `hub_catalog_opt_in = false` nos 5 novos (o gatilho desativa o item). Originais de volta: opt-in + 2ª
  aprovação + `sync-hub-material`.

### 23/11/2026 (noite, 4) — Livros: conteúdo escrito e validado por nós; o Gamma só diagrama (gamma-book-generator)

- **O quê (pedido do Chefe 87c4e46c):** o `gamma-book-generator` escreve o livro em blocos (capa/abertura, unidades,
  revisão) com JSON estruturado por item (`book-content.ts`, `content-runner.ts`): Haiku escreve, Sonnet confere e
  corrige (severidade blocker/minor; 4ª tentativa poda o item marcado; até 6), o código valida com o validador comum
  `_shared/exercise-validator.ts` (mcq/gap/reorder/match/tf/transform/correct_error/open) e monta o gabarito. O Gamma
  recebe o texto pronto com `textMode: preserve`. Estado em `school_book_generations.content` (contém gabarito: nunca
  ao aluno), avanço de 1 passo por chamada do status com `content_lease_until`. `sourceNotes` (≤ 6000) no spec.
- **Revisão do lote T2 (20 livros, ~US$ 0,80 cada):** múltipla escolha com a certa girando de letra (`mcqOrder`, página
  e gabarito da mesma permutação); resposta-modelo nunca cortada (teto 1200, acima volta à IA); menos de 80% das
  palavras pedidas volta à IA; instrução em inglês em livro bilíngue volta à IA; saída cortada pelo teto de tokens
  repete com o dobro (até 16 mil). Revisor: 342/342 MCQ página × gabarito, 0 Bloqueia. Livros em
  `/data/OpenBot/Shared/wisewolf/conteudo/livros-motor-novo/`.
- **No ar (21:11 UTC):** migration `20261123140000` (aditiva: `content`, `content_lease_until`, `image_style`) marcada;
  `gamma-book-generator` (`338de0a5…`) + `_shared/exercise-validator.ts` (novo); `docker restart supabase-edge-functions`.
  Conferido: `action: credits` pelo token do bot = 200 (saldo Gamma 1.629 créditos em 23/11 — ⚠️ baixo).
  `release.sh`: validador e `hub-payment-processor.ts` registrados como `_shared` (estavam fora).
- **Rollback:** `/opt/wisewolf/backup-livros-motor-20261123T211111Z/` — copiar `functions/gamma-book-generator`, apagar
  `volumes/functions/_shared/exercise-validator.ts`, devolver `published-functions.md5`, `docker restart
  supabase-edge-functions`. Banco: as colunas podem ficar (livro sem `content` segue o fluxo antigo).
- **Correção 21:26 UTC (`24237f4`, Revisor Ok), achada no 1º livro real (TOEFL B1, job `6ea0e6d5`, falhou sem gastar
  Gamma):** o aviso de palavra extra do banco é do código (`Word bank (N extra)`; frase da IA sobre isso sai da
  instrução); na última tentativa o bloco segue sem os itens apontados; job FAILED devolve `failure` (bloco, tentativas,
  até 3 problemas; sem conteúdo nem gabarito). Rollback: pasta + md5 de
  `/opt/wisewolf/backup-livros-palavra-extra-20261123T212651Z/` + restart.

### 24/11/2026 — Feriado nacional e recesso: escola fechada, aula remunerada (feat/feriados-e-recesso)

- **Regra (Vinícius, 24/11):** feriado NACIONAL (`national_holidays`, Páscoa calculada) e recesso
  (`public.school_recess_periods`, configurável; Wise Wolf: 24/12/2026–01/01/2027, os dois dias) = sem aula para
  ninguém. Só escola com linha em `private.school_closure_settings` (nasce só a Wise Wolf, `effective_from` 24/11/2026:
  feriado passado não muda). Período de recesso que já começou não muda nem some (gatilho); novo só para o futuro.
- **Agenda:** `public.booking_schedule_on_date` virou embrulho de `private.booking_schedule_on_date_raw` (o corpo
  anterior, copiado da definição viva): em dia fechado devolve `valid=false` + `school_closed` (`HOLIDAY`/`RECESS`),
  mantendo dia e horário. Assim lembrete de 30 min, confirmação/link de auditoria, sala do Meet, pendentes do
  professor, cobertura e lançamento manual param sozinhos. ⚠️ Quem precisar da agenda "como era" (aviso D7/D1 do
  feriado, o próprio job) usa a crua. Remendos por âncora: `fill_class_log_occurrence_time` (×4, via
  `private.booking_schedule_for_class_log`), `national_holiday_recipients`, `get_teacher_closing_report_unchecked`
  (`feriados_remunerados`, fora de `faltas_aluno`), `get_teacher_activity_report` (`school_closed_paid`) e
  `lesson_history_rows` (categoria `HOLIDAY`). Quem recriar essas funções mantém os remendos.
- **Lançamento automático:** cron `wisewolf-school-closed-classes` (min 20) → `private.log_school_closed_classes()`:
  aula da agenda crua com aluno, 30 min depois do horário, vira `class_logs` `presence = 'SCHOOL_HOLIDAY'`,
  `subtype` `FERIADO`/`RECESSO`, APPROVED, `verification_status = 'SCHOOL_CLOSED'`, professor = quem dá a aula
  (cobertura confirmada vence). Olha 7 dias para trás; idempotente pelo único `(booking_id, class_date)`. Paga ao
  professor (`v_payable_class_logs`), conta como aula do período de TODOS os alunos (contrato antigo e novo, sem
  reposição nem abatimento), não é presença nem falta (sem resumo, trilha do Wolfie, reposição, cobrança). Só o job
  grava a marca (`trg_a_guard_school_closed_class_log`, flag local `wisewolf.school_closure_job`). Reposição,
  antecipação e experimental marcadas DE PROPÓSITO num dia fechado não são tocadas.
- **Tela:** `lib/schoolClosure.ts` — "Feriado (remunerada)" / "Recesso (remunerada)" em violeta nos relatórios do
  professor, fechamento, Financeiro, perfis e histórico. Tour `2026-11-24-zz-feriado-e-recesso-remunerados`.
- **Contrato do aluno v3** (só contratos NOVOS e rematrículas pela página): Cláusula 9 — Dos Feriados e do Recesso
  (aviso do recesso com 20 dias; aulas desses dias são parte regular do período, sem reposição nem abatimento), Foro
  na 10; avulso não traz. `tenant_contract_terms` da Wise Wolf (STUDENT) 2 → 3. Quem assinou v1/v2 não muda.
- **Aviso do recesso só por pop-up (Vinícius, 24/11): nada de WhatsApp nem e-mail.** `public.platform_notices` (escola,
  público STUDENT/TEACHER, título, texto, janela, `slug`) + `public.platform_notice_acknowledgements` (prova do "Entendi":
  usuário, papel, escola, data e hora; imutável por gatilho). RPCs `my_pending_platform_notices()` e
  `acknowledge_platform_notice(id)`; modal `components/PlatformNotice.tsx` (aluno e professor, depois do pop-up do feriado e
  da aula começando; falha ao gravar mantém o aviso com "Tentar de novo"). Recesso 2026: de 01/12/2026 00:00 a 02/01/2027
  (BRT). Reusar = linha nova na tabela. **WhatsApp do feriado nacional (D7/D1) desligado na Wise Wolf**
  (`national_holiday_notice_settings.whatsapp_enabled = false`, remendo em `queue_national_holiday_notices`); o pop-up do
  feriado continua. Religar: `update private.national_holiday_notice_settings set whatsapp_enabled = true where tenant_id =
  'school-wise-wolf';`.
- **Teste:** `supabase/tests/feriados_e_recesso_remunerados.sql` (25/12, recesso, contrato antigo × novo, professor
  com e sem aula, guardas, nenhuma mensagem/reposição/confirmação/trilha).
- **Rollback:** desligar sem desfazer nada: `update private.school_closure_settings set enabled = false where tenant_id
  = 'school-wise-wolf'; select cron.unschedule('wisewolf-school-closed-classes');` (a agenda volta a ser a crua na
  hora). Completo: `functions-before.sql` do backup `/opt/wisewolf/backup-feriados-recesso-<ts>/` com `psql -U
  supabase_admin`, `drop trigger trg_a_guard_school_closed_class_log on public.class_logs;`, contrato `update
  tenant_contract_terms set terms_version = 2 where tenant_id = 'school-wise-wolf' and contract_kind = 'STUDENT';`
  (aceite v3 já gravado fica). Avisos: `update public.platform_notices set active = false where slug = 'recesso-2026';`.
  Front: `cd /opt/wisewolf/frontend/src && mv dist dist.feriados && mv dist.prev22-feriados dist && cd .. && docker
  compose restart frontend`.
- **No ar (24/11, 04:29–04:30 UTC, Revisor Ok nas duas rodadas):** backup `/opt/wisewolf/backup-feriados-recesso-20261124T042841Z/`
  (`functions-before.sql` com as 7 funções remendadas, `tenant_contract_terms.tsv`, `national_holiday_notice_settings.tsv`,
  `cron-jobs.txt`, `frontend-dist.md5`, `migration.sql/.out`); front `index-BXPzIEsK.js` primeiro (56 arquivos fora de
  `assets/` iguais; `assets/` antigos mantidos), migration depois (uma transação, marcada em `.migration-checksums`).
  Conferido: 25/12 com 0 de 18 aulas válidas, contrato oferecido STUDENT 3, WhatsApp do feriado desligado, 0 na fila.
  Prints do pop-up (cópia temporária do aviso na `demo-escola`, apagada com a prova): `/data/OpenBot/Shared/wisewolf/feriados-recesso/prints/`.
  Custo medido do embrulho: +0,02 ms por leitura da agenda (1.792 leituras: 128 → 167 ms).

### 24/11/2026 — Wolfie: botão "Conversar em tempo real" e confirmação de fala (fix/wolfie-ao-vivo-confirmacao)

- **Erro 1 (aluna real, B1):** o início rápido abria a prática sem gravar o nível e o overlay do tutor só montava com
  `selectedLevel` → "Conversar em tempo real sobre este tema" não fazia nada. Agora o nível vem da seleção, da sessão
  ou do perfil (`WolfiePracticeFlow`). Vale também para o app avulso do Wolfie (mesmo componente).
- **Erro 2:** no ao vivo, "Falar novamente" era recusado e o aviso ficava atrás do modal. Agora descarta a fala (sem
  memória nem correção) e reabre o microfone; erro aparece dentro do modal com "Tentar de novo"; frase editável.
- **Regra de confirmação (`transcriptConfirmationDecision`, `wolfie-brain/factual-integrity.ts` + app):** dado
  pessoal (fato biográfico, e-mail, telefone, CPF) sempre confirma, sem envio automático; palavra que só abre a frase
  ("Ok, vamos lá") não conta como nome; confiança < 0,70 só para com 4+ palavras ou nome/número; 0,70–0,86 só com
  nome/número e envia sozinha em 5 s (não envia se as alternativas divergem); eco da instrução do ASR abre vazio.
  Medido em 118 falas ao vivo de 60 dias: 30 paravam, agora 18 (+4 em 5 s). Revisor: Ok (`c9cee04` + `1ef5fb5`).
- **No ar (01:05–01:07 UTC):** `wolfie-brain` (`index.ts` `733b3488…`, `factual-integrity.ts` `761396c5…` + teste;
  linha no `.published-functions.md5` = `7442f6f4…`), `docker restart supabase-edge-functions`; front do sistema
  `index-CDCDsiwv.js` (56 arquivos fora de `assets/` iguais; `assets/` antigos mantidos); app do Wolfie release
  `20261124T010455Z-wolfie-ao-vivo` (`index-C_YJaTZz.js`). E2E com o aluno do `demo-escola` (desktop e 390 px):
  prática gerada em 10,6 s e o botão abre o tutor. Prints: `/data/OpenBot/Shared/wisewolf/bugs/wolfie-2026-11-24/teste-producao/`.
- **Rollback:** backup `/opt/wisewolf/backup-wolfie-ao-vivo-20261124T010455Z/`. Função: `cp -a` da pasta
  `functions/wolfie-brain` do backup para `volumes/functions/` + devolver `published-functions.md5` em
  `/opt/wisewolf/releases/.published-functions.md5` + `docker restart supabase-edge-functions`. Sistema: `cd
  /opt/wisewolf/frontend/src && mv dist dist.wolfie-ao-vivo && mv dist.prev21-wolfie-ao-vivo dist && cd .. && docker
  compose restart frontend`. Wolfie: `cd /opt/wisewolf/wolfie-frontend && ln -sfn
  /opt/wisewolf/wolfie-frontend/releases/20261123T203636Z-wolfie-aviso-recebedor/dist current && echo
  20261123T203636Z-wolfie-aviso-recebedor > ACTIVE_RELEASE && docker compose up -d --force-recreate`.
- ⚠️ **Release completo travado por dívida anterior:** `lib/releaseSharedImports.test.ts` reprova desde a Fase 2/aviso
  do recebedor — `_shared/hub-payment-processor.ts`, `hub-tools.ts` e `safe-fetch.ts` faltam nas listas do `release.sh`.

### 23/11/2026 (noite, 3) — Recebedor (MEI) também no Wolfie avulso; gerador do Hub v4.2

- **Aviso do recebedor no Wolfie (decisão do Chefe/Vinícius, `8e4c33a`, Revisor Ok):** a mesma constante
  `_shared/hub-payment-processor.ts` aparece no app do Wolfie (`apps/wolfie-web/.../SubscribePage.tsx`: revisão antes de
  gerar, junto do QR e no rodapé; saiu "processada pelo Asaas") e na compra de minutos (`WolfieTopupModal`). E-mail de
  confirmação já tinha. Site: produto `wolfie` com `payeeNotice` (institucional `a7bdce2`, Dev Next.js). Termos do
  Wolfie (2026-08-03-v1) não mudaram.
- **No ar (20:35–20:38 UTC):** front do sistema `index-CeZsTFPJ.js` (56 arquivos fora de `assets/` iguais); app do
  Wolfie release `20261123T203636Z-wolfie-aviso-recebedor` (`index-PXJ9NTPT.js`, `current` → `.../20261123T203636Z-wolfie-aviso-recebedor/dist`, container recriado com
  `docker compose up -d --force-recreate`; só restart mantém a pasta antiga montada).
- **Rollback:** sistema: `cd /opt/wisewolf/frontend/src && mv dist dist.wolfie-aviso && mv dist.prev20-wolfie-aviso dist && cd .. &&
  docker compose restart frontend`. Wolfie: `cd /opt/wisewolf/wolfie-frontend && ln -sfn
  /opt/wisewolf/wolfie-frontend/releases/20261122T155909Z-hub-checkout/dist current && echo 20261122T155909Z-hub-checkout >
  ACTIVE_RELEASE && docker compose up -d --force-recreate`.
- **Gerador do Hub v4.2 (Dev Wise Wolf Hub, `7915976`, Revisor Ok):** a certa da múltipla escolha gira de letra. Só
  `pedagogical-content` (`a0bb6072…`), 20:34 UTC. Rollback: pasta + `published-functions.md5` de
  `/opt/wisewolf/backup-hub-gerador-v42-20261123T203413Z/` + `docker restart supabase-edge-functions`.

### 23/11/2026 (noite, 2) — Hub Fase 1 no ar: teste Pro sem cartão, Google, logo/Word, atividade por link/QR e correção por IA

- **O quê (pedido do Chefe d03e7683 + defeitos do E2E de 23/11):** teste **Pro de 7 dias sem cartão** (o claim dá
  `PROFESSOR_PRO` TRIALING; ao vencer, `expire_hub_trials_internal` dá `DISCOVERY` ACTIVE até 2099, `provider = internal`,
  metadata `hub_free_after_trial`); **entrar com Google** no `HubAuthDialog`; **logo do professor** (`hub_account_branding`,
  data URL ≤ 400 KB) no PDF e no **Word** (`hubExport.ts`, MHTML; só o logo vira anexo); **atividade por link/QR** sem
  cadastro (edge nova `hub-material-share`; banco guarda só o sha256 do token; 30 dias; 30 links vivos por material;
  aluno vê `hub_strip_answer_keys`); **correção** — fechadas por código, abertas pela IA em pt-BR, cota
  `educator_ai.correct` (Gratuito 30, Pro 600, Escola 2000, Institucional 5000/mês) **reservada antes da IA**
  (`hub_material_share_reserve_ai`, trava por conta, reserva de 5 min, liberada na falha); por link 20 envios/min e
  300/dia; modo do gabarito `after_submit` | `never` gravado na criação do link (`hub_material_share_create` de 4
  argumentos). No `never` a resposta-modelo não vai à IA e o aluno não recebe esperado, explicação nem frase corrigida;
  o professor vê tudo em "Ver respostas".
- **Defeitos do E2E:** aluno convidado tomava **403 no Wolfie** (perfil STUDENT sem escola; gatilho
  `hub_memberships_promote_tenantless` → NON_STUDENT, migration `190000`) e agora o Wolfie dele **abre na tarefa do
  professor** (`hub_learner_desk`: última tarefa aberta, recado e objetivo); **cartão no checkout do Hub** (iframe do
  formulário do site `https://wisewolflanguage.com.br/pagamento/cartao.html`; o site liberou o Hub no `frame-ancestors`,
  commit `550ede4` do institucional); "Para escolas" fora do menu do professor; `?cadastro=1` abre o cadastro direto
  (os "Criar conta grátis" do site apontam para lá); títulos crus da biblioteca com nome de vitrine (`hubDisplayTitle`);
  nenhum texto do checkout cita o Asaas.
- **No ar (19:47–19:52 UTC):** migrations `20261123150000`–`190000` (uma transação, marcadas em `.migration-checksums`);
  funções `hub-material-share` (nova, `7dd325e3…`) e `wolf-tutor-api` (`f1f259a6…`) no `.published-functions.md5`;
  front `index-DaTkBHa2.js` (56 arquivos fora de `assets/` iguais; `assets/` antigos mantidos). Revisor: 0 Bloqueia
  (2ª rodada). E2E em produção a 390 px: `/data/OpenBot/Shared/wisewolf/hub-fase1-20261123/`.
- **Rollback:** backup `/opt/wisewolf/backup-hub-fase1-20261123T194728Z/` (`postgres.dump`, `functions/wolf-tutor-api`,
  `published-functions.md5`, `migration-checksums.list`, `frontend-dist.md5`). Front: `cd /opt/wisewolf/frontend/src && mv
  dist dist.fase1 && mv dist.prev19-hub-fase1 dist && cd .. && docker compose restart frontend`. Funções: `rm -rf
  volumes/functions/hub-material-share`, copiar `functions/wolf-tutor-api` do backup, devolver o
  `published-functions.md5`, `docker restart supabase-edge-functions`. Banco (aditivo; só se preciso): `drop function`
  das `hub_material_share_*` (create de 3 e 4 argumentos, view, revoke, for_grading, reserve_ai, release_ai, record,
  results), `drop table public.hub_material_share_ai_reservations, public.hub_material_share_submissions,
  public.hub_material_share_links, public.hub_account_branding;` `delete from hub_plan_entitlements where feature_key =
  'educator_ai.correct';` `drop trigger hub_memberships_promote_tenantless on public.hub_memberships;` + as 2 funções do
  claim/expiração de volta pela definição do dump + apagar os 5 `.sha256`.
- **Hotfix 20:22 UTC (`7010245`, Revisor Ok):** quem estava no teste Pro levava 409
  `SUBSCRIPTION_RECONCILIATION_REQUIRED` ao assinar (o teste não tem provedor). `_shared/hub-billing-safety.ts`
  (`9f66577e…`) isenta TRIALING sem provedor e sem id no provedor. Rollback: `cp -a
  /opt/wisewolf/backup-hub-assinar-teste-20261123T202212Z/hub-billing-safety.ts volumes/functions/_shared/` +
  `docker restart supabase-edge-functions`. ⚠️ Se um teste interno passar a gravar `provider = 'internal'`, aceite-o aqui.
- **E2E em produção (390 px):** cadastro em 1 clique, teste Pro, geração, logo, link/QR, correção nos 2 modos, convite,
  envio de material, Wolfie do aluno convidado (200, abre na tarefa) e o formulário do cartão dentro do Hub (sem pagar).
  Asaas de teste apagado (deleted=true); 54 linhas das 2 contas apagadas, cópia em
  `/opt/wisewolf/backup-hub-fase1-e2e-limpeza-20261123T202514Z/rows.tsv`; varredura final 0.

### 23/11/2026 (noite) — Recebedor do pagamento (MEI) antes do PIX, no e-mail e nos Termos do Hub v2026-11-23

- **Por quê (decisão do Vinícius):** a conta Asaas é o MEI "55.806.029 DEBORA ALVES FERNANDES", sem nome fantasia (em MEI a
  razão social é o nome da pessoa; não muda por API). O PIX/boleto/fatura mostram esse nome e assustavam o comprador.
- **O quê:** constante única `_shared/hub-payment-processor.ts` ("Pagamento processado por 55.806.029 Debora Alves Fernandes
  (CNPJ 55.806.029/0001-57), empresa responsável pela Wise Wolf."): no checkout do Hub (revisão antes de gerar a cobrança e
  junto do QR), no e-mail de confirmação (`process-hub-fulfillment`) e na cláusula 4 dos **Termos v2026-11-23** (hash
  `890ccbc3…`; Privacidade continua 2026-08-24). ⚠️ O site (`wisewolf-institucional/components/solucoes/SolutionCheckout.tsx`)
  fixa `termsVersion`/`termsSha256`: mudou os Termos → o site sobe junto (Dev Next.js, `feat/aviso-recebedor` ff210e0), senão
  a venda pelo site é recusada. O Wolfie avulso usa a mesma conta Asaas e ainda NÃO mostra o aviso (decisão pendente).
- **No ar (18:45 UTC):** `create-hub-checkout` (`7b2fc322…`) e `process-hub-fulfillment` (`dab80167…`) + `_shared/hub-payment-processor.ts`;
  front `index-y3AJxfqv.js` (Fase 2 do Hub + aviso; 56 arquivos fora de `assets/` iguais). Revisor: 0 Bloqueia.
- **Rollback:** funções: copiar `functions/create-hub-checkout` e `functions/process-hub-fulfillment` de
  `/opt/wisewolf/backup-aviso-recebedor-20261123T184331Z/`, devolver `published-functions.md5`, `docker restart supabase-edge-functions`
  (e o site volta para a versão anterior junto). Front: `cd /opt/wisewolf/frontend/src && mv dist dist.aviso && mv
  dist.prev18-aviso-recebedor dist && cd .. && docker compose restart frontend`.

### 23/11/2026 (noite) — Hub Fase 2 no ar: ferramentas por habilidade, CEFR, adaptação, filtros e gerador endurecido (feat/hub-fase2, ce84001)

- **Ferramentas (aba Educador IA → "Ferramentas", padrão):** 17 por habilidade (leitura, vocabulário, fala, escrita,
  gramática) em `_shared/hub-tools.ts` (catálogo único, importado pelo front). O navegador manda só `toolId`; tipo e
  preset saem do servidor (`INVALID_HUB_TOOL` para id desconhecido). 8 tipos novos no `hub-material.ts`: `matching`,
  `gap_fill`, `true_false`, `discussion`, `writing_prompt`, `error_correction`, `sentence_transformation`,
  `text_questions` (CHECK de `kind` ampliado; `tool_id` em `hub_educator_materials`). Gabarito dos novos fora da mesa do
  aluno (`private.hub_strip_answer_keys`: `answer_key`, `model_answer`, `gaps`, `statements`, `sentences`, `items` e
  `grammar_focus.watch_out`). ⚠️ O Dev Wise Wolf Plataforma vai pôr o parâmetro de "gabarito liberado" nessa função
  (Fase 1): quem publicar depois faz rebase, sem tirar as chaves desta lista.
- **Verificar nível (`action: cefr_check`, `hub-cefr.ts`):** métricas sem IA + nível, trechos acima do alvo (só os que
  existem no texto) e versão simplificada; 1 chamada, sem retry. Cota `educator_ai.cefr_check` (10/150/450).
- **Adaptar material (`action: adapt_authentic`):** texto, link ou print. Valida sem rede → reserva a cota → só então
  busca o link (`_shared/safe-fetch.ts`: http/https 80/443, IP público em cada redirect, IPv6 lido inteiro com o
  IPv4 mapeado na regra do IPv4, 1 MB, 10 s, só HTML/texto). Print lido pela IA e nunca guardado; ilegível conta 1
  adaptação (a leitura já custou). Cota `educator_ai.adapt` (2/20/60). Fonte citada em `material.source`.
- **Cotas novas** entraram pela `hub_reserve_feature_internal` por âncora (`if v_feature_key in (…generate,
  …cefr_check, …adapt)`), migration `20261123100000`. Mudar teto = migration.
- **Filtros da biblioteca** (habilidade, tema, idade, duração ESTIMADA): colunas em `hub_content_items` + regra
  `private.hub_catalog_default_tags` e gatilho que só preenche o que está nulo (curadoria sobrescreve); grant por
  coluna. Migration `20261123110000`. A leitura do catálogo (`loadHubCatalog`) cai na antiga se a coluna faltar.
  ⚠️ O teto de leitura era 60 e o catálogo chegou a 91: o resto nunca aparecia. Agora 500.
- **Gerador endurecido (todo material, inclusive o Educador IA e as fichas do acervo), prompt
  `hub-material-2026-11-24.v4`:** depois dos 3 Bloqueia do Revisor no lote 1 de fichas. `hub-quality.ts`:
  (1) regras no prompt (nível estrito, cuidados só com erros reais de brasileiro — lista curada —, grafia
  americana, não PROMETER áudio, personagem coerente, gabarito único, distrator que não seja frase correta);
  (2) checagens sem IA (promessa de áudio só em instrução/nota/tarefa; comparativo errado só com "than", fim de
  frase ou predicativo — "more good people" é quantificador e passa; grafia britânica corrigida sem mexer em
  texto-fonte nem nome próprio; cuidado igual ao certo descartado, cuidado que troca > 4 palavras é suspeito; foco
  claramente abaixo do nível); (3) 2ª passada (`verifyHubMaterial`): o modelo revisa e devolve o material
  corrigido no mesmo schema, com delimitador nonce e correção recusada se trouxer URL/e-mail/telefone novo;
  2ª rodada só se sobrar problema; rodada pulada com < 25 s do orçamento de 135 s. Sobrou áudio ou comparativo
  → 502 `MATERIAL_QUALITY_FAILED` (reserva liberada). `provider_usage.quality_check` guarda só códigos e contagens.
  `watch_out` agora é estruturado (`wrong_en`/`right_en`/`why_pt`); `watch_out_pt` é o texto montado para a tela.
- **Custo medido:** 2ª passada ≈ +128% sobre a geração, ~US$ 0,0024–0,004 por material no total (Haiku 5.5);
  `ai_usage_events.feature = hub_educator_material_verify`. Bancada para medir de novo:
  `scripts/hub/quality-harness.ts` (mesmo código, sem banco; precisa de `ANTHROPIC_API_KEY`). Antes/depois dos 20
  casos reprovados: `/data/OpenBot/Shared/wisewolf/conteudo/fichas/gerador-v4-antes-depois.md`.
- **Desligar só a 2ª passada:** `HUB_MATERIAL_VERIFY=off` no `.env.functions` + `docker compose up -d --no-deps
  --force-recreate functions` (prompt v4 e checagens sem IA continuam).
- **Tour:** `2026-11-24-hub-ferramentas-por-habilidade` (`components/hub/hubFeatureTour.ts`, mesmo `feature_tour_views`;
  o portal do Hub não passa pelo motor do `App.tsx`).
- **No ar (18:34–18:38 UTC, publicado pelo Dev Wise Wolf Plataforma):** teste `hub_fase2_ferramentas.sql` com
  ROLLBACK antes; migrations numa transação e marcadas; `pedagogical-content` (pasta inteira, com `content-bot.ts`) +
  `_shared/hub-tools.ts` e `safe-fetch.ts`; front `index-LJuyzPH2.js`. E2E: `material` + `toolId` pelo token do bot
  (200 em 18 s, gabarito do matching conferido, `quality_check` rounds 1/status ok/0 achados no fim).
- **v4.1 no ar (19:02 UTC, `73deeb0`, só `pedagogical-content`):** `clipText` corta campo em fim de frase ou entre
  palavras com "…" (antes cortava no meio da palavra: "O professor lê cada fra"); `focus_pt` 300 → 800; dever com
  IA sem marca de outra IA; lacuna de dado com pista. Backup `/opt/wisewolf/backup-gerador-v41-20261123T190155Z/`
  (pasta + md5; devolver e `docker restart supabase-edge-functions`).
- **v4.2 no ar (20:34 UTC, `7915976`, só `pedagogical-content`):** a resposta certa da múltipla escolha gira de letra
  (`balanceCorrectPositions`; medido antes: 47 de 64 na B, nenhuma na D). Explicação que cita a letra fica como veio.
  Backup `/opt/wisewolf/backup-hub-gerador-v42-20261123T203413Z/`.
- **E2E logado (20:35 UTC, conta `qa-gerador` em Pro temporário):** tour, Ferramentas, Verificar nível (C1, 1 uso de
  `cefr_check`, ~US$ 0,0007), Adaptar texto (v4.2, `quality_check` ok, 1 uso de `adapt`, ~US$ 0,0044) e filtros da
  biblioteca. Prints 390 px: `/data/OpenBot/Shared/wisewolf/hub/prints-fase2-390/`. ⚠️ Magic link de QA: gerar pelo
  admin do Auth só em arquivo e apagar depois (é credencial); o link vale uma vez.
- **Rollback:** backup `/opt/wisewolf/backup-hub-fase2-20261123T183417Z/` (`postgres.dump`, `functions/pedagogical-content`,
  `published-functions.md5`, `frontend-dist.md5`, `migration-checksums.list`). Front: `cd /opt/wisewolf/frontend/src && mv
  dist dist.hub-fase2 && mv dist.prev17-hub-fase2 dist && cd .. && docker compose restart frontend`. Funções: copiar
  `functions/pedagogical-content` do backup, apagar `volumes/functions/_shared/hub-tools.ts` e `safe-fetch.ts`, devolver
  o md5, `docker restart supabase-edge-functions`. Banco (aditivo, só se preciso): `drop trigger
  hub_content_items_fill_tags on public.hub_content_items; drop function private.hub_content_items_fill_tags(),
  private.hub_catalog_default_tags(text,text,text); delete from public.hub_plan_entitlements where feature_key in
  ('educator_ai.cefr_check','educator_ai.adapt');` + o bloco `do` da reserva com âncoras trocadas + apagar os 2 `.sha256`.

### 23/11/2026 — Agente de conteúdo gera fichas no Hub (conta do acervo) e `imageStyle` no Gamma (feat/conteudo-bot-fichas)

- **O quê (pedido do Chefe c90c9912):** o agente de conteúdo chama o `pedagogical-content` com o header
  `x-content-bot-token` (o mesmo do `gamma-book-generator`, token no Vault `WISEWOLF_CONTENT_BOT_TOKEN`). Só
  `hubMode: true` + `action: "material"` passa (`content-bot.ts`); outra ação → 403 `CONTENT_BOT_ACTION_FORBIDDEN`,
  token inválido → 401. O `accountId` do corpo é trocado pelo da conta do acervo.
- **Conta do acervo, não a de teste:** `content_bot_hub_identity` (service_role) reaproveita `content_bot_authenticate` e
  leva à conta do Hub "Acervo Wise Wolf (interno)" — usuário técnico `1aea2939-bbba-45e7-a88f-b188e5d40da4`
  (`acervo-hub-bot@…`, banido no Auth, sem senha, NON_STUDENT ativo, NÃO `is_test_account`), conta
  `6a634db9-482e-4aac-9225-f7009cb02c0a`, assinatura ACTIVE até 2099, `provider = 'internal'`, plano
  `CONTENT_BOT_INTERNAL` (ativo, **não público**, preço 0; cota `educator_ai.generate` **350/mês**). A `conteudo-bot` da
  escola segue offboarded + `is_test_account`: a trava `AI_DISABLED_FOR_TEST_FIXTURE` das contas de QA não mudou.
  ⚠️ Plano interno precisa de `is_active = true` (o `hub_user_has_educator_planner_access` exige; 1ª chamada deu 402).
  Fica fora da venda porque vitrine e checkout exigem `is_public`. ⚠️ Contagem futura de "assinantes ativos do Hub"
  tem de filtrar `provider <> 'internal'`. Mudar a cota = migration nova.
- **Fichas ficam em `hub_educator_materials`** da conta do acervo (nascem privadas; o catálogo só por aprovação de
  2º ator). O Dev Wise Wolf Hub migra pelos ids para `hub_ready_lessons`.
- **Custo medido (23/11):** quiz A2 de 8 questões, 12,8 s, 2.228 tokens de entrada + 2.008 de saída (Haiku 5.5 pela
  ponte, ~US$ 0,0012 por ficha; 350 fichas ≈ US$ 0,42/mês). `ai_usage_events.feature = hub_educator_material`,
  `user_id` = usuário técnico. Replay pelo mesmo `requestKey` não cobra de novo.
- **Gamma:** `imageStyle` opcional (≤ 120, texto puro, sem URL) vira uma linha das `additionalInstructions`
  ("Image guidance…"), subordinada às regras; o Pexels continua a fonte (não há campo de estilo para banco de imagem).
- **No ar (~17:00 UTC):** migrations `20261123130000` e `20261123131000` marcadas; usuário técnico pelo admin do Auth;
  one-shot `deploy/vps/one-shots/20261123-conteudo-bot-conta-do-hub.sql`; `pedagogical-content` (`35e88b41…`) e
  `gamma-book-generator` (`7b035412…`) no `.published-functions.md5`; `docker restart supabase-edge-functions`.
- **Rollback:** `/opt/wisewolf/backup-conteudo-bot-fichas-20261123T165939Z/` (`postgres.dump`, `functions/` das 2 pastas,
  `published-functions.md5`). Funções: copiar as 2 pastas do backup (e apagar `content-bot*.ts`) + devolver o md5 +
  restart. Desligar só o bot: `delete from private.content_bot_hub_identities;`. Banco (aditivo, se preciso):
  `update hub_plans set is_active = false where code = 'CONTENT_BOT_INTERNAL'; drop function public.content_bot_hub_identity(text);
  drop table private.content_bot_hub_identities;` + apagar os 2 `.sha256`.

### 23/11/2026 — Hotfix do Hub: nenhum material da biblioteca abria (fix/hub-biblioteca-url-publica)

- **Achado no teste de ponta a ponta de 23/11 (professor novo):** a edge `hub-library-access` devolvia a URL assinada
  do Storage com o host interno `http://kong:8000` (o cliente admin fala pela rede do Docker), que o navegador não
  alcança — **nenhum material da biblioteca abria, em nenhum aparelho**. Agora `public-url.ts` troca só a origem pela
  `SUPABASE_PUBLIC_URL` (mesma regra de `_shared/tenant-legal-assets.ts`; o token assina o caminho, não a origem).
- **iPhone:** `HubPortal.openMaterial` fazia `window.open` depois do `await` — o Safari do iOS bloqueia. A aba abre no
  toque (`window.open('', '_blank')`, título "Abrindo material…") e recebe a URL por `location.replace` com
  `opener = null`; pedido velho ou com erro fecha a aba vazia; aba fechada pelo usuário não reabre.
- **No ar (~16:23–16:26 UTC):** função copiada (3 arquivos, dono 501:50) + linha no `.published-functions.md5`
  (`64504df9…`, mesmo método do `function-drift-guard.sh`), `docker restart supabase-edge-functions`; front
  `index-BlLvJKIt.js` (56 arquivos fora de `assets/` iguais; `assets/` antigos mantidos). Conferido em produção: a aba
  nova pede `https://api.wisewolflanguage.com.br/storage/v1/object/sign/hub-library/…` e recebe `200 application/pdf`.
  ⚠️ No navegador sem leitor de PDF (headless) a aba fica `about:blank` e o PDF vira download — não é defeito.
- **Rollback:** função: `cp -a /opt/wisewolf/backup-hub-biblioteca-url-20261123T162331Z/functions/hub-library-access/index.ts
  /opt/wisewolf/supabase-docker/volumes/functions/hub-library-access/` + apagar `public-url.ts`/`public-url.test.ts` +
  `cp /opt/wisewolf/backup-hub-biblioteca-url-20261123T162331Z/published-functions.md5 /opt/wisewolf/releases/.published-functions.md5`
  + `docker restart supabase-edge-functions`. Front: `cd /opt/wisewolf/frontend/src && mv dist dist.hub-biblioteca &&
  mv dist.prev16-hub-biblioteca dist && cd .. && docker compose restart frontend`.

### 22/11/2026 (noite, 15) — Celular, lote 2 (professor e aluno) e EduCore → WiseCore na tela

- **Lote 2 (`6a2746d`):** 29 telas de professor e aluno sem rolagem lateral em 390/360 px; toque de 44 px,
  `aria-label` nos botões só-ícone, rodapé do login acima do link do professor (`bottom-20 sm:bottom-6`) e as duas
  sobras do lote 1 (Atualizar do DRE refaz a tendência; modal de reprovação com safe-area e Esc).
- **WiseCore (`dff0d5b`):** `lib/platformBrand.ts`. Título da aba = só o nome da escola; menus do Super Admin dizem
  WiseCore; assinatura "WiseCore — criada pela Wise Wolf" só em `school-wise-wolf` e no login sem `brand`. Nenhum
  termo, contrato, e-mail ou PDF citava EduCore. Nomes internos e a conta `a***n@educore.io` ficam.
- **No ar (00:01 UTC de 23/11):** front `index-B1VIN9To.js`, 56 arquivos fora de `assets/` iguais; `assets/` antigos
  (`BNKTiySB`, `C_yXf57c`, `Dsyra5g4`, `9flpOzQs`) mantidos para quem tem a aba aberta.
- ⚠️ **Incidente de ~2 min (403 em todo o site):** o `rsync -a` do worktree levou `dist/` com modo 700 e
  `index.html` com 600, e o nginx não lia. Depois de copiar, rode sempre
  `find dist -type d -exec chmod 755 {} + && find dist -type f -exec chmod 644 {} +` (ou `rsync --chmod=D755,F644`)
  e confira `curl -s -o /dev/null -w '%{http_code}' https://system.wisewolflanguage.com.br/` = 200.
- **Rollback:** `cd /opt/wisewolf/frontend/src && mv dist dist.celular2 && mv dist.prev15-celular2 dist && cd .. &&
  docker compose restart frontend`. md5 do dist anterior em `/opt/wisewolf/backup-celular-lote2-20261123T000111Z/`.

### 22/11/2026 (noite, 14) — Celular, lote 1: telas do diretor

- **Medido em 390 e 360 px** (login da diretora): nenhuma das 7 telas (Início, Mapa de Aulas, Alunos, Dinheiro,
  WhatsApp, Biblioteca/Aprovar, Relatórios) tem rolagem lateral. Corrigido: toque de 44 px no celular (setas da
  semana e filtros do Mapa, recibo e filtros do Dinheiro, Editar/Excluir das despesas fixas), busca de Alunos que
  passava da caixa (`min-w-0`), Aprovar Materiais sem `prompt()`/`alert()` (modal em tela cheia no celular com Esc +
  aviso curto; o `alert()` travava a tela no iPhone) e a tendência de 6 meses do DRE, que desenhava **R$ 0 falso**
  quando o `dre_gerencial` de um mês falhava (agora tenta de novo e tira o mês com aviso; o Atualizar refaz).
  Lista e prints: `/data/OpenBot/Shared/wisewolf/celular/lote1-diretor/`.
- **Números espaçados ("R$ 5 . 0 7 1")** são da fonte do navegador do servidor (CSS: fonte do aparelho,
  letter-spacing −0,5 px). Não é defeito do sistema.
- **No ar (23:44 UTC):** front `index-BNKTiySB.js` (commits `cfff097` + `fd36a00`), 56 arquivos fora de `assets/` iguais.
- **Rollback:** `cd /opt/wisewolf/frontend/src && mv dist dist.celular1 && mv dist.prev14-celular1 dist && cd .. &&
  docker compose restart frontend`. md5 do dist anterior em `/opt/wisewolf/backup-celular-lote1-20261122T234415Z/`.

### 22/11/2026 (noite, 13) — Teto da Anthropic só avisa; senhas de demo fora do código; 49 do Hub aprovados

- **Teto só avisa (decisão do Vinícius, substitui a "noite, 11"):** acima de `ANTHROPIC_MONTHLY_BUDGET_USD` o chat
  **continua na Anthropic**; o `_shared/ai-gateway.ts` só grava o gasto e dá `console.warn` quando o total passa do
  teto (sem leitura antes de cada chamada, sem desvio ao OpenRouter). `ANTHROPIC_ROUTING=off` segue como chave manual.
  Vigia: `scripts/ops/anthropic-spend-alert.sh [host]` (somente leitura; saída 0 OK, 1 ALERTA em ≥ US$ 40 / ≥ US$ 50,
  2 erro), cópia em `/data/OpenBot/Shared/wisewolf/ops/`. Commits `e474c4b` + `6c5898c`.
- **No ar (22:29 UTC):** só `_shared/ai-gateway.ts` (md5 `efc9b74c…`); `functions` recriado, healthy. Sem front.
- **Rollback:** `/opt/wisewolf/backup-teto-so-aviso-20261122T222912Z/functions/_shared/ai-gateway.ts` → volume +
  `docker compose up -d --no-deps --force-recreate functions`.
- **Segurança (`a3b1aba`):** saiu do código o bloco comentado de "Demo Quick Access" (`sign-in-card-2.tsx`), o
  `MOCK_ACCOUNTS` (`constants.tsx`) e o `SupabaseSeeder.tsx` (sem uso). A senha do `SUPER_ADMIN` `a***n@educore.io` foi
  trocada no banco por uma aleatória que ninguém guarda (a conta fica: é o `hub_rights_verified_by` do Hub). Nada muda
  no bundle (o bloco já não chegava ao front). Ainda com 123456, por decisão do Vinícius: as contas de demo dos
  tenants de teste e o `scripts/test-edge-functions.mjs` (aluno demo).
- **Hub:** os 49 pendentes foram aprovados no servidor pela RPC `hub_approve_commercial_publications` (identidade da
  conta da plataforma) + `sync-hub-material` em lotes de 5; catálogo 42 → 91. Autorização em `public.audit_logs`
  (`action = hub_commercial_approval_bulk`). Backup: `/data/OpenBot/Shared/wisewolf/conteudo/lote/aprovacao-20261122/`.

### 22/11/2026 (noite, 11) — Teto de US$ 50/mês da Anthropic e Lançador (escolher professor / só gerar link)

- **Teto da Anthropic (decisão do Vinícius):** a chave é a mesma do Lei Prova (que tem contador próprio de US$ 50). O
  `_shared/ai-gateway.ts` mede cada chat (usage × preço oficial: Haiku 5.5 0,10/0,50 por 1M, acima de 100K tokens
  0,50/2,50; Sonnet 5.5 2/10) e soma em `private.ai_provider_monthly_spend` (mês UTC; RPCs `ai_provider_spend_add` /
  `ai_provider_spend_month`, só service_role; migration `20261122260000`). Até `ANTHROPIC_MONTHLY_BUDGET_USD` (=50 no
  `.env.functions`) nada muda; acima, o chat vai ao **OpenRouter** até virar o mês (o corpo original da função, como
  antes de 19/11). `ANTHROPIC_ROUTING=off` manda tudo ao OpenRouter. Contador fora do ar = segue na Anthropic. O
  Sonnet continua só no comercial (decisão de 22/11). `OPENROUTER_API_KEY` voltou a ser lida pelo functions (linha
  descomentada); falha da Anthropic abaixo do teto NÃO cai no OpenRouter. Consultar: `select * from
  private.ai_provider_monthly_spend;`. ⚠️ Antes do teto não havia medição: novembro até 22/11 só tem o registro
  parcial do `ai_usage_events` (~US$ 0,77 em 299 chamadas registradas).
- **Lançador → Aula experimental:** "Como disparar" com 3 opções — todos os professores ativos (como antes), escolher
  professor (`dispatch_mode: "teacher"` + `target_teacher_id`, conferido ANTES de criar a vaga pela mesma régua,
  `409 target_teacher_not_eligible`) e só gerar o link (`link_only`: cria a vaga, devolve o link, não manda nada).
  O aceite segue no `accept-opportunity` (professor ativo e logado, o primeiro leva). Data/hora mostradas em pt-BR
  24 h por cima do seletor nativo (`lib/ptBrDateTime.ts`; no iPhone vazavam e saíam em AM/PM); gaveta `z-[90]`
  acima da barra de baixo (`z-[80]`, ModernSidebar) e botão do raio acima dela no celular. Tour
  `2026-11-24-lancador-escolher-professor`. Prints: `/data/OpenBot/Shared/wisewolf/lancador/prints-20261122/`.
- **No ar (21:59–22:04 UTC):** migration aplicada e marcada; `_shared/ai-gateway.ts` e `broadcast-opportunity`
  copiados (linha do `broadcast-opportunity` no `.published-functions.md5` atualizada); `functions` recriado; front
  `index-C_yXf57c.js` (56 arquivos fora de `assets/` iguais).
- **Backup/rollback:** `/opt/wisewolf/backup-teto-lancador-20261122T215904Z/` (`postgres.dump`, `functions/_shared/ai-gateway.ts`,
  `functions/broadcast-opportunity/index.ts`, `published-functions.md5`, `env.functions`, `frontend-dist.md5`). Funções:
  copiar os 2 arquivos de volta + `published-functions.md5` → `releases/.published-functions.md5` + `env.functions` →
  `.env.functions` e `docker compose up -d --no-deps --force-recreate functions`. Front: `src/dist.prev13-lancador`
  (antes do Lançador) ou `src/dist.lancador-v1` (Lançador sem o ajuste de camadas). Banco (aditivo): `drop function
  public.ai_provider_spend_add(text, numeric), public.ai_provider_spend_month(text); drop table
  private.ai_provider_monthly_spend;` + apagar o `.sha256` de `20261122260000`.

### 22/11/2026 (noite, 10) — Hub: "Aprovações do Hub" do Super Admin (aprovação comercial em lote)

- **Por quê:** o `SUPER_ADMIN` só vê o `SuperAdminDashboard` (App.tsx) e a RLS de UPDATE de `pedagogical_materials` exige
  `tenant_id = _my_tenant_id()` — ele **nunca conseguiu** dar a 2ª aprovação pela tela da Biblioteca. 49 livros neutros
  pedidos pela diretora (prévia de 3 páginas "AMOSTRA · WISE WOLF HUB" em `/data/OpenBot/Shared/wisewolf/conteudo/lote/previas-hub/`)
  esperavam isso.
- **O quê:** aba "Aprovações do Hub" (`components/saas/HubBulkApproval.tsx`): lista, confirmação marcada, aprova em
  blocos de 200 e copia ao Hub (`sync-hub-material`) em lotes de 5. RPCs `hub_pending_commercial_approvals()` e
  `hub_approve_commercial_publications(uuid[])` (migration `20261122250000`, SECURITY DEFINER, só `is_super_admin()`);
  o verificador continua vindo do gatilho `hub_b_guard_material_publication_consent` (`auth.uid()`), e quem pediu não aprova.
  Teste `supabase/tests/hub_aprovacao_comercial_em_lote.sql`. ⚠️ A tela do Super Admin é só desktop (lateral fixa de 256 px).
- **Super Admin:** uma conta só, `a***n@educore.io` (tenant `master`); senha esquecida → "Recuperar senha?" no login.
- **No ar (21:44 UTC):** migration aplicada (supabase_admin, transação única) e marcada; teste OK; front `index-Dsyra5g4.js`
  (`npm run build` com as `VITE_*` do `.env.production` da VPS + `VITE_HUB_PUBLIC_VIDEOS=true`; 56 arquivos fora de
  `assets/` iguais ao dist anterior). Inclui o plural "cartões" do Dinheiro.
- **Backup/rollback:** `/opt/wisewolf/backup-hub-aprovacao-20261122T214241Z/` (`postgres.dump`, `frontend-dist.md5`,
  `migration-checksums.list`). Front: `cd /opt/wisewolf/frontend/src && mv dist dist.hub-aprovacao && mv
  dist.prev12-hub-aprovacao dist && cd .. && docker compose restart frontend`. Banco (aditivo): `drop function
  public.hub_approve_commercial_publications(uuid[]), public.hub_pending_commercial_approvals();` + apagar o `.sha256` de
  `20261122250000`. Aprovação já feita se desfaz pela revogação normal (desligar o opt-in na Biblioteca).

### 22/11/2026 (noite, 9) — DNS curinga `*.wisewolflanguage.com.br` (escolas clientes sem registro manual)

- **Criado (21:01 UTC, autorizado pelo Vinícius):** Cloudflare, zona `0ee31aac9562bf09783613a7ef0a01fc`, registro
  `12f824e703ea11797e2e0692bf3ba1c5` = `A * → 179.236.255.4`, DNS only (nuvem cinza), TTL Auto. Nenhum outro registro
  mudou (40 antes, 41 depois; id, conteúdo e `modified_on` iguais). Nomes explícitos (hub, system, raiz, www, api, app,
  wolfie, demo-escola, cPanel) têm prioridade sobre o curinga.
- **Certificado:** o Caddy (`on_demand` + `ask` `tenant-domain-allowed`) só emite para escola cadastrada. Teste: um
  subdomínio sem escola resolve para a VPS, mas recebe `tlsv1 alert internal error` / `no peer certificate`. Hub,
  system, raiz e demo-escola seguem 200 com Let's Encrypt. Evidência: `/data/OpenBot/Shared/wisewolf/white-label/curinga/`.
- **Escola nova:** basta cadastrar o subdomínio no tenant; não precisa mais criar registro na Cloudflare.
- **Rollback:** apagar só esse registro (painel DNS > `*` > Delete, ou
  `DELETE /client/v4/zones/0ee31aac9562bf09783613a7ef0a01fc/dns_records/12f824e703ea11797e2e0692bf3ba1c5`). Caddy e sistema
  não mudaram. Depois do rollback, cada escola nova volta a precisar do seu registro A.

### 22/11/2026 (noite, 8) — White label: a escola escolhe a voz do tutor (`tenants.branding.tutorVoice`)

- **O quê (decisão do Vinícius):** Configurações da escola → Marca → "Voz do tutor" (`components/settings/TutorVoicePicker.tsx`):
  femininas marin/coral/shimmer, masculinas cedar/ash/echo, prévia ~5 s de cada (gpt-4o-mini-tts, base64 em
  `lib/tutorVoicePreviews.ts`, import dinâmico: mídia não vai como arquivo ao GitHub). Catálogo único em
  `supabase/functions/_shared/tutor-voice.ts` (também importado pelo front). Tour `2026-11-23-voz-do-tutor`.
- **Onde vale:** `wolfie-realtime-session` (voz da sessão + identidade de voz feminina nas instruções,
  `applyVoiceGender`) e `wolfie-tts` (voz clássica, mesmas vozes/gênero). Sem `tutorVoice` = cedar masculina, texto
  idêntico (Wise Wolf não muda). Demo: `demo-escola` com `tutorVoice = marin` (Luna).
- ⚠️ **Salvar Configurações da escola estava quebrado** para quem tem chave de marca fora do formulário
  (Wise Wolf com `gamma*`, demo com `tutorName`): o front mandava o branding inteiro e o `hasOnlyKeys` recusava; e a
  RPC `apply_tenant_admin_settings` grava o branding INTEIRO. Agora o front manda só as chaves do formulário
  (`brandingFormPayload`) e o `tenant-settings-admin` preserva as outras do banco. ⚠️ A `demo-escola` ainda não
  salva: o `school_info` dela tem chaves `demo`/`nome` (one-shot do white label) fora da lista aceita.
- **Backup/rollback:** `/opt/wisewolf/backup-voz-do-tutor-20261122T185759Z/` (`functions/` das 3 funções, `.published-functions.md5`, `frontend-dist`,
  `branding-antes.txt`). Front anterior em `src/dist.prev11-voz`. Funções: devolver as 3 pastas + o md5, apagar
  `volumes/functions/_shared/tutor-voice.ts`, `docker restart supabase-edge-functions`. Demo:
  `update tenants set branding = branding - 'tutorVoice' where id = 'demo-escola';`.
- ⚠️ **Incidente da publicação "noite, 7":** o front subiu de `vite build` puro (sem `generate-hub-static-html`) e o hub
  e as rotas públicas estáticas do system deram 404 das 17:58 às 18:50 UTC (sem aluno afetado pelos logs). **Front
  só com `npm run build`** e compare a lista de arquivos fora de `assets/` com o dist no ar antes de trocar.

### 22/11/2026 (noite, 7) — Wolfie realtime: handoff sem turno ao vivo, clássico sem minutos, memória 23514, voz com o nome do tutor

- **Handoff ao vivo → clássico:** sessão que nunca teve turno ao vivo (só âncora do clássico) levava 55000
  `realtime_anchor_required` → 503 e "Não consegui responder agora". O `wolfie-brain` agora devolve 200
  `notNeeded` nesse caso (a RPC barra dono/encerrada antes dessa trava).
- **Abre no clássico sem minutos:** `WolfieTutor` lê `my_wolfie_live_balance` 1x ao montar; franquia configurada e
  zerada → clássico. Erro na leitura não muda nada.
- **`memory_items_upsert` 23514:** linha nova nascia com `first_seen_at` = `now()` do banco, depois do `now` do
  início da requisição usado em `last_seen_at` (`wolfie_memory_items_dates_check`). Agora `first_seen_at` explícito.
- **Voz ao vivo white label:** `wolfie-realtime-session/tutor-brand.ts` aplica `_shared/tutor-persona.ts` (escola com
  `tutorName` se apresenta com ele; Wise Wolf idêntica). ⚠️ A instrução de voz continua "adult male identity" mesmo
  com tutor "Luna" (decisão de produto pendente).
- **Backup/rollback:** `/opt/wisewolf/backup-wolfie-realtime-fix-20261122T175650Z/` (`functions/wolfie-brain`, `functions/wolfie-realtime-session`,
  `.published-functions.md5`, `frontend-dist`). Front anterior em `src/dist.prev10-realtime`. Funções: devolver as 2
  pastas + o md5 e `docker restart supabase-edge-functions`.
- ⚠️ **Front enviado por tar do servidor do OpenBot chega 700/600:** nginx dá 403. Depois de trocar o `dist`:
  `find dist -type d -exec chmod 755 {} +; find dist -type f -exec chmod 644 {} +`.

### 22/11/2026 (noite, 5) — Wolfie: abertura personalizada (nome + último assunto)

- **O quê:** UMA frase com o primeiro nome (grafia do perfil) e o assunto da última aula aprovada; sem aula, o
  nome e o objetivo. Nunca erro/nota/número. Ação `opener` da `wolfie-lesson-track` (`opener.ts`): IA (Haiku pela
  ponte) 1x por aula com cache em `public.wolfie_openers` (migration `20261122230000`, só service_role; reserva
  PENDING: só quem cria gera, os outros usam molde); sem aula ou falha → 6 moldes variados sem IA (tópico
  sanitizado: instrução/palavra proibida → molde genérico). Conta de teste usa a trilha `test_fixture`.
- **Onde aparece:** balão na home do Wolfie e no início da trilha (`WolfieOpenerBubble`); legenda da tela da
  chamada antes de começar e texto da tela inicial (`WolfieTutor`); na voz ao vivo o tutor fala primeiro
  (`useWolfieRealtime.speakOpening`), fora do roleplay e das reuniões globais. Cache do navegador por usuário e
  dia de São Paulo (`wolfie.opener.v2:<uid>`).
- **White label:** nome do tutor em `tenants.branding.tutorName` (padrão "Wolfie"); a frase não cita o tutor.
- **Backup/rollback:** `/opt/wisewolf/backup-wolfie-abertura-20261122T171304Z/` (banco, `frontend-dist`,
  `functions/wolfie-lesson-track`, md5). Front: `mv src/dist src/dist.opener && mv src/dist.prev9-opener src/dist`
  (+ restart do frontend). Função: devolver a pasta + linha do md5 e `docker restart supabase-edge-functions`.
  A tabela pode ficar.

### 22/11/2026 (noite, 4) — Hub: camadas do professor (Gratuito, Pro R$ 59, Escola R$ 199)

- Migration `20261122220000`: `DISCOVERY` vira **Gratuito** (5 gerações/mês, Wolfie texto 1 aluno);
  novos `PROFESSOR_PRO` (R$ 59/590; 100 gerações, 5 assentos, 1.000 turnos do Wolfie) e `PROFESSOR_ESCOLA`
  (R$ 199/1.990; 300 gerações, 33 assentos = 3 professores + 30 alunos, 6.000 turnos). `LIBRARY_SOLO`,
  `EDUCATOR_PRO` e `HUB_COMPLETE` desativados, NÃO apagados (0 assinaturas vivas). Voz de teste, professor extra
  (R$ 39) e voz por aluno (R$ 19) ainda NÃO existem (sem franquia de voz no hub; checkout não cobra por quantidade).
- ⚠️ `HubPricingSection`/`HubSolutionLanding`/`HubLanding`/`HubAudienceLanding` estão SEM USO (Hub só logado) e
  ainda citam os códigos antigos. A vitrine real é a do `HubPortal` (lê do banco).
- `supabase/tests/wolfie_standalone_subscriptions.sql` corrigido: anual do Wolfie = 10x o mensal e os 3 pacotes
  de minutos aprovados (o teste antigo travaria qualquer release completo).
- ⚠️ Limpeza de conta de teste do Hub: `hub_core_legal_acceptances` é imutável por gatilho; só com
  `set local session_replication_role = replica` dentro da transação, restrito às linhas de teste.
- **Backup/rollback:** `/opt/wisewolf/backup-hub-camadas-20261122T170053Z/` (dump + `hub_plans.tsv` +
  `hub_plan_entitlements.tsv`). Desfazer: `update hub_plans set is_active=true, is_public=true where code in
  ('LIBRARY_SOLO','EDUCATOR_PRO','HUB_COMPLETE'); update hub_plans set is_active=false, is_public=false where code in
  ('PROFESSOR_PRO','PROFESSOR_ESCOLA');` + restaurar os limites do DISCOVERY pelo `.tsv` + apagar o `.sha256` de
  `20261122220000`. Site: publicar o commit `58ac6f6` do `wisewolf-institucional`.
- E2E em produção (22/11): checkout PIX do Pro até o QR pela página `/para-professores`; dados de teste apagados.

### 22/11/2026 (noite, 6) — White label no ar: domínio com certificado sob demanda, tutor com o nome da escola (feat/white-label)

- **Domínio:** Caddy da Everglades com `on_demand_tls { ask http://supabase-kong:8000/functions/v1/tenant-domain-allowed }`
  e o site curinga `https:// { tls { on_demand } reverse_proxy frontend-frontend-1:80 }` no fim do bloco Wise Wolf.
  O porteiro (`tenant_domain_allowed`, service_role) só aprova `<slug>.wisewolflanguage.com.br` de escola operacional
  (fora os reservados: www, app, system, api, hub, blog, wolfie…) ou `custom_domain` verificado fora dos nossos
  domínios. Porteiro fora do ar = nenhum certificado novo. `/functions/v1/tenant-domain-allowed` dá 404 no
  `api.` (só o Caddy chama, por dentro). DNS: cada subdomínio precisa de registro A → 179.236.255.4 (nuvem cinza);
  **não há curinga `*` na Cloudflare** — escola nova = registro novo (ou o Vinícius cria o curinga).
- **Marca:** `tenants.branding.tutorName` / `appName` (lidos também pela abertura do Wolfie do Dev Next.js).
  Front: `lib/tutorBrand.ts` (`brandText`: "Wolfie" → nome do tutor sem artigo, "Wise Wolf" → nome da escola,
  SÓ em escola com `tutorName`), login com a marca pelo endereço, `--brand-accent` = cor da escola
  (`applyWhiteLabelAccent`). Wise Wolf (sem `tutorName`) fica idêntica. Prompt: `_shared/tutor-persona.ts` no
  `wolfie-brain` (IDENTITY + troca de WOLFIE). ⚠️ **Voz ao vivo (`wolfie-realtime-session`) ainda se apresenta como
  Wolfie** — é do Dev Next.js, avisado. ⚠️ O mascote (lobo de camisa vermelha) é o mesmo para todos: mascote por
  escola = imagem gerada pelo Codex.
- **Escola demo:** `demo-escola` ("Escola Demo", tutor Luna, #6D28D9), `https://demo-escola.wisewolflanguage.com.br`,
  certificado Let's Encrypt emitido sozinho na 1ª visita. Diretora, professor e aluno `demo-*@demo-escola.wisewolflanguage.com.br`
  (one-shot `deploy/vps/one-shots/20261122-white-label-demo-escola.sql`). O aluno NÃO é `is_test_account` (o
  `wolfie-brain` suprime IA de conta de teste); a escola não tem Asaas, WhatsApp nem mensalidade. **Senhas não
  guardadas:** para entrar, gere link pelo admin do Auth (`generate_link` magiclink). Desligar: `update tenants set
  saas_status = 'inactive' where id = 'demo-escola';` (o porteiro e o login param de reconhecer o endereço).
- **Isolamento conferido (22/11, com o JWT de cada papel do demo):** 0 linhas da Wise Wolf em profiles, class_logs,
  student_payments, bookings, wolfie_sessions, pedagogical_materials e financial_transactions; `finance_*` e
  `dre_gerencial` da Wise Wolf → 42501 para a diretora do demo; uso de IA do demo em `ai_usage_events.tenant_id =
  demo-escola` (4 eventos, 0 fora). Teste `supabase/tests/white_label_dominio.sql`.
- **Publicação:** migrations `20261122204000` (melhorias do financeiro) e `20261122240000`; funções `wolfie-brain`,
  `tenant-domain-allowed` (nova), `gamma-book-generator` (só `deno fmt`) + `_shared/tutor-persona.ts`; front
  `index-CyuKHjLF.js`. Backup `/opt/wisewolf/backup-white-label-20261122T173335Z/` (banco, `frontend-dist` + md5,
  funções, `.published-functions.md5`, `migration-checksums`, `Caddyfile.before-white-label`); dist anteriores em
  `src/dist.prev9-white-label` (antes do white label), `dist.white-label-v1`, `dist.white-label-v2`.
- **Rollback:** Caddy: `cp /opt/wisewolf/backup-white-label-20261122T173335Z/Caddyfile.before-white-label
  /opt/everglades/Caddyfile && docker exec everglades-proxy caddy validate --config /etc/caddy/Caddyfile --adapter
  caddyfile && docker exec everglades-proxy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`. Front:
  `cd /opt/wisewolf/frontend/src && mv dist dist.wl && mv dist.prev9-white-label dist && cd .. && docker compose
  restart frontend`. Funções: copiar `functions/wolfie-brain` e `gamma-book-generator` do backup, apagar
  `volumes/functions/tenant-domain-allowed` e `_shared/tutor-persona.ts`, devolver o `.published-functions.md5`,
  `docker restart supabase-edge-functions`. Banco (aditivo): `drop function public.tenant_domain_allowed(text);`
  (o `resolve_public_tenant` novo só tem chaves a mais).

### 22/11/2026 (noite, 3) — Agente de conteúdo no Gamma: marca neutra, credencial técnica e views (feat/conteudo-bot-gamma)

- **Gerador (`gamma-book-generator`):** novos campos `brand` (`school` | `neutral`), `destination`
  (`SCHOOL` | `HUB`; Hub exige `neutral`) e `footerText` (≤ 60, texto puro, só no neutro → `bottomLeft`
  do Gamma). Neutro usa `GAMMA_THEME_ID_NEUTRAL`; **sem ele, recusa** (`GAMMA_NEUTRAL_THEME_NOT_CONFIGURED`)
  em vez de cair no tema padrão da conta. Action `credits` (admin ou agente) lê `GET /me` → `creditsRemaining`.
- **Sempre pendente:** material nasce `PRIVATE`/`PENDING` se o criador é TEACHER, o agente
  (`created_via=CONTENT_BOT`) ou o destino é HUB. Ir para o catálogo do Hub continua o fluxo humano de
  sempre (opt-in do SCHOOL_ADMIN + prévia + direitos + 2º aprovador SUPER_ADMIN); o gerador nunca liga
  `hub_catalog_opt_in`.
- **Acesso do agente:** header `x-content-bot-token` (sem login, sem service key). O banco guarda só o
  sha256 em `private.content_bot_credentials`; `content_bot_authenticate` (service_role) só aceita conta
  TEACHER do tenant **sem aluno vinculado**. Conta técnica `conteudo-bot` (banida no Auth, `Inativo`/
  `offboarded`, `is_test_account`). O PDF sobe como serviço e `content_bot_claim_material_object` grava a
  conta como dona (procedência do Hub). Revogar: `update private.content_bot_credentials set revoked_at = now();`.
- **Views (`openbot`, lidas por `openbot_ro`):** `conteudo_materiais` (ESCOLA / HUB_CATALOGO /
  HUB_PROFESSOR), `conteudo_geracoes_gamma`, `conteudo_creditos_gamma_mes`, `conteudo_resumos_temas`
  (só itens vistos com 3+ alunos), `conteudo_alunos_perfil` (profissão/finalidade com 2+ alunos). Nenhuma
  tem nome, contato, título ou id de aluno. Migration `20261122203000`; teste `supabase/tests/conteudo_bot_gamma.sql`.
- **Marca da escola nos livros `brand=school` (22/11, noite):** o gerador lê de `tenants.branding` o tema
  (`gammaThemeId`), o logo do cabeçalho (`gammaLogoUrl`, só https; `topRight` imagem `sm`, fora da capa) e a cor
  de destaque (`secondaryColor` → instrução ao Gamma). Wise Wolf: tema `qte9p85c7yez5ew` (azul-marinho), logo
  `https://system.wisewolflanguage.com.br/assets/brand/wise-wolf-mark-trim-20261028.png` (o `logo.png` do site tem
  fundo branco opaco), destaque #CC213B. Backup `/opt/wisewolf/backup-gamma-marca-20261122T175043Z/` (função +
  branding anterior). Desfazer: `update tenants set branding = branding - 'gammaThemeId' - 'gammaLogoUrl' where id = 'school-wise-wolf';`.
- **Imagens:** `imageOptions.source = "pexels"` (licença comercial, sem marca d'água). `webFreeToUseCommercially`
  trouxe foto de banco com marca d'água na capa (teste de 22/11). Unsplash não existe no enum da API. IA do
  Gamma (`aiGenerated`) fica fora: imagem gerada só pelo Codex.
- **No ar (22/11, ~16:40 UTC):** migration aplicada e marcada; `gamma-book-generator` copiado + linha no
  `releases/.published-functions.md5`; `.env.functions` ganhou `GAMMA_API_KEY` e `GAMMA_THEME_ID_NEUTRAL=default-light`
  (tema padrão "Basic Light", sem marca) com `--force-recreate functions`. **`GAMMA_THEME_ID` (tema da escola)
  continua vazio:** livro `school` sai no tema padrão da conta, sem logo. A conta Gamma tem 3 temas próprios
  "Tema sem título"; o Vinícius escolhe qual é o da escola. Conta técnica `conteudo-bot@wisewolflanguage.com.br`
  (id `8e541217-9b3f-49c0-a3e0-b70fe9aed643`); token no Vault do OpenBot (`WISEWOLF_CONTENT_BOT_TOKEN`).
  Testes: 2 livros de 12 páginas (36 créditos cada; saldo 11.653), ambos PENDING/PRIVATE, título "Teste técnico — …".
- **Rollback:** backup `/opt/wisewolf/backup-conteudo-20261122T163541Z/` (`postgres.dump`, `functions/gamma-book-generator`,
  `env.functions`, `.published-functions.md5`, `migration-checksums`). Função: copiar a pasta de volta + o md5 e
  `docker restart supabase-edge-functions`; env: devolver `env.functions` e `docker compose up -d --no-deps
  --force-recreate functions`. Agente: `update private.content_bot_credentials set revoked_at = now();`. Banco
  (aditivo; só se preciso): `drop view openbot.conteudo_materiais, openbot.conteudo_geracoes_gamma,
  openbot.conteudo_creditos_gamma_mes, openbot.conteudo_resumos_temas, openbot.conteudo_alunos_perfil;`
  (as colunas novas têm default e podem ficar).
### 22/11/2026 (noite, 3) — Hub: checkout com cartão, anual do Wolfie e Hub só logado (branch feat/hub-checkout-cartao)

- **Venda pelo site principal:** `wisewolflanguage.com.br/wolfie`, `/para-professores` e `/para-escolas`
  (repo `wisewolf-institucional`) vendem com checkout na própria página: PIX com QR na tela e cartão no NOSSO
  formulário (iframe com sandbox em `/pagamento/cartao.html`, CSP própria, sem Pixel/GTM). Fluxo e proteções:
  `docs/PAGAMENTOS-CARTAO.md`.
- **Cartão:** função nova `hub-card-payment` (única que recebe cartão; nunca grava nem loga) paga a 1ª
  cobrança criada pelo `create-hub-checkout` (`billingType=CREDIT_CARD`, sem cartão) e, no mensal, põe o cartão
  na assinatura (`updateCreditCard`). Conta Asaas SEM tokenização (medido 22/11). Tetos em
  `hub_card_payment_attempts` + `hub_card_payment_gate` (migration `20261122210000`).
- **Anual do Wolfie (2 meses grátis, à vista):** Foco 499, Ritmo 999, Performance 1.799 (`hub_plans.price_yearly`).
  `WOLFIE_STANDALONE_CHECKOUT_ENABLED=true` no `.env.functions` (venda do Wolfie avulso ligada).
- ⚠️ **Dois defeitos que impediam QUALQUER venda do Hub desde agosto** (0 checkouts na história):
  (1) o Asaas avança o `nextDueDate` da assinatura um ciclo quando gera a 1ª cobrança no dia, e a conferência
  exigia a data enviada → `hub_subscription_post_payload_conflict` sempre (`hubNextDueDateMatches`);
  (2) cliente do hub nascia com avisos pagos do Asaas → agora `notificationDisabled: true`.
- **Purchase (LEI 10):** Pixel com `eventID = hub_checkout:<id>` no site; CAPI com o mesmo id no `asaas-webhook`
  (`hub-purchase-capi.ts`), só na 1ª cobrança. ⚠️ **`FB_CAPI_TOKEN` não existe na VPS**: o CAPI é no-op até o token.
- **Hub só logado:** deslogado nas páginas de venda do Hub vai para o site principal (com UTMs); a raiz é o login.
  HTML estático dessas páginas com `noindex` e canonical no site principal; sitemap do hub só com termos/privacidade.
- **301 no Caddy (bloco `hub.wisewolflanguage.com.br`):** `/professores` → `/para-professores` e `/escolas` →
  `/para-escolas` (com a query). ⚠️ `/biblioteca`, `/educador-ia`, `/wolfie` e `/saas-escolar` NÃO podem ter 301:
  logado, abrem abas do portal (`portalTabForMarketingPage`); seguem com noindex + canonical. Backup do Caddyfile em
  `/opt/wisewolf/backup-hub-checkout-20261122T155554Z/Caddyfile.before-hub-301`.
- **App do Wolfie (`wolfie.wisewolflanguage.com.br`):** estava 403 desde 22/09 (`current` apontava para um build do
  SaaS). Release nova `20261122T155909Z-hub-checkout` (build de `apps/wolfie-web` desta ponta); `current` → `.../dist`.
- **Backup/rollback:** `/opt/wisewolf/backup-hub-checkout-20261122T155554Z/` (banco, `frontend-dist`, funções
  `create-hub-checkout`/`asaas-webhook`, `.published-functions.md5`, `env.functions`). Front: `cd /opt/wisewolf/frontend
  && docker compose stop frontend && mv src/dist src/dist.hub-checkout && mv src/dist.prev8-hub-checkout src/dist &&
  docker compose start frontend`. Funções: copiar as 2 pastas do backup, apagar `volumes/functions/hub-card-payment`,
  devolver o `.published-functions.md5` e o `env.functions`, `docker compose up -d --no-deps --force-recreate functions`.
  Wolfie: `ln -sfn /opt/wisewolf/wolfie-frontend/releases/20260827T131532Z-139d464bd2a3/dist current` (a release de
  agosto; a de 22/09 dava 403). Banco (só se preciso): `drop function public.hub_card_payment_gate(uuid,uuid,text),
  public.hub_card_payment_finish(uuid,text,text,text,text); drop table public.hub_card_payment_attempts;` + apagar o
  `.sha256` de `20261122210000` (o preço anual pode ficar).
- **E2E em produção (22/11):** PIX até o QR e cartão recusado pelo Asaas com a mensagem certa; sem cartão em log do
  Kong nem das funções; IP do comprador chegou público. Dados de teste apagados no Asaas e no banco.

### 22/11/2026 (noite, 2) — Inteligência financeira no ar (branch feat/financeiro-inteligencia, de85803)

- **O quê:** Relatórios → Financeiro ganha 4 telas, só SCHOOL_ADMIN/SUPER_ADMIN: **Margem por plano**
  (`unit-economics`: mensalidade − repasse − IA/Wolfie − taxa Asaas − imposto, por aluno/plano/professor),
  **Preços e equilíbrio** (`pricing`: margem por plano do catálogo, simulador de preço, ponto de equilíbrio),
  **Caixa projetado** (`cashflow-projection`: mês atual + 6) e **DRE 12 meses** (`dre-12m`). Tour
  `2026-11-23-margem-precos-equilibrio`.
- **Banco (aditivo):** migrations `20261122200000`, `…201000`, `…202000`. Tabela `public.finance_settings`
  (imposto, taxa Asaas por cobrança, US$→R$, R$/min do realtime, custos fixos extras) e as funções
  `finance_*`. Não altera `get_cashflow` nem `dre_gerencial`: lê deles.
- **Regras que valem:** imposto **não configurado** (`tax_mode=UNSET`) = margem e DRE sem imposto, com aviso.
  Caixa projetado só para a escola de quem consulta (outra escola → erro 42501, sem mistura). Repasse pago
  conta por `teacher_closings.paid_at`, não só status `PAGO`. Fechamento com mais de 2 meses sem pagamento
  fica fora da projeção e vira aviso. Plano adiantado sai da previsão pela `student_payment_allocations`.
- **Publicação isolada:** backup em `/opt/wisewolf/backup-financeiro-20261122T155124Z/` (`postgres.dump`,
  `frontend-dist`, `frontend-dist.md5`, `migration-checksums`); 3 migrations numa transação e marcadas em
  `.migration-checksums`; front anterior em `src/dist.prev7-financeiro`. Sem Edge Function nova.
- **Rollback:** front: `cd /opt/wisewolf/frontend/src && mv dist dist.financeiro && mv dist.prev7-financeiro dist
  && cd .. && docker compose restart frontend`. Banco (só se preciso): `drop function public.finance_cashflow_projection(int,text),
  public.finance_dre_completo(text,text), public.finance_pricing_overview, public.finance_unit_economics,
  public.finance_settings_get, public.finance_settings_save, private.finance_student_economics,
  private.finance_student_plan, private.finance_settings_effective;` (confira as assinaturas com `\df finance_*`)
  e `drop table public.finance_settings;` + apagar os 3 `.sha256` de `20261122200000/201000/202000`.

### 22/11/2026 (noite) — Decisões do Vinícius: lançar aula aprova resumo, OpenRouter fora, compra de minutos

- **Lançar a aula APROVA o resumo** (substitui 28/09). `private.approve_proposed_summary` (migration
  `20261122190000`): o último PROPOSED da aula vira VERIFIED (HUMAN_REVIEW, `created_by` = professor que
  lançou), com objetivo/próximo passo/lição do lançamento por cima, e entra em `student_learning_memories`
  como no `summary_save`. Dois gatilhos: `class_logs` (APPROVED + COMPLETED) e `lesson_summary_versions`
  (rascunho que nasce depois do lançamento). Não age se já houve decisão humana (VERIFIED/REJECTED), aula
  SUPERSEDED, termo revogado ou documentação bloqueada. Exceção vira WARNING: o lançamento nunca falha.
  Lote de 22/11: 265 aulas aprovadas pelo sistema (`created_by` nulo, `review_reason` com a decisão); 14
  puladas por falta de objetivo/próximo passo. Backup: `private.bkp_lesson_summary_versions_20261122` e
  `private.bkp_student_learning_memories_20261122`.
- **OpenRouter fora da Wise Wolf.** `_shared/ai-gateway.ts`: chat só Anthropic (sem reserva; erro volta no
  status da Anthropic), embeddings direto na OpenAI (mesmo modelo, `OPENAI_API_KEY`), outros endereços do
  openrouter.ai → 410. Funções checam `textAiKey()` (= `ANTHROPIC_API_KEY`). `OPENROUTER_API_KEY` comentada
  no `.env.functions`; `GOOGLE_MEET_SUMMARY_MODEL=anthropic/claude-haiku-4.5` (preço cadastrado). Bases de RAG
  existentes seguem com rótulo OPENROUTER (imutável por `guard_ai_knowledge_embedding_config`; o rótulo só diz
  a origem dos vetores); novas nascem OPENAI. **`.env.functions` só vale com `docker compose up -d --no-deps
  --force-recreate functions`** — `restart` não relê variáveis.
- **Compra de minutos no app:** `WolfieTopupModal` (PIX do `create-wolfie-topup`, QR + copia-e-cola,
  polling do pedido até PAID), no medidor de saldo e aberto sozinho em `quota_exceeded`. Preços continuam os
  da tabela `wolfie_topup_packages` até o Vinícius decidir.
- **Backup/rollback:** `/opt/wisewolf/backup-ww-decisoes-20261122T145138Z/` (banco, `env.functions`, funções, md5,
  front). Rollback das funções: copiar `functions/*` de volta + md5 e recriar o container com o
  `env.functions` antigo; aprovação: `drop trigger zz_class_log_approves_summary on public.class_logs;
  drop trigger zz_summary_draft_after_class_log on private.lesson_summary_versions;`.

### 22/11/2026 (tarde, 2) — Resumos: falha por crédito, reprocessamento e contador do professor

- **Causa dos ~65% de SUMMARY_AI_FAILED:** não era código. De 19/10 a 11/11 o OpenRouter
  devolvia 402 (`google_summary_provider_credits`, 273 falhas). Desde 12/11 a taxa é normal e
  desde 19/11 o resumo vai pela ponte (Haiku 5.5; OpenRouter de reserva). Se voltar a subir,
  olhe primeiro `error_code` em `private.google_meet_summary_generations`.
- **Reprocessamento:** ação só de serviço `retry_failed_summaries` no `google-meet` (limit ≤ 10,
  `budgetUsd` ≤ 5 por chamada) + RPCs service_role `google_meet_summary_retry_candidates` /
  `_retry_sources` + `retry_failed=true` aceito no `claim` do `google_meet_summary_backend`
  (migrations `20261122180000`, `…181000`, `…182000`). Mesma esteira, teto mensal e aceites.
  Sem limite próprio de novas tentativas: não agende sem pôr um.
- **Professor:** "Revisar resumos (N)" ao lado de "Lançar Aulas" (`ReviewSummariesButton`, RPC
  `get_meet_summary_review_queue`); só lembra e leva à fila — **lançar a aula continua NÃO
  aprovando o resumo** (decisão de 28/09; mudar isso é do Vinícius). Tour
  `2026-11-22-wolfie-trilha-revisar-resumos`.
- **Retratos do roleplay:** `public/assets/wolfie/personagens/*.webp` (gerados pelo Codex),
  escolhidos por papel e, quando o nome é claro, por gênero (`portraitFor`); senão, vetor.
- **Backup do front antes desta publicação:** `/opt/wisewolf/backup-wolfie-trilha3-20261122T124958Z/frontend-dist`;
  `google-meet` anterior em `/opt/wisewolf/backup-resumos-retry-20261122T124447Z/`.

### 22/11/2026 (tarde) — Wolfie: 2ª publicação da trilha

- **Professor:** em "Aulas de Hoje" (`TeacherDashboard`) aparece o check-in do aluno feito na véspera
  (`WolfieCheckinNote`, RPC `teacher_wolfie_checkins`, migration `20261122160000`): acertos, o que ainda
  errou e a prioridade do roleplay. Só para quem dá/deu aula ao aluno ou a coordenação. Só leitura.
- **Realtime:** `semantic_vad` com `eagerness: "low"` (paciência com quem pensa no meio da frase) +
  botão "Terminei de falar" (`useWolfieRealtime.finishSpeaking` = `input_audio_buffer.commit` +
  `response.create`, só com o aluno falando e trava de 1,5 s).
- **Cena do roleplay:** `RoleplayCounterpart` (vetor no código, sem imagem gerada) via prop
  `roleplayCast` do `WolfieTutor`, só no roleplay da trilha. Fora dele o tutor é o mesmo.
- **Memória de fatos:** os cartões do roleplay extraem até 5 fatos que o aluno disse de si
  (sem dado sensível; a citação precisa estar numa fala dele) → `wolfie_memory_items`
  (`kind` goal/professional_scenario/preferred_topic, `memory_key` `fact:*`), teto de 10 ativos.
  O realtime já lê essa tabela; a trilha seguinte usa os fatos na rotina.
- **Backup/rollback:** `/opt/wisewolf/backup-wolfie-trilha2-20261122T122841Z/` (banco, `frontend-dist`,
  `functions/wolfie-realtime-session` e `wolfie-lesson-track`, `.published-functions.md5`).
  Rollback: devolver as duas pastas de função + o md5 e `docker restart supabase-edge-functions`;
  o front como na entrada de cima, com esta pasta.

### 22/11/2026 — Wolfie: trilha da aula no ar (branch feat/wolfie-trilha-da-aula)

⚠️ **Antes do próximo release completo, junte `feat/wolfie-trilha-da-aula`** (é a branch do Mac
mais estes commits, sem reescrever nada). Release de outra branch desfaz o cartão, a função e a
migration registrada.

- **O quê:** depois de cada aula lançada e APROVADA pelo professor (`class_logs` APPROVED +
  memória VERIFIED; rascunho PROPOSED nunca entra), o aluno vê como 1º cartão do Wolfie
  "Sua aula de {dia}: {tema}" e faz 12–15 min: aquecimento → autocorreção das frases que errou
  (1ª falha só dica) → prática do tema misturada com temas antigos → fala guiada → roleplay no
  tutor existente com 3 objetivos → cartões de erro + 1 prioridade. Revisões D+1/3/7/14/30
  (14 e 30 só com ≥70% na anterior) e check-in na véspera da próxima aula.
- **Onde:** função `wolfie-lesson-track`; tabelas `wolfie_lesson_tracks` / `wolfie_lesson_reviews`
  (migration `20261122140000`, só service_role: `content`/`items` guardam o GABARITO);
  `src/components/wolfie/lessonTrack/*`; tour `2026-11-22-wolfie-trilha-da-aula`.
- **Custo:** geração 1× por aula (unique `class_log_id` + lease), Haiku pela ponte; correção
  por IA só em resposta livre, teto 24/trilha; cartões do roleplay 1× por trilha (reserva).
- **QA sem aula falsa:** conta `is_test_account` usa trilha `test_fixture` (class_log nulo) com
  `lesson_input` inventado. O wolfie-brain suprime IA para conta de teste — o roleplay de teste
  precisa de sessão-fixture.
- **Publicação isolada (release 20261122T114628Z):** backup do banco em
  `/opt/wisewolf/backup-wolfie-trilha-20261122T114628Z/postgres.dump`, front anterior em
  `.../frontend-dist` e `src/dist.prev-wolfie-trilha`; função copiada para
  `volumes/functions/wolfie-lesson-track` e registrada em `.published-functions.md5`;
  migration aplicada e marcada em `.migration-checksums`.
- **Rollback:** `cd /opt/wisewolf/frontend && docker compose stop frontend && mv src/dist
  src/dist.trilha && cp -a /opt/wisewolf/backup-wolfie-trilha-20261122T114628Z/frontend-dist src/dist &&
  docker compose start frontend`; tirar a pasta da função + a linha no `.published-functions.md5`
  e `docker restart supabase-edge-functions`. As tabelas novas podem ficar (aditivas, sem uso).

### 22/11/2026 — Cobrança SÓ pelo número financeiro + aviso aos alunos

Decisão da direção: na escola com o número financeiro (linha em `whatsapp_instances` com
`FINANCE_WHATSAPP_INSTANCE`), toda cobrança sai só por ele. `resolveFinanceWhatsAppInstance`
devolve `null` quando ele está desconectado e quem chama ESPERA: régua/lembretes
(`notify-payment-due`) pulam o WhatsApp (o e-mail segue), aviso de nova cobrança/vencimento
(`_shared/payment-notice.ts`) recusa, confirmação de pagamento volta para `pending`
(`finance_whatsapp_disconnected`) e o Pix manual (`generate-student-manual-pix`) não envia
(a tela avisa; antes saía pelo número de quem gerou). ⚠️ Nunca religue o fallback para a
central: a direção avisou os alunos que cobrança de outro número não é da escola. Escola sem
a linha continua na central. Log: `número financeiro desconectado`.
Pop-up único para aluno (`components/FinanceNumberNotice.tsx`, RPC
`my_finance_whatsapp_notice`, migration `20261122120000`): foto nova, número, "Abrir no
WhatsApp" e alerta contra cobrança de outro número; "Entendi" grava
`feature_tour_views` (`aviso-2026-11-22-numero-financeiro`). O telefone fica SÓ em
`private.finance_whatsapp_contacts` (preenchida na VPS, nunca no repositório público);
sem linha = sem pop-up.

### 22/11/2026 — Primeiro toque não insiste em número sem WhatsApp (hotfix)

O primeiro toque do `funnel-sweeper` (a cada 5 min, horário comercial) desfazia a marca
quando o envio falhava e seguia para o próximo lead: 11 leads NEW com número que não existe
no WhatsApp eram tentados em TODA rodada (~130 recusas 400/h no `whatsapp_outbound_ledger`
pela central, desde pelo menos 21/11). Nada chegava ao WhatsApp (a Evolution recusa antes),
mas sujava o livro e os logs. Agora `whatsappNumberStatus` (`_shared/evolution-send.ts`)
consulta `chat/whatsappNumbers`; só "não existe" confirmado grava
`automation_sent` kind `SDR_NO_WHATSAPP` (por telefone; não conta no teto de 15/dia) e o
lead sai do primeiro toque. Falha da consulta segue o envio como antes. O lead continua NEW
no CRM para a equipe. Publicado por hotfix (scp das duas peças), backup em
`/opt/wisewolf/backups/hotfix-primeiro-toque-sem-whatsapp-20261122T151453Z`; no próximo
release completo o drift guard acusa `funnel-sweeper` e `_shared`: é este hotfix.

### 22/11/2026 — Número só do financeiro no ar (ex-suporte W-Tech)

O número do antigo "Suporte W-Tech Brasil" (final 6468) já estava no MESMO
Evolution da Wise Wolf (`api.2b.app.br`, motofix-vps) como
`saldanha-tenant-06d8fb73-…` (tenant de teste do MotoFix, bloqueado). Soltei do
MotoFix (`tenants.whatsapp_instance = null`, webhook do MotoFix desligado),
renomeei para "Wise Wolf Financeiro" com o logo e recado novo, e publiquei o lote
de 21/11 (release `20261122T052732Z`, com migration `20261121120000`). Na VPS:
`FINANCE_WHATSAPP_INSTANCE` em `.env.functions`, linha em `whatsapp_instances`
(dono = diretor, inbox v3, `updated_at` anterior à central) e aquecimento em
`whatsapp_outbound_policy` desde 22/11. Toda a régua de cobrança (diária, D-3,
D-10/D0, vencidas, nova cobrança, vencimento alterado, confirmação de pagamento)
sai por ele; resposta do aluno fica na Inbox, sem IA. Pix manual da direção
(`generate-student-manual-pix`) ainda sai pelo número de quem gerou/central.
Backups: `/opt/wisewolf/backups/numero-financeiro-20261122/` (wisewolf-vps) e
`/root/backups/numero-financeiro-wisewolf-20261122/` (motofix-vps). O número
continua em 35 grupos antigos (W-Tech, MotoFix, cursos): sair deles é decisão
da direção. Desfazer: remover a env e recriar `functions`, apagar a linha.
⚠️ **Às 05:07 UTC de 22/11 o WhatsApp deslogou o aparelho (código 401).** O Evolution segue
dizendo `open`, mas todo envio dá `Connection Closed` (restart e connect não resolvem). Marquei a
linha de `whatsapp_instances` como `disconnected`: a cobrança volta à central até alguém parear o
celular do 6468 de novo (QR/código). Depois de parear: `status = 'open'` na linha e sair dos 35
grupos (lista em backup, autorizado pela direção). Sem parear, `FINANCE_WHATSAPP_INSTANCE` é inofensiva.

### 21/11/2026 — E-mail de cobrança com a marca, número só do financeiro e "quem abriu a cobrança"

- **E-mail com HTML:** `_shared/payment-email.ts` (`renderPaymentEmailHtml`) é o único renderizador, usado pela diária (`notify-payment-due/daily.ts`), marco de 30 dias (`index.ts`) e avisos/lembretes/recibo. Tudo escapado; só link do Asaas vira clicável; `text` continua como alternativa. Logo só para `school-wise-wolf`: `https://system.wisewolflanguage.com.br/assets/brand/wise-wolf-logo.png` (conferido 200 image/png), sobrescrevível por `PAYMENT_EMAIL_LOGO_URL`. Outras escolas: só o nome.
- **`FINANCE_WHATSAPP_INSTANCE`** (vazia = central, como antes): avisos financeiros (diária, régua, D-3/D-10/D0, nova cobrança/vencimento alterado, confirmação de pagamento) saem por ela quando está cadastrada e `connected` NESTA escola; senão, central. Ela nunca vira a "central" (`loadTenantAdminWhatsAppInstance` a exclui) e o `whatsapp-inbound` guarda a mensagem recebida nela na inbox sem nenhum agente de IA (`finance_inbox_only`). Cerca durável e "já avisado hoje" não olham instância. ⚠️ A instância precisa estar em `whatsapp_instances` da escola, dona = SCHOOL_ADMIN ativo, `inbox_enabled=true`, mesma integração Evolution (a confirmação de pagamento confere o vínculo no banco).
- **Cobrança visualizada:** `asaas-webhook` trata `PAYMENT_CHECKOUT_VIEWED`/`PAYMENT_BANK_SLIP_VIEWED` antes de qualquer processamento de status (`asaas-webhook/payment-view-alert.ts`): grava `student_payments.provider_viewed_at` e, uma vez por fatura por dia (`payment_view_alerts` + chave da fila), avisa o canal `financeiro` (cai no grupo da direção). Função nova `resend-webhook` (Svix, `RESEND_WEBHOOK_SECRET`) grava `opened_at`/`clicked_at` nas intenções de e-mail e `email_opened_at`/`email_clicked_at` na fatura — abertura é "provável", não avisa ninguém. Migration `20261121120000_cobranca_visualizada_e_email_aberto.sql`. Painel: Mensalidades mostra "Visualizada em" / "E-mail aberto (provável)"; tour `2026-11-21-cobranca-visualizada`.

### 19/11/2026 — Avisos de cobrança da escola no lugar dos avisos pagos do Asaas

A escola desligou todas as notificações do Asaas (custavam por e-mail/SMS) e os
clientes novos nascem com `notificationDisabled: true`. O sistema cobre por
WhatsApp (instância central) + e-mail (Resend, `_shared/payment-email.ts`):
nova cobrança e vencimento alterado (webhook → `notification_queue` kinds
`PAYMENT_CREATED`/`PAYMENT_UPDATED` → `process-notification-queue/payment-notice.ts`),
lembretes D-10 e D0 com linha digitável/Pix (cron das 09h, `lembretesD10D0`) e
comprovante do Asaas na confirmação + recibo `PAYMENT_RECEIVED_EMAIL`. Cerca
durável com nomes datados pelo vencimento (`PAYMENT_UPDATED_WHATSAPP_YYYYMMDD`,
`PAYMENT_DUE_REMINDER_D10_/D0_YYYYMMDD`), exige fatura PENDING e releitura do
Asaas; e-mail em `payment_notification_email_attempts`. Cartão não recebe
"pague pelo link". Vencidas seguem na régua/cobrança diária. Migration
`20261119120000` (aplicar antes das funções).
**Publicado em 19/11/2026 como hotfix de edge function** (migração aplicada à parte, 6 funções + 3 `_shared` copiados, sem frontend). Backup e passo a passo para desfazer em `/opt/wisewolf/backups/hotfix-avisos-escola-20261119/`. Os 71 clientes do Asaas da escola já estão com `notificationDisabled=true` (registro em `/root/asaas-avisos-desligados-20261119.log`). Os 3 `_shared` novos estão nos cinco pontos do `release.sh`. No próximo release completo o drift guard acusa as 6 funções: é este hotfix, já integrado; use `DEPLOY_ALLOW_FUNCTION_DRIFT=1` só depois de conferir que o diff é este.

### 16/11/2026 — Número de outra instância do servidor não fala com a IA

O Evolution é compartilhado com a MotoFix. Um vigia do Nacional Hidro mandou
alerta pela `prof-diretorww-d6bg` ao número da `motofix-master`; a atendente da
MotoFix e a Michelle conversaram sozinhas (19 mensagens) e a MotoFix abriu um
lead "Wise Wolf". `whatsapp-inbound/internal-numbers.ts`: DM vinda do número de
qualquer OUTRA instância do servidor (lista de `fetchInstances`, cache 10 min)
fica na inbox e nenhum agente responde; servidor fora não bloqueia ninguém.
⚠️ Nunca use a instância da Wise Wolf para avisos de outro projeto.

## 02/10/2026 — Retomada das cobranças diárias adiadas por cadência

A rotina diária tem um cron privado de retomada a cada dois minutos entre 09h
e 19h58 Brasília. Ele seleciona somente intenções WhatsApp do dia em CLAIMED,
lease vencida, zero POSTs e motivo throttled_*. Revalida a elegibilidade local e
chama o endpoint oficial, que revalida Asaas e a cerca durável. Nunca retoma
SENT/SUBMITTING/UNKNOWN, dias anteriores, aluno que pagou ou escola sem opt-in.
Migration `20261002195356_retry_daily_student_collections.sql`, teste SQL com
rollback e runbook `docs/runbooks/daily-student-collections.md` registrados no
release. É conclusão de envio pendente; não é uma segunda cobrança no dia.

# Wise Wolf SAAS — CLAUDE.md

### 02/10/2026 — Boas-vindas com acesso pela fila da matrícula

Conclusão não exige mais feedback pedagógico da experimental (a emissão já não
exigia); mantém as guardas financeiras e do CRM. `ENROLLMENT_STUDENT_CONFIRMED`
leva login, portal verificado e orientação de senha pela fila durável. Worker e
cerca revalidam identidade e origem; recibo aceito marca `wa_welcome_sent` sem
reescrever `contract_sent_at`. A página não envia em paralelo com a fila.
Sem backfill de avisos antigos. Migrations `20261002195026`/`20261002195728`,
testes SQL e tour da direção no release. Rastreio e reparos autorizados de Maria
Izabela/André/Cleice, atribuição retroativa da Maria à Gabriela com R$109 pendentes
até a PRIMEIRA MENSALIDADE (nunca taxa), e acompanhamento de liquidação:
[runbook](docs/runbooks/enrollment-welcome-and-access.md).

### 02/10/2026 — Cobrança diária em WhatsApp e e-mail

A direção autorizou cobrança diária por ambos os canais. O opt-in em
`daily_payment_collection_settings` troca os marcos da escola pelo fluxo
`notify-payment-due/daily.ts`, no cron existente às 09h Brasília, todos os dias.
Cada dia usa o calendário local. Revalida pagamento não excluído e OVERDUE no
Asaas, cliente/assinatura do aluno, vínculo e atividade atuais, sem fixture ou
encerramento em andamento. Não muda status financeiro para autorizar envio.
Dependente usa responsável financeiro; e-mail autenticado e endereço coincidente.
WhatsApp e e-mail independentes e duráveis por fatura/dia; resultado incerto não
autoriza um segundo POST naquele dia. Faturas antigas sem vínculo ativo não
entram na rotina. Texto firme, com link, regularização/negociação, sem ameaça
inventada. Migration `20261002192214` e teste transacional registrados no release,
teste Deno de identidade/cancelamento/dia/canais/idempotência. Tour da direção.
Fluxo e execução pontual: [runbook](docs/runbooks/daily-student-collections.md).

### 01/10/2026 — Confirmação privada de repasses pagos

A direção faz o PIX do professor e usa **Confirmar PIX feito**, pela RPC
`confirm_teacher_payout`: grava `paid_at` e `PIX_MANUAL`, preserva NF/isentos e
prepara o aviso privado. Não inicia transferência. Tentativa Asaas vinculada
exige conciliação; no caminho integrado, só `COMPLETED` com identidade correta
preenche a data e prepara a confirmação. Fechamento do mês e aprovação de NF
não equivalem a pagamento. No saque, `set_vendor_withdrawal_status(...,'PAID')`
prepara o aviso ao afiliado depois de registrar a baixa.

Dois tipos na fila oficial: `TEACHER_PAYOUT_CONFIRMED` e
`AFFILIATE_PAYOUT_CONFIRMED`, sempre pela instância central para o telefone do
próprio perfil do tenant. Valor/competência/data saem da fonte financeira. Uma
intenção por repasse; revalidação imediatamente antes do envio bloqueia telefone,
tenant, valor ou pagamento alterados. Fixtures suprimidos; contato ausente é
mostrado à direção na confirmação. Sem backfill de pagamentos históricos.

Migration `20261001202946` e teste transacional `payout_confirmation_notifications.sql`
registrados no release; testes do botão manual e de roteamento. Tours da direção,
professor, afiliado e aluno com conta afiliada vinculada. O motor de novidades
agora atende SALESPERSON sem inventar tour de boas-vindas para esse papel.
PIX Asaas permanece sujeito às três flags de homologação/habilitação existentes.

### 01/10/2026 — Saques de afiliados e rateio com comissão/Turbo

Novo pedido de saque entra na fila oficial para o canal Financeiro, com fallback
Direção/Gestão. O envio revalida pedido, tenant, destino e texto; fixtures não
entram na fila. Aprovação continua manual e **não transfere dinheiro**: conferir
o PIX na ficha, efetuar o repasse e só depois marcar pago. Não há reenvio ou
backfill de pedidos anteriores.

A base operacional do rateio desconta salário previsto pela régua canônica,
incluindo Turbo, **e a comissão confirmada/paga da matrícula uma única vez**, no
primeiro pagamento mensal vinculado à oferta. Taxa de matrícula e mensalidades
seguintes não repetem essa comissão. Atribuição retroativa só entra com vendor e
autorização registrados na metadata da oferta. Resultado negativo implica base
e dízimo zero; o déficit aparece no aviso. Essa prévia não substitui o lucro
final do DRE, que considera as demais despesas/taxas e a folha realizada.

O contexto do bot da gestão, avisos individuais, fechamento mensal e tela de
rateio usam essa base. O custo docente já seguia `teacher_student_rate`; agora
os avisos explicitam Turbo e as tarifas aplicadas ao aluno. A regra vigente é
`rolling_30_days` (não mês fechado): 30 dias sem falta confirmada do professor,
carteira mínima e sem contestação aberta. Na Wise Wolf, desde 09/09, as posições
1–6 têm R$ 8/aula e 7+ R$ 10,50/aula quando elegíveis; Turbo ativo não eleva toda
a carteira. Preservar eventuais pisos contratuais por aula.

Migration `20261001164903`, teste transacional
`supabase/tests/affiliate_net_payment_split.sql` e tour da direção registrados
no release. O fixture de integridade de antecipação usa o mês da data original
(`today-7`) para escolher uma competência anterior, inclusive na virada do mês.
Fluxo detalhado: [runbook](docs/runbooks/affiliate-withdrawals-and-net-split.md).

### 30/09/2026 — Encaminhamento do acompanhamento e experimental concluída

`care_begin_handoff` faz a tomada única do encaminhamento; o trigger ativa a
trava canônica com `handoff_requires_release`. O prazo visual de 72 h não libera
essa trava: a direção usa Devolver para IA. A inbox mostra esse estado mesmo após
o prazo. Mensagens fragmentadas aguardam 8 s; somente a última pode responder,
com releitura após o modelo e antes de marcar reposição. HANDOFF não cai no
recado genérico. Falha de consulta interrompe o atendimento automático.

`reconcile_completed_trial_lead` (somente service_role) liga CRM a uma única
experimental concluída, no mesmo tenant e telefone, sem fixture nem conflito,
com auditoria e preservando handoff/estado terminal. Existência de aula concluída
bloqueia novo agendamento mesmo quando o contexto de fechamento envelhece. O
treinamento de novos leads deixa de entrar no fechamento; pergunta sobre o
período da Wise Wolf recebe 7h–22h30, sujeito à confirmação do professor, sem
confundir esse período com slots livres da experimental. Migration
`20260930203752` e teste transacional `care_handoff_completed_trial.sql` no
release; testes de fragmentação e política comercial. Reparos exatos: vínculo
de Marcelo à aula de 22/09 e trava do encaminhamento de Verônica, sem mensagens,
contratos, reservas ou alteração do pedido de cancelamento. Backup prévio:
`/opt/wisewolf/backups/care-trial-before-20260930.sql`.

### 28/09/2026 — Número de confirmação não cai no acompanhamento semanal

`routeLessonQualityReply` intercepta 1/2/3 sem citação quando há auditoria canônica
recente, enviada à mesma escola/instância/destino, e pede link ou RESPONDER; nunca
grava presença por inferência nem afrouxa contato verificado. Sem auditoria, o
número continua disponível aos demais menus. Consulta falhou → interrompe, não
cai na IA. `careReplySpeaksAsStudent` veta inversão de papéis e entrega a humano
sem enviar resposta/resumo inventado. Regressões nos testes já registrados dos
dois módulos. Histórico e confirmações existentes permanecem intactos.

Guia técnico para o Claude Code neste projeto.

---

## Stack do Projeto

> ⚠️ **NÃO usamos a nuvem da Supabase.** Tudo roda na VPS própria
> (`179.236.255.4`, host SSH `wisewolf-vps`). O que roda lá é a **stack Supabase
> self-hosted** — não é PostgreSQL puro. Confundir as duas coisas leva a desligar
> container achando que é sobra, ou a tentar deploy pelo caminho errado.
>
> 🚚 **Desde 16/10/2026 a VPS é a da Everglades** (antes: `187.127.46.251`, a VPS
> da Forza Motos, que não hospeda mais o Wise Wolf). Mesmas pastas em
> `/opt/wisewolf`. O que mudou: quem publica os domínios é o **Caddy da
> Everglades** (`/opt/everglades/Caddyfile`, bloco "Wise Wolf"), não mais o
> Traefik — os labels `traefik.*` dos composes não têm efeito lá. Domínio novo
> ou mudança de header = editar esse bloco, `caddy validate` e `caddy reload`
> no container `everglades-proxy`. A VPS é compartilhada com o site da Everglades
> e o Edital Lei Seca: nada de `docker system prune`/restart geral.

- **Frontend:** **Vite** + React + TypeScript + Tailwind CSS (`vite build`).
  Não é Next.js — não existe `next.config.*` nem App Router. `App.tsx` na raiz.
- **Backend (VPS):** `supabase-db` (**Postgres 17.6**) · `supabase-rest`
  (PostgREST) · `supabase-auth` (GoTrue) · `supabase-kong` (gateway) ·
  `supabase-edge-functions` (**Deno**) · `supabase-storage` · `supabase-studio`
- **IA:** OpenAI Realtime (`wolfie-realtime-session`), OpenRouter
  (`wolfie-brain`, `pedagogical-content`, `lesson-planner`), OpenAI TTS
  (`wolfie-tts` → `gpt-4o-mini-tts`)
- **Pagamentos:** Asaas
- **Deploy:** VPS própria — frontend servido por **nginx** em
  `system.wisewolflanguage.com.br`; API em `api.wisewolflanguage.com.br`

**Guarda-corpo no código:** `lib/supabase.ts` **lança erro** se
`VITE_SUPABASE_URL` terminar em `.supabase.co` — um build apontado para a nuvem
falha antes de autenticar. O `vercel.json` na raiz é resíduo: a produção não
passa pela Vercel (nenhum header `x-vercel-*`; o domínio resolve para a VPS).

---

## 🧭 Toda funcionalidade nova sobe com TOUR DE NOVIDADE ✅

> **Regra da direção (16/09/2026): release que muda o que o usuário vê leva junto um
> tutorial guiado.** Quem abre a plataforma depois da atualização é levado pela mão
> até a novidade, uma vez, e pode rever em **Novidades** no menu do avatar.

**Como funciona (motor único, `components/tour/GuidedTour.tsx`):**
- **Catálogo:** `lib/featureTours.ts` — lista `FEATURE_TOURS`, uma entrada por release,
  id `AAAA-MM-DD-slug`, papéis que recebem, passos apontando para `data-tour="..."`.
- **"Já vi":** tabela `feature_tour_views (user_id, tour_id)` — por usuário, vale em
  qualquer aparelho (migration `20260916200000`). RLS: cada um grava só o seu.
- **Quando abre:** `App.tsx`, no mesmo efeito do tour de boas-vindas. Primeiro acesso
  (`profiles.onboarded = false`) → boas-vindas, e ao concluir **marca todas as
  novidades como vistas** (quem acabou de conhecer o produto viu tudo como novo).
  Senão → primeira novidade do papel ainda não vista. **Erro na leitura não abre
  tour nenhum** — incomodar por engano é pior do que deixar para "Novidades".
- **Alvo invisível é pulado** (celular com `hidden lg:flex`, papel sem o recurso).
  O motor escolhe o primeiro `[data-tour]` **visível** — menu lateral e barra do topo
  levam ambos `sidebar-nav`, e só um está na tela.

**Checklist ao entregar funcionalidade visível:**
1. `data-tour="<alvo>"` no elemento que o passo aponta.
2. Entrada nova **ao fim** de `FEATURE_TOURS` (data da release no id).
3. `lib/featureTours.test.ts` varre `components/` e `App.tsx`: **alvo que não existe
   no código reprova o teste** — o tour nasce amarrado à tela. Também recusa id
   repetido, fora de ordem, passo sem `view`.
4. Texto de cada passo se sustenta sozinho (o anterior pode ter sido pulado).

⚠️ Não use `profiles.onboarded` para novidade: é booleano do primeiro acesso, não uma
lista que cresce a cada release. E não guarde "já vi" só no localStorage — reapareceria
no celular, no notebook e depois de limpar cache.

---

## Navegação: menu no topo + trilho de atalhos é o padrão ✅

Copiado do `components/shell/` do MotoFix em 16/09/2026. Diretor e professor abrem
com **categorias no header + trilho de 64px à esquerda** (arrastar do dropdown,
reordenar, "×", "+", teto 10); o botão ⇄ no header volta para a lateral clássica, e a
escolha fica no localStorage por usuário (`wisewolf.navLayout.<uid>`,
`wisewolf.shortcuts.<uid>`). Aluno, vendedor e coordenador ficam na lateral (menu
curto, sem seções). Celular não muda: gaveta + barra inferior.

- **Fonte única dos menus por papel: `lib/navModel.ts`** (`buildMenuItems`). O
  `ModernSidebar`, o `TopNav` e o `ShortcutRail` leem a mesma lista — item novo do
  diretor continua entrando por `lib/adminNav.ts` + `allowedAdminTabs`.
- **Perfil · Tour guiado · Novidades · Sair moram no menu do avatar** (`UserMenu`),
  porque no layout de topo a sidebar (e o rodapé dela) some no desktop.
- ⚠️ Preferência de layout **não é dado de negócio** — não vai para `profiles` (coluna
  nova ali exige `profileColumns.ts` + auditoria).

---

## Wise Wolf Hub — a Biblioteca é o produto de entrada para o professor autônomo ✅

> **Decisão da direção (17/09/2026):** o Hub vende **estrutura de materiais por nicho × nível**
> para o professor autônomo usar com os alunos dele (Professor Essencial R$59 = só biblioteca);
> Educador IA/Wolfie são expansão e o **tenant (Professor Negócio) é o upsell**. Todo o acervo
> é de autoria da Wise Wolf, liberado para licenciamento por assinatura.

**Estado medido antes:** catálogo "aberto" desde 26/08 com **1 item** (e a prévia dele era outro
PDF); 2 contas de QA, 0 trials, 0 checkouts, 0 leads na história. Estava no ar sem estoque.

**O trilho de publicação (não invente outro):** `pedagogical_materials` → consentimento do diretor
(`hub_catalog_opt_in`, `hub_rights_basis`, `hub_rights_declaration`, `hub_preview_source_path`) →
verificação por **outro** ator (`hub_commercial_approved`, `hub_rights_verified_by`, SUPER_ADMIN)
→ edge `sync-hub-material` copia FULL e PREVIEW para o bucket privado `hub-library` → trigger
`hub_sync_pedagogical_material_catalog` espelha em `hub_content_items` (ativo/publicado). Guardas:
`hub_material_object_has_provenance` (o arquivo tem de estar em `materials` sob
`<tenant>/<uid>/<uuid>.pdf` com `storage.objects.owner_id` de perfil do tenant),
`hub_validate_material_publication_sources`, e `private.hub_catalog_is_ready()` (fail-closed).

- ✅ **35 materiais da escola publicados em 17/09/2026** pelo trilho acima, com prévia GERADA
  (2–3 páginas iniciais, marca d'água "AMOSTRA · WISE WOLF HUB" + rodapé; script em sessão, não
  no repo). Curadoria feita por SQL com `auth.uid()` nulo (caminho previsto para service jobs),
  `requested_by` = diretor, `verified_by` = SUPER_ADMIN, declaração cita a autorização da direção.
- ⚠️ **Upload com service role não carrega `owner_id`** — a provenance falha. Depois de subir a
  prévia, `update storage.objects set owner_id = <uid do diretor>` para os objetos novos.
- ⚠️ **`sync-hub-material` processa 10 por chamada** e o worker morre em 150 s: chame com
  `materialIds` em lotes de ≤5 (35 itens = 7 chamadas, todas < 10 s).
- ⚠️ **Nicho NÃO carrega nível.** `B2_GERAL`, `BUSINESS_ENGLISH_B2`, `TOEFL_TRIAL_LESSON_B1B2` e
  `B1_TOEFL` foram remapeados para `GENERAL`/`BUSINESS`/`TOEFL_IELTS` (e apagados de
  `tenant_niches`); o Hub só tem rótulo para os nichos base (`NICHE_META` do
  `MaterialsLibrary`) — chave custom apareceria crua no catálogo.
- **Livros no Hub** (`hub_collections`) não nascem sozinhos: espelhar `pedagogical_collections`
  por título e gravar `collection_id`/`part_number` nos itens, senão o modo "Pastas" não agrupa.
  Hoje: BOOK A1 (5), BOOK A2 (3), BOOK B2 (5), Business English B2 (8), KIDS A1 (5 — o "PART 5"
  da escola é o mesmo arquivo do PART 4, ficou fora), TOEFL B1 (6) + avulsos.
- **Fora do catálogo de propósito:** "Teste" (é o onboarding interno de professores),
  "COMO MONTAR AULA?" (metodologia interna) e o KIDS PART 5 duplicado.
- **Órfãos recuperados (17/09, a pedido da direção):** dos 18 itens inativos sem fonte (material
  apagado da escola depois do espelho de julho), **6 eram únicos** e foram ativados direto em
  `hub_content_items` — FULL continua em `hub-library/pedagogical/<id antigo>/material.pdf`,
  prévia gerada em `pedagogical/<item id>/preview.pdf` (`metadata.source =
  curated_recovery_20260917`): English for Travelers A1 (2), Cyber Wolf IT A1, Wise Wolf Part 3
  A2 TI Edition, BOOK B1 WISE WOLF Part 1 (livro B1 criado no Hub), TOEFL Trial Lesson B1/B2.
  Os outros 12: 10 eram **cópias byte a byte ou de conteúdo** de itens já publicados (TOEFL
  módulos, Business Units 1,2 e 17-20), "Onboarding do Professor" é MATERIAL INTERNO. ⚠️ Esses 6
  **não existem na biblioteca da escola** — editar título/nicho é SQL no Hub, não a tela.
- **Item órfão "English for IT Students"** (fonte apagada) foi mantido: prévia própria em
  `pedagogical/b727e699…/preview.pdf`, nicho TECH. Total no ar: **42 itens, 7 livros**.
- **Lacunas de estoque** (o que a promessa "por nicho e nível" ainda não cobre): Kids acima de
  A1, Business abaixo de B2, Viagem/Tech só A1–A2, Medicina vazio, C1/C2, Geral B1 com uma
  parte só. O que cobre isso é o **gerador de material** abaixo.

**Gerador de material (Educador IA, desde 18/09/2026):** aba Educador IA do portal tem dois
modos — *Gerar material* (default) e *Planner de aula*. O gerador não precisa de perfil de
aluno: tipo (`worksheet | quiz | vocab_cards | grammar_drill | reading | conversation`) ×
nicho × nível × tema → `pedagogical-content` com `hubMode: true, action: "material"`
(`components/hub/HubMaterialGenerator.tsx`).
- **Servidor:** `pedagogical-content/hub-material.ts` (puro, testado) tem o prompt, o
  **schema estrito por tipo** (structured output, `strict: true` — todo objeto com
  `additionalProperties: false` e `required` completo, sem `minItems`) e a normalização, que
  passa cada questão de múltipla escolha pela **auditoria de gabarito do `wolfie-activity`**
  e descarta a reprovada (`dropped_items`). Reprovou o material inteiro → retry no modelo de
  mais precisão; ainda assim → 502 e **a reserva é liberada, não cobra**.
- **Cota:** a mesma `educator_ai.generate` do planner (Descoberta 2, **Essencial 3/mês**
  — migration `20260918030000`, decisão da direção de 18/09; Pro 40/mês, Studio 120/mês).
  Plano com limite 0 vê a tela de bloqueio. Reserva → geração → `hub_educator_materials` →
  commit; idempotente por `requestKey`.
  ⚠️ **Cota de plano do Hub muda por MIGRATION, nunca por UPDATE na mão**: o seed de
  `marketing_hub_foundation` roda a cada release com `on conflict do update` e devolveria
  o valor antigo no deploy seguinte.
- **Tabela `hub_educator_materials`** (migration `20260918020000`): escrita só service_role,
  leitura/apagar pelo criador ou OWNER/ADMIN da conta (mesmo desenho de `hub_educator_plans`).
  Teste `supabase/tests/gerador_de_material_do_hub.sql`.
- Medido em 18/09 dentro da VPS com `openai/gpt-4o-mini`: worksheet, quiz e conversação em
  6–8 s, ~1.000 tokens cada, 0 questões descartadas; o schema estrito foi aceito pelo provedor.
- Impressão: `window.print()` com CSS que esconde tudo fora de `#hub-material-print`; o
  toggle "versão do professor" decide se o gabarito sai no papel. Copiar texto sempre leva o
  gabarito (quem copia é quem ensina).
- **Motor v2 (18/09, pedido da direção):** todo material é personalizado ao **objetivo do
  aluno** (`goal`, texto livre: "logística numa multinacional", "estudante de gastronomia",
  "intercâmbio no Canadá") e à **faixa etária** (`audience` kids/teens/adults), e carrega
  três blocos comuns: `grammar_focus` (UM ponto escolhido do **leque gramatical do nível**,
  `CEFR_GRAMMAR_MAP` em `hub-material.ts` — o modelo não pode usar estrutura acima do
  nível), `opportunity_pt` (a "porta que abre": o que o aluno passa a conseguir fazer no
  objetivo dele) e `ai_homework` (2 tarefas com o prompt pronto em inglês para o aluno colar
  no ChatGPT/Wolfie e a dica de como continuar — ensina o aluno a se virar com IA).
  Leitura ganha `strategies` (skimming com tempo, scanning com resposta, chunking com
  tradução, shadowing com foco); conversação ganha `shadowing`. Foco gramatical ausente
  reprova o material (retry → 502, não cobra). Medido com o provedor real: logística B1 →
  present perfect para status de embarque; gastronomia A1 → there is/are na cozinha; teen
  intercâmbio A2 → present continuous com a host family. `goal`/`audience` são colunas
  (migration `20260918040000`); o resto vive no jsonb `material`.
- **Jornada de 90 dias (`kind = journey`, migration `20260918050000`):** plano de 12 semanas
  por objetivo — cada semana com tema, ponto gramatical em progressão dentro do nível, tipo de
  material, resultado, 3 passos da aula de 30 min e lição; checkpoints (4/8/12) e **ações de
  retenção** para o professor (semanas 1/3/6/10, só na versão do professor). Semana faltando
  ou tipo inventado reprova (`MATERIAL_JOURNEY_INCOMPLETE`). Sem blocos comuns (a jornada é
  o plano; o material da semana é que os carrega). Na tela, "Gerar <tipo> desta semana"
  pré-preenche tipo + tema mantendo objetivo/nível/faixa — é a estrutura que o professor
  mostra na primeira aula e o que atravessa o 3º mês. Medido: teen A1 → to be, possessivos,
  there is/are, present simple…; gastronomia B1 → present perfect, first conditional, modais…

**Assentos de aluno no Hub (18/09, migration `20260918060000`):** o aluno do professor entra
no ambiente do professor como membro `MEMBER/LEARNER` — sem tenant. `team.seats` do plano é o
número de alunos (Descoberta 1 · Essencial 2 · Pro 8 · Studio 25 · Institucional 100).
- **Convite por link:** `hub_invite_learner(conta, perfil)` grava `invite_token` (64 hex, 14 dias)
  em `hub_educator_learners`; o professor manda `https://hub.wisewolflanguage.com.br/?convite=<token>`
  pelo WhatsApp (`HubLearnersPanel`, modo "Meus alunos" da aba Educador IA). O `HubApp` lê
  `?convite=` (guardado em `sessionStorage` para sobreviver ao login), mostra a prévia
  (`hub_learner_invite_preview`, anon) e `hub_accept_learner_invite` cria membership + perfil de
  membro e liga `member_user_id`. Convite renovado do mesmo aluno não conta assento novo.
- **O gabarito nunca sai do servidor:** o aluno não tem select em `hub_educator_materials` nem
  em `hub_learner_assignments`; recebe tudo por `hub_learner_desk`, que passa cada material por
  `private.hub_strip_answer_keys` (tira `correct`, `explanation_pt`, `answer`, `model_answer`,
  `tip_pt`, `watch_out_pt`, `teacher_notes_pt`, `retention_moves_pt`, resposta do scanning e
  tradução dos chunks). `hub_complete_assignment` marca feito + recado; o professor vê em
  `hub_list_learner_seats` (RPC-only: a tabela de perfis de aluno não tem grant a authenticated,
  e policy que consulte essa tabela por dentro dá "permission denied" — use predicado definer).
- **Navegação do aluno convidado** (`subjectRole = LEARNER` numa conta que não é `LEARNER`):
  só "Meus estudos" (`HubStudentDesk`) e Wolfie quando `wolfie.turn` do plano > 0. Sem
  biblioteca (licença é do professor), sem planos, sem Educador IA. Conta pessoal de aluno
  (audience `LEARNER`, Wolfie individual) não muda.
- ⚠️ **O insert da membership dispara `hub_memberships_seed_member_profile`**, que cria o
  perfil de membro ANTES do aceite — o insert do perfil em `hub_accept_learner_invite` cai
  sempre no `on conflict`, e o update tem de carregar TUDO (objetivo, `onboarding_completed`,
  `personalized_at`). O primeiro aluno convidado em produção viu o formulário genérico do
  Wolfie em vez da mesa por isso (migration `20260918070000` conserta e repara via one-shot).
- ⚠️ **Rota anônima nova = entrada em `security_definer_authorization_hardening.sql`.** A
  suíte recusa qualquer SECURITY DEFINER com EXECUTE para anon fora da allowlist exata (nas
  duas listas: a exata e a de rotas obrigatórias). `hub_learner_invite_preview(text)` derrubou
  um release por isso.
- Teste: `supabase/tests/assentos_de_aluno_no_hub.sql` (convite, teto, aceite com perfil
  completo, prévia, mesa sem gabarito, estranho recusado, conclusão). Verificado ponta a ponta
  em produção em 18/09/2026 com a conta QA (`qa-gerador-…` → `qa-aluno-assento-…`, as duas
  com `test_fixture` no metadata do auth).

**Upsell para o tenant (Professor Negócio):** `/seja-professor` grava `saas_leads`
(lead_type `teacher`). Migration `20260918010000`:
- trigger `zzz_saas_lead_notify_management` avisa o grupo da Gestão da escola operadora
  (`hub_settings.metadata.salesNoticeTenantId`, dado e não código) pela `notification_queue`
  (MANAGEMENT_NOTICE, idempotente por `saas_lead:<id>`); falha no aviso nunca derruba o lead;
- `convert_teacher_lead_to_tenant` (service_role, idempotente) cria tenant `teacher` em trial +
  `saas_subscriptions`; a edge **`activate-teacher-tenant`** (SUPER_ADMIN) chama a RPC, cria a
  conta SCHOOL_ADMIN do dono e manda o e-mail "Ative seu acesso à Wise Wolf"
  (`sendAccountActivation`, o mesmo de professor/aluno). `TeacherLeadsPanel` usa isso.
- ⚠️ O painel antes inseria o tenant pelo navegador e mostrava `/teacher-onboarding?tenant=…`,
  que `TeacherOnboarding` recusa (só aceita `?offer=<uuid>`) — link morto. Não volte a gerar
  link ali; a ativação é o e-mail.
- E-mail que já pertence a professor/aluno/diretor de outro ambiente é **recusado**
  (`OWNER_EMAIL_IN_USE`); só conta NON_STUDENT (vinda do Hub) evolui para dona do tenant.

---

## Google Meet da escola: registro das aulas e presença ✅

**Convite de professor (27/09/2026):** escola com conexão Google configurada exige, no
`TeacherOnboarding`, que o candidato confirme **antes da assinatura** a própria conta
Google com que entrará nas aulas. A tela explica que ela pode diferir do e-mail do
portal e mostra o e-mail verificado. A edge `google-meet` abre OAuth `openid email`
vinculado ao UUID do convite e a uma prova aleatória (hash no banco; PKCE; token do
Google descartado); a migration `20260927230905` guarda o resultado por até 2 h em
`private.teacher_invite_google_proofs`. `register-teacher` exige a prova na edge,
confere o claim do mesmo convite e a usa uma vez só para criar
`private.teacher_google_identities` antes de finalizar o cadastro. E-mail digitado
ou checkbox não substituem login Google. Outras escolas sem conexão Google mantêm
o cadastro atual. Teste: `supabase/tests/teacher_invite_google_identity.sql`.

> Runbook completo: `docs/runbooks/google-meet-pedagogical-documentation.md`. Leia antes de mexer em
> `supabase/functions/google-meet`, `lesson_sessions.documentation_consent` ou na Central de Qualidade.

**Conta e projeto (26/09/2026):** Google Workspace **Business Plus** assinado sobre o Gmail da conta
central (sem domínio → sem organização no Cloud → app OAuth **Externo, em produção, não verificado**,
uso próprio < 100 usuários). Projeto `wise-wolf-aulas`, APIs Meet REST + Drive, cliente OAuth Web com
retorno `https://api.wisewolflanguage.com.br/functions/v1/google-meet`.

- ⚠️ **O segredo do cliente OAuth entra pela direção**, com `bash deploy/vps/configurar-google-meet.sh`
  (lê o JSON de Downloads, grava em `.env.functions` pelo stdin do ssh, gera a chave de cifragem NA VPS,
  apaga o JSON). Nunca colar no chat nem commitar.
- **O que existe (12/09 + 26/09):** sala exclusiva por sessão criada pela conta central, professor
  como coanfitrião, transcrição e anotações do Gemini automáticas, importação após a aula, revisão do
  professor, resumo aprovado na memória do aluno.
- **Registro autorizado pela ESCOLA — a Wise Wolf está nele desde 27/09/2026** (migration `20260929100000`,
  runbook seção "Registro autorizado pela escola", teste `supabase/tests/registro_autorizado_pela_escola.sql`,
  RIPD §4.1/R13–R14 — **bases por grupo marcadas para o jurídico**). Decisão da direção: "Não quero ter que gerar
  link para aluno ou professor consentir… Já deixe como autorizado." Modo **por escola** em
  `private.lesson_recording_authorization_modes` (trilha: quem, `decided_on`, motivo, base; nunca update):
  `INDIVIDUAL_CONSENT` (o termo por pessoa das bullets abaixo; **padrão de escola sem linha**) ou `SCHOOL_DEFAULT`
  (aluno e professor ATIVOS autorizados sem link, código, versão nem responsável — **menores incluídos**; só o
  **pedido para não registrar** tira = última decisão `REFUSED`/`REVOKED`, na hora, efeito da revogação da onda 1).
  A Wise Wolf entrou por one-shot com trilha (`registro_das_aulas_autorizado_pela_escola_wise_wolf_20260927`,
  autor = `management_group_default_actor`). O modo vale pelo **fim da aula** (`authorization_mode_at`); "ativo" só
  para aula que não terminou. Recriadas da definição viva: `*_consent_effective_at` (aluno e professor),
  `lesson_recording_ai_accepted_at` (aviso em vigor declara a IA), `lesson_teacher_documentation_ready`,
  `accepted_outdated_term`/`acceptance_outdated_at` (aceite antigo não "cai" no modo da escola),
  `lesson_session_term_consent_lapsed`/`_lapse_text`, `current_term` e `term_covers`. ⚠️ **Aviso v4 é
  `kind = 'NOTICE'`** e nunca vira o termo exigido do aceite individual (`current_term`/`term_covers` só olham
  `TERM`); o texto mostrado vem de `private.lesson_recording_text_for(escola, público)` + `fill_term`. ⚠️ O job
  marca com "`Termo de registro das aulas: registro autorizado pela escola (…)`" — é esse texto que faz a aula cair
  (sem exigir dois aceites) quando a escola volta ao individual; aula marcada por aceites e passada a quem nunca
  respondeu continua `HANDOVER_UNCONSENTED` (generalizar derrubou `sala_acompanha_a_troca_de_professor.sql`).
  `OBJECTION_WITHDRAWN` (desfazer: `withdraw_lesson_recording_objection`, **só `SCHOOL_ADMIN`** com motivo — a
  coordenação registra o pedido, não o desfaz; o pedido que o professor fez no app só ele desfaz,
  `pedido_do_proprio_professor`) **não é aceite**. Direção registra o pedido com a revogação de sempre (`revoke_lesson_recording_consent`);
  só `SCHOOL_ADMIN` troca o modo (`set_lesson_recording_authorization_mode`, confirmação na tela, roda o job). Link,
  lote e reenvio recusam `registro_autorizado_pela_escola`; fila do termo cancela na hora de sair. Conta Google do
  professor continua obrigatória para a sala (`director_pending_counts.professores_sem_conta_google`, só no modo da
  escola) — ⚠️ e no modo da escola o job **só marca** a aula de professor com a conta confirmada: a marca sem sala
  congelaria a sessão (`lesson_session_has_evidence`); medido no clone, seriam 21 de 21 aulas de segunda da Wise Wolf.
  Tours do termo e do modo da escola filtrados pelo modo (`FeatureTour.recordingMode`,
  `my_lesson_recording_authorization_mode()`); no modo da escola nenhuma tela manda "pedir link novo". Remendos por
  âncora: `apply_standing_…` (×3), `get_lesson_recording_consent_public` (×3), `get_student_birth_date_record`,
  `list_lesson_recording_consents` (×2),
  `get_my_lesson_records` (×3), roster, snapshot, os três do lote, `create_…_link`, `list_…_requests`,
  `director_pending_counts` — não recrie a partir de texto antigo. ⚠️ **Nada comunica o aviso às famílias atuais**
  (J13 no RIPD): não dispare lote sem o jurídico. O aviso v4 e a cláusula dos contratos novos
  (`20260927150000`) dizem a mesma coisa — ver "Contrato com o registro das aulas". ⚠️ **Pré-requisito do
  deploy:** conta central reconectada com o escopo `drive` (a lixeira dos originais que o aviso promete; em
  27/09 só `drive.meet.readonly`) — no modo da escola a primeira aula transcrita é a do dia do deploy.
- **Termo de registro** (migration `20260926120000`): aluno/responsável aceita uma vez por link
  (`/registro-das-aulas?token=`), professor aceita no app; o job de 15 min marca as sessões das
  próximas 24 h com os dois aceites. Menor de idade exige responsável. Rotas anônimas nas duas listas de
  `security_definer_authorization_hardening.sql`.
- ⚠️ **Termo seguro do lado da família** (migration `20260926200000`, runbook seção "Lado do aluno e do
  responsável"): **idade desconhecida = responsável** (fail-closed); só vale a data de nascimento
  cadastrada pela ESCOLA por `set_student_birth_date` (trilha em `private.student_birth_date_records` +
  `profile_audit_log`; data mudada por outro caminho perde a prova). ⚠️ A RPC grava o atestado ANTES de
  mudar `profiles.birth_date`: os gatilhos AFTER UPDATE de `profiles` (o cartão do aluno apaga campos de
  menor) leem o atestado — na ordem inversa, corrigir a data de um adulto apagava o cartão dele. `is_kids` é da direção (professor
  barrado na RPC e na API). Toda decisão pelo link exige **código de 6 dígitos no WhatsApp** do cadastro
  (edge `lesson-recording-code`, só hash no banco, 10 min, 5 tentativas; por link 3 envios/h, 6/dia, 10 no
  total e 15 erros somados — batido o total, o link é **bloqueado**) e grava `verification`/`verified_phone`.
  Aceite sem código ou "como aluno" de quem hoje exige responsável **não marca aula**, e a página diz isso.
- ⚠️ **O telefone do código é o ATESTADO, congelado por trigger no link** (qualquer criador, inclusive o
  lote): responsável = contato verificado pela escola, ou `guardian_phone`/`guardian_id` cuja última
  gravação em `profile_audit_log` foi da direção/coordenação/matrícula (service_role). O próprio aluno não
  altera nascimento, `is_kids`, `guardian_phone` nem `guardian_id` pela API — antes, um menor apontava o
  "telefone do responsável" para si e assinava pela família. Quem recriar
  `get_lesson_recording_consent_public` termina com `|| private.lesson_recording_public_link_fields(link)`.
- **Envio do termo em lote** (migration `20260926210000`, **depois** de `20260926200000` e no mesmo release;
  seção própria no runbook): a direção confirma na tela quantas mensagens e quando saem; fila
  `LESSON_RECORDING_CONSENT_REQUEST` pela central, uma a cada 3 min, seg–sáb 9h–20h — **também na hora de
  mandar** (o processador adia sem gastar tentativa; 5 por 15 min; pedido com 2 dias na fila é cancelado).
  Quem responde E em que número é a regra de `20260926200000`, **sem régua própria**: o telefone do
  responsável é o ATESTADO (`private.lesson_recording_guardian_phone`, o mesmo que o trigger congela no
  link); **mesmo número do aluno não bloqueia**, só pede conferência no painel. `lesson_recording_enqueue_request`
  confere depois do insert que o telefone congelado é o da mensagem (`destino_diferente_do_link`) —
  mensagem e código vão ao mesmo número. ⚠️ A régua paralela do lote (`lesson_recording_trusted_guardian_phone`,
  trilha `audit_logs`) saiu na integração da onda 1 antes de publicar: com ela a mensagem podia ir a um
  número e o código a outro. Um link vivo por aluno; reenvio 3 dias depois (na hora
  se o número mudou); link no portal da escola (`lesson_recording_portal_url`, sem portal = recusa).
  ⚠️ `get_lesson_recording_consent_public` é remendada **por âncora** (registro de abertura + VOLATILE) —
  não recrie a partir de texto antigo; `termo_de_registro_envio_em_lote.sql` reprova sem a chamada, sem o
  `|| private.lesson_recording_public_link_fields(v_link.id)` e sem o caso `blocked`.
- **Termo v3, aceite por versão e retenção** (migration `20260927100000`, runbook seção própria, teste
  `supabase/tests/termo_v3_versao_e_retencao.sql`, RIPD em `docs/lgpd/ripd-memoria-das-aulas.md` — **rascunho
  para o jurídico**): o texto v3 diz o que o sistema faz depois das ondas 1–3 (IA com aprovação do professor,
  dossiê por link com login, cartão sem dado sensível, extrato de pontualidade sem ranking, OpenRouter pago sem
  treino, **suporte técnico do fornecedor do sistema lendo resumo aprovado e cartão**, prazos de 90 dias) e
  identifica a escola **só por marcadores** (`{escola_nome}`, `{escola_documento}`, `{escola_contato_privacidade}`)
  que o **servidor** preenche (`private.lesson_recording_fill_term`, dados de Configurações → Escola e legal, com
  o campo novo "Encarregado de dados"). ⚠️ Rota nova que devolva o texto do termo passa por
  `lesson_recording_fill_term` — o teste varre o código das funções `public` e reprova `…current_term(…).body`
  cru. **Aceite de versão anterior não vale** (aluno E professor — `lesson_recording_teacher_consent_effective`),
  mas a versão exigida é a do **fim da aula** (`lesson_recording_active_at`): a aula futura e a em andamento
  caem e o job as desmarca ("o termo mudou de versão"); a que já terminou segue importável. **O aceite grava a
  versão lida**: `set_my_lesson_recording_consent(p_accept, p_term_version)` e
  `decide_lesson_recording_consent_public(…, p_code, p_term_version)` recusam com `termo_mudou` a versão que não é
  a vigente (a página não gasta o código); recusar vale sempre. Assinaturas antigas derrubadas. Retenção própria
  (`private.purge_lesson_memory_retention`, cron diário): **toda versão de resumo** (rascunho e aprovada) perde
  `narrative`/`evidence` 90 dias depois da aula; quem **deixou a escola** (`lifecycle_status = 'offboarded'` +
  `offboarding_completed_at`) perde memória `MEET_SESSION`, cartão, resumos e a base das aulas aprovadas
  copiada nos planos do Planner (`lesson_basis`, integração da onda 2) 90 dias depois — com a memória que o
  Planner propôs a partir delas (`student_memory_update` e a linha `PLANNER_AI` da geração com `lesson_basis`,
  `private.planner_runs_from_approved_lessons`; o plano fica marcado `approved_lessons_removed_at` e o Planner não
  o relê); trilha só com contagens. **Correções da integração (27/09):** (1) **a IA só entra com aceite de termo
  que a declara** — v3 em diante (`lesson_recording_term_declares_ai`), do aluno E do professor, na decisão que
  valia no FIM da aula (`lesson_recording_ai_accepted_at`): aula dada sob a v2 ou marcada à mão para quem não
  respondeu no sistema não vai ao OpenRouter, nem pelo botão manual; aceitar a v3 depois não muda a aula já dada.
  (2) A **marcação manual** da direção recusa aluno/professor com aceite de versão anterior
  (`termo_mudou_aceite_do_aluno_pendente` / `…_do_professor_pendente`) e a marcada antes de a versão mudar cai na
  régua única (`lesson_session_documentation_blocked` → `lesson_session_manual_mark_outdated`); quem nunca
  respondeu no sistema segue marcável com o comprovante no motivo. (3) **Cópias brutas no máximo 90 dias**: teto
  no banco (`lesson_memory_retention_policy().raw_copies_days`, remendo por âncora em `artifact_save` e
  `attendance_save`) e na edge — `GOOGLE_MEET_RAW_RETENTION_DAYS` só encurta. (4) A confirmação de leitura do
  dossiê (`student_handover_reads`) guarda só referências (ids, datas, versão), nunca o texto das memórias e
  lançamentos. ⚠️ Publicar versão nova do termo derruba os aceites na hora — avise a direção antes. ⚠️ Os
  **originais no Drive** que o termo promete apagar dependem da lixeira de `20260927120000` **ligada**
  (`GOOGLE_MEET_DELETE_ORIGINALS_ENABLED=true` + reconectar a conta central com o escopo `drive`; em 26/09 ela
  tinha só `drive.readonly`): o primeiro vence 90 dias depois da primeira aula transcrita sob a v3 — até lá a
  flag tem de estar ligada, ou a direção apaga à mão. ⚠️ `list_lesson_recording_consents`,
  `apply_standing_lesson_recording_consent` e `get_lesson_recording_consent_public` foram remendadas por âncora:
  não recrie a partir de texto antigo.
- **Presença** (migration `20260926140000`, flag `GOOGLE_MEET_ATTENDANCE_REPORT_ENABLED`): vem do
  **relatório de presença nativo do Google** (planilha no Drive da conta central), nunca de
  `participants` da API do Meet — o Google diz que ela não é para acompanhamento de desempenho.
  Divergência com o lançamento (aluno ausente em aula dada, falta do aluno com aluno na sala, professor
  ausente, atraso 10+ min, aula fora da sala) **só abre caso** na Central de Qualidade
  (`MEET_ATTENDANCE`, `LATE_START`, `OUTSIDE_ROOM`). Decisão da direção: nada disso altera pagamento.
- ⚠️ **Formato do relatório não é documentado pelo Google.** `attendance.ts` aceita colunas pt/en e
  horários em vários formatos; conferir no primeiro relatório real e ajustar. Nome real (26/09):
  "Relatório de participação em fxj-hykv-jev (2026-09-26 14:41)".
- ✅ **Sem computador ligado** (teste real 26/09): sala criada pelo servidor, só o professor (Gmail
  pessoal, COHOST) entrou e a conta da escola nunca — transcrição, anotações do Gemini e relatório de
  presença saíram assim mesmo. Aulas simultâneas = salas independentes da mesma conta.
- ⚠️ **`accessType: RESTRICTED` é recusado** na conta sobre Gmail (403 `updateAccessType`). O provider
  repete com `TRUSTED` só nesse erro exato (`provider.test.ts`). Antes do conserto, nenhuma sala nascia.
- ⚠️ **`drive.meet.readonly` NÃO exporta** as anotações do Gemini nem o relatório de presença (403
  `appNotAuthorizedToFile`, medido 2×) — por isso o escopo é `drive.readonly`, e o código só abre o id
  que a Meet API aponta e planilhas da própria conta com o código da sala no nome. Mudou escopo →
  **reconectar a conta central** (a tela avisa com `scopes_outdated`).
- ⚠️ **`get_my_lesson_rooms` só devolve sessão com sala da escola OU aceite de documentação**
  (migration `20260926160000`). Antes ela devolvia toda `lesson_session` (a agenda vira sessão a cada
  15 min) com link nulo, e `lib/lessonRooms.ts` — que corretamente não abre sala pessoal em aula com
  aceite — deixava o **botão "entrar na aula" do app vazio em todas as aulas de 13/09 a 26/09** (medido:
  4 de 4 aulas de um professor em 25/09). Conserto no servidor vale até para PWA antigo em cache.
  ⚠️ O lembrete do WhatsApp **não** carregava link nenhum desde 16/09 (0 de 81 enviados de 16 a
  25/09 têm URL): a direção tirou o link pessoal do lembrete, e o aluno usa o link que já conhece.
  Desde `20260926170000` também não volta sessão com sala `FAILED`/`NEEDS_RECONCILIATION` nem
  aula a menos de 15 min do início sem sala `READY` — a aula nunca fica sem link.
- **Importação não trava e termina** (migration `20260926170000`, teste
  `supabase/tests/importacao_do_meet_nao_trava_e_termina.sql`): erro por documento em
  `private.google_meet_artifact_imports` (visível em "Sala e resumo"), vazio é final, transcrição
  sem export sai pelas falas da API (`MEET_ENTRIES`, só o nome de exibição do participante), sala
  recusada vira `FAILED` com nova tentativa sozinha (30 min, 2 h, 6 h; até 5) e reserva `claim_id`,
  fila com fim (`sync_status` COMPLETE/EXPIRED em 7 dias), conferências buscadas no DIA da aula,
  planilhas de presença de queda e reentrada juntadas, e só token revogado (`invalid_grant`)
  desconecta a conta. ⚠️ `google_meet_backend` foi recriada inteira: migration posterior que mexer
  nela parte desta definição.
- **Parte 2** (migration `20260926180000`, teste `supabase/tests/identidade_do_professor_e_revogacao_no_meet.sql`):
  - **Coanfitrião = conta Google que o professor confirmou por login** (`teacher_identity_connect` na edge,
    só `openid email`, mesmo cliente e mesmo retorno; o fluxo vem de `google_meet_oauth_states.flow`, nunca da
    URL). Grava `private.teacher_google_identities`; a tela lê `get_my_google_identity()`. Sem identidade: sem
    sala (`google_teacher_identity_required`), fora da fila, link de sempre no app, e o professor não autoriza o
    termo (`teacher_google_identity_required`). O e-mail do cadastro não vale; no relatório de presença o
    professor é SÓ a conta confirmada — convidado com o nome do professor não conta mais como ele.
    Professor que confirma OUTRA conta com a sala pronta: a sala **segue `READY`** (link e importação
    intactos) com `cohost_sync_pending`, e `ensureCohost` põe a nova como coanfitriã e **tira a antiga**.
    ⚠️ Não rebaixe sala pronta para `COHOST_PENDING`: o link sumia do app e a aula não era importada.
    O cartão do professor (`LessonRecordingTeacherCard`) confirma a conta antes do aceite; é o mesmo
    arquivo da frente do termo seguro (`wave1/termo-aluno-fix`), e as duas sobem juntas.
  - **Revogação desliga a sala já criada**: sem `documentation_consent`, sala `READY`/`COHOST_PENDING` vira
    `DISABLE_ARTIFACTS` na fila (grupo 0) → `spaces.patch` com transcrição e anotações `OFF`
    (`google_meet_rooms.artifacts_state`); aceite de volta antes da aula → `ENABLE_ARTIFACTS`. Falha tenta de
    novo (15 min dobrando até 2 h). `get_my_lesson_rooms` passou a exigir `documentation_consent` (como o
    lembrete do WhatsApp): sala de quem revogou não é mais entregue.
  - **A revogação vale para a aula que ainda não tinha terminado quando ela chegou** — na hora, sem esperar o
    job: `private.lesson_session_documentation_blocked(sessão)` (última decisão NÃO, anterior
    ao fim previsto — ou aceite do termo que caiu, abaixo) tira o aceite efetivo na porta do servidor (`room_claim`, `artifact_save`,
    `session_state`/`session_detail` devolvem `documentation_consent` efetivo + `documentation_blocked`), na
    fila e em `get_my_lesson_rooms`. O job desmarca **sem exigir conta conectada** e olhando 8 dias para
    trás; `trigger_sync_google_meet_artifacts` passa também por escola não conectada. Antes, revogar 5 min
    antes da aula (job rodando depois do início) ou com a conta em `REAUTH_REQUIRED` deixava a transcrição ser
    importada. ⚠️ Marcar continua exigindo conta conectada e só nas próximas 24 h.
  - **Aceite que CAI sem decisão nova também barra** (integração da onda 1): aceite "como aluno" de quem a
    escola passou a tratar como menor (marca `is_kids`, atesta data de menor) numa sessão marcada **pelo
    termo** → `private.lesson_session_term_consent_lapsed` → sem aceite efetivo na hora (sala desligada,
    fora do app, importação recusada). Sem hora (não é um "não"): o job desmarca a aula que não terminou; a
    que terminou fica barrada na leitura e volta se a escola atestar a maioridade. Marcação manual da
    direção não entra. Antes a aula em andamento de um menor era transcrita e importada.
  - **Aceite que volta pelo termo religa** (sessão remarcada + `ENABLE_ARTIFACTS`): só um DESLIGAR manual como
    **último** evento segura o termo. Eventos usam `clock_timestamp()` (a ordem vale na mesma transação).
    Mudança de `documentation_consent` zera erro/espera da documentação da sala
    (`trg_zz_lesson_session_meet_artifacts_retry`, dono postgres com grant de coluna na sala).
  - **Transcrição bruta só para o professor da aula, coordenação e direção da escola** (`session_detail` →
    `raw_access`); outros professores do aluno e o `SUPER_ADMIN` veem só o resumo aprovado. A edge usa
    `session_state` (interno, sem texto bruto) na fila.
  - **Troca de conta central**: `status.rooms_count`; com salas, o retorno recusa outra conta
    (`google_organizer_change_requires_confirmation`) a menos que a direção tenha pedido "Trocar para outra
    conta" (`allow_replace` no nonce).
  - **Marcação manual só `SCHOOL_ADMIN`**, com motivo, e não liga por cima de recusa/revogação do aluno ou do
    professor; revogação posterior desmarca a sessão marcada à mão (`apply_standing_lesson_recording_consent`).
  - ⚠️ Teste SQL que cria sala precisa de linha em `private.teacher_google_identities` para o professor.
- **Lembrete do WhatsApp leva a sala oficial** (migration `20260926190000`): aula com sala da escola
  `READY`, sessão viva e **aceite vigente** (`documentation_consent` e sem recusa/revogação antes do fim da
  aula — `private.lesson_session_documentation_blocked`, a régua de `get_my_lesson_rooms`; acerto da
  integração da onda 1) → o lembrete de 30 min, o botão
  "Disparar" e o aviso de reposição mandam o `meeting_uri` dela — no `{class_link}` do modelo ou numa
  linha própria no fim ("Esta aula é na sala da escola no Google Meet. Entre por este link:"). Sem sala,
  nada muda. Regra única em `public.official_lesson_link(tenant, tipo, id, data, professor, hora,
  aluno)` (só `service_role`; agendamento, reposição e antecipação — antecipação é `booking` na data
  nova). ⚠️ Exige o aceite, e não só "sala existe" como o `get_my_lesson_rooms`: a sala transcreve
  sozinha, e quem revogou não pode ser mandado para lá. ⚠️ **Só vale se a sessão for de quem DÁ a
  aula** — o professor da agenda ou, com cobertura viva do agendamento naquela data, o substituto (a
  regra de `lesson_quality_sources`). Sessão com aceite ou sala fica **congelada**
  (`lesson_session_has_evidence`): cobertura confirmada, reposição com professor trocado ou agendamento
  transferido depois do aceite não mudam o `teacher_id` dela, e o aluno cairia na sala do ausente (só
  ele admite quem bate). A régua é UMA (`private.lesson_occurrence_giver`, `20260926180000`) e vale
  também para o link do app (`get_my_lesson_rooms` não devolve a sessão dada hoje por outro professor,
  `private.lesson_session_taught_by_other`) e para a fila (sem `PREPARE_ROOM`/coanfitrião) — até a
  integração da onda 1 só o lembrete conferia, e o app dividia a aula coberta em duas salas.
  ⚠️ Duas salas vivas para a mesma aula sem horário que desempate → nenhuma
  (mandar a errada é pior). ⚠️ Consulta da sala falhou → o lembrete **espera** (não cai no link de
  sempre numa aula que pode ter aceite). ⚠️ A sala que fica pronta (ou deixa de valer) entre o worker e
  a cerca vira **`RETRY` `official_lesson_room_changed`** — o worker remonta; antes era
  `REVIEW_REQUIRED` e o lembrete era descartado para sempre.
- **Resumo por IA automático depois da aula** (migration `20260927110000`, runbook seção própria): fila
  `GENERATE_SUMMARY` (uma por rodada) → OpenRouter com `provider.data_collection = "deny"` e JSON estrito →
  rascunho `PROPOSED`; só o aprovado pelo professor vai para a memória. Teto mensal por escola (padrão US$ 20,
  "Conta central Google"); atingido, o automático para e o manual segue com aceite de custo. Idempotência pelo
  hash das fontes calculado NO BANCO (o mesmo conteúdo nunca é pago duas vezes, nem pelo botão). Fila "Aulas
  para revisar" em "Salas e continuidade" com o prazo de aprovação (fim da retenção das fontes) e
  `director_pending_counts.resumos_para_revisar` (3+ dias). ⚠️ A fila e as pendências foram remendadas **por
  âncora**: quem recriar `get_pending_google_meet_sync_sessions` ou `director_pending_counts` mantém o ramo
  `GENERATE_SUMMARY` e a chave `resumos_para_revisar` (o teste reprova sem eles). ⚠️ `greatest`/`least` são
  formas especiais como `nullif`: `pg_catalog.greatest(...)` não existe. ⚠️ A elegibilidade e a reserva
  (automática E manual) exigem `private.meet_summary_ai_consented` — aceite de termo que declara a IA valendo no
  fim da aula; sem ele a reserva devolve `google_summary_ai_consent_required` e o professor revisa as notas do
  Google à mão. ⚠️ O teste não recua `created_at` de geração do mês: recuar reprovava o release nas duas
  primeiras horas do dia 1º (BRT).
- **Originais no Drive vão para a LIXEIRA 90 dias depois da aula; a direção apaga os registros de um aluno a
  pedido** (migration `20260927120000`, runbook seção própria, teste `originais_do_drive_para_a_lixeira.sql`).
  Flag `GOOGLE_MEET_DELETE_ORIGINALS_ENABLED`: ligada, a conexão pede o escopo **`drive`** (escrita) em vez de
  `drive.readonly` — **ligou → reconectar a conta central** (`scopes_outdated` segue a configuração; `drive`
  inclui a leitura). ⚠️ **Só vai para a lixeira arquivo com id da Meet API (`docsDestination`) ou da planilha
  de presença guardada E identificada pelo código da sala no nome — nunca busca por nome**; a planilha do plano B
  da importação (pelo e-mail do professor) fica fora, para conferência manual (`attendance_unidentified`); e a
  edge ainda confere `ownedByMe` e o tipo (Documento/Planilha) antes do `files.update trashed=true`. Registro por
  arquivo em `private.google_meet_drive_originals` (TRASHED/GONE/REFUSED; falha tenta de novo em 1 h dobrando até
  24 h, sem desistir); a importação registra o que lista (e só fecha a lista com todo documento em arquivo), a
  planilha entra por gatilho. Fila `PURGE_ORIGINALS` (até 5 por rodada): a **lixeira** só com o escopo `drive`;
  a **conferência** na Meet API da lista das salas que a importação não fechou (EXPIRED, aceite revogado, pedido
  de exclusão, COMPLETE com documento pendente 6 h depois) roda **mesmo sem o `drive`** — ⚠️ só até 28 dias da
  aula (a Meet API guarda ~30), e presa ao `drive` ela nunca rodava com a lixeira desligada (correção da
  revisão). Revogação desliga também o relatório de presença da sala (2º `PATCH`, não fatal). Exclusão a pedido
  (`erase_student_lesson_records`, só `SCHOOL_ADMIN`, ficha → Continuidade pedagógica): apaga cópias brutas,
  planilhas, todas as versões de resumo, memória `MEET_SESSION` e cartão, e tira dos planos do Planner a base das
  aulas aprovadas (`lesson_plans.structured_plan.lesson_basis` e `planner_ai_runs.result`: o próximo passo e os
  erros copiados do resumo — o plano fica) junto com a memória que o Planner propôs a partir delas
  (`student_memory_update` e a linha `PLANNER_AI` das gerações com `lesson_basis`, contada em `memories`); o plano
  fica marcado (`approved_lessons_removed_at`) e `planner-input.ts` não o manda mais ao modelo como
  continuidade; originais vencem na hora; a aula
  fica marcada, a importação da sala é encerrada (`sync_status = EXPIRED`, `last_error_code =
  lesson_records_erased`, mantido por gatilho em `google_meet_rooms` mesmo com importação em andamento) e um
  gatilho recusa nova cópia, planilha ou rascunho dela. Não mexe em presença, pagamento nem na trilha do aceite.
  ⚠️ A prévia/resultado só dizem "vai para a lixeira" com a flag ligada E o `drive` concedido (lê o status da
  edge); o que a conta atual não alcança (conta central anterior, aula antiga, planilha sem registro) a tela manda
  apagar à mão. ⚠️ `importacao_do_meet_nao_trava_e_termina.sql` ignora `PURGE_ORIGINALS` no "não volta à fila". ⚠️ O ramo `PURGE_ORIGINALS` entrou na fila **pela mesma âncora do
  resumo** (`) jobs order by jobs.priority_group`), que continua valendo uma vez para a próxima frente — quem
  recriar a fila mantém `GENERATE_SUMMARY` e `PURGE_ORIGINALS` (os testes reprovam sem eles).
- **O aluno vê o próprio registro** (migration `20260927140000`, tela "Minhas aulas registradas", aba
  `lesson-records` do aluno): `get_my_lesson_records()` devolve, de cada aula DELE na escola dele, a última
  decisão humana (versão `VERIFIED` ou `REJECTED` de maior número) **quando ela é `VERIFIED`** — aprovada e
  depois rejeitada sai, como sai da memória (`20260927130000`); a "Sala e resumo" de quem não vê a fonte
  (`session_detail` sem `raw_access`) segue a mesma régua — objetivo, praticado, próximo passo, lição, com os
  tetos da aprovação —, o prazo de
  CADA cópia bruta pelo nome (`transcript_until`, `notes_until`, `attendance_until`), quantas esperam revisão
  (a rejeitada por último não conta), a situação do próprio termo (sem token; validade do link só se ele
  CHEGOU — aberto ou mensagem aceita; aceite que não vale com o motivo, `not_effective_reason`:
  `TERM_UPDATED` — o caso de todos depois do termo v3 —, `UNVERIFIED` ou `GUARDIAN_REQUIRED`), o texto do termo
  **preenchido** (`lesson_recording_fill_term`) e o WhatsApp da instância central para pedir exclusão. ⚠️ Nunca texto
  bruto, citação de evidência, "dificuldades", narrativa do professor nem cartão do aluno; outros papéis
  recebem `somente_o_aluno`. Campo novo no resumo que deva chegar ao aluno entra **na RPC** (lista fechada de
  chaves; o teste reprova chave a mais).
  ⚠️ **A tela não diz "fica só o resumo"**: a versão aprovada guarda `narrative` (em aula aprovada das notas
  nativas, o texto das anotações do Google revisado) e `evidence` (citações literais) até 90 dias depois da aula
  (`purge_lesson_memory_retention`), e outros professores do aluno e o suporte a leem por `session_detail` — a
  tela diz esses prazos, os do termo v3. **Exclusão pedida pelo aluno:** ele pede pelo WhatsApp da escola e a
  direção usa "Apagar registros das aulas deste aluno" na ficha (`erase_student_lesson_records`, acima); a tela
  do aluno lista o que aquela RPC apaga e o que fica. ⚠️ Não apague "à mão" só `student_learning_memories`:
  `get_my_lesson_records` lê `lesson_summary_versions`, e o resumo continuaria na tela dele.
- **Substituto e novo titular recebem o dossiê por link com login** (migration `20260928100000`, runbook
  seção própria, teste `supabase/tests/substituto_e_novo_titular_recebem_o_dossie.sql`): cobertura
  **confirmada** e reposição **com data** abrem o dossiê, a lista de sessões, a RLS de `lesson_sessions` e o
  resumo aprovado (`session_detail`, só essa ação) do dia anterior ao seguinte da aula
  (`private.pedagogy_temporary_access`, a janela do Planner); `'Pendente'` e encerrada não abrem. A regra do
  dossiê é uma só, `private.student_pedagogy_access(escola, aluno, com_janela)`: `can_read_student_pedagogy`
  com a janela, `student_learning_card_can_edit` sem (o substituto lê o cartão, não reescreve). Quem entra
  **só** pela janela recebe "Sala e resumo" sem a sala (`room: null` — nem `meeting_uri`, nem a conta Google
  do professor da aula, nem a conta central), sem `imports` e sem presença (`v_temporary_only`,
  `temporary_access`). O pacote da cobertura leva a **data** da última aula APROVADA e manda ao dossiê — ⚠️ o
  **texto** do resumo (próximo passo, erros, lição) não vai no WhatsApp: o termo v3 promete o histórico ao
  substituto "por um link que só abre com login", e o que sai no WhatsApp fica na fila, na inbox, no provedor
  e no celular, onde a exclusão a pedido e a retenção não chegam. Leva também a sala oficial de quem dá a aula
  e `<portal>/dossie-do-aluno?aluno=<id>` — e deixou de levar o objetivo livre do cadastro e o nome do
  responsável. **Sem sala pronta no aceite**, `private.coverage_school_room_expected` decide se
  substituto e família ouvem "o link da escola chega por aqui" ou "combine e mande o link" — pela **régua da
  sala da troca** (redefinida em `20260928110000`, seção 6.8: escola conectada, substituto pronto por
  `lesson_teacher_documentation_ready`, aceite do aluno, aula não barrada); quando a sala fica `READY` **ou a
  retenção da troca é solta**, o gatilho em `private.google_meet_rooms` (sem lista de colunas: quem solta é o
  gatilho BEFORE) manda o link aos dois uma vez POR AULA (`coverage:<id da cobertura da 1ª parte>:room`/`room-family`,
  com o horário da aula) — nunca a sala retida, nunca a de substituto sem aceite (`official_lesson_link`).
  ⚠️ **Aula de 1 h = dois agendamentos, cada um com a SUA cobertura** (em produção, 16:30 e 17:00 com a mesma
  substituta em 16/09 e 18/09): o pacote é da AULA (`private.coverage_lesson_parts`). Parte que não está com o
  mesmo substituto → o texto não promete nem nega a sala; confirmada a última parte → uma mensagem da aula
  inteira (`coverage-lesson:<cobertura da 1ª parte>:*`, a atualização curta se uma parte já tinha sido avisada).
  Teste: `supabase/tests/aula_de_uma_hora_e_cobertura_desfeita.sql`. O link do app (`useStudentDossierLink`) guarda o foco até a pessoa
  sair do dossiê e **segura os tours** enquanto isso (o tour do login trocava de aba e o dossiê sumia).
  Transferência aceita/aplicada avisa o novo titular pela fila (gatilho em `teacher_transfers`,
  `teacher-transfer:<id>:dossier`). ⚠️ `admin_transfer_student_teacher` recusava TODA transferência direta
  desde 22/09 (o gatilho `bookings_sync_student_primary_teacher` já trocava o `professor_id` antes da trava
  da função) — remendada por âncora aqui.
- **A sala acompanha a troca de professor** (migration `20260928110000`, runbook seção própria, teste
  `supabase/tests/sala_acompanha_a_troca_de_professor.sql`): a sessão CONGELADA (aceite ou sala) passa para quem
  **dá** a aula quando a troca é de UMA aula — cobertura confirmada (e a volta ao titular quando ela é desfeita,
  inclusive da sessão que NASCEU com o substituto — cobertura confirmada antes do congelamento —, e depois da aula
  salvo se o ex-substituto a lançou), reposição, antecipação ou experimental com outro professor —, com trilha em
  `private.lesson_session_teacher_handovers` + revisão `TEACHER_HANDOVER`. Novo professor **pronto** (conta Google
  confirmada + aceite do termo que vale no fim da aula): a sala fica **retida** (`teacher_handover_pending`, fora do
  app e do lembrete) até a fila pôr a conta dele como coanfitriã (`room_claim` → `SYNC_COHOST` → `ensureCohost`, sai a
  do titular); o lançamento dele se liga à sessão (acabou o `MISSING_LOG` falso) e é ele quem revisa o resumo. **Não
  pronto**: a sessão passa assim mesmo, mas `lesson_session_handover_unconsented` entrou na régua única → sala com a
  transcrição desligada e link de sempre. Aula dada por outro professor e ainda não trocada também é barrada
  (`lesson_session_taught_by_other` na régua). Aula de 1 h que ficou em duas sessões congeladas (uma parte coberta
  antes do congelamento, a outra depois) e passou a ser toda do mesmo professor vira UMA sessão com a sala já
  entregue (`private.lesson_session_merge_adjacent`; a outra é arquivada `…:merged:<id>`, sala desligada).
  ⚠️ **Agendamento recorrente transferido não troca sozinho**: segue o
  "Replanejar sessão futura" de 12/09. **Sessão congelada que sai da agenda** (remarcada, desmarcada, encerrada pela
  direção, cancelada) até 24 h depois do fim vira `SUPERSEDED` com a sala desligada; aula com lançamento, auditoria de
  presença ou documento do Meet não. Roda no `sync_lesson_quality_sessions` (remendo por âncora) e na hora por
  gatilhos em `class_coverages`/`reschedules`/`lesson_advances` que **nunca derrubam a escrita de origem** (falha =
  `WARNING [sala da troca]`, a rodada de 15 min refaz). Presença: `session_state.attendance_identity` — quem passou a
  aula adiante é `OTHER_TEACHER` (nem professor nem aluno). ⚠️ `lesson_session_documentation_blocked`,
  `sync_lesson_quality_sessions`, `lesson_quality_sources`, `get_my_lesson_rooms`, `official_lesson_link`,
  `google_meet_backend` e `apply_standing_lesson_recording_consent` foram remendadas por âncora — o teste reprova quem
  as recriar sem os remendos. `private.google_meet_rooms` é do `supabase_admin`: a troca (dono `postgres`) tem grant
  só na coluna `teacher_handover_pending`.
- **Extrato de pontualidade do professor — DESLIGADO até o jurídico** (migration `20260928120000`, runbook seção
  própria, teste `supabase/tests/extrato_de_pontualidade_do_professor.sql`): `public.teacher_lesson_presence` guarda só
  números do professor por aula (entrada, minutos na sala, atraso, saída antecipada, status `FOUND`/`NOT_FOUND`/
  `UNPARSED`/`NO_CONFERENCE`/`NO_ROOM`/`TEACHER_NOT_READY`), sem CSV nem dado do aluno, RLS sem policy e sem grant a
  ninguém. Alimentada
  pela avaliação de presença (remendo por âncora em `google_meet_attendance_backend` → `attendance_evaluate`, que nunca
  derruba a avaliação) e pela varredura de hora em hora (aula sem sala, importação que terminou sem avaliação, troca
  de professor depois da medição); números recalculados com a conta de quem DÁ a aula — ⚠️ **nunca** os `teacher_*`
  da importação (eram do titular): sem conta que identifique o professor de hoje, `TEACHER_NOT_READY`. Falta do
  professor, aula de antes de ligar e **aula que não é do professor da sessão** (`teacher_lesson_presence_given_by_other`:
  régua única, lançamento de outro professor, agendamento transferido sem lançamento dele) não entram; sala **retida pela
  troca** no início da aula (`teacher_handover_released_at` > início) é `NO_ROOM` e não abre caso na Central
  (`meet_attendance_evaluate` redefinida inteira); 90 dias depois da aula (o prazo do relatório no termo v3), purga diária.
  **Integração da onda 3:** a avaliação de presença (casos da Central) usa a MESMA régua — aula de outro professor
  ou barrada não é avaliada, e depois de uma troca atraso/"professor ausente"/"aluno ausente" saem da planilha
  reclassificada pela conta de quem dá a aula na hora (`private.meet_attendance_numbers`, também na planilha de "Sala
  e resumo" — remendo por âncora em `google_meet_backend`), nunca dos `teacher_*`/`student_*` da importação (sem
  troca, valem os da importação); a chave do caso leva o professor
  (`meet:<sessão>:<regra>:<professor>`) e o caso antigo de outro professor ganha `MEET_TEACHER_HANDOVER`. A aula que
  troca de professor depois da medição sai do extrato de quem não a deu na hora (filtro na leitura). Teste de ponta a
  ponta: `supabase/tests/troca_de_professor_sala_e_ponto_integrados.sql`. ⚠️ `google_meet_backend` é remendada por
  âncora em TRÊS migrations desta onda (100000 → 110000 → 120000, nesta ordem de nome): quem a recriar mantém
  `v_temporary_only`, `attendance_identity`/`teacher_handover` e `meet_attendance_numbers`. Leitura só por
  `get_my_punctuality_extract` (o professor, o dele — cartão no painel) e `get_teacher_punctuality_extract` (direção e
  coordenação, **um professor por vez**, lista só de nomes em ordem alfabética — aba "Pontualidade" da Central de
  Qualidade). **Sem nota, média, ranking ou comparação; não toca `class_logs`, folha nem pagamento.** Desligado (sem
  linha em `private.teacher_punctuality_settings`, o padrão): nada é calculado, as RPCs devolvem `{enabled: false}` e a
  Central mostra que o extrato depende da liberação do jurídico. ⚠️ **Ligar é fora de qualquer API**:
  `select private.set_teacher_punctuality_enabled('<escola>', true, 'Parecer do jurídico …')` na VPS, com a referência do
  parecer; vale para as aulas que começam depois; desligar apaga o extrato da escola. Ao ligar, publique o tour do
  professor (`data-tour="teacher-punctuality"`) — o `2026-09-28-tempo-na-sala` é só da direção. O `LATE_START` do
  sistema aparece na Central como "Atraso detectado pelo Meet" (o da família segue "Atraso relatado").
- ⚠️ Testando reunião no Chrome da escola: o Meet **entra com a câmera ligada** (permissão já dada ao
  site). Desligar câmera e microfone logo ao abrir (`cmd+e`, `cmd+d`).

---

## Contrato com o registro das aulas — e o texto assinado que não muda ✅

> Decisão da direção (27/09/2026): as aulas são registradas por decisão da escola e os **novos**
> contratos trazem a cláusula — o registro integra a execução do contrato e quem assina fica ciente,
> com direito de pedir para não ser registrado (o modelo "autorizado pela escola com direito de
> recusa" da migration `20260929100000`, mesma release). Migration `20260927150000`, teste
> `supabase/tests/versao_do_contrato_no_aceite.sql`. **Não mexe na regra de autorização** — ver
> "Cláusula × modos de autorização" abaixo.
>
> ⚠️ **Antes de publicar esta release: reconectar a conta central do Google com o escopo `drive`**
> (com `GOOGLE_MEET_DELETE_ORIGINALS_ENABLED=true`, que já está na VPS). Em 27/09 ela tinha só
> `drive.meet.readonly`. A cláusula (a CONTRATADA elimina os originais em até 90 dias) e o aviso v4 (os
> originais "são apagados 90 dias depois da aula") prometem a lixeira; sem o escopo, a fila
> `PURGE_ORIGINALS` e `erase_student_lesson_records` só **adiam** (`google_drive_scope_missing`, tentam de
> novo sem desistir). Com o `SCHOOL_DEFAULT` a Wise Wolf passa a ter aula transcrita **no dia do deploy** —
> o primeiro original vence 90 dias depois dele, e um pedido de exclusão feito antes da reconexão só apaga os
> originais quando ela acontecer. Não dá por código: é login da direção na tela do Google Meet
> ("Reconectar conta central"; a tela já avisa com o alerta âmbar da lixeira).

- **Cláusula:** aluno = `Cláusula 8 — Do Registro das Aulas` (o Foro passa a ser a 9); professor =
  `CLÁUSULA 11ª – REGISTRO DAS AULAS`, no fim, para não renumerar a 3ª/7.3/9ª citadas por número. Resume o
  termo v3 (sem vídeo, finalidades, Google/fornecedor/OpenRouter sem treino, prazos, direitos pelo WhatsApp,
  responsável assina pelo menor; no do professor, extrato de pontualidade sem ranking que não mexe no
  pagamento) e remete ao aviso completo no app. Ao lado da assinatura, `LessonRecordingClauseNotice`.
  Prazos **como o sistema faz** (e o termo v3 diz): cópias no sistema contam **de quando chegam** (o
  `expires_at` nasce na importação); trechos copiados e originais contam da aula. O caso da Central de
  Qualidade guarda os horários da aula divergente (`lesson_quality_case_events.details`) pelo tempo do caso —
  a cláusula diz isso e ressalva na exclusão a pedido. Fornecedores são **operadores**, não "terceiros" da
  Cláusula 7 (aluno) / 8ª (professor); o tratamento **integra a execução do contrato** e quem assina fica
  ciente — **não é termo de consentimento** (a v2 dizia "consente expressamente"; corrigida na integração de
  27/09, antes de qualquer assinatura: `contract_terms_acceptances` nem existia em produção). O cartão
  aparece inteiro (temas a evitar e observações do professor) e as sugestões da IA para ele entram nas
  finalidades. A confirmação da aula pelos horários de entrada e saída (§1º, f) **não substitui o link de
  confirmação da Cláusula 4, alínea (e)** (a forma oficial, inclusive para a cobrança) nem muda apuração ou
  cobrança: divergência só abre verificação pela coordenação — o que o 11.3 já dizia ao professor sobre o
  pagamento (revisão de 27/09; aviso v4 do aluno diz o mesmo e a migration recusa aviso sem isso).
- **Cláusula = aviso v4.** A cláusula v2 e o aviso v4 (`private.lesson_recording_terms`, `kind = 'NOTICE'`)
  dizem a mesma coisa: o que, para quê, quem vê, quem processa, prazos (inclusive o caso de presença),
  direitos (pedir para não ser registrado pelo WhatsApp da escola — professor também pelo app —, sem
  prejuízo das aulas nem da remuneração; exclusão; informação/correção/cópia pelo contato de privacidade).
  `ContractDocument.test.ts` ("cláusula do contrato novo × aviso v4") compara os dois; a migration
  `20260929100000` recusa aviso v4 sem esses pontos (`aviso_v4_diverge_da_clausula_do_contrato`). Mudou um,
  mude o outro — contrato já assinado só muda por versão nova.
- **Cláusula × modos de autorização.** O contrato **não é chave técnica**: no `SCHOOL_DEFAULT` quem tem
  contrato v1 é registrado igual e o pedido para não registrar vale igual para quem assinou a v2; no
  `INDIVIDUAL_CONSENT` só o aceite do termo (TERM) autoriza — **o contrato com a cláusula não conta como
  aceite** (decisão da frente de autorização). `private.contract_lesson_recording_accepted_at` fica sem uso
  em regra nenhuma. Ao ligar a v2 (`tenant_contract_terms`) em outra escola, ponha-a também no
  `SCHOOL_DEFAULT` — senão o contrato descreve mais registro do que o sistema faz.
- **A cláusula é da escola que decidiu, não da plataforma.** `tenant_contract_terms` diz qual versão cada
  escola oferece aos contratos NOVOS (sem linha = 1); só `school-wise-wolf` nasce com a 2 (one-shot
  `contrato_registro_das_aulas_wise_wolf_20260927`). Mudar a de uma escola é SQL da plataforma e só vale para
  contrato novo. A tela que assina **mostra e grava a mesma versão**: matrícula e convite do professor
  recebem `contractTermsVersion` da edge `tenant-legal-assets` (RPC `contract_terms_offered_version`, só
  service_role); o professor que regulariza pelo app lê `offered_version` de `get_contract_terms`. O servidor
  recusa versão diferente da oferecida (`versao_desatualizada` na matrícula, `versao_invalida` no app, 409 na
  `register-teacher`) — sempre antes de cobrar ou criar conta.
- **O texto do contrato é montado na TELA** (`ContractDocument`/`TeacherContractDocument`), então ele é
  **versionado** (`lib/contractTerms.ts`): não assinado → a versão que a escola oferece (sem saber, a 1 —
  nunca cláusula não decidida); assinado com versão gravada → a gravada; **assinado sem versão gravada → 1, o
  texto de antes**. Matrícula migrada (`contract_accepted` sem `accepted_at`) conta como assinada.
  ⚠️ **"Não assinado" só existe na tela que ASSINA** (matrícula, convite, aceite do professor). Tela que só
  mostra — "Meu contrato" do aluno (`ContractView`), Contratos da direção — passa `signed: true` e nunca lê a
  versão oferecida: sem versão gravada, texto de antes. Senão os 8 alunos ativos da Wise Wolf matriculados à
  mão (`contract_accepted = false`, `accepted_at` nulo, 27/09) veriam e baixariam em PDF um contrato com a
  Cláusula 8 que nunca assinaram. O HTML do
  contrato antigo foi conferido byte a byte com o componente anterior, e `ContractDocument.test.ts` guarda o
  hash do texto das cláusulas da versão 1 —
  ⚠️ **se esse teste falhar, o texto de um contrato já assinado mudou: crie versão nova, não edite a antiga.**
- **A versão é gravada no aceite** (`contract_terms_acceptances`, imutável; `contract_terms_versions` diz
  quais versões trazem a cláusula): aluno por `record_enrollment_contract_terms(oferta, versão)`, chamada
  pela página de matrícula logo depois de `begin_enrollment_offer` e **antes da cobrança** (falhou → erro,
  nada cobrado; a cadeia de `begin_enrollment_offer` não foi tocada); professor por convite pela
  `register-teacher` (também em `commercial_snapshot.contractTermsVersion`; página sem a versão → 409); professor
  que regulariza pelo app por `accept_teacher_contract(assinatura, versão)` — sem versão (app antigo) = 1.
  O aceite guarda **`signed_as_guardian`** (link de dependente, lido de `offers.payload.isDependent` no
  servidor) e **a data desta assinatura**: `begin_enrollment_offer` mantém a assinatura antiga do perfil
  (coalesce) e grava `processing_updated_at = now()` a cada chamada, na mesma transação da primeira
  assinatura; então o aceite usa `profiles.accepted_at` só quando ela foi gravada pelo begin que acabou de
  rodar (`>= processing_updated_at`) e `now()` senão — rematrícula, **nova assinatura depois de
  `versao_desatualizada`** (a pessoa leu o texto antigo, recarregou e assinou a v2) e oferta retomada depois de
  a escola mudar a versão. Custo conhecido: begin repetido por falha de rede antes da gravação também vira
  `now()` (selo sem o IP antigo).
  Leitura: `get_contract_terms(pessoa, tipo)` → `{recorded_version, accepted_at, offered_version}` (a pessoa,
  direção/coordenação da escola) e colunas `contract_terms_version` + `contract_terms_accepted_at` em
  `vw_student_contracts`. `signedContractEvidence` (lib) usa a data do aceite no selo/"Data Matrícula" quando
  ela difere da do perfil, sem repetir o IP da assinatura antiga. Base para a autorização futura:
  `private.contract_lesson_recording_accepted_at(usuário, tipo, escola)` — ⚠️ para aluno de quem a escola exige
  responsável (`lesson_recording_guardian_reason`: KIDS, MINOR ou **idade não comprovada**, o caso de todos em
  26/09) só conta contrato com `signed_as_guardian`; o aceite do próprio aluno vale depois que a escola atesta a
  maioridade (`set_student_birth_date`).
- ⚠️ `accept_teacher_contract` **nunca funcionou** antes daqui: `search_path = public` e o `digest` mora em
  `extensions` → todo aceite de professor pelo app morria. Refeita com `search_path = ''` e
  `extensions.digest`; a assinatura de 1 argumento saiu (duas no ar = ambiguidade no PostgREST).
- **O aceite pelo app grava a CÓPIA do contrato** em `tenant_contract_records` (revisão de 27/09): o "Meu
  Contrato" do professor (`tenant-legal-assets` → `PublicContractView`) só lê essa tabela, que antes só o
  convite criava — sem isso os 3 professores ativos da Wise Wolf com `contract_accepted = false` assinariam a
  v2 e cairiam em "Contrato não encontrado". Partes como a tela mostrou (`---` onde faltava), escola =
  `tenants.school_info`, `hourlyRate`, `contractTermsVersion`, `acceptedVia = TEACHER_CONTRACT_ACCEPT`, sem PDF
  (`signed_document_path` nulo). ⚠️ **Sem `rateUnit`**: `teacher_student_rate` lê `rateUnit = 'PER_LESSON'`
  desse registro para trocar a régua de pagamento (valor fixo do perfil em vez das faixas) — aceite não muda
  pagamento. A tela assinada mostrou o valor por aula, então a cópia leva `displayRateUnit = 'PER_LESSON'` e a
  edge (`teacherContractRateUnit`) o devolve como `rateUnit` só para exibir; sem ele a cópia mostraria metade
  (a regra do contrato antigo por hora). O servidor recusa como a tela: `escola_sem_identidade_juridica`,
  `valor_por_aula_ausente`. Os 6 professores aceitos antes de 21/08 (sem registro) continuam sem cópia — já
  era assim.
- ⚠️ Versão nova de texto = número novo em **três** lugares: `lib/contractTerms.ts`, a tabela
  `contract_terms_versions` (migration nova) e `register-teacher/contract-terms.ts`.
  `lib/contractTerms.test.ts` confere os três.
- **Registro no `release.sh`** (feito na integração de 27/09): `MIGRATION_RELATIVES` ←
  `supabase/migrations/20260927150000_versao_do_contrato_no_aceite.sql` (pela ordem do nome, antes das
  `20260928*` já aplicadas — o release roda as pendentes na ordem do nome, então ela vem ANTES da
  `20260929100000`; as duas não tocam objeto em comum); testes SQL ←
  `supabase/tests/versao_do_contrato_no_aceite.sql`; `deno test --allow-read --frozen` ←
  `supabase/functions/register-teacher/contract-terms.test.ts`; `deno fmt --check` ←
  `register-teacher/contract-terms.ts` e `.test.ts`. Sem a migration no ar, a matrícula para
  (`record_enrollment_contract_terms` inexistente), "Meu contrato" dá erro e nenhum convite de professor fecha.
- ⚠️ **Teste do release não confere valor de negócio que muda.** O teste roda em TODO release, com ou sem
  migration pendente; conferir "a Wise Wolf oferece a v2" travaria todos os releases depois que a plataforma
  mudasse a versão dela por SQL. `versao_do_contrato_no_aceite.sql` exige só a marca do one-shot e confere o
  valor quando a semente acabou de rodar (`schema_one_shots.applied_at = now()`: o release roda os testes na
  transação das migrations); `registro_autorizado_pela_escola.sql` confere só os campos imutáveis da trilha,
  nunca o papel ATUAL de quem decidiu.
- Fora (de propósito): **renovação** e **troca de plano** ("as demais cláusulas continuam válidas") não
  carregam a cláusula — aluno antigo só passa a tê-la assinando contrato novo. Matrícula feita à mão pela
  escola, sem a página de matrícula, não grava versão (lê como texto de antes — também no "Meu contrato").

---

## Wolfie: gratuito x premium — a VOZ é a fronteira ✅

> **A separação não é de tela, é de servidor.** Antes existiam dois blocos na
> entrada ("Prática livre" e "Chamada ao vivo · premium"), mas nenhuma regra
> atrás deles: o modo clássico gerava voz paga da OpenAI para qualquer aluno,
> sem limite e sem aparecer no painel de custo.

| Tier | O que o aluno tem | Custo |
|------|-------------------|-------|
| **Gratuito** | Fala (speech-to-text), escreve e recebe correção — o Wolfie responde **por escrito**. Ilimitado. | Transcrição + modelo de texto |
| **Premium** | O Wolfie **fala**: conversa ao vivo (speech-to-speech) e resposta falada no modo clássico. | Realtime + TTS |

- **Fonte única:** RPC `wolfie_student_tier` → `private.wolfie_tier_snapshot`
  (migration `20260803235500_wolfie_free_premium_tiers`). Superfícies:
  `wolfie_tier_for_student(uuid)` (edge functions) e `my_wolfie_tier()` (aluno).
- **Quem é premium:** assinante do `wolfie-direct` com assinatura viva, ou aluno
  da escola com franquia `wolfie.live_minutes` **configurada e com saldo** (por
  plano ou crédito comprado).
- ⚠️ **Franquia não configurada NÃO é premium.** É ausência de decisão
  comercial. Tratar como premium daria voz paga à escola inteira de graça.
- ⚠️ **O acesso ao ao vivo continua fail-open** (`wolfie_live_balance` devolve
  `allowed=true` quando não há franquia). O tier só reporta isso em
  `live_enforced` — cortar de surpresa tiraria do ar um recurso em uso. Definir
  a franquia é decisão do diretor.
- **No cliente:** `WolfieTutor` bloqueia `speak()` quando o tier é gratuito e
  **não cai no Web Speech** ao receber 403 — o fallback do navegador falaria de
  graça e furaria a separação. Tier desconhecido (`null`) segue em frente: quem
  decide é o servidor.
- **Custo:** `wolfie-tts` e a transcrição do clássico gravam em
  `ai_usage_events`, e o `AiCostPanel` separa gratuito / premium / interno.
  Preços de `gpt-4o-mini-tts` e `gpt-4o-transcribe` cadastrados em
  `ai_model_pricing` (migration `20260804034000`, tabela oficial de 04/08/2026).
- ⚠️ **Os tokens do `wolfie_tts` são ESTIMADOS** — a API de fala não devolve
  `usage`. Texto ≈ 1 token/4 caracteres; **áudio ≈ 2,67 tokens/caractere**
  (40 tokens/s de fala × ~15 caracteres/s; os 40 tokens/s saem da própria
  tabela da OpenAI: US$ 0,003/min ÷ US$ 1,25/1M). Gravar a saída de áudio é o
  que importa: ela custa **20× o texto** (US$ 12,00 contra US$ 0,60 por 1M).
  Registrar só a entrada mostraria ~5% da conta real.
- ⚠️ `wolfie_activity_listening_tts` (áudio de exercício de listening) segue
  **no gratuito** de propósito: é material de atividade, não resposta do tutor.

---

## Wolfie AI Tutor — Arquitetura de Áudio ✅ FUNCIONANDO

> **Leia isto ANTES de qualquer alteração em `WolfieTutor.tsx` ou `wolfie-tts`.**  
> Levou semanas para descobrir e estabilizar. Não quebre o que funciona.

### Stack de Áudio

| Camada | Desktop | iOS Safari/Chrome |
|--------|---------|-------------------|
| TTS (geração) | `wolfie-tts` → OpenAI `gpt-4o-mini-tts` | idem |
| Playback principal | `AudioContext` + `BufferSource` | `HTMLAudioElement` pré-ativado |
| Fallback 1 | `HTMLAudioElement` (blob URL) | `AudioContext` (se preUnlocked falhar) |
| Fallback 2 | `Web Speech API` | `speakWebSpeech` |

---

### Edge Function: `wolfie-tts`

**Localização:** `supabase/functions/wolfie-tts/index.ts`  
**TTS em uso:** **OpenAI** `gpt-4o-mini-tts` — é o fallback oficial de voz para
tudo que não está numa sessão speech-to-speech da Realtime API.

```
POST https://api.openai.com/v1/audio/speech
  model: gpt-4o-mini-tts        ← WOLFIE_TTS_MODEL sobrescreve
  voice: cedar                  ← WOLFIE_TTS_VOICE_PT / _EN, contra allowlist
  instructions: <por idioma>    ← pt | en | mixed
  response_format: mp3
  speed: 0.25–4                 ← normalizado no servidor
```

**Regras críticas:**
- ✅ **A `OPENAI_API_KEY` nunca sai do servidor** — vive só em
  `/opt/wisewolf/supabase-docker/.env`. Sem ela a função devolve 503, não tenta
  nada alternativo.
- ✅ **Só aluno autenticado chama** (`allowedRoles: ["STUDENT"]`, sem
  service-role) e assinante do tenant `wolfie-direct` passa por
  `requireWolfieProductAccess` antes de gerar áudio.
- ✅ **Voz vem de allowlist** (`cedar`, `marin`, `alloy`, `nova`…); valor de env inválido
  cai em `cedar` em vez de quebrar.
- ✅ **`instructions` por idioma** manda preservar nome próprio, cidade e número
  exatamente — é o que impede o TTS de "corrigir" o que o aluno disse.
- ✅ **Teto de 32 KB por request**; acima disso, 413.

**Histórico — o que já foi TTS aqui e por que saiu:**
- 🕘 **Google Translate TTS** (grátis, sem auth) foi o motor até a migração para
  a voz oficial da OpenAI, que trouxe voz única entre modo ao vivo e clássico.
  Exigia User-Agent de browser real, chunks de 180 chars e locale extraído do
  nome da voz. Nada disso vale mais.

**O que NÃO funciona no Deno/Supabase Edge Functions:**
- ❌ **Microsoft Edge TTS (WebSocket)** — WebSocket conecta, mas mensagens binárias nunca chegam. Tentamos 7 versões com `binaryType`, subprotocolos, ConnectionId — nada funcionou.
- ❌ **Streamelements TTS** — era free, agora retorna 401 (exige auth)
- ❌ Qualquer WebSocket para TTS — o runtime Deno do Supabase tem problemas com binary frames externos

---

### iOS Safari/Chrome — Regras de Ouro

**Problema:** iOS bloqueia `audio.play()` e `speechSynthesis.speak()` em callbacks assíncronos. O fetch do wolfie-tts leva 2-5s → o callback está fora do contexto de gesto → iOS bloqueia silenciosamente.

#### Detecção de iOS
```typescript
// Módulo-level (fora do componente)
const IS_IOS = typeof navigator !== 'undefined' && (
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
);
```

#### `unlockAudio()` — DEVE ser chamado no `onTouchStart`
```typescript
// Três camadas de unlock, todas necessárias:

// 1. AudioContext: cria + resume + toca 1 sample silencioso
const ctx = new AudioContext();
ctx.resume().then(() => {
  const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buf; src.connect(ctx.destination); src.start(0);
});

// 2. Web Speech API unlock (para o fallback)
const u = new SpeechSynthesisUtterance('');
window.speechSynthesis.speak(u);
window.speechSynthesis.cancel();

// 3. HTMLAudioElement pré-ativado — CRÍTICO: src vazio NÃO funciona no iOS!
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const audio = new Audio(SILENT_WAV); // src válido obrigatório
audio.volume = 0;
audio.play().then(() => audio.pause()); // ativa o elemento
preUnlockedAudioRef.current = audio;    // guarda para uso no callback async
```

#### `startIOSKeepAlive()` — inicia no `onTouchStart`, para ao receber áudio
```typescript
// iOS suspende AudioContext após ~1-2s de inatividade.
// O fetch leva 2-5s → contexto suspende antes de decodeAudioData.
// Solução: toca 1 sample silencioso a cada 500ms.
setInterval(() => {
  if (ctx.state !== 'running') return;
  const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buf; src.connect(ctx.destination); src.start(0);
}, 500);
```

#### Playback no iOS — ordem de tentativa em `speak()`
```
1. preUnlockedAudioRef + blob URL  ← mais confiável (elemento já ativado no toque)
2. preUnlockedAudioRef + data URI  ← fallback sem blob URL
3. AudioContext.decodeAudioData    ← funciona se keepalive manteve ctx running
4. speakWebSpeech()                ← último recurso (qualidade baixa + limitado em async)
```

#### Regras de onde chamar o unlock
```typescript
onTouchStart → startRecording() → unlockAudio() + startIOSKeepAlive()
onTouchEnd   → stopRecordingAndSend() → unlockAudio() (re-unlock mais próximo do speak)
onClick texto → sendMessage() → unlockAudio()
```

---

### Desktop (Chrome/Firefox/Edge)

**Sem restrições de gesture.** Fluxo simples:
1. `AudioContext.decodeAudioData(bytes)` → `BufferSource.start(0)` ← preferido (qualidade, sem lag)
2. `HTMLAudioElement` + blob URL ← fallback
3. `Web Speech API` ← último recurso

---

### Arquivos Relevantes

| Arquivo | Responsabilidade |
|---------|-----------------|
| `components/WolfieTutor.tsx` | Unlock, keepalive, playback iOS/Desktop, estado da conversa |
| `supabase/functions/wolfie-tts/index.ts` | Geração TTS → OpenAI `gpt-4o-mini-tts` → base64 MP3 |
| `supabase/functions/wolfie-brain/index.ts` | IA conversacional (OpenRouter) — NÃO mexer no TTS |
| `supabase/functions/wolfie-realtime-session/index.ts` | Voz ao vivo (OpenAI Realtime) — não usa o `wolfie-tts` |

### Variáveis de Ambiente (runtime das Edge Functions, na VPS)
- `wolfie-brain`: `OPENROUTER_API_KEY`
- `wolfie-tts` / `wolfie-realtime-session`: `OPENAI_API_KEY` (obrigatória),
  `WOLFIE_TTS_MODEL`, `WOLFIE_TTS_VOICE_PT`, `WOLFIE_TTS_VOICE_EN`,
  `OPENAI_REALTIME_MODEL`, `OPENAI_REALTIME_VOICE`, `OPENAI_SAFETY_SALT`
- ⚠️ Nenhuma delas pode ter prefixo `VITE_` nem entrar em arquivo versionado —
  elas vivem só em `/opt/wisewolf/supabase-docker/.env` (600, root)

### Monitor horário do realtime (`wolfie_health_log`) — corrigido em 24/11/2026
- Cron `wisewolf-wolfie-health` (min 7) chama `trigger_wolfie_healthcheck()`, que dispara o
  `wolfie-healthcheck` via pg_net e grava o id da requisição em
  `private.wolfie_healthcheck_requests`. O cron `wisewolf-wolfie-health-collect` (min 9) chama
  `collect_wolfie_healthcheck()`, que lê **só a resposta desse id** em `net._http_response`.
- Bug anterior (25/10 → 24/11): o coletor lia a resposta mais nova do pg_net de **qualquer**
  requisição. O sweeper do `wolfie-realtime-session` (a cada ~10 s) ganhava sempre, e todo check
  saía `healthy=false`, com um WhatsApp de "Wolfie fora do ar" por dia. Era alarme falso.
- Agora sem resposta, erro de transporte, HTTP ≠ 200 ou `healthy:false` = falha registrada.
- Migration: `20261124040000_wolfie_health_collect_by_request_id.sql` (aditiva).
- **Rollback:** `psql -U supabase_admin` com o `functions-before.sql` de
  `/opt/wisewolf/backup-wolfie-health-collector-20261124T033049Z/` (publicado 24/11 03:30 UTC; recria as duas funções antigas). A tabela
  nova pode ficar; não tem uso fora dessas funções.

---

## Verificação de Presença (anti-fraude) ✅ FUNCIONANDO

> **Leia antes de mexer em pagamento de professor, `class_logs` ou disparos de WhatsApp.**

**Problema:** professor podia faltar e lançar `STUDENT_ABSENCE` (remunerado) para receber. A trava cria uma **2ª fonte independente: o aluno confirma se a aula aconteceu.**

**Fluxo (atrelado à OCORRÊNCIA da aula, não ao lançamento):**
1. Cron `wisewolf-send-attendance-confirmations` (a cada 15 min) → `trigger_send_attendance_confirmations()` → `enqueue_attendance_confirmations()` cria confirmações para aulas que terminaram (~40 min após `start_at`, lendo a view `upcoming_classes`) → edge `send-attendance-confirmations` envia o link.
2. Link 1-clique vai pela **instância CENTRAL da escola** (WhatsApp do `SCHOOL_ADMIN` do tenant, resolvido dinamicamente) — NUNCA pela instância do professor checado.
3. Aluno abre `https://system.wisewolflanguage.com.br/confirmar-presenca?token=...` (rota pública do SPA, `components/ConfirmAttendance.tsx`) e responde. RPC `apply_student_response`.
4. **Reconciliação em qualquer ordem** (`reconcile_attendance_confirmation`): roda quando o aluno responde E/OU quando o professor lança (`trigger trg_class_log_reconcile`). Divergência → `CONFLICT` + `class_logs.payment_hold = true`.
5. Pagamento (`TeacherFinancials`, `FinancialClosingModal`, `TeacherDashboard`) exclui `payment_hold = true`.
6. Admin resolve em **"Verificar Presença"** (`components/AttendanceDisputes.tsx`) → RPC `resolve_attendance_conflict(id, pagar bool)`.

**Regras críticas / pegadinhas:**
- ⚠️ **Página para o usuário final vai no SPA** (rota pública em `App.tsx`), não em edge function. Mas o motivo registrado aqui — "o gateway força `content-type: text/plain` + CSP `sandbox`" — **não se confirma hoje** (medido em 09/08/2026): `GET https://api.wisewolflanguage.com.br/functions/v1/accept-coverage?token=…` devolve `content-type: text/html; charset=utf-8`, sem CSP, e o HTML renderiza — é assim que a confirmação de cobertura funciona. Ou a configuração do gateway mudou, ou o diagnóstico original era outro. A recomendação continua de pé por razões próprias (rota versionada com o app, sem duplicar layout e sessão); **o que não vale é repetir a causa sem medir de novo**.
- ✅ **Evolution API (`api.2b.app.br`) usa formato v2**: `{ number, text, delay, linkPreview }`. O formato v1 (`{ textMessage: { text } }`) é rejeitado com 400.
- ✅ **apikey global** `d037...` funciona para qualquer instância (não use tokens específicos de instância).
- Estados de `attendance_confirmations.status`: `PENDING` → `AWAITING_TEACHER` (aluno respondeu, prof não lançou) / `CONFIRMED` / `CONFLICT` → `RESOLVED_PAID` / `RESOLVED_UNPAID`.
- Confirmações só são criadas para `presence IN ('COMPLETED','STUDENT_ABSENCE')` com aluno e telefone válidos.
- Aluno que NÃO responde fica `PENDING` e é pago pela confiança (não pune professor honesto).

**Arquivos:** `components/ConfirmAttendance.tsx`, `components/AttendanceDisputes.tsx`, `supabase/functions/send-attendance-confirmations`, `supabase/functions/confirm-attendance` (legado, não renderiza). RPCs no Postgres: `apply_student_response`, `reconcile_attendance_confirmation`, `resolve_attendance_conflict`, `enqueue_attendance_confirmations`, `get_confirmation_public`.

---

## Disparo de Confirmação de Aula (lembrete 30min) ✅

- `prepare-daily-reminders` (cron 5min): enfileira lembrete para aulas começando em 25-35 min (≈30 min antes). Professor com `date_automation_enabled = false` é pulado (modo manual).
- `TeacherDashboard`: seção "Aulas de Hoje" com botão **Disparar** por aluno (envia pela instância do professor, template personalizado via `send-class-notification`) + badge AUTO/MANUAL.
- `AutomacaoSmart`: toggle Automático (30min) vs Manual + QR de conexão.
- ✅ **O texto do lembrete tem UMA fonte: `public.render_lesson_reminder_message`** (migration
  `20260926190000`). O worker (`process-notification-queue`), a prévia da fila
  (`prepare-daily-reminders`) e o "Disparar" chamam essa RPC (`canonicalLessonReminder` em
  `send-class-notification/core.ts`), e a cerca `begin_notification_delivery_submission` confere com
  ela. **Não volte a renderizar lembrete no TypeScript**: o worker achatava o modelo
  (`safeCommunicationText` troca `_`/`*` por espaço e junta as linhas) e punha o link pessoal no
  `{class_link}`; a cerca, que preserva a formatação e apaga o link, recusou **todo** lembrete da
  Débora de 16/09 a 25/09 (45 `lesson_authorized_snapshot_changed`, 0 enviados). Testes:
  `supabase/tests/lembrete_leva_a_sala_oficial.sql` e `process-notification-queue/safety.test.ts`.
  ⚠️ **O TypeScript não apara o texto do banco** (`renderLessonReminderMessage`): a cerca compara byte
  a byte. Quem limpa as pontas é o SQL — modelo terminado em `{class_link}` numa aula sem sala sobrava
  com `"\n\n"`, o worker aparava e a cerca recusava.
- ⚠️ **Link pessoal:** o automático não manda (decisão de 16/09); o "Disparar" continua pondo o
  `profiles.meeting_link` no `{class_link}` quando a aula não tem sala da escola (0 usos em 90 dias).
- ⚠️ A tela "Mensagens" abria com o padrão ANTIGO ("começa em 1 hora" + `{class_link}`) e gravava
  esse texto como modelo próprio quando o professor só ligava a automação — os 3 modelos de produção
  eram ele. Hoje o padrão do front é o do servidor e modelo igual ao padrão é salvo como `null`
  (`reminderTemplateToStore`); a migration `20260926190100` (one-shot) trocou "1 hora" por "30
  minutos" nos 3 e **manteve o `{class_link}`**. Voltar a `null` tiraria o link do "Disparar" de
  Flávio e Beatrís, que estão com o automático desligado e só avisam por ele.

---

## Gestão de Alunos e Professores (diretor/professor) ✅

**Alunos:** `StudentsList` (lista com risco/frequência/filtros/RBAC), `StudentProfileView` (ficha 360 role-aware), `StudentInsightsBoard` (aba "Painel de Alunos": risco de evasão, carga por professor, **Resumo IA** via `school-ai-digest`/OpenRouter).
**Professores:** `TeacherManagement` (CRUD), `TeacherProfileView` (ficha 360), `TeacherInsightsBoard` (aba "Gestão Profs": scorecard, alertas, custo-hora real, folha estimada, compliance PIX/contrato).

**RPCs (SECURITY DEFINER, escopo por papel via auth.uid()):**
- `list_students_overview()` / `get_student_overview(uuid)` — risco ponderado (FORTE: atraso/faltas/saída; FRACO: inatividade>30d/freq baixa). Professor não recebe financeiro.
- `list_teachers_overview()` / `get_teacher_overview(uuid)` — alertas (FORTE: 2+ faltas do prof/conflitos/NF pendente; FRACO: avaliação<3.5/cadastro incompleto). Só admin.
- `rate_attendance(token, stars)` — avaliação 1-5 do aluno na confirmação de presença → alimenta `avg_rating` do professor.

**Tabelas/colunas:** `student_teacher_notes` (observações), `profile_audit_log` + trigger `log_profile_changes` (auditoria STUDENT: financeiro/contrato; TEACHER: hourly_rate/commission/status/pix), `attendance_confirmations.student_rating`, `student_payments.due_reminder_sent_at`.
**Crons:** `wisewolf-notify-payment-due` (aviso de vencimento 3 dias antes; régua de vencidas 3/10/20/30 dias). No marco de 30 dias, o aviso adicional sai por WhatsApp e e-mail com travas independentes e sem retroagir para faturas mais antigas que a janela de 45 dias. Exige fatura `OVERDUE` no banco e no Asaas, mesmo cliente/assinatura, contrato aceito, vínculo e aulas ativos, e-mail autenticado do aluno titular e link da própria fatura. Menores com responsável financeiro não recebem e-mail automático enquanto não houver e-mail do responsável validado. A tentativa de e-mail fica em `payment_overdue_email_attempts`; resultado ambíguo não é reenviado automaticamente. O texto informa a possibilidade contratual de suspensão, sem afirmar perda automática do professor.
**Regra de risco:** sinais FRACOS sozinhos NÃO alertam (evita ruído de `class_logs` esparso). Ajuste thresholds nos RPCs `list_*_overview`.

---

## SaaS / Super Admin (topo da pirâmide) ✅

> O SUPER_ADMIN tem caminho de render **separado**: `App.tsx` retorna `<SuperAdminDashboard/>` direto (não usa `ModernSidebar`/contentMap). Abas internas em `SuperAdminDashboard` (`command`/global/tenants/crm/infra/billing/teachers).

**Command Center** (`SaasCommandCenter`, aba default): KPIs reais (MRR/ARR/ARPU, escolas ativas, sem plano, em risco, trials expirando, faturas vencidas) + lista de escolas com health/risco B2B. `TenantProfileView` = ficha 360 da escola (uso, plano, faturas) + **atribuir plano** (`assign_tenant_plan`).

**RPCs (SECURITY DEFINER, só SUPER_ADMIN via `is_super_admin()`):** `saas_metrics()`, `list_tenants_overview()`, `get_tenant_overview(text)`, `assign_tenant_plan(text, uuid)`. `tenants.id` é **text** (slug, ex. `school-wise-wolf`) = `profiles.tenant_id`. Exclui sempre `id='master'` (a própria plataforma). `plan_id`/`saas_plans.id` são **uuid**.

**Billing B2B:** `run_saas_billing()` (cron `wisewolf-saas-billing` diário) — gera `saas_invoices` mensais (idempotente por `period_month`, único `(tenant_id, period_month)` — índice NÃO-parcial p/ ON CONFLICT), marca `OVERDUE`, auto `past_due` → `blocked` (>10d), reativa quem quita. **No-op enquanto tenants não têm `plan_id`** (estado atual: nenhum tem plano → MRR=0; atribuir plano liga a receita).

**Risco B2B (ponderado):** FORTE: bloqueado/past_due, fatura vencida, trial expirado sem plano, sem plano. FRACO: sem atividade 30d, sem alunos, ≥80% do limite.

---

## Automações de WhatsApp por Cron ✅

> Todas resolvem a **instância central da escola** via `profiles.whatsapp_instance` do `SCHOOL_ADMIN`/`SUPER_ADMIN` do tenant, usam payload **Evolution v2** (`{number,text,delay,linkPreview}`) com a apikey global, e são **idempotentes** via tabela `automation_sent (kind, subject_id, ref_date)` — índice único `(kind, subject_id, ref_date)`.

**Base (migrations `automation_base` + `automation_read_rpcs`):**
- `automation_sent` — dedupe diário. Cada envio insere uma linha; antes de enviar checa se já existe (mesmo `kind`+`subject`+`ref_date`).
  - ⚠️ **`ref_date` NÃO é a data do envio** — é a data de referência do assunto
    (no rateio, o `created_at` do pagamento). Para saber **quando o último aviso
    saiu**, use `automation_sent.created_at`. Ler `max(ref_date)` produziu, em
    25/08/2026, um diagnóstico de "9 dias de silêncio e 8 pagamentos sem aviso"
    que **não existiu** — e quase virou 6 avisos duplicados de dinheiro no grupo.
  - ⚠️ **A marca é gravada ANTES do envio** e apagada se o envio falha. Logo,
    linha em `automation_sent` = mensagem entregue; ausência = não entregue.

- ⚠️ **`profiles.directors_group_id` tem DOIS donos — cuidado ao mexer.**
  `accept-opportunity` manda por ele o aviso de experimental aceita (na Wise Wolf
  aponta para o grupo *EXPERIMENTAL CONFIRMADAS*), e a trava de posse
  `resolveOwnedTenantWhatsAppDestination` o usa como **allowlist** de quem pode
  receber relatório financeiro. O grupo do dinheiro é o *Gestão*, configurado em
  `dre_report_settings.destino` e registrado em campo nenhum do perfil — por isso
  a trava (22/08/2026) derrubou o aviso de rateio e o DRE, e **só esses dois**:
  `TEACHER_AGENDA`, `MONTHLY_CLOSING` e `WEEKLY_DIGEST` nunca falharam, porque
  usam outro destino.
  Conserto: **`resolveTenantConfiguredWhatsAppDestination`** para destino que vem
  da configuração da própria escola (linha escopada por `tenant_id`, gravada só
  pelo admin dela). A trava estrita continua existindo e continua sendo a certa
  para destino vindo do corpo de uma requisição — não troque uma pela outra sem
  olhar de onde o valor veio.
  - ⚠️ **Recusa de destino tem de ser VISÍVEL.** Ela virava só um item em
    `failures[]` dentro de um corpo de resposta HTTP que ninguém lê. Hoje sai como
    `console.error("[whatsapp] destino recusado...")`. Diagnóstico:
    `ssh wisewolf-vps 'docker logs supabase-edge-functions --since 24h | grep "destino recusado"'`.
- `run_monthly_teacher_closing(p_month text DEFAULT NULL)` — default = mês anterior; gera `teacher_closings` (idempotente por `NOT EXISTS`) computando aulas pagas × `hourly_rate`. Retorna `{ok, month, created}`.
- RPCs de leitura (só `service_role`): `birthdays_today()`, `teacher_agendas_today()`, `trial_followups()`, `weekly_digest_rows()`, `monthly_closings_to_notify(text)`.

**Edge functions (deploy `--no-verify-jwt`, cron internas):**
| Edge | Cron (`cron.job`) | Quando (UTC / BRT) | O quê |
|------|-------------------|---------|-------|
| `daily-automations` | `wisewolf-daily-automations` | `0 11 * * *` (08:00 BRT) | 3 em 1: **aniversário** (aluno+professor, `kind=BIRTHDAY`), **agenda do dia** do professor (`TEACHER_AGENDA`), **follow-up de trial** feito há 2 dias sem matrícula (`TRIAL_FOLLOWUP`) |
| `weekly-director-digest` | `wisewolf-weekly-digest` | `0 11 * * 1` (seg 08:00 BRT) | Resumo da semana pro diretor (`WEEKLY_DIGEST`): alunos ativos, aulas 7d, recebido 7d, inadimplência |
| `monthly-teacher-closing` | `wisewolf-monthly-closing` | `30 6 1 * *` (dia 1, 03:30 BRT) | Gera fechamento do mês anterior (`run_monthly_teacher_closing`) + avisa cada professor com aulas>0 (`MONTHLY_CLOSING`, subject=`teacher:month`) com link p/ *Financeiro → Meu Relatório (PDF)* |

**Wrappers cron** (`trigger_daily_automations` / `trigger_weekly_director_digest` / `trigger_monthly_teacher_closing`): padrão idêntico ao `trigger_notify_payment_due` — lê `vault.decrypted_secrets` (`wisewolf_service_role_key`) + `net.http_post` com `Authorization: Bearer <service_key>`.

**Testar manualmente:** `SELECT trigger_daily_automations();` → checar `SELECT * FROM net._http_response WHERE id=<request_id>` e `SELECT * FROM automation_sent WHERE ref_date=current_date`. Re-disparar deve retornar `skipped` (idempotência). ⚠️ Disparar manualmente **envia WhatsApp real** aos destinatários do dia.

---

## Gestão de Afiliados (SALESPERSON) — modelo híbrido por cupom ✅

> **Decisão da direção (25/09/2026): o afiliado NÃO gera link.** A indicação é o
> **cupom** dele (ex.: `AFILIADA10`). Quem se matricula com cupom fica isento da taxa
> de matrícula; o afiliado ganha um valor fixo por matrícula, liberado quando a
> **1ª mensalidade é liquidada**. Migration `20260924194214_affiliate_coupon_commission_settlement`
> (ainda **não publicada** em 25/09), teste `supabase/tests/affiliate_coupon_commission_settlement.sql`.

- **Convite:** `VendorInviteGenerator` → `create_affiliate_invite(comissão, nome, cupom)` —
  passa pela porta de sempre (`create_invite_offer`, que confere papel e escola) e **reserva
  o cupom** até o convite ser usado ou vencer (`affiliate_code_in_use` se já é de alguém).
  `/vendor-onboarding` exige o aceite das regras (`acceptedTerms`, conferido no
  `register-vendor`). ⚠️ **A ordem mudou (27/09):** no celular vêm primeiro o resumo
  (comissão e cupom) e o formulário com o aceite; "Como funciona" e as regras completas
  ficam ABAIXO (o link "Ler as regras completas" leva até elas), e os prazos de liquidação
  (Pix, boleto, cartão até ~30 dias) ficam recolhidos na etapa "A 1ª mensalidade é
  liquidada". Não parta do pressuposto de que quem marcou a caixa leu os prazos: o texto
  do aceite é que carrega o essencial (comissão, liberação na 1ª mensalidade liquidada,
  saque aprovado). Cor e logo vêm da escola (`tenant-legal-assets` → `brandPrimary`,
  `brandSecondary`, `schoolLogoUrl`); cor que não dá 4,5:1 com branco SÓLIDO cai no padrão,
  e a página só escreve branco sólido sobre ela. **O cupom do convite ainda não vale na
  matrícula** (`private.active_affiliate_by_code` só acha perfil SALESPERSON, que nasce no
  cadastro): a página o mostra "Reservado para você", sem copiar; o Copiar fica na tela de
  conclusão, com o cupom que o `register-vendor` devolve (`affiliateCode`, lido do perfil).
  Cupom tomado entre o convite e o cadastro não trava: a conta nasce com cupom gerado —
  e é esse que a conclusão mostra.
- **Atribuição — três portas, um benefício** (`private.grant_affiliate_benefit`: taxa 0 +
  comissão congelada em `offers.metadata.affiliate_commission_cents`):
  1. ~~o aluno digita o cupom na página de matrícula~~ — **removido em 31/10/2026** (decisão
     da direção: quem não tem cupom sentia que pagava a mais). Sem campo na página e a ação
     `applyAffiliateCoupon` saiu da `tenant-legal-assets`; a RPC `apply_affiliate_coupon`
     segue só para service_role. Cupom é interno: a escola aplica no link manual;
  2. a escola põe o cupom no **link manual** (`RegistrationLinkGenerator` →
     `create_enrollment_offer_with_affiliate(payload, cupom)`, que chama a porta pública e
     aplica o benefício no mesmo commit; cupom inválido desfaz o link inteiro). O campo
     aceita cupom **ou nome** (`find_affiliates`, sem acento): cupom exato resolve sozinho;
     nome pede um clique, e com dois nomes iguais a lista mostra o cupom de cada um;
  3. legado: experimental aberta por afiliado (`opportunities.created_by_vendor_id`).
  Só vale para **plano** — aula avulsa não tem matrícula e não gera comissão.
- ⚠️ **SALESPERSON não cria oferta de matrícula** — trava na tabela
  (`trg_block_salesperson_enrollment_offer`, BEFORE INSERT em `offers`, pelo `_my_role()` da
  sessão). A porta aceitava **qualquer mensalidade** vinda do afiliado. O menu dele é só
  Painel + Como funciona + Perfil.
- ⚠️ **Não encaixe camada nova na cadeia de `create_enrollment_offer`.** Três testes
  (`crm_trial_conversion_hardening`, `harden_trial_offer_authority_and_idempotency`,
  `enrollment_without_trial_feedback`) leem o **texto-fonte** de cada camada (a pública tem de
  travar o lead do CRM; a `_pre_crm_lead_lock_impl` tem de conter a idempotência…). A primeira
  versão do cupom virou camada por cima da porta pública e reprovou a auditoria. Porta
  própria ao lado, chamando a pública, não quebra nada.
- ⚠️ Guarda de papel é sempre `coalesce(role, '') not in (…)`: a reescrita de
  `set_vendor_commission_status` perdeu o `coalesce(v_role` e o `tenant_id = v_tenant`, e o
  `conciliacao_caixa_asaas.sql` (que audita o texto da função) reprovou.
- **Liberação:** comissão nasce `PENDING` quando o aluno começa a matrícula e vira `CONFIRMED`
  quando a oferta chega a `COMPLETED` — que é disparado pela liquidação (`PAYMENT_RECEIVED`/
  `RECEIVED_IN_CASH`) da cobrança que ativa a matrícula. Como o cupom zera a taxa, essa
  cobrança é a **1ª mensalidade**: Pix na hora, boleto na compensação, cartão quando o valor
  cai (até ~30 dias; com antecipação da Asaas cai antes — medido: cartão de 31/08 liquidou
  em 01/09). Estorno reabre a oferta → comissão volta a `PENDING` e o saque pendente é cancelado.
- **Etapas do painel são derivadas, nunca gravadas** (`private.affiliate_referral_view`):
  aguardando pagamento → em liquidação (cartão aprovado, com `student_payments.estimated_credit_at`)
  → disponível → em saque → paga. Afiliado vê o aluno como "Maria S.".
- **Painel do afiliado:** `get_my_affiliate_panel()` (tudo numa chamada) + `set_my_affiliate_pix`.
  ⚠️ "Meu Perfil" só mostra PIX para **professor** — sem a porta própria, o saque do afiliado
  ficava preso em `PIX_REQUIRED` para sempre.
- **Saque:** só comissões `CONFIRMED` sem reserva entram; `request_vendor_withdrawal` reserva as
  linhas exatas (`withdrawal_request_id`); a direção aprova e marca pago na ficha
  (`set_vendor_withdrawal_status`). "Liberar manualmente" na ficha é exceção (pede confirmação).
- `vendor_commissions.amount_brl`, `vendor_withdrawal_requests.amount_brl` e
  `profiles.commission_rate` são **centavos** (padrão 4900 = R$ 49). Caixa, DRE e o alerta de
  `list_vendors_overview` convertem na borda (o alerta mostrava "R$ 4.900,00" para R$ 49).
- ⚠️ **Dois erros de sintaxe que derrubariam o release** estavam na migration e foram
  corrigidos em 25/09: um `+` solto (resto de patch) e `pg_catalog.substring(x from 1 for 10)`
  — a forma `from … for` é sintaxe especial e **não existe com o prefixo `pg_catalog.`** (use
  `pg_catalog.substr(x, 1, 10)`). Mesma família do `nullif`.
- **Testar migration sem travar produção:** cópia só com a estrutura no mesmo servidor —
  `createdb ww_x` + `pg_dump --schema-only | psql -d ww_x` (só o `pg_cron` falha, fica no
  banco principal), rodar migration 2× + teste em `BEGIN … ROLLBACK` ali, `dropdb` no fim.
  Não pega `ACCESS EXCLUSIVE` em `profiles` em horário de aula.
- **Validação de 26/09/2026:** os 134 testes SQL do release rodados um a um numa cópia
  só-estrutura, sem e com as migrations novas — **zero regressões** (as ~35 falhas nas duas
  rodadas dependem de dado real que a cópia não tem).
- **Clone COM dados (onda 1, 26/09):** `createdb` + `pg_dump postgres | psql` (~150 MB, log enorme só
  de `cron.job_run_details`, que não restaura) e um segundo clone por `createdb -T` do primeiro — os dois
  saem do mesmo dump. `pg_cron` só existe no banco `postgres`: 6 testes do release falham no clone por
  `cron.job` ausente. Um `cron` de mentira (tabelas `job`/`job_run_details` com as linhas copiadas da
  produção só-leitura e `schedule`/`unschedule` mexendo só nelas) faz 5 deles rodarem;
  `whatsapp_delivery_pipeline.sql` ainda exige `pg_extension` = `pg_cron` na pré-condição. O
  `pg_net` do clone não envia nada (`pg_net.database_name = postgres`). Reproduza também a forma do
  release (migrations + todos os testes em savepoint, UMA transação, `now()` único), não só um a um.
- ⚠️ **Teste SQL do release roda no banco de PRODUÇÃO** (savepoint na transação do release): não pode
  depender de fila global. A do Meet (`get_pending_google_meet_sync_sessions`, 30 por vez, todas as
  escolas) → o teste tira as conexões reais do ar dentro da transação (`update
  private.google_workspace_connections set status = 'REAUTH_REQUIRED' where status = 'CONNECTED'`). A de
  notificações → nunca chame `claim_notification_delivery_batch` (reserva trabalho real e perde para a
  fila represada): reserve só as linhas do teste com o mesmo `update` do claim. E horário "diferente" num
  teste sai do horário da aula, não de uma constante (`23:59` é a própria aula às 23:29).
- 0 afiliados e 0 comissões em 26/09. O bot do WhatsApp **não** reconhece cupom na conversa —
  o caminho é a escola (link manual) ou o aluno (página de matrícula).

---

## Navegação do Diretor — menu, badges e Central de Pendências ✅

> O acesso do diretor (`SCHOOL_ADMIN`) tinha 30 itens de menu **flat, sem grupos nem alertas**. Reorganizado para reduzir carga e dar visibilidade ao que precisa de ação.

- **Menu agrupado** (`ModernSidebar`): `MenuItem` ganhou `section` (cabeçalho de grupo) e `badgeKey` (contador). Seções: Visão geral · Pessoas · Aulas · Pedagógico · Financeiro · Crescimento · Configurações. Renderização mostra header quando a seção muda; colapsado vira divisória.
- **Badges de pendência**: `App.tsx` busca `director_pending_counts()` (RPC, migration `20260605140000`) em `pendingCounts` e passa ao sidebar; itens com `badgeKey` (`acolhimento`, `presenca`, `materiais`, `trials`) mostram o número. Atualiza ao trocar de aba (`activeTab`).
- **Central de Pendências** (`components/DirectorPendingCenter.tsx`): no topo do Dashboard (aba analytics), lista tudo que espera ação com link direto (`onNavigate` = `setActiveTab` do App). Estado "tudo em dia" quando zero.
- **Nomes corrigidos** (eram confusos): `automation`="WhatsApp (Conexão)" (AutomacaoSmart) vs `automations`="Disparos WhatsApp" (AutomationPanel); `payments`="Repasse a Profs" (**TeacherPayments — pagamento AO professor**); `approvals`="Acolhimento (Docs)"; `financial`="Lançamentos do Caixa".
- **`contracts` agora é item de menu próprio** (`ContractManagement`) — antes só existia escondido na aba do Dashboard. A aba duplicada de Contratos foi **removida** do `SchoolAdminDashboard`.
- ⚠️ **Cuidado — "duplicatas" que NÃO são**: o menu `payments` = `TeacherPayments` (**repasse AO professor**). Mensalidades de ALUNOS = `AdminPaymentsList`, exposto no menu como `student-payments` ("Mensalidades (Alunos)"). `training`/`registration`/`recruiting` do Dashboard são telas únicas que só existem ali. Não remova achando que são cópias.
- **Seção Financeiro do menu** (4 telas distintas): `student-payments` (mensalidades de alunos, AdminPaymentsList) · `payments` (repasse a profs, TeacherPayments) · `cashflow` (CashflowPanel) · `financial` (FinancialReport). A aba "Mensalidades" do Dashboard foi removida (vive no menu); o "Ver Todos" do preview de recebimentos navega via `onNavigate('student-payments')`.
- **Guard de segurança do admin** (`App.tsx renderContent`): `SCHOOL_ADMIN` tem allowlist de abas (igual student/vendor) — abas fora do escopo redirecionam ao Início. Ao adicionar um item novo ao menu do diretor, **inclua o id em `allowedAdminTabs`** senão ele cai no dashboard.

---

## Anti-duplicação de Agenda e Lançamento de Aula ✅

> **Regra de ouro:** o pagamento do professor = `class_logs` pagáveis × `hourly_rate`. Logo, agenda/lançamento duplicado = pagamento inflado. Houve um caso real (aluno Anderson/prof Flávio): a matrícula manual criou **6 cópias** de cada horário porque o botão Salvar foi clicado várias vezes e **não havia trava de unicidade**.

**Travas no banco (migration `20260605130000_prevent_duplicate_bookings_and_logs`):**
- `uq_bookings_no_dup_active` — único parcial em `bookings (tenant_id, student_id, teacher_id, day_of_week, time_slot) WHERE status='SCHEDULED' AND student_id IS NOT NULL`. Impede 2 agendamentos ativos no mesmo dia/horário. ⚠️ É **parcial** → NÃO dá pra usar como `onConflict` do supabase-js (erro "no matching constraint"); filtre contra existentes no app.
- `uq_class_logs_booking_date` — único em `class_logs (booking_id, class_date) WHERE booking_id IS NOT NULL`. Impede lançar o mesmo booking 2× no mesmo dia.

**No frontend:**
- `TeacherScheduleExplorer.handleAssignmentSubmit`: dedup do array + **filtra contra bookings SCHEDULED já existentes** antes de inserir (re-submit vira no-op, sem disparar o rollback que apaga o perfil recém-criado). NÃO usa upsert (índice parcial).
- `LessonLauncher`: ao montar as aulas do dia, **só 1 aula por horário** (`slotSeen`) — defesa caso ainda exista booking redundante.

**Como auditar duplicatas (rápido):** duplicata inequívoca = mesmo `student_id` + `class_date` + `time_slot` (do booking) com 2+ `class_logs` pagáveis (impossível dar 2 aulas no mesmíssimo horário). Atenção a falsos positivos: aluno com 2 aulas no mesmo dia em **horários diferentes** (ex: 19:00 e 19:30) é legítimo. Após limpar duplicatas, **regenere `teacher_closings` PENDENTE** (`DELETE` os afetados + `run_monthly_teacher_closing(mês)`) — o closing é snapshot e pode estar desatualizado mesmo sem duplicata.

---

## Lançamento de Aula — RPC transacional `log_teacher_classes` ✅

> **O lançamento tem UMA porta agora.** Migration `20260804120000_teacher_class_logging_rpc`.
> Antes era `insert` direto em `class_logs` feito pelo navegador, **copiado em duas telas
> que divergiram na regra** — e a cópia errada custava dinheiro do professor.

**O bug que motivou (medido em produção, 04/08/2026):** 98 reposições no banco (9 por falta
do professor) e **ZERO** `class_logs` com subtype `REPOSIÇÃO_PROF` na história do sistema.
Ou seja: **nenhuma reposição de falta do professor jamais foi paga**, embora
`v_payable_class_logs` já soubesse pagá-la. Causa: `PendingLessons` (aba "Pendentes")
(i) não gerava reposição para `TEACHER_ABSENCE`, (ii) gravava a reposição **sem `fault_type`**,
(iii) usava sempre subtype `'REPOSIÇÃO'`, (iv) contava o limite de 5 sem filtrar `fault_type`.

**A regra (em `v_payable_class_logs`, NÃO alterada — só passou a ser alimentada certo):**
| Situação | Subtype gravado | Paga? |
|---|---|---|
| Falta do PROFESSOR | — | ❌ e gera reposição `fault_type='TEACHER'` (ilimitada) |
| Reposição de falta do PROFESSOR | `REPOSIÇÃO_PROF` | ✅ |
| Falta do ALUNO | motivo (Doença/…) | ✅ e gera reposição `fault_type='STUDENT'` (5/mês) |
| Reposição de falta do ALUNO | `REPOSIÇÃO` | ❌ (a aula de origem já foi paga) |

- ✅ **O subtype é DERIVADO NO SERVIDOR** a partir de `reschedules.fault_type`. O navegador
  não escolhe mais quanto uma aula vale — nem por acidente.
- ✅ **Atômico:** gravar a aula + consumir a reposição usada + criar a reposição da falta +
  mover o lead no CRM eram 4 chamadas soltas do navegador. Rede caindo no meio deixava
  metade feito, em silêncio.
- ✅ **Anti-duplicata no servidor** (o guard antigo, `lib/classLogGuard.ts`, era *fail-open*
  no navegador e foi removido). Cruzamento só barra REPOSIÇÃO contra aula já lançada do
  mesmo aluno/data — ⚠️ **dois bookings distintos no mesmo dia continuam passando** (aula de
  1h partida, 19:00 + 19:30, é legítima e paga os dois).
- ✅ **A reposição consumida é MARCADA (`used_at`), nunca apagada** — alinhado ao commit
  `0bd4053`. Apagar destruía `fault_type`, que é justamente a prova que decide se a
  reposição paga; foi assim que 12 de 13 `class_logs` ficaram apontando para nada.
- ✅ **Cobertura de professor respeitada no servidor:** quem **assumiu** a aula lança usando
  o booking do professor original (a RPC aceita via `class_coverages.cover_teacher_id`), e
  quem **cedeu** é barrado (`aula_cedida_para_outro_professor`) — senão a mesma hora pagaria
  dois professores. A tela já escondia; a trava do dinheiro agora está no banco.
- ✅ **Antifraude × `used_at` — VERIFICADO em produção (04/08/2026), não é bug.**
  `upcoming_classes`/`enqueue_attendance_confirmations` **devem mesmo ignorar `used_at`**:
  a confirmação de presença é atrelada à **ocorrência** da aula, não ao lançamento
  (professor lançou + aluno calado = `PENDING`, pago pela confiança). E2E completo testado
  em `BEGIN…ROLLBACK` com a RPC: lançar reposição → `enqueue` cria a confirmação (2ª rodada
  cria 0, dedupe pelo unique `(source_id, source_type, class_date)`) →
  `reconcile_attendance_confirmation` **já casa `source_type='reschedule'`** por
  `reschedule_id + class_date` → aluno confirma = `CONFIRMED`; aluno desmente = `CONFLICT`
  + `payment_hold=true` (aula sai da folha até o admin resolver). O DELETE antigo na
  verdade **furava o antifraude**: reposição lançada antes do cron de 40 min sumia da view
  e nunca gerava confirmação (12 lançamentos `REPOSIÇÃO` × só 9 confirmações `reschedule`
  na história). ❌ **NÃO adicione filtro de `used_at` em `upcoming_classes`** — quebraria
  essa cobertura de propósito.
- ✅ **Telas que listam reposição "aberta" filtram `.is('used_at', null)`**
  (`StudentSchedule`, aba Reposições no `App.tsx`) — a linha consumida sobrevive, e sem o
  filtro a aula já dada aparecia como pendente de agendamento. `LessonLauncher`,
  `PendingLessons`, `TeacherDashboard` e `pendingLessonsCount` já filtravam por
  "existe class_log?" e não precisam do filtro.
- ⚠️ **`PendingLessons` não bloqueia mais mês anterior.** As duas telas tinham regras opostas
  (45 dias x mês corrente). Hoje a janela é 120 dias na RPC, e aula atrasada vai para o
  próximo fechamento aberto via `closing_carryovers` — o mecanismo está vivo (9 registros).
- ⚠️ **`alter function ... owner to postgres`** é obrigatório: a migration é aplicada como
  `supabase_admin`, que é **SUPERUSER**, e `SECURITY DEFINER` roda com os poderes do dono.
- ⚠️ **`nullif` é forma especial do SQL** — `pg_catalog.nullif(...)` não existe e quebra em
  runtime dentro de `set search_path = ''`. Mesma armadilha da migration
  `repair_wolfie_sql_special_forms`. `btrim`/`date_trunc`/`jsonb_*` são funções de verdade
  e aceitam o prefixo.

**Estímulo (o caixa subindo na tela):** `components/ClassLogReward.tsx` + `lib/classLogRules.ts`.
Duas camadas de propósito: **XP** é arcade (client-side, não representa dinheiro, então não
pode mentir — premia lançar em dia e em lote) e **R$** vem da RPC, que soma `rate_efetivo` de
`v_payable_class_logs` das aulas recém-inseridas.
❌ **NUNCA estime valor de aula no cliente** (`aulas × tarifa`): o valor varia por posição de
antiguidade do aluno na carteira e pelo turbo. Foi exatamente essa estimativa local que gerou
**contestação em série** no `TeacherFinancials` (ver comentário em `TeacherFinancials.tsx:42`).
Aula que não paga mostra **R$ 0,00 com o motivo** — fingir festa numa aula que vale zero
custaria a credibilidade da tela inteira no fechamento.

**Como testar:** `supabase/migrations/…_teacher_class_logging_rpc.sql` roda em
`BEGIN … ROLLBACK` contra a VPS (`psql -U supabase_admin`); confira que
`select sum(rate_efetivo) from v_payable_class_logs` é idêntico antes e depois.
Testes de UI: `components/ClassLogReward.test.tsx` (11 casos).
✅ **Aplicada em produção** (confirmado em 04/08/2026: `log_teacher_classes` existe no
banco da VPS). A nota anterior dizia o oposto e apoiava a afirmação falsa de que o
`release.sh` não aplica migration — ele aplica; ver a seção de Deploy.

---

## RLS de agenda — policies permissivas são OR ✅

> **Leia antes de criar qualquer policy em `bookings`, `reschedules` ou `class_coverages`.**

**A armadilha (corrigida em 04/08/2026):** no Postgres, políticas permissivas se somam com
**OR** — basta UMA liberar para as outras não valerem nada. Conviviam em `reschedules`:

```
Reschedules: Access control  FOR ALL  USING (tenant AND (dono OU admin))   <- certa
reschedules_tenant_scope     FOR ALL  USING (tenant OU aluno OU professor) <- anulava a de cima
```

Resultado medido: **todo usuário logado da escola enxergava os 111 agendamentos e as 98
reposições**, aluno inclusive, e qualquer professor podia **apagar** a agenda de um colega
pela API do PostgREST. Nenhuma tela explorava isso (todas filtram por `teacher_id`), mas a
API é pública para quem está logado — bastava o id da linha. E agenda é dinheiro: o
pagamento é `class_logs` pagáveis × tarifa, e o log nasce do booking.

**Padrão que ficou** (migrations `20260804180000` e `20260804210000`): uma policy `select`
e uma `all` por tabela — professor no que é dele, aluno no que é dele, admin/coordenador no
tenant.

- ⚠️ **`with check` tem de repetir a condição do `using`.** O `using` só enxerga a linha
  **antes** do update; sem o `with check` dá para gravar a linha já apontando para OUTRO
  professor — que é exatamente como uma reposição migra de agenda.
- ⚠️ **`bookings_select` PRECISA do ramo de `class_coverages`.** A primeira versão só
  liberava o booking próprio e **quebrava a cobertura de aula**: o `LessonLauncher` lê de
  propósito o agendamento de outro professor para montar a aula assumida
  (`assumedBookings`). Sem isso, quem assume a aula não a vê, não lança e **não recebe**.
- **Como testar sem derrubar produção:** rode `BEGIN … ROLLBACK` medindo, **pessoa por
  pessoa real**, quantas linhas cada uma enxerga antes e depois, e compare com o que ela
  de fato possui. Foi assim que a quebra da cobertura apareceu antes de ir para o ar.

⚠️ **O mesmo padrão apareceu em `profiles`** (achado e corrigido em 09/08/2026, migration
`20260809150000_escopo_de_tenant_na_escrita_de_aluno`). `Teachers update unlocked_tests`
tinha `USING (role = 'STUDENT')` — **sem filtro de tenant nenhum**. Medido por pessoa real,
contando linhas graváveis: Prof. Lobo (`wise-wolf-school`) e Ricardo Silva
(`royal-british`) tinham escopo legítimo de **2** linhas e a policy dava **57** — os 55
alunos da Wise Wolf ficavam graváveis por professor e diretor de outra escola.

- **O estrago não acontecia**, porque a policy de LEITURA (`profiles_scoped_read_p0`) é
  escopada e os triggers de campo (`enforce_profile_authorization_fields`) barram o resto.
  Defesa apoiada na peça errada: mexer na leitura um dia abriria isto sozinho.
- ⚠️ **Apagar a policy teria sido o conserto errado.** Ela era a **única** que dava ao
  SUPER_ADMIN escrita em aluno fora do tenant `master` — as outras cinco exigem
  `tenant_id = _my_tenant_id()`. Remover sem repor tiraria do suporte da plataforma a
  capacidade de corrigir aluno de escola cliente, **sem erro visível, só um "não salvou"**.
  Antes de derrubar policy frouxa, meça o que ela é a única a conceder.
- **O nome mentia:** falava de `unlocked_tests`, mas policy não restringe COLUNA — liberava
  a linha inteira.
- Depois: Wise Wolf segue em 81 (ninguém que opera perdeu nada), os de fora caíram para 2,
  SUPER_ADMIN manteve 56.

⚠️ **Ainda aberto:** o mesmo padrão pode existir em outras tabelas. Ao auditar, procure
`polcmd = '*'` com `polpermissive = true`, e também `polcmd = 'w'` cujo `USING` **não**
menciona tenant.

---

## ⚠️ NÃO registre as migrations legadas em `MIGRATION_RELATIVES` ✅

> Medido em 23/09/2026. Escrito aqui porque "faltam 115 migrations na lista" parece
> pendência e **não é** — registrá-las é que seria o estrago.

O release **não reaplica a lista inteira**: ele guarda marker
`<versão>-<sha256>.sha256` em `/opt/wisewolf/releases/.migration-checksums` e só roda as
**pendentes** (duas vezes, em transação, com rollback, antes de valer). Migration já
aplicada com **outro checksum** é recusada na hora.

- **115 migrations do repo estão fora da lista** — legado de jan–jul/2026. Como não têm
  marker, registrá-las faria o release **executá-las**. E **39 delas têm `DELETE`,
  `DROP`, `TRUNCATE` ou `UPDATE` de dado sem a trava `schema_one_shots`**, incluindo
  `20260127080000_delete_admins.sql`, `20260131140000_delete_veronica.sql`,
  `20260127021500_fix_password_hash.sql` e `20260127030000_copy_valid_hash.sql`. O
  próximo deploy apagaria administradores e reescreveria hash de senha.
- **Registre só migration nova**, escrita para rodar de novo. Ao registrar uma antiga
  (raro), leia o arquivo inteiro antes.
- ⚠️ **Ordem de aplicação é o glob `migrations/*.sql` ordenado por NOME**, não a ordem da
  lista. Conserto de função sempre em arquivo com data posterior ao que a define.
- **Auditar em 30 s:** extrair `MIGRATION_RELATIVES` do `release.sh`, comparar com
  `ls supabase/migrations`, cruzar o sha256 local com os markers da VPS → três respostas:
  conflito de checksum (recusa), pendente (vai rodar), fora da lista (nunca roda).
- ⚠️ **Rodar os 128 testes SQL na mão? Use o CÓDIGO DE SAÍDA do psql**, não
  `grep '^ERROR:'` — vários provocam erro de propósito. O grep acusou 7 falhas onde
  havia 4.
- ⚠️ `npm run deploy:vps | tail` **esconde a falha**: o `exit code` passa a ser o do
  `tail`. Redirecione para arquivo e leia `$?`.

---

## ⚠️ Reposição parada NÃO abre o aluno — e por que eu quase "consertei" isso ✅

> Migration `20260923130000_revert_open_reschedule_access.sql`. Leia antes de mexer em
> `_teacher_can_access_student`.

`_teacher_can_access_student` só deixa o professor enxergar o aluno por reposição quando
ela tem **data utilizável dentro da janela de 7 dias** (`20260922040028`, intenção
declarada: *"historical coverage and reschedule records must not grant access forever"*).
Reposição parada em `'Pendente'` **não abre nada**, e isso está certo.

**O erro que eu cometi em 23/09/2026 e a direção pegou:** vi que 195 das 196 reposições
abertas não abriam mais o aluno e que a Beatrís enxergava **zero**, tratei como regressão
e afrouxei a regra. O que ela abria eram **fantasmas** — 26 pares, todos de aluno que hoje
é de OUTRO professor: Beatrís via Paulo Eduardo (titular Mateus) e Ana Clara (titular
Flávio) por reposições de 09/06, 106 dias paradas; Flávio via Anderson (titular Lais) por
8 reposições de junho/julho; Mateus via Bruno Luis, **inativo**, por reposição de março.
A Beatrís enxergar zero estava certo: **ela não tem aluno**.

- ⚠️ **Contagem de acesso não é sinal de defeito.** Medi a saída da regra (quantos alunos
  cada professor vê, antes e depois) e nunca conferi a **verdade do terreno**: aquele
  professor dá aula para aquele aluno HOJE? A tabela que decide isso é `bookings`
  SCHEDULED, `profiles.professor_id/2` e cobertura confirmada — não `reschedules`.
- **Antes de mexer em regra de acesso, liste caso a caso**: professor, aluno, titular
  atual do aluno, idade do registro que está concedendo o acesso. Se o titular é outro e
  o registro tem 100 dias, o acesso é que estava errado.
- **O caso legítimo continua coberto:** substituto que VAI dar a aula tem reposição **com
  data**, e cobertura confirmada tem ramo próprio. `substituto_enxerga_o_aluno_que_cobre.sql`
  afirma os três lados — reposição marcada abre, reposição em `'Pendente'` não abre,
  reposição de 30 dias atrás não abre.
- **O passivo por trás disso é real e é outro problema:** 196 reposições abertas
  atribuídas a professor, 4 com data. Isso é higiene de dado (ver *Reposição parada é
  passivo*), não regra de acesso.

## ⚠️ `NULL not in (...)` é NULL, não verdadeiro ✅

> Migration `20260923060000_null_trial_status_keeps_post_trial_question.sql`.

O retorno de `trial_closing_teacher_asks` filtrava `opportunity.trial_status not in (...)`
**sem `coalesce`**, enquanto o `insert` da MESMA função usava `coalesce(trial_status,'')`.
Com o campo nulo a oportunidade entrava na fila e **nunca aparecia no retorno**: a
professora não era perguntada e o fechamento da experimental não começava, sem erro nenhum.

Não atingia ninguém (90 dias: 34 DONE, 15 SCHEDULED, 3+2 no-show, **zero nulos**), então o
conserto é no-op sobre os dados de hoje. Provado com fixture: nulo vai de 0 para 1, e
`NO_SHOW_TEACHER`/`CANCELLED` continuam em 0. Guardado por
`pos_experimental_com_trial_status_nulo.sql`, que reprova contra a função antiga.

⚠️ **Ao filtrar por `not in` / `<>` / `>=` numa coluna que aceita nulo, decida o nulo
explicitamente.** Mas decidir não é sempre "deixar passar" — na reposição acima, o nulo
**tem** de barrar. Qual dos dois é o certo se decide olhando o dado, não a simetria.

---

## ⚠️ Policy que chama função `private` derruba a escrita de TODO bucket ✅

> **Leia antes de usar `private.*` dentro de qualquer policy para `authenticated`/`anon`.**
> Migration `20260923030000_storage_write_guards_use_my_role.sql`.

O diretor não conseguia subir o PDF do treinamento: *"permission denied for function
active_tenant_role"*, num INSERT que o diretor nem escreveu. As barreiras de `invoices`
(`invoices_authenticated_update_guard` / `_delete_guard`, **RESTRICTIVE**, e as
`invoices_closing_scoped_update` / `_delete`) chamavam `private.active_tenant_role(...)`
direto — e `authenticated` **não tem EXECUTE** nela, de propósito: ela aceita um uuid
qualquer e diria o papel de qualquer pessoa.

- ⚠️ **O `bucket_id <> 'invoices'` NÃO salva.** O Postgres cobra o EXECUTE na
  **inicialização da expressão**, antes de qualquer curto-circuito do `OR`. Barreira
  RESTRICTIVE vale para todo bucket ⇒ **todo upsert, update e delete de arquivo morria**,
  em qualquer bucket, para qualquer usuário logado. `SELECT` e `INSERT` simples passavam —
  por isso a biblioteca "funcionava" e só o upload com `upsert: true` (`TrainingAdmin`) e
  as remoções (`PedagogicalConfig`) quebravam.
- **Conserto:** usar **`public._my_role()`** — que é exatamente
  `private.active_tenant_role((select auth.uid()))` embrulhado num SECURITY DEFINER do
  `postgres` com EXECUTE para `authenticated`. Conferido perfil a perfil (95 pessoas,
  **0 divergências**); a função interna continua fechada.
- ❌ **Não conserte dando `grant execute` na função `private`** — ela recebe uuid
  arbitrário; liberar entregaria o papel de qualquer usuário a qualquer logado.
- **Trava contra reincidência** dentro da própria migration: policy de `storage.objects`
  para `anon`/`authenticated` que cite função `private` sem EXECUTE **derruba a migration**,
  e não a tela do diretor às 23h.
- **Como auditar** (vale para qualquer tabela, não só storage): cruze `pg_policy` com
  `pg_proc` do schema `private` e `has_function_privilege('authenticated', oid, 'EXECUTE')`.
- ⚠️ `storage.objects` tem trigger `protect_objects_delete`: **DELETE direto por SQL é
  recusado** ("Use the Storage API instead"). Teste de remoção tem de ir pela API HTTP —
  `/storage/v1/object/<bucket>/<path>` com JWT do usuário, rodado **dentro da VPS** para a
  chave não entrar no contexto.

---

## ⚠️ Campo que não é coluna DERRUBA O UPDATE INTEIRO ✅

> **Leia antes de mexer em qualquer tela que salva perfil.** É a classe de bug mais
> silenciosa deste projeto: já quebrou **cinco** caminhos de salvamento ao mesmo tempo, e
> ninguém ligou uma coisa à outra por meses.

O PostgREST **não ignora** campo desconhecido no `update`/`insert` — ele **derruba o comando
inteiro**. E a mensagem cita um campo que o usuário nem editou:

```
ERROR: column "correction_preference" of relation "profiles" does not exist
```

O diretor tentava trocar o **telefone do aluno** pelo Mapa de Aulas, o UPDATE inteiro morria,
e o erro falava de "preferência de correção". Encontrado em 09/08/2026:

| Campo fantasma | Telas | O que travava |
|---|---|---|
| `correction_preference` | `TeacherScheduleExplorer`, `TeacherAvailabilityEditor` | **telefone do aluno** |
| `updated_at` | `TeacherPixSettings`, `TeacherPayoutDetails`, `seeds/create-admins.ts` | **chave PIX do professor** — por onde ele recebe |

- ✅ **`profiles` NÃO tem `updated_at`.** A trilha de alteração é `profile_audit_log`
  (trigger `log_profile_changes`). Não invente a coluna: use a auditoria que existe.
- ✅ **Guarda contra reincidência:** `lib/profileColumns.ts` (as 140 colunas reais) +
  `lib/profileColumns.test.ts`, que varre o **código-fonte** atrás de escrita em `profiles`
  com campo que não é coluna. Roda offline, no CI, antes de chegar na tela.
- ⚠️ **Ao adicionar coluna em `profiles`, atualize `lib/profileColumns.ts`**, senão o teste
  acusa falso positivo na tela que já está certa.
- ⚠️ O teste tem uma **âncora** que falha se a própria varredura parar de enxergar as
  escritas — sem ela, um regex quebrado faria o teste "passar" sempre.
- ⚠️ Ao escrever varredura assim, `payload.campo\s*=` casa com `payload.campo ===`. Use
  `=(?!=)`, senão comparação vira "atribuição" e gera falso positivo.

**Como auditar rápido:** compare as chaves gravadas com
`select column_name from information_schema.columns where table_name='profiles'`. Cuidado:
o payload costuma ser declarado em variável (`const updates = {…}`) longe do
`.from('profiles').update(updates)`, então grep ingênuo no `.update({` não acha.

---

## Mensalidade do aluno — uma coluna só (`monthly_fee`) ✅

> **`profiles.monthly_tuition` é DEPRECADA.** É espelho, não fonte.

Conviviam duas colunas para o mesmo número: `monthly_fee` (21 funções do banco, 23 arquivos
do frontend) e `monthly_tuition` (2 funções, 3 telas) — e telas diferentes gravavam colunas
diferentes. Medido em 09/08/2026, três alunos divergentes:

| Aluno | `monthly_fee` | `monthly_tuition` | Cobrança real |
|---|---|---|---|
| Yasmin | 188,00 | 189,00 | **188,00** |
| Beatriz | **0,00** | 169,00 | nenhuma |
| EVI | **0,00** | 187,00 | nenhuma |

A cobrança sempre seguiu `monthly_fee`. O perigo estava do outro lado: **`sync-payments`
PREFERIA `monthly_tuition`** quando > 0 — estava a um sync de faturar R$ 169 e R$ 187 de
dois alunos cuja mensalidade é zero. Não disparou por sorte, não por desenho.

- **Fonte única:** `monthly_fee`. Migration `20260809140000_mensalidade_tem_uma_coluna_so`
  reconcilia e instala `trg_mirror_monthly_tuition`, que mantém o espelho para leitor legado.
- ⚠️ **O espelho age no INSERT e SÓ quando `monthly_fee` MUDA no UPDATE.** Se agisse em todo
  UPDATE, editar o telefone de um aluno divergente mexeria num campo financeiro e
  `enforce_profile_authorization_fields` barraria a edição — **o bug da seção anterior,
  reintroduzido pela porta dos fundos**. Verificado: telefone → 261/261 intacto;
  mensalidade → 333/333 espelhado.
- ⚠️ Em `BEFORE INSERT` o registro `OLD` não existe — daí o `TG_OP` na função.
- Derrubar a coluna é passo separado, depois que ninguém mais a ler.

---

## ⚠️ Gotchas de RPC `RETURNS TABLE` (aprendido na marra)

Funções `RETURNS TABLE(...)` validam tipos em **runtime** (não na criação). Erros que deixam o painel "vazio" silenciosamente (frontend engole o erro):
1. **`count(*)` é bigint** — colunas de contagem declaradas `int` quebram ("structure of query does not match"). **Solução:** `::int` no SELECT final (ou declarar `bigint`).
2. **Nomes ambíguos** — se um OUT param tem o mesmo nome de coluna usada sem qualificar (`teacher_id`, `tenant_id`, `status`), dá "column reference is ambiguous". **Solução:** `#variable_conflict use_column` no topo do corpo + aliasar CTEs.
3. **`commission_rate` é integer** (centavos); declarado `numeric` quebra → `::numeric`. `hourly_rate`/`monthly_fee` são numeric; `xp`/`streak_count` são integer.
- **Validar SEMPRE chamando a função** (`SELECT count(*) FROM minha_rpc()` com `set_config('request.jwt.claims', '{"sub":"<uid>"}', true)`), NÃO só o SELECT interno.
- Fichas `get_*_overview` retornam **jsonb** → imunes a esse problema.

---

## Troca de Plano do Aluno — o aluno assina, aí o valor muda ✅

> **Leia antes de mexer em `profiles.monthly_fee`, `class_frequency` ou preço de plano.**

**O problema que originou (04/08/2026):** mudar frequência e valor era `UPDATE` na mão
no banco. O contrato assinado continuava dizendo outro número — a escola cobrava um valor
que não estava em documento nenhum. Aconteceu com o Victor Hugo: a agenda virou 6 aulas
às 17:57 e a mensalidade seguiu a de 4.

**A regra:** o diretor **PROPÕE**, a assinatura do aluno **APLICA**. O `update` em
`profiles` vive dentro de `sign_student_plan_change` e **em lugar nenhum antes dele** —
enquanto o aluno não assina, a escola cobra o valor antigo. A carência (`fidelity_plan`)
não é tocada: a troca é de frequência e valor dentro do compromisso que já existe.

**Fluxo:** ficha do aluno → "Mudar plano" (`StudentPlanChangeModal`, só admin) → link
`/mudar-plano?token=…` (`PlanChangeSign`, rota pública do SPA) → aluno assina digitando o
nome → RPC aplica e enfileira a Asaas.

- **Tabela:** `student_plan_changes` (PENDING → SIGNED / CANCELLED). Índice único parcial
  `uq_plan_change_one_pending`: **uma proposta aberta por aluno** — duas em pé fariam o
  aluno assinar a que chegasse primeiro no WhatsApp, não a que a escola quis valer.
- **RPCs:** `create_student_plan_change(uuid,text,numeric,boolean)`,
  `get_plan_change_public(text)` (anon), `sign_student_plan_change(text,text)` (anon),
  `list_student_plan_changes(uuid)`. Migrations `20260804190000` e `20260804200000`.
- ⚠️ **`unaccent` NÃO existe neste banco.** Por isso `normalize_signature_name` faz
  `translate()` na mão — sem ela, "Guimarães" digitado sem o til é recusado e o aluno
  trava sem entender por quê.
- ⚠️ **A página de assinatura fica no SPA, não em edge function** — o gateway força
  `content-type: text/plain` + CSP sandbox e não renderiza HTML pro usuário final. Mesma
  pegadinha da confirmação de presença.

### Asaas: fila, nunca chamada direta
A assinatura acontece numa página **pública, com o aluno deslogado** — ela não tem (nem
pode ter) credencial da Asaas. E se tivesse, uma instabilidade da Asaas derrubaria a
assinatura do aluno por um motivo que não é dele.

Então assinar só **enfileira** (`billing_sync_status = 'PENDING'`), e a edge
`sync-plan-change-billing` (cron `wisewolf-plan-change-billing`, a cada 10 min) faz
`POST /v3/subscriptions/{id}`. Seis tentativas; depois `FAILED`, com o erro guardado em
`billing_sync_error` — **erro visível em vez de divergência silenciosa**.

- **`update_pending_payments`** decide se a fatura JÁ gerada do mês entra no valor novo.
  É escolha do diretor no modal (ligada por padrão): cobrar R$ 90 a mais numa fatura que o
  aluno já viu rende chamado no WhatsApp.
- ⚠️ **Sem chave da Asaas a edge devolve 503 e NÃO consome tentativa** — senão um erro de
  configuração queimaria as 6 tentativas de todos os aditivos na fila.
- **23 de 53 alunos ativos** têm assinatura recorrente; para os outros o status fica
  `NOT_NEEDED` e a escola cobra na mão.

### Catálogo de preços (`student_pricing_plans`)
É **cardápio, não conta**: mexer nele não altera mensalidade de ninguém. Mas ele é lido no
fluxo de matrícula (`TrialsToContracts`, `StudentAssignmentModal`, `enroll-student`) —
catálogo defasado = aluno novo matriculado com preço velho (o 12m-3x saía R$ 187 contra os
R$ 229 praticados até 04/08/2026).

⚠️ O índice único é **parcial** (`where classes_per_week > 0`, por causa dos planos do
`wolfie-direct` que têm 0 aula/semana) → o `ON CONFLICT` **precisa repetir o predicado**.
Mesma pedra de `uq_bookings_no_dup_active` e `run_recurring_expenses`.

---

## Programa de Indicações (referral) ✅

- **Config do diretor** (`ReferralAdmin`, aba "Indicações"): liga/desliga, recompensa aluno/professor (R$), mín. pagamentos, teto mensal, validade do crédito, bloqueio auto-indicação. Fonte ÚNICA em `tenant_referral_settings` (antes os valores eram chumbados/inconsistentes: 45 vs 49).
- **Recompensa real no pagamento:** trigger `grant_referral_reward_on_payment` em `student_payments` → `process_referral_reward()` premia quando o aluno indicado paga (respeita `min_payments`). Aluno indicador → `student_credits` (redimível); professor indicador → `referral_rewards` PENDING (admin marca PAID). Ledger único `referral_rewards` (unique por `referred_student_id` = idempotente).
- **Atribuição:** `PublicRegistration` já grava `referrer_student_id`/`referrer_teacher_id` do `?ref=`/`?ref_student=` no perfil — fonte confiável (não depende de e-mail).
- **RPCs:** `get_referral_settings()`, `save_referral_settings(jsonb)`, `list_referrals_overview()`, `set_referral_reward_status(uuid,text)` (admin); `get_my_referral_info()` (qualquer user: valor, convertidas, saldo de crédito).
- `AffiliatePanel`/`TeacherAffiliateCard` agora leem o valor real via `get_my_referral_info` + mostram saldo de crédito.
- **Estado:** programa começa DESLIGADO (sem linha em `tenant_referral_settings`); só paga quando o diretor configura+ativa. `monthly_cap=0` = ilimitado.

---

## Higiene de dados / Caixa / Agenda / Wolfie Lab ✅

- **Aluno ativo vs órfão:** `list_students_overview` retorna `has_activity` (tem booking OU pagamento). Painéis contam ATIVOS; órfãos (sem aula/pagamento = testes) ficam num filtro "Sem matrícula" + RPC `archive_student`. **A agenda (`bookings`) é a fonte de verdade de quem é aluno real** (perfis incluem ~20 contas de teste).
- **Caixa:** trigger `ledger_on_payment_received` lança ENTRADA no `financial_transactions` quando pagamento vira RECEIVED **e REMOVE quando deixa de ser** (estorno, chargeback, cobrança excluída) — ver a seção *Conciliação do caixa* abaixo, que corrigiu o regime de data e o conjunto de status. RPC `get_cashflow(month)` = entradas − saídas (repasses PAGOS + comissões + indicações pagas) das fontes autoritativas (sem dupla contagem) + inadimplência aging. Componente `CashflowPanel` (aba "Fluxo de Caixa").
- **Explorador de Agenda** (`TeacherScheduleExplorer`): % ocupação, aulas/alunos distintos, busca que destaca o aluno na grade, alerta de conflito (mesmo horário com 2 alunos). Conflitos detectados no load (`conflictKeys`).
- **Wolfie Lab:** RPC `wolfie_insights()` (escopo por ALUNO do tenant — `wolfie_sessions.tenant_id` é uuid ≠ slug, então escopa via student_id) → totais, pontos fracos recorrentes (`wolfie_corrections.error_type`), top alunos por uso, quantos nunca usaram. Painel no topo do `WolfieLab`.

---

## Aprovação de Material Pedagógico ✅

- `pedagogical_materials.approval_status` (APPROVED default p/ existentes; PENDING/REJECTED) + reviewed_by/at + rejection_reason.
- **Professor** envia material em `PedagogicalConfig` (upload bucket `materials`) → nasce **PENDING** (scope PRIVATE). Vê badge "Em aprovação" e alerta.
- **Banco assinalável** (`TeacherPedagogicalModal`, `MaterialsLibrary`) só mostra **APPROVED** — pendentes/reprovados de outros não vazam.
- **Diretor** aprova/reprova em `MaterialApprovals` (aba "Aprovar Materiais"). Aprovar → `approval_status=APPROVED` + `scope=TENANT` (entra no banco). RPCs: `review_material(id,approve,reason)`, `list_material_approvals()`.

---

## Biblioteca Pedagógica — Pastas, Nichos e Livros ✅

> Estrutura de organização: **Nicho › Nível › Livro › Partes**. Resolveu o caso de livros grandes demais pro storage, que são **fracionados em partes** (A1 Part 1..N) e precisam ficar agrupados.

**Nicho = catálogo dinâmico por escola (`tenant_niches`), fonte ÚNICA.**
- ❌ NUNCA mais chumbe nichos em `<select>` no frontend nem em CHECK constraint. A constraint rígida `check_pedagogical_niche` (5 valores fixos) foi **removida** — era a causa do erro "Erro ao salvar edição" ao usar nicho novo. O catálogo controla o que é válido.
- Os 5 base (GENERAL/MEDICINE/TECH/TRAVEL/BUSINESS) foram **seedados como dados** em `tenant_niches`, não são mais código. `niche='GENERAL'` é o fallback.
- RPCs (SECURITY DEFINER): `list_niches()`, `upsert_niche(label)` (gera key UPPER sem acento), `rename_niche(key,label)` (mantém a key → não quebra materiais), `delete_niche(key)` (reatribui materiais/livros pra GENERAL; GENERAL é protegido).

**Livro = `pedagogical_collections`** (id, tenant_id, title, niche, level_tag, cover_url). Cada livro mora numa pasta nicho+nível.
- `pedagogical_materials.collection_id` (FK ON DELETE SET NULL) + `part_number` = a "parte" dentro do livro. `collection_id` NULL = material **avulso** (continua funcionando).
- RPCs: `upsert_collection(id,title,niche,level,cover)`, `delete_collection(id)` (partes viram avulsas, não sào apagadas), `set_material_collection(material_id,collection_id,part_number)`.
- Escrita de livro/nicho só via RPC (RLS só permite leitura por tenant — policies `tc_read`/`tn_read`).

**Frontend:** `MaterialsLibrary.tsx` tem 3 modos: **Pastas** (árvore, default quando recebe prop `collections`), Nível, Nicho. Recebe `nicheLabels` (de `list_niches`) p/ rótulos. `PedagogicalConfig.tsx`: form de upload cria/seleciona livro + nº da parte (auto-incrementa ao subir partes em sequência), edição de material/livro, criação de nicho/livro inline. Visão do aluno (`StudentPedagogicalView`) não passa `collections` → cai no modo plano (retrocompatível).

**Migrations:** `20260604152000_pedagogical_niche_catalog` (documenta tenant_niches + RPCs que existiam só no banco — havia drift), `20260604152637_pedagogical_library_structure`, `20260604152738_pedagogical_library_rpcs`.

---

## Aula Experimental & Treinamento — Pagamento ao Professor ✅

> **Como o professor é remunerado por experimental e treinamento.** A regra de ouro: **o pagamento SÓ existe quando há um `class_logs` COMPLETED.** Tanto o "a receber" em tempo real (`TeacherFinancials.isLessonPaid`) quanto o fechamento mensal (`run_monthly_teacher_closing`) contam AULA EXPERIMENTAL e TREINAMENTO normalmente — eles só excluem `TEACHER_ABSENCE`, `REPOSIÇÃO` e `Teste Oral`. Ou seja: contabilizar = gerar o class_log.

**Fluxo (experimental e treinamento são o mesmo mecanismo, via `opportunities.kind`):**
1. Disparo: experimental pelo SmartFinder/`TrialsToContracts`; treinamento pelo `TrainingAdmin` ("Broadcast ao vivo"). Ambos chamam a edge `broadcast-opportunity` que cria `opportunities` (com `kind` TRIAL|TRAINING) e manda o link mágico `/claim-opportunity` no grupo de professores.
2. Aceite: professor abre `/claim-opportunity` (`components/ClaimOpportunity.tsx`) → cria um `appointments` com `type = 'experimental' | 'training'` + seta `opportunities.winner_teacher_id` e `trial_appointment_id`.
3. Lançamento manual: `LessonLauncher` lê esses appointments (via `opportunities.winner_teacher_id` + `trial_appointment_id`) e o professor lança → class_log COMPLETED, `subtype = 'AULA EXPERIMENTAL' | 'TREINAMENTO'`, `appointment_id` preenchido.
4. **Liquidação pelo diretor (rede de segurança):** `components/TrialTrainingSettlement.tsx` (aba **"Experimentais/Treinos"**) lista os appointments realizados ainda sem class_log e o diretor marca **"Compareceu → Pagar"** (gera o class_log COMPLETED) ou "Não" (marca `appointments.status='no_show'`, não paga). RPCs: `list_pending_trial_sessions()`, `settle_trial_session(appointment_id, attended)`.

**Pegadinhas / aprendido na marra:**
- ⚠️ **O `LessonLauncher` só mostra os últimos ~8 dias E o mês corrente.** Experimental/treino realizado fora dessa janela some e o professor não consegue lançar → por isso o painel do diretor (passo 4) é a rede de segurança. (Histórico: das 26 experimentais aceitas, só 2 foram pagas; 24 ficaram órfãs.)
- ⚠️ **`class_logs.appointment_id` é `text`; `appointments.id` é `uuid`** → sempre castar (`a.id::text`) ao cruzar.
- ⚠️ **Vínculo do professor no appointment:** use `COALESCE(appointments.teacher_id, opportunities.winner_teacher_id)` — appointments antigos podem ter `teacher_id` nulo.
- `settle_trial_session` é **idempotente** (se já há class_log para o appointment, retorna `ja_lancado`). Corte fixo `2026-06-01` no `list_pending_trial_sessions` ignora pendências históricas (decisão de negócio).
- **Migration:** `20260605120000_trial_training_settlement_rpcs`.

---

## Experimental com dono se REMARCA — não se redispara ✅

> **Leia antes de mexer em `dispatchTrial` (`whatsapp-inbound`) ou no leilão de experimental.**

**O caso (13/08/2026, lead Rafael Varela):** ele marcou a experimental para
quinta às 12:00 e a Teacher Lais **aceitou** (opportunity `CLAIMED` + appointment
`experimental` na agenda dela). Depois ele falou **direto com a professora** que
não dava meio-dia e sim 16:00 — e os dois já tinham resolvido. Quando ele contou
a mesma coisa no WhatsApp central, a atendente criou uma **segunda** oportunidade
às 16:00 e mandou o link de aceite para todos os professores livres.

**Causa:** `dispatchTrial` só deduplicava contra oportunidade **ainda OPEN** e com
data+hora **idênticas**. Assim que um professor aceitava, qualquer horário novo
virava leilão novo — e o `funnel-sweeper` ainda re-disparava a sobra 20 min
depois, para a escola inteira.

**A regra agora** (`supabase/functions/whatsapp-inbound/trial-reschedule.ts`,
decisão pura e testada; a I/O fica no `index.ts`):

| Situação | O que o agente faz |
|---|---|
| Não há experimental com dono | leilão normal (`dispatchTrial`), como sempre |
| Já tem dono e o horário pedido é o MESMO | não faz nada — só confirma ao aluno |
| Já tem dono e o dono está livre no horário novo | **move o appointment**, avisa professora + diretor |
| Já tem dono e o dono tem conflito real | **não move e não leiloa** — avisa professora + diretor |

- ⚠️ **Disponibilidade DECLARADA (`teacher_availability`) NÃO entra na remarcação.**
  Professora e aluno combinam por fora; exigir a grade cadastrada recusaria
  justamente o caso que existe para ser atendido. O que barra é conflito de
  verdade (30 min de início a início, a mesma regra da tela de aceite), contra
  appointment do dia, aula fixa do mesmo dia da semana e booking com data própria.
- ⚠️ **Conflito escala para gente, não para leilão.** Redisparar ali daria a mesma
  aula a dois professores — e é exatamente o defeito que estamos consertando.
- ⚠️ **Só appointment `scheduled` segura o agendamento**, e com janela de 7 dias
  para trás: aula cancelada/dada/furada encerrou o ciclo, e aula velha esquecida
  em `scheduled` não pode sequestrar um pedido novo. O update carrega
  `.eq("status","scheduled")` — cancelamento no meio do caminho não vira
  remarcação sobre agendamento morto.
- **Leilão órfão morre junto** (`supersedeOpenTrials`): antes de abrir um novo, e
  também ao remarcar, as oportunidades `OPEN` do mesmo telefone viram `EXPIRED`.
  Dois leilões vivos = dois professores aceitando horários diferentes para a
  mesma pessoa. ⚠️ **Não mexe em `conversion_status`** — `LOST` ali é lead perdido
  no funil, e quem só remarcou não perdeu nada.
- **O prompt da atendente muda quando existe aula aceita:** ela pode citar a
  professora pelo nome e dizer que a aula ESTÁ marcada (a regra dura de "nunca
  diga que está agendada" vale para quando ainda não há dono).
- **Fuso:** `appointments.start_time` é UTC e a escola pensa em BRT
  (12:00 BRT = 15:00Z). Use `brtStartIso` / `brtSlotFromIso` — a tela de aceite
  monta o ISO pelo relógio do navegador do professor, a edge function roda em UTC.
- **O registro não depende do envio** (`conversation-log.ts`, achado no teste
  ponta a ponta de 13/08/2026): a resposta ao lead só era gravada em
  `ai_wa_messages` **se o WhatsApp aceitasse** — uma remarcação acontecia no
  banco e não sobrava prova nenhuma da decisão. Hoje toda resposta é registrada
  com `entregue: true|false`.
  ⚠️ **E o histórico enviado ao modelo filtra o que não foi entregue** — senão a
  atendente leria "eu já expliquei isso" sobre uma mensagem que o aluno nunca
  recebeu. O filtro roda **em memória, não no PostgREST**: `meta->>entregue neq
  false` descartaria toda linha antiga (sem o campo), porque comparação com NULL
  não é verdadeira.
  ⚠️ Tentativa falha passa a contar no teto de 12 respostas/hora — cada uma
  custou uma chamada de modelo, que é o que o teto protege. E `last_outbound_at`
  (que alimenta o `sdr-followups`) só avança quando a mensagem chega.
  A convenção vale para **todos os agentes** (atendente, RH, assistente de
  gestão, atendimento de aluno) e para o retorno do `funnel-sweeper`.
- **Testes:** `trial-reschedule.test.ts` (11 casos, incluindo o caso do Rafael
  como regressão), registrado no `release.sh`.
  ⚠️ O arquivo tem `/// <reference lib="deno.ns" />` porque o `tsconfig.json` da
  raiz (lib DOM, do Vite) é lido pelo Deno e apaga `deno.ns` quando o teste roda
  sozinho.

---

## Transferir aula para outro professor — `search-slots` e a disponibilidade ✅

> **A disponibilidade do professor é SLOT DISCRETO de 30 min, não intervalo.**

`teacher_availability.end_time` é **NULL nas 322 linhas** do banco. Quem tratar a tabela como
intervalo (`start_time <= t AND end_time > t`) recebe lista vazia **sempre** — em SQL,
`NULL > '15:30'` não é falso, é NULL, e a linha nunca entra no resultado.

Foi o que aconteceu com `search-slots`, que alimenta o botão **"Substitutos"** do
`AbsenceCoverageManager`: devolvia `{"slots":[]}` em 100% das chamadas, então a coordenação
nunca conseguia escolher quem cobre e **transferir aula era inalcançável desde sempre**
(`teacher_absences` estava com **0 linhas** em produção). Medido: a query antiga devolvia 0
professores para Terça 15:30; o slot discreto devolve 3.

- ⚠️ **`search-slots` rodava com service role e SEM autenticação nenhuma** — devolvia nome e
  **telefone** de professor de qualquer escola para quem tivesse a chave anon. Hoje exige
  JWT e escopa pelo tenant de quem chamou.
- **Conflito é checado em três frentes:** aula fixa (booking recorrente), aula avulsa daquela
  data e reposição já marcada naquela data. Cobertura só é honesta se o substituto estiver
  mesmo livre.
- O resto do código já tratava a tabela como slot discreto (`dispatchTrial` usa
  `.eq("start_time", …)`); só o `search-slots` divergia.
- ⚠️ **`accept-coverage` devolve HTML e funciona** — testado, o gateway entrega
  `text/html`. É exceção à regra "edge function não renderiza HTML" (que vale para o que o
  Kong serve nas rotas do SPA). Não "conserte" movendo para o SPA sem medir.
  ⚠️ **"Funciona" valia só para o GET.** Até 17/10/2026 o botão Confirmar postava para
  `url.pathname` — que dentro do container é `/accept-coverage`, porque o Kong tira o
  `/functions/v1` — e caía na rota do painel do Kong (401, pedido de usuário e senha).
  **Formulário de edge function não leva `action`**: `<form method="post">` posta para a
  própria URL do link. Guardado por `accept-coverage/form-action.test.ts`.
- ⚠️ **Página HTML com `Referrer-Policy: no-referrer` NÃO pode checar `Origin` no POST.**
  Com essa política o navegador manda `Origin: null` no envio do formulário (medido no
  Chromium em 16/09/2026). A `teacher-training-invite` fazia a checagem e devolvia 403
  "Origem inválida" para **todo** aceite — nenhum convite de treinamento foi aceito entre
  09/09 e 16/09 (a Bruna foi a primeira a reclamar). Quem protege o aceite é o token de 64
  hex no corpo, como na `accept-coverage`/`claim-coverage`, que nunca checaram origem.

---

## Cobertura de aula que JÁ aconteceu — a direção atesta ✅

> **Leia antes de mexer em `gestao_create_coverage_invite`, `enforce_active_class_coverage_slot`
> ou em qualquer escritor de `teacher_absences`.** Migration `20260916210000`.

**O caso (16/09/2026):** o Flávio acordou doente, a Débora deu a aula do Theo (agenda
09:30, dada às 10:00). À tarde, no grupo da Gestão, a direção pediu a cobertura e ouviu
*"precisa ser para uma aula que ainda não começou"*. A aula ficou no financeiro de quem
não a deu.

**A regra:** aula **futura** segue pelo convite (o substituto aceita no link). Aula que
**já começou** (até 31 dias atrás) nasce `confirmed` com `class_coverages.confirmed_by` =
quem pediu, e `apply_coverage_acceptance` — **a mesma rotina do aceite** — move o
lançamento já feito para o substituto (`aula_movida`) ou deixa o lançamento futuro com
ele (`lancamento_redirecionado`), recalculando o fechamento dos dois. Medido em
`ROLLBACK` com os dados reais: o log saiu do Flávio (R$ 10,50, faixa dele) e entrou na
Débora (R$ 8,00, faixa dela) — **aula por aula, na tarifa de quem deu**.

- ⚠️ **Para aula já dada NÃO valem** grade declarada nem "substituto ocupado": a Débora
  tinha a própria aula às 09:30 e deu a do Theo às 10:00. Quem atesta é a direção; o
  horário real vai no motivo, e a cobertura fica amarrada ao **booking** (é o que
  identifica a aula para o pagamento). O assistente aceita hora diferente da agenda
  quando o aluno tem UMA aula com aquele professor no dia.
- ⚠️ **Mês fechado (`teacher_closings.status <> 'PENDENTE'`) recusa** com `mes_fechado`.
  Mover aula num mês pago criaria diferença que relatório nenhum mostraria.
- **O trigger reconhece a cobertura atestada por `confirmed_by`**: exige que a aula já
  tenha começado (`retroactive_coverage_window`) e dispensa grade/conflito. Os marcadores
  que `gestao_management_agent_hardening.sql` procura continuam lá.
- Os dois professores recebem **aviso** (não convite): o substituto "conta no seu
  pagamento" e o ausente "não entra no seu". Falha no aviso não desfaz o registro.

### ⚠️ `teacher_absences` tem CHECKs criados FORA do repositório — e ninguém obedecia

`reason IN ('SICK','VACATION','PERSONAL','OTHER')` e `status IN ('ACTIVE','RESOLVED',
'CANCELLED')`, vivos só no banco (`supabase/schema/producao-*.sql`). A RPC do grupo e os
dois escritores do painel (`coverage-admin`, `AbsenceCoverageManager`) gravavam texto
livre + `'active'` → **todo pedido de cobertura da direção morria no insert da ausência**.
Medido: 0 linhas em `teacher_absences`, 0 coberturas com `request_id` na história. Hoje:
`reason` derivado do texto (`SICK`/`OTHER`), texto em `notes`, `status = 'ACTIVE'`. Leitores
usam `lower(status)` ou `.in(['ACTIVE','active'])` — `.eq('status','active')` é código morto.

### ⚠️ Participante do grupo chega como `@lid` — `p_actor_id` é NULL nas ações

A Evolution entrega quem escreve no grupo como `99201044238394@lid`, sem telefone, então
`resolveManagementActor` não acha o perfil e a ação segue como `MANAGEMENT_GROUP_MEMBER`
com `userId = null`. A **autorização** vem da ação pendente confirmada
(`private.management_group_execution_authorized`, por `request_id`), não da identidade —
mas qualquer RPC que **exija** o uuid (`if p_actor_id is null`, ou que grave `confirmed_by`
/`created_by` com ele) quebra só para quem escreve pelo grupo. Foi assim que a cobertura do
Theo passou pela autorização e morreu no INSERT (`active_coverage_already_started`, porque
`confirmed_by` nulo é "cobertura futura" para o trigger), em 16/09/2026 à noite.
Regra (migration `20260917000000`): `v_attester := coalesce(p_actor_id,
private.management_group_default_actor(p_tenant))` (o diretor ativo da escola) para
atribuição; a auditoria (`gestao_action_audit`) guarda o jid real. ⚠️ O release **recusa
migration já aplicada com checksum diferente** — editar a de ontem derrubou o deploy; o
conserto vai em migration nova com `create or replace`. ⚠️ Testar RPC de grupo **com `p_actor_id := null`** e uma linha `executing` em
`gestao_acao_pendente` — testar só com o uuid do diretor, como fiz na véspera, passa e
não prova nada.

### ⚠️ O substituto precisa ENXERGAR o aluno — senão a cobertura "registrada" não chega ao lançamento (18/09/2026) ✅

A Bruna tinha três coberturas confirmadas de 16/09 e o `Lançar Aula` mostrava nada ("Não
aparece para eu lançar aula"). `coverages_for_teacher_in_tenant` devolvia as três, os
`bookings` do Flávio apareciam — mas `_teacher_can_access_student` só reconhecia
`professor_id`/`professor_id2` e `bookings` SCHEDULED; o join `student:student_id(...)` do
`LessonLauncher` voltava `null` e a aula era descartada em silêncio (`if (!student) return`).
Como o pagamento é `class_logs` × tarifa, a substituta não recebia. Migration
`20260918080000`: cobertura confirmada (`cover_teacher_id`) e reposição atribuída
(`reschedules.teacher_id`) abrem o aluno para o professor (só a projeção de diretório —
grants de coluna continuam). Medido por pessoa em produção: só Bruna, Débora e Mateus mudam.
Teste: `supabase/tests/substituto_enxerga_o_aluno_que_cobre.sql`.

- ⚠️ **Convite recusado/cancelado bloqueava a próxima cobertura da MESMA aula.** A UNIQUE
  `(booking_id, class_date)` de `class_coverages` (criada fora do repositório) valia para linha
  cancelada — o atestado retroativo do Theo (convite cancelado na véspera) morria em
  `duplicate key`. Migration `20260918090000`: índice parcial só para `confirmed`
  (+ legados); quem cuida das vivas é o trigger. Teste:
  `supabase/tests/cobertura_cancelada_nao_bloqueia_a_proxima.sql`.
- ⚠️ **Treinamento: o appointment é da TRAINER.** `teacher_training_invite` cria o
  `appointments` com `teacher_id = trainer` (Débora), e `protect_training_class_log` recusa
  lançamento nesse appointment por quem não é a trainer. O professor que RECEBE o treinamento
  lança num appointment PRÓPRIO (`type='training'`, `teacher_id` = ele, sem sessão vinculada)
  → `v_payable_class_logs` paga R$ 8 (não é `is_trainer`). Foi assim que o treinamento da
  Bruna (16/09 15:50) entrou.
- **Cobertura confirmada não aparece na Agenda nem no "Aulas de hoje" do substituto** —
  `TeacherAvailabilityEditor` lê só `bookings` + experimental, `TeacherDashboard` lê
  `list_teacher_lesson_booking_occurrences` (só bookings próprios) + reposições + trials.
  Ela só aparece em `Lançar Aula`, depois do horário do slot. Reposição atribuída
  (`reschedules.teacher_id`) aparece no "Aulas de hoje" e em Reposições. Lacuna conhecida.
- **Horário combinado ≠ slot:** a cobertura fica amarrada ao slot do booking (16:30) mesmo que
  a aula seja às 18:00 — o combinado vai no motivo/notes (mesma regra do Theo/Débora). O
  `class_log` nasce com o horário do slot.

### Reposição com trilha — só existe marcada no sistema (migration `20260918100000`) ✅

**O caso (18/09/2026):** o Flávio "passou a reposição que tinha marcado para hoje" e a direção
não sabia horário nem motivo — as 13 dele estão `Pendente`; a reposição foi combinada por
fora. Medido em 60 dias: **138 criadas, 16 com data (12%), 11 dadas, 122 abertas sem data**
(Mateus 127, Lais 34, Flávio 13, Débora 10). A tela só gravava data/hora, sem motivo, sem
histórico, sem aviso, sem `audit_logs`.

- **`reschedule_events`** (trigger `trg_zz_reschedule_events_capture` em `reschedules`):
  criada · marcada · remarcada · desmarcada · professor_trocado · atestada · dada, com ator,
  origem (`app` tela · `whatsapp_professor` · `whatsapp_aluno` acompanhamento · `direcao` ·
  `sistema`), motivo e `em_cima_da_hora` (< 3 h). Origem/motivo entram por
  `set_config('app.reschedule_source'|'app.reschedule_reason', …, true)` antes do UPDATE —
  a RPC e o `care_set_reschedule_slot` já fazem isso. **Venha de onde vier a mudança, a
  trilha existe.** `set_config('app.reschedule_silent','on',true)` cala os avisos num
  reparo em massa por SQL.
- **Avisos automáticos** (fila `notification_queue`, kind `MANAGEMENT_NOTICE`, idempotente
  `reschedule-event:<id>:group|family`): uma linha no **canal de coordenação** e uma para a
  família (marcada/remarcada/desmarcada; atestado e troca de professor são internos).
- **`schedule_reschedule(id, data, hora, motivo)`** — remarcar (já tinha data) sem motivo
  → `motivo_obrigatorio`. A assinatura de 3 argumentos foi derrubada (PostgREST recusaria
  por ambiguidade). **`unschedule_reschedule(id, motivo)`** volta a `Pendente`.
- ⚠️ **Reposição de falta do PROFESSOR dada por OUTRO professor nunca pagava:**
  `teacher_reschedule_financial_origin_is_proven` só conhecia o lançamento de falta do
  próprio titular. Agora a direção **atesta** (`attest_teacher_fault_reschedule(id, motivo)`,
  SCHOOL_ADMIN/COORDINATOR ou service_role) — como na cobertura de aula já dada. Colunas
  `attested_*` são do servidor (`trg_aa_reschedule_server_fields_guard`, chave
  `app.reschedule_attest`); `fault_type` só muda por admin/service_role/DBA. Professor não
  tem policy de UPDATE em `reschedules` — escreve só pelas RPCs.
- **`reschedule_backlog_summary(tenant)`**: por professor, sem data · vencidas · marcadas
  em 7 dias · mais antiga. Base do resumo semanal e do comando do grupo (ainda por ligar).
- Tela `TeacherReschedules`: motivo (obrigatório ao remarcar), ⚠️ "em breve", histórico
  (`reschedule_events`, RLS: professor vê as suas), Desmarcar. Regras espelhadas em
  `lib/rescheduleRules.ts` (com teste).
- **Etapa 2 (migration `20260918110000`):** o professor marca/remarca/desmarca pelo
  WhatsApp da escola — "a reposição do Theo passou para terça 15h", "marca a reposição da
  Ana amanhã 16:30", "desmarca a reposição do Vinícius" (`teacher-reschedule-move.ts`,
  puro, testado; roteado ANTES da troca de horário fixo porque "passou para 15h" casa nos
  dois — a palavra *reposição* decide). Proposta + "confirma?" (motivo junto: "sim, aluno
  pediu") → `teacher_reschedule_prompt_apply` age como o professor pela MESMA RPC da tela,
  com `app.reschedule_source = whatsapp_professor`. Comando **"reposições"** no grupo
  (Direção ou Coordenação) e **resumo toda segunda** no canal de coordenação
  (`daily-automations`, kind `RESCHEDULE_WEEKLY`); **reposição vencida** (data passou, sem
  lançamento) cobra o professor uma vez por reposição (`RESCHEDULE_OVERDUE`, marca em
  `automation_sent` antes da fila) e resume no grupo (`RESCHEDULE_OVERDUE_GROUP`).
  Composição em `_shared/reschedule-messages.ts` (ritual completo no `release.sh`).

### Canais de aviso — um grupo de WhatsApp por assunto (migration `20260918100000`) ✅

Decisão da direção (18/09/2026): o grupo da Gestão centralizava dinheiro, agenda, funil e
o assistente. Agora **4 canais**: `direcao` (rateio, DRE, folha, cobrança, planos, lead de
professor, perguntas de gestão), `coordenacao` (ausência, cobertura, reposição, troca de
horário, aluno faltando, briefing de experimental), `comercial` (lead, experimental
marcada/aceita/sem professor, pós-experimental, follow-up), `professores` (disparos —
`profiles.teachers_group_id`).

- **Fonte:** `tenant_notice_channels (tenant, channel, group_jid)`; resolver
  **`private.tenant_notice_destination(tenant, canal)`** → configurado, senão
  `teachers_group_id` (só `professores`), senão `management_group_destination` (Gestão).
  **Canal sem grupo cai na Gestão** — nada se perde enquanto os grupos são criados.
- Tela: *WhatsApp (Conexão)* → "Canais de aviso da gestão" (`GroupSelector` com
  `channel=`, RPCs `get_notice_channels` / `save_notice_channel`).
- Já roteados: eventos de reposição, `coverage_briefing_enqueue` (resumo da cobertura) e
  `teacher_apply_student_schedule_change` (troca de horário) → `coordenacao`.
- **Etapa 2 (migration `20260918110000`):** `comercial` cai em `profiles.directors_group_id`
  ("EXPERIMENTAL CONFIRMADAS") antes da Gestão. Edge functions leem o canal por
  `loadTenantNoticeDestination(sb, tenant, canal)` (`_shared/tenant-communication.ts` →
  RPC `notice_channel_destination`, service_role): `claim-coverage`, ausência e cobertura
  do dia no `whatsapp-inbound` → `coordenacao`; `payment-split-notify`, `dre-report`,
  `management-payroll-report`, `monthly-reserve-notify`, renovação → `direcao`. **O bot
  ouve os grupos por canal**: ingress e inbox aceitam o conjunto de `notice_channel_jids`
  (menos o dos professores); `private.management_group_jid_is_authorized` entra em
  `management_group_execution_authorized` e `whatsapp_inbox_remote_jid_is_allowed`.
  Escopo: Direção/Gestão = tudo; **Coordenação** = cobertura, cobertura do dia,
  transferência, troca de horário, treinamento, reposições (pedido de dinheiro ou pergunta
  de gestão ganha "isso é no grupo da Direção" — o retrato financeiro não sai lá);
  **Comercial** = só avisos (comando vira um ponteiro).
- **Canal `financeiro` (19/09/2026, migration `20260919100000`):** a direção criou DIREÇÃO,
  FINANCEIRO, COORDENAÇÃO e AULAS E COMERCIAL — dinheiro ganhou grupo próprio. `financeiro`
  recebe rateio (`payment-split-notify`), DRE, folha (`management-payroll-report`) e caixinha
  (`monthly-reserve-notify`); sem grupo configurado cai na **Direção**, depois na Gestão. No bot,
  o grupo Financeiro executa `conta_pagar`, `ajuste_repasse`, `folha_professores`,
  `mudanca_plano` e responde pergunta de gestão; agenda ganha "isso é na Coordenação".
  ⚠️ **As cercas do outbox de aviso de pagamento** (`begin_/authorize_management_payment_
  notification_submission`) comparavam o destino esperado com `dre_report_settings.destino` —
  com canal apontando para outro grupo, TODO rateio seria suprimido
  (`management_destination_changed_before_send`). Agora comparam com
  `tenant_notice_destination(tenant, 'financeiro')`. Ao rotear um aviso que passa por outbox,
  procure a cerca correspondente.
- **Folha do mês EM ABERTO é prévia, não zero.** `gestao_payroll_summary` lia só
  `teacher_closings` (nasce no dia 1º): em setembro a Bruna saía como "0 aulas · R$ 0,00" com
  oito "↪ cobriu …: +R$ 8,00" embaixo — lia-se "as coberturas não entraram na contabilidade
  dela", quando o Financeiro dela já dizia R$ 120. Hoje `private.payroll_month_rows` devolve,
  para quem não tem fechamento, `status = 'PREVIA'` com a MESMA conta do Financeiro do
  professor (`v_payable_class_logs` + `closing_adjustments`), cobertura confirmada sem aula
  lançada sinalizada (`received.pending`, item `logged=false` → "ainda não lançada", nunca
  "+R$ 0,00"). "Repasse a Profs" mostra a prévia por professor (`payroll_month_preview`,
  `data-tour="payroll-preview"`) em vez de ficar em branco até o dia 1º.
- **Wise Wolf em 19/09:** `dre_report_settings.destino` passou a ser o grupo DIREÇÃO (o
  antigo "Gestão" ficou sem função — nada mais cai nele); `directors_group_id` → AULAS E
  COMERCIAL (era "EXPERIMENTAL CONFIRMADAS"). ⚠️ `teachers_group_id` aponta para "LEADS WISE
  WOLF" (4 pessoas, nenhuma professora) — o broadcast de vaga é individual por padrão, então
  não dói, mas o "Grupo de Oportunidades" está errado até a direção escolher o grupo certo.

### Cobertura do DIA — "Flávio não dá aula hoje" (migration `20260916230000`) ✅

O modelo `class_coverages` é **um convite para um professor** e o trigger proíbe dois
convites vivos para a mesma aula. "Vários recebem, o primeiro leva" é outro objeto, como o
leilão da experimental: **`coverage_opportunities`** (uma por aula do dia) +
**`coverage_opportunity_invites`** (um link por professor candidato — é o que identifica
quem clicou). No aceite (`claim_coverage_opportunity`, edge `claim-coverage`, HTML como a
`accept-coverage`) nasce a `class_coverages` pending→confirmed **pelo mesmo trigger**, que
garante um vencedor só; `apply_coverage_acceptance` faz o financeiro; os outros convites
viram `LOST`. `confirmed_by` fica NULL de propósito (quem aceitou foi o substituto).

- **Candidatos** (`private.coverage_candidates`): grade declarada no horário, sem aula/
  reposição/experimental/ausência/cobertura no slot, com WhatsApp, mesma escola, e
  `can_access_teacher_projection`. Mesmas barreiras do convite individual.
- **Grupo:** ação `cobertura_dia` (professor, data, motivo) → lista as aulas do dia que
  ainda não começaram → `sim #código` → `gestao_open_coverage_day` → DM com link para cada
  candidato → resumo no grupo ("09:30 Theo — 3 professores avisados"). Aula sem candidato
  aparece como ⚠️ para a direção resolver na mão. Ao aceitar, a página avisa o grupo e o
  professor ausente.
- `p_source='teacher'`: o próprio professor pode abrir a própria ausência (porta da
  instância da escola — **ainda não ligada** no roteamento do inbound).
- Teste sintético: `supabase/tests/cobertura_do_dia_oportunidade_para_varios.sql`.

### Troca de plano pelo grupo (migration `20260916220000`) ✅

`mudanca_plano` (aluno, frequência, valor) ou de carona em `transferencia_professor`
(`nova_frequencia`/`novo_valor`): `gestao_create_plan_change` cria a proposta em nome de
quem pediu e o aluno recebe o link `/mudar-plano` no WhatsApp. A regra da tela não muda —
**a direção propõe, a assinatura do aluno aplica, a Asaas entra pela fila.** O `expected`
do aval é montado na RPC (com `p_tipo`), nunca pelo chamador.

### Professor avisa a instância que não dá aula (migration `20260916240000`) ✅

Professor conhecido escrevendo para o número da escola caía num `continue` **mudo** (não
era a atendente — era ninguém). Hoje `teacher-absence.ts` (puro, testado) reconhece
*"não vou conseguir dar aula hoje/amanhã/dia 18"*, o bot lista as aulas do dia e pergunta
**"confirma?"** (`teacher_absence_prompts`, 2 h de validade, uma por professor). No SIM:
`gestao_open_coverage_day` com `p_source='teacher'` (ele atesta a própria ausência), aviso
no grupo da Gestão com o mesmo resumo do comando do grupo, links para os professores livres.
Falso positivo custa uma pergunta; por isso a regex é generosa e a confirmação, obrigatória.

### Professor troca horário do aluno pelo WhatsApp da escola (migration `20260917190000`) ✅

"O aluno Felipe trocou pra 14:30 e a Isabella para as 14" (Teacher Mateus, 17/09/2026) —
a coordenação fazia na mão. Hoje `teacher-schedule-change.ts` (puro, testado) lê o pedido
(nome, horário novo; dia/horário de origem opcionais), `teacher_schedule_change_candidates`
resolve o nome na agenda fixa do professor (prefixo de qualquer nome, sem acento; dois
"Felipe" → pergunta qual), `proposeChanges` monta aula a aula o que muda (sem dia = todas
as aulas que ainda não estão no horário), e o bot mostra "Quinta 14:00 → 14:30 … Vale a
partir de amanhã. Confirma?" (`teacher_schedule_change_prompts`, 2 h, uma por professor).
No SIM, `teacher_schedule_change_prompt_apply` (só service_role) age como o professor
(`trial_closing_act_as`) e chama a **mesma RPC da tela** (`teacher_apply_student_schedule_change`:
vigência amanhã, choque checado, Gestão avisada) — o bot não inventou regra de agenda nova.

- ⚠️ **Uma aula por chamada, em duas rodadas.** A RPC da tela recusa o lote inteiro se UMA
  aula choca (Felipe: quarta 14:30 é da Ana Clara; quinta e sexta estavam livres). E um
  choque pode ser com aula que a PRÓPRIA proposta tira do lugar (Isabella vai para quinta
  14:00, de onde o Felipe sai para 14:30): a segunda rodada retenta o que chocou depois
  que o resto mudou. Medido em `ROLLBACK` com a proposta real: 3 aplicadas, 1 choque.
- **O choque é dito ANTES do "confirma?"** (`teacher_schedule_change_busy` +
  `annotateConflicts`: "⚠️ Quarta 14:30 já é de Ana — essa fica como está") e fica fora
  da proposta; o SIM aplica só o que pode mudar. O resultado repete aula a aula, com quem
  ocupa o horário quando ainda assim choca.
- Roteamento no inbound: professor → ausência → **troca de horário** → resposta de
  acompanhamento. `fold_accents` já existia no banco (usada pela RPC da tela) — não crie
  outra função de tirar acento.

### Cobertura aceita traz o pacote do aluno; o substituto responde "sim" por texto (migration `20260917200000`) ✅

A coordenação negociava com a Bruna na mão ("10:30 você consegue?" / "Consigo sim" / "vou te
mandar o contato e o conteúdo"). Hoje, ao ACEITAR uma cobertura — pelo link
(`accept-coverage` → `resolve_coverage_invite_and_brief`), pela disputa do dia
(`claim-coverage` → `coverage_briefing_enqueue`) ou **respondendo "consigo sim"/"não consigo"
ao número da escola** (`handleTeacherCoverageReply`, com `teacher_pending_coverage_invites`) —
`coverage_briefing_enqueue` põe na `notification_queue` (instância central, kind
`MANAGEMENT_NOTICE`, idempotente por `coverage:<id>:briefing|family|group`): o pacote para o
substituto (contato do aluno em `wa.me/`, responsável se kids, última avaliação de nível do
professor, objetivo, **últimas 3 aulas com "próx." e lição**), o aviso à família de quem dá
a aula e o resumo no grupo da Gestão (recusa também vai ao grupo).
- ⚠️ `profiles.level` é nível de **gamificação** (XP), não CEFR — o briefing usa
  `class_logs.assessment_level` mais recente. Aula de 1 h vira dois lançamentos iguais: linha
  repetida é pulada.
- ⚠️ "Combinado"/"ok"/"perfeito" **não** aceitam cobertura (`coverageInviteAnswer`): são acuso
  de recebimento; registrar cobertura e avisar a família por um "ok" seria pior que perguntar.
  Vários convites pendentes: o professor escolhe pelo horário ou responde "todas".
- ⚠️ `private.management_group_default_actor` nasceu com dono `supabase_admin` e ACL só para
  ele; função com dono `postgres` que a chama precisa do `grant execute … to postgres` (feito
  nesta migration). Reposição (`reschedules`) com outro professor **não** é cobertura de
  booking — continua manual.
- **Desde `20260928100000`** o pacote leva também a data da última aula com resumo APROVADO (o próximo
  passo, os erros e a lição ficam no dossiê), a sala oficial quando vale para quem dá a aula (ou "o link
  da escola chega por aqui" quando a sala é prevista e ainda não existe — e chega, pelo gatilho de sala
  pronta) e o link com login do dossiê (válido do dia anterior ao seguinte da aula); o objetivo livre do
  cadastro e o nome do responsável saíram do texto (ficam no dossiê). O modo **force** do `coverage-admin`
  também manda o pacote (`coverage-admin/briefing.ts`). ⚠️ Não volte a pôr cartão, preferência, objetivo
  do aluno **nem o texto do resumo aprovado** no WhatsApp do substituto — decisão da direção e termo v3:
  dado pessoal e histórico do Meet só atrás do login (o WhatsApp copia para fila, inbox, provedor e
  celular, fora do alcance da exclusão a pedido).

### 🚦 Teto e aquecimento do WhatsApp — todo envio automático pede licença ao banco ✅

> Migration `20260918000000`. **Leia antes de criar qualquer disparo automático.**

**O caso (17/09/2026, 14:15):** o WhatsApp **restringiu o número da escola por 21 h**
depois de ~130 mensagens automáticas em 7 h (pico de 37/h), boa parte para contato frio.
Um número só concentra atendente, lembretes, acompanhamento, cobertura e Gestão — banimento
definitivo derruba tudo de uma vez.

- **Choke point:** `sendWhatsTextToResolvedDestinationDetailed` em `_shared/evolution-send.ts`
  (26 módulos passam por ele) chama `whatsapp_outbound_permit(instância, destino)` antes do
  POST. `allowed=false` → `{outcome:"rejected", throttled:true, retryAfterMs}`; `sendWhatsText`
  devolve `false` (quem "marca antes e apaga se falhar" tenta na rodada seguinte — é o
  espalhamento desejado). `wait_ms ≤ 12 s` → dorme e manda. Sem `SUPABASE_URL`/chave (testes)
  ou com o banco fora, **não trava** (fail-open com `console.error`).
- **O tipo é do destino, não do chamador** (`private.whatsapp_outbound_kind`): `group`;
  `reply` (a pessoa escreveu ao número nas últimas 72 h — sem espaçamento); `staff` (perfil da
  equipe — sem espaçamento); `transactional` (aluno/responsável com perfil — 20–40 s);
  `outreach` (o resto: lead frio, follow-up — 60–120 s, teto 10/h e 50/dia por padrão).
  Tetos por instância em `whatsapp_outbound_policy` (linha criada sozinha no 1º envio;
  `enabled=false` desliga a régua).
- **Aquecimento:** `warmup_started_at` → 40 % dos tetos no dia da volta, 70 % no seguinte,
  100 % depois. Depois de QUALQUER restrição: `update whatsapp_outbound_policy set
  warmup_started_at = <hora da volta>`.
- **Fila (`process-notification-queue`):** espia a régua (`p_reserve=false`) ANTES do fence
  e, se vetada, `defer_notification_delivery` devolve a vaga **sem gastar `attempts`** (o
  claim já tinha somado 1). Corrida rara depois do fence vira `pending` com backoff.
- `throttle: "skip"` só para envio manual de gente (inbox). Os 12 chamadores que fazem
  `fetch` direto em `message/sendText` (broadcast-opportunity, hr, register-teacher, inbox
  proxy…) **não** passam pela régua — baixo volume; ao criar disparo novo, use o helper.
- Livro em `whatsapp_outbound_ledger` (2 dias, cron `wisewolf-wa-ledger-prune`). Diagnóstico:
  `select kind, count(*) from whatsapp_outbound_ledger where slot_at > now()-interval '1 day'
  group by 1` e `docker logs … | grep "adiado pelo teto"`.
- `sdr-followups` caiu de 15 para **5 por rodada**; `care-sweeper` e `sdr-followups` ficaram
  pausados em 17/09 e voltam com a régua no ar.

### ⚠️ Link para GENTE usa `SUPABASE_PUBLIC_URL`, nunca `SUPABASE_URL` (17/09/2026) ✅

Dentro do container `SUPABASE_URL` é **`http://kong:8000`** (rede interna). `whatsapp-inbound`
(convite individual e disputa do dia) e `coverage-admin` montavam
`…/functions/v1/accept-coverage?token=` com ele — **todo convite de cobertura saía com link que
não abre no celular**. Medido: 0 coberturas com `dispatched_at` na história. Hoje:
`publicFunctionsBase()` / `PUBLIC_FUNCTIONS_URL` = `SUPABASE_PUBLIC_URL`
(`https://api.wisewolflanguage.com.br`), com `SUPABASE_URL` só como fallback. Cliente
supabase-js continua com `SUPABASE_URL` (interno, correto). Ao criar link que uma pessoa
abre, procure `SUPABASE_PUBLIC_URL` — e teste com `curl -I` no host público.

### A atendente respeita a janela de horário do lead — e o código veta horário inventado ✅

A Ana Carolina (17/09/2026) disse "sábados ou dias de semana depois das 18h". Nenhum professor
tem sábado na grade; a atendente ofereceu "2026-09-19 às 09:00" (inventado, data crua), o
leilão falhou e a alternativa foi 10:30 num dia útil. Em `_shared/sdr-scheduling.ts`:
`parseAvailabilityWindows` (dias × faixa: "depois das 18h", "antes das 12", "entre 19h e 21h",
"de manhã", "fim de semana", "dias de semana", nomes de dia; negação não vira janela; hora com
data por perto é escolha, não disponibilidade) → a lista dada ao modelo é filtrada pela janela
(`filterSlotsByWindows`), o prompt recebe `availabilityFacts` ("aos sábados → NENHUM professor
livre; seg–sex depois das 18:00 → 58 opções"), `rankTrialAlternatives` trata a janela como
filtro duro quando há opção dentro dela, e `replyOffersUnknownSlot` **veta** resposta que
oferece data+horário fora da lista livre (vira `unavailablePreferenceNote` + alternativas
reais). Datas saem como "sex 18/09 às 18:00" (`formatSlotBr`/`humanizeIsoDates`).
⚠️ O veto não roda com experimental já marcada (`activeTrial`): o modelo cita o horário dela,
que não está na lista livre.

### Folha do mês por professor no grupo (migrations `20260916250000`/`260000`) ✅

`gestao_payroll_summary(tenant, mês)` lê `teacher_closings` (a folha oficial) e as
coberturas confirmadas do mês (`class_log_id` → `rate_efetivo`); o compositor
`_shared/payroll-message.ts` mostra, por professor, aulas · valor · status e as coberturas
**linha a linha** ("↪ cobriu Theo de Flávio em 16/09: +R$ 8,00" / "↩ cedeu…"), com o
*previsto pela agenda* = folha − recebidas + cedidas. Duas portas, um texto: o comando
só-leitura `folha_professores` no grupo ("folha de agosto") e o cron
`wisewolf-monthly-payroll-gestao` (dia 1º, 07:00 UTC, edge `management-payroll-report`,
dedupe `automation_sent` kind `MONTHLY_PAYROLL`, marca antes do envio).
⚠️ O valor "que o ausente teria recebido" é conta hipotética (depende da faixa dele) — a
cedida mostra só a contagem, e o previsto usa a tarifa de quem cobriu.

---

## A grade do Explorador de Agenda TEM SEMANA ✅

> **Reposição e experimental são eventos de UM DIA. A grade é semanal.** Misturar os dois é
> o que fazia a reposição parecer "chumbada".

Antes as colunas eram só "Segunda…Sábado", sem semana, e a reposição era casada pelo **dia da
semana** da data dela. Uma reposição marcada para quinta 20/08 pintava a célula "Quinta" em
**toda semana** até a data passar — indistinguível de aula fixa. Pior: a célula desenha a
reposição **antes** do booking, então ela **escondia o aluno fixo** daquele horário.

- Hoje cada coluna tem **data concreta** (`weekStartOf`, `dateForDayIndex`,
  `dayLabelWithDate` em `lib/scheduleGrid.ts`) e o rótulo mostra "Segunda 11/08" — é o que
  deixa explícito, na tela, que a grade é de uma semana e não de um molde perpétuo.
- ⚠️ O paliativo anterior (mostrar só `date >= hoje`) **escondia o sintoma no passado e
  deixava o futuro intacto**. Não confunda com correção.
- ⚠️ **Domingo pertence à semana que ACABA nele**, senão quem abre a tela no domingo vê a
  semana seguinte e acha que perdeu as aulas da semana corrente.
- ⚠️ **`appointments` NÃO tem colunas `date`/`time`** — tem `start_time` (timestamptz). O
  código da experimental lia `t.date`/`t.time`, que são `undefined`: `new Date(undefined)`
  vira Invalid Date, `dIdx` vira NaN e o bloco nunca renderiza. **A experimental era código
  morto na grade** — por isso ela "parecia" temporária. Regra do projeto continua valendo:
  antes de espelhar um comportamento, confirme que ele existe.

---

## Reposição parada é passivo — e não aparecia em contador nenhum ✅

Medido em 09/08/2026: **109 reposições abertas, 102 SEM DATA** — a mais antiga de
04/03/2026, cinco meses parada; um único professor acumulava **71**.

Reposição sem data é dívida com o aluno: a aula foi paga (falta dele) ou é obrigação do
professor (falta dele), e ainda não aconteceu. Sem data ela **não aparece** em "Lançar Aula"
nem em "Pendentes" — só na aba Reposições, que ninguém abre sem motivo. Por isso o passivo
cresceu em silêncio: `director_pending_counts` media acolhimento, presença, materiais,
experimentais, fechamentos e reconciliação, e **ignorava reposição por completo**.

- **Duas contagens, porque pedem ações opostas:** `reposicoes` (falta agendar) e
  `reposicoes_vencidas` (a data passou e ninguém lançou).
- ⚠️ A aba `reschedules` só existia no menu do professor. Sem entrar em `ADMIN_NAV`, o link
  da Central de Pendências cairia na allowlist do `renderContent` e voltaria ao dashboard —
  a mesma pegadinha já documentada em `allowedAdminTabs`.

---

## Planner de Aula com IA (LessonPlannerAI) ✅

> Antes era um **template estático** (não chamava IA). Agora usa IA real via edge `lesson-planner`.

- Edge `lesson-planner` (OpenRouter, Gemini free + fallback) monta plano PERSONALIZADO juntando: perfil (nível/CEFR, KIDS, e objetivo/temas pelo cartão do aluno — desde 27/09 sem personalidade, profissão nem observação livre; ver "Planner a partir das aulas aprovadas"), **pontos fracos recorrentes** (`wolfie_corrections.error_type` das sessões do aluno), **histórico** (`class_logs` últimas 5 — continuidade), plano anterior (`lesson_plans`), e **materiais APROVADOS** do tenant (sugere só desses). Retorna `{objectives, content, materials, ai_memory_reflection, weak_points}` — o `content` traz seções com tempos (aquecimento/principal/prática/lição/evitar/continuidade).
- `LessonPlannerAI.handleGeneratePlan` chama `supabase.functions.invoke('lesson-planner', { student_id, custom_prompt })` (não mais template). Salva em `lesson_plans` (memória p/ continuidade).
- Guardrails: só sugere materiais da lista fornecida; usa dados reais (anti-genérico). Auth: TEACHER/admin.

### Cartão do aluno — o professor escreve, a IA não inventa (migration `20260926220000`)

Objetivo real, temas que engajam, estilo de correção (`immediate|end|selective|examiner`, o
mesmo vocabulário de `wolf_intelligence.preferred_correction_mode`), o que evitar e
observações. Tabela própria **`public.student_learning_cards`** (PK `tenant_id, student_id`) —
**não é coluna de `profiles`** (e `correction_preference` continua não sendo).

- **Escrita só por `save_student_learning_card`** (SECURITY DEFINER): quem lê o dossiê
  (`private.can_read_student_pedagogy`) **e** tem papel TEACHER/COORDINATOR/SCHOOL_ADMIN.
  SUPER_ADMIN não escreve. `p_expected_version` recusa sobrescrever o que outra pessoa
  salvou (`cartao_alterado_por_outra_pessoa`). **Ninguém lê a tabela direto** — nem
  `service_role`: o Planner usa `student_learning_card_for_planner(tenant, aluno)`, que já
  entrega o cartão de menor sem os campos pessoais. `tenant_id`/`student_id` são
  imutáveis no UPDATE (`cartao_chave_imutavel`).
- **Limites no servidor** (`private.student_learning_card_limits()`: objetivo 300, 8 temas,
  6 "evitar", 60 por item, notas 400) — texto longo é **recusado**, não cortado. A tela
  avisa ao lado do formulário: nada de saúde, religião, política, família ou dinheiro.
- **Menor de idade: a régua NÃO é do cartão.** `private.student_learning_card_minor_reason`
  CHAMA `private.lesson_recording_requires_guardian` (a régua do termo — com
  `20260926200000` ela vira fail-closed e idade não comprovada passa a contar como menor) e
  soma **responsável cadastrado** (`guardian_id` de outro perfil ou `guardian_name`). Motivo
  na tela: `KIDS | MINOR | GUARDIAN | AGE_UNKNOWN`. Medido em 26/09: 47 de 47 ativos sem
  data nem `is_kids`, e o único com responsável seria "adulto" numa régua só de idade.
  ⚠️ Não copie a régua de idade para cá: se o termo mudar, o cartão tem de mudar junto.
  Só objetivo e temas; o gatilho `trg_student_learning_cards_guard` recusa o resto para
  QUALQUER escritor.
- **Quem vira menor perde os campos pessoais — apagados, não escondidos:**
  `private.student_learning_card_purge_minor_fields` zera estilo/evitar/observações,
  sobe a versão e registra no histórico com papel `SYSTEM_MINOR_RULE` (sem texto). Portas:
  gatilho `trg_student_learning_card_minor_purge` em `profiles` (is_kids, birth_date,
  guardian_id, guardian_name — `WHEN IS DISTINCT`, nunca derruba a edição da ficha), cron
  diário `wisewolf-learning-card-minor-purge` (06:40 UTC, pega mudança da régua do termo
  que não toca `profiles`) e a própria migration. Entre a mudança e a limpeza a leitura
  esconde (`hidden_for_minor`). ⚠️ Publique junto com (ou depois de) `20260926200000`: se o
  cartão for antes, notas de adultos sem data atestada serão apagadas quando a régua
  fail-closed chegar.
- **Histórico** (`private.student_learning_card_events`): quem, quando, papel e QUAIS campos —
  **nunca o texto**. A confirmação de leitura do dossiê (`student_handover_reads`) guarda só
  referências — `learning_card_version`, id/origem/data de cada memória lida (e a versão do resumo que a
  originou) e id/data de cada lançamento —, pelo mesmo motivo: até 27/09 ela copiava o texto das memórias
  (inclusive do resumo aprovado), que nem a exclusão a pedido nem a retenção alcançam.
- **Tela:** aba "Continuidade pedagógica" da ficha (`StudentHandover` → `StudentLearningCard`,
  regras espelhadas em `lib/studentLearningCard.ts`). O cartão chega por
  `get_student_handover` → `learning_card`. Conflito de versão **não apaga o rascunho**:
  ao recarregar, o texto digitado fica e a versão nova aparece ao lado ("Manter o meu
  texto" / "Usar a versão nova"); salvar só volta a valer depois da escolha.
- **Planner:** `lesson-planner/teacher-card.ts` (`plannerSignalsFor` +
  `studentProfileSignalFields`) — campo preenchido no cartão **substitui** o inferido
  (objetivo, temas, evitar, estilo); vazio cai no Wolfie/`profiles`. O banco diz quem é
  menor; a régua local (is_kids, data, responsável) só endurece. Resposta sem
  `is_minor: false` explícito = menor. Falha ao ler o cartão não derruba o plano.
  `student_profile.teacher_reviewed_fields` diz o que veio do professor.
- Testes: `supabase/tests/cartao_do_aluno_pelo_professor.sql` (acesso, menor por idade e
  por responsável, régua do termo, limpeza, limites, versão, chave imutável, leitura do
  Planner, histórico sem texto — passa com e sem `20260926200000`),
  `lesson-planner/teacher-card.test.ts` e `lesson-planner/source.test.ts` (amarra o
  `index.ts` à RPC e ao `plannerSignalsFor`; precisa de `--allow-read`).

### Sugestões da IA para o cartão (migration `20260928130000`, edge `student-card-suggestions`)

A IA lê a aula cujo resumo o professor APROVOU (fila a cada 15 min, ou o botão "Sugerir a partir da
aula de dd/mm" no dossiê) e sugere objetivo, temas, estilo de correção e o que evitar, **cada um com a
frase literal da aula** conferida contra a fonte. **Nada entra no cartão sozinho:** o professor aceita
(`decide_student_card_suggestion` → `save_student_learning_card`, com a versão carregada) ou descarta.
Runbook: seção "Sugestões da IA para o cartão do aluno".

- ⚠️ **IA só com o termo v3 do aluno E do professor, no fim da aula E hoje**
  (`private.student_card_suggestion_ai_allowed`); quem revogou depois da aula não tem a aula relida.
- ⚠️ **A frase da aula segue a régua da transcrição bruta** (`session_detail`, `v_raw`):
  `private.student_card_suggestion_source_visible` = professor DA aula, coordenação, direção. O
  cartão é editável também pelo segundo professor, pela agenda e pela transferência pendente —
  esses veem só a contagem (`other_lessons_pending`), não decidem e o botão não lê aula alheia
  para eles (`aula_de_outro_professor`). Leitura das frases em `google_meet_access_events`
  (`CARD_SUGGESTIONS_READ`). Correção da revisão (27/09): antes o segundo professor lia trechos
  literais da transcrição da colega que `session_detail` lhe nega.
- ⚠️ **A lista de exclusão existe duas vezes e tem de bater:** `BLOCKED_TERMS` (edge `core.ts`) =
  `private.student_card_suggestion_blocked_terms()` (banco, entre `termos-bloqueados:inicio/fim`);
  `source.test.ts` reprova divergência. Vale no valor E na citação; o banco confere de novo no `finish`.
- **Menor** (a régua do cartão): o schema do modelo só tem `real_goal`/`engaging_topics` no enum, o banco
  recusa o resto, e quem vira menor perde as pendentes pessoais (gatilho em `profiles`).
- **Mesmo teto do resumo por IA:** `meet_summary_month_spend` e `get_meet_summary_budget` foram
  remendadas por âncora — quem recriar mantém `student_card_suggestion_month_spend` e
  `card_suggestion_count` (o teste reprova sem eles). O botão também para no teto.
- **Texto só enquanto espera decisão** (constraint): decidida, vencida (citação: 90 dias depois da
  aula) ou retirada (resumo rejeitado, menor) fica só o hash — e a linha some 90 dias depois de
  fechar (o hash sem sal de "avoid_topics:namoro" se reverte por dicionário). Exclusão a pedido apaga
  por gatilho em `google_meet_original_sessions.records_erased_at`. Nunca `wolfie_memory_items`.
- **IA desligada = botão some:** a fila e o próprio botão pausam a escola por 6 h
  (`card_suggestions_not_configured`; sem preço 1 h) e `get_student_card_suggestions` devolve
  `can_request = false` com o motivo. Conflito de versão no aceite relê o cartão e a lista.
- Env: `STUDENT_CARD_SUGGESTIONS_ENABLED=true` (padrão desligado), `STUDENT_CARD_SUGGESTIONS_MODEL`
  (ausente = o do resumo) e a `OPENROUTER_API_KEY` de sempre; o modelo precisa de preço em
  `ai_model_pricing`. Testes: `supabase/tests/sugestoes_do_cartao_pela_ia.sql` (semeia a v2 e usa
  o termo vigente — roda em cópia só-estrutura e depois da v4), `student-card-suggestions/{core,runner}.test.ts`
  e `source.test.ts` (`--allow-read`: bloco `deno test --allow-read`, não o geral). O registro no
  `release.sh` está listado no runbook.

### Planner a partir das aulas aprovadas (migration `20260927130000`)

- **Memória do Meet só aprovada:** o Planner lê à parte até **6** memórias
  `MEET_SESSION` + `VERIFIED` (as que o professor aprovou na revisão do resumo), com a
  DATA da aula no fuso da escola; a consulta geral de memórias passou a excluir
  `MEET_SESSION` — resumo do Meet sem aprovação não chega ao modelo nem como hipótese.
  Regra pura em `lesson-planner/approved-lessons.ts`: só campos pedagógicos
  (`APPROVED_LESSON_COLUMNS` — nada de `metadata`, `notes_to_verify`, `source_ref`,
  revisor), texto passa por `redactDirectIdentifiers`.
- **A base é do código, não do modelo:** `lesson_basis` ("Baseado nas aulas de 20/09 e
  23/09", o próximo passo aprovado de onde o plano continua e, no modo `homework`, os
  erros recorrentes que a lição ataca) sai de `approvedLessonBasis`, vai na resposta, no
  plano salvo (`structured_plan.lesson_basis`) e na primeira linha do `content`. A tela
  mostra em "Base do plano" (`data-tour="planner-lesson-basis"`).
  ⚠️ A base COPIA texto do resumo aprovado (próximo passo, erros): a exclusão a pedido
  (`erase_student_lesson_records`) e a retenção de quem deixou a escola
  (`purge_lesson_memory_retention`) tiram `lesson_basis` do plano salvo e do
  `planner_ai_runs.result` (integração da onda 2); o plano fica. Saem também a memória que o
  Planner propôs com as aulas aprovadas na entrada (`student_memory_update` e a linha
  `PLANNER_AI` dessas gerações) e o plano fica marcado `approved_lessons_removed_at`, que
  `planner-input.ts` (`approvedLessonsRemoved`) tira de `previous_plans_for_continuity`.
  Campo novo que copie o resumo aprovado para o plano entra nessas duas limpezas.
  ⚠️ O mesmo `data-tour` mora num cartão do estado vazio (sem plano gerado): o tour abre
  no primeiro acesso, sem plano, e um alvo que só existe depois de gerar faz o motor
  **pular o passo e marcar o tour como visto**. `featureTours.test.ts` só confere que o
  alvo existe no código — quem prova que ele aparece sem plano é
  `LessonPlannerAI.teacher.test.tsx`.
- ⚠️ **Aula aprovada só é ponto de partida se for a aula DADA mais recente.** O Meet é
  piloto: aceite revogado, sala não criada ou resumo não aprovado deixam aulas só em
  `class_logs`. Com `class_logs` COMPLETED posterior à última aprovada
  (`latestGivenLessonDate` → `approvedLessonsContext`), `task_focus` vira
  `use_as_evidence`, `continue_from` e os alvos da lição somem, o rótulo diz "Aulas
  aprovadas de dd/mm usadas como histórico: houve aula lançada depois, em dd/mm" e a
  tela avisa. Lançamento no MESMO dia da aprovada é a própria aula. Toda conta de base
  passa por `ApprovedLessonsContext` — não existe caminho que use as aprovadas sem saber
  se houve aula depois.
- ⚠️ **A última decisão humana sobre o resumo vale:** rejeitar depois de aprovar tira a
  memória (gatilho `trg_zz_meet_summary_rejection_revokes_memory`, na tabela das
  versões — não no `google_meet_backend`, para valer para qualquer escritor). Antes a
  memória ficava VERIFIED para sempre e ia ao Planner do substituto.
- ⚠️ **Nada de dado pessoal fora do cartão no prompt — para TODO professor** (titular,
  segundo, substituto, reposição recebem a MESMA entrada; o motivo do acesso nem é
  parâmetro). A montagem é pura em `lesson-planner/planner-input.ts` (as listas de
  colunas lidas e o prompt), testada de verdade em `planner-input.test.ts`: fora
  `personality`, `occupation`, `long_term_goal`, `profession`/`job_role`/`industry`/
  `secondary_goals` do Wolfie, `class_logs.observations` e `notes_to_verify` das
  memórias (inclusive a nota que o próprio Planner propôs). Os lançamentos entram com o
  recorte do dossiê do substituto (`lesson_objective`, `content_covered`,
  `student_difficulties`, `homework_assigned`, `recommended_next_step`). Não volte a
  montar prompt no `index.ts` — `source.test.ts` recusa.
- **Regra das aulas para o modelo** numa mensagem de sistema PRÓPRIA do lesson-planner
  (`APPROVED_LESSONS_SYSTEM_PROMPT`): o prompt base é compartilhado com o planner do Hub,
  que não tem aula do Meet. `prompt_version` vira `<base>+aulas-aprovadas-2026-09-27`.
- **Quem planeja** (`private.planner_student_access`, variante com `p_teacher_id` da regra
  de `_teacher_can_access_student`, que NÃO foi alterada): agenda viva, **segundo
  professor** (`professor_id2`, sempre), titular sem agenda (o fallback de sempre) e — só
  **do dia anterior ao seguinte da aula** — cobertura **confirmada** e reposição **com
  data** (a encerrada pela direção, `closed_reason`, não conta; a dada por lançamento vale
  até o dia seguinte). A edge pergunta por `planner_teacher_can_access_student` (só
  service_role; motivo ou nulo, `lesson-planner/access.ts` fecha em resposta estranha); a
  tela lista por `my_planner_students()` com "cobertura até dd/mm" ao lado do nome
  (`lib/plannerStudents.ts`). ⚠️ A regra de leitura de perfis aceita cobertura de 7 dias
  atrás e **qualquer** data futura — o Planner não: acesso acaba.
- ⚠️ O segundo professor pode não ler a ficha pela RLS (o aluno tem agenda viva com o
  titular): o painel de perfil some, o plano sai igual. A tela não trata mais ficha
  ausente como erro.
- Testes: `supabase/tests/planner_a_partir_das_aulas_aprovadas.sql` (cada motivo, cada
  borda da janela, fantasma, encerrada, inativo, outra escola, lista por pessoa,
  privilégios; aprovar → rascunho → rejeitar → reaprovar pelo `google_meet_backend`),
  `lesson-planner/approved-lessons.test.ts`, `lesson-planner/access.test.ts`,
  `lesson-planner/planner-input.test.ts`, `lesson-planner/source.test.ts`,
  `components/LessonPlannerAI.teacher.test.tsx`.

---

## Convenções do Projeto

- TypeScript estrito (sem `any`)
- Comentários em português
- **Dados sensíveis da Wise Wolf** (CNPJ, email, telefone, endereço) **NUNCA no código** — apenas em variáveis de ambiente ou formulários preenchidos pelo usuário

### Deploy — caminho real (VPS, não Vercel/Supabase cloud)

❌ **Não existe** deploy automático por push, nem `supabase functions deploy`,
nem MCP da Supabase. Nada disso chega na produção.

✅ **Release completo:** `deploy/vps/release.sh` — roda `npm run typecheck`,
`deno test` e `deno check`, builda o frontend, faz `rsync` para
`/opt/wisewolf/releases/<timestamp>-<commit>/`, **aplica as migrations**,
promove e roda smoke test.

⚠️ **O release NÃO roda `npm ci`** — builda o site com o `node_modules` da pasta de onde
roda. Em 26/09/2026 a pasta principal tinha 20 pacotes fora do lock (`@supabase/supabase-js`
2.112 contra 2.89, React 19.2.8 contra 19.2.3): publicar dali trocaria dependência em
produção sem ninguém decidir. **Rode `npm ci` antes do deploy.** Prova de que o site no ar é
de um commit: `npm ci` + build dele com as mesmas `VITE_*` → os 472 arquivos batem byte a byte
com `release-inputs.sha256`.

⚠️ **O release APLICA MIGRATION, sim** (corrigido em 04/08/2026 — este arquivo
afirmava o contrário e o erro custou um deploy quebrado). Ele percorre
`MIGRATION_RELATIVES` e roda a lista **inteira a cada deploy**, dentro da
transação dele. Duas consequências que não são opcionais:

- **Nada de `begin;`/`commit;` dentro da migration.** Um `commit;` fecha a
  transação do release no meio do caminho.
- **Toda migration tem de ser RE-EXECUTÁVEL**, porque ela roda de novo em todo
  release. `create policy` exige o `drop policy if exists` antes (foi
  exatamente `policy "reschedules_select" already exists` que derrubou o
  deploy); use `create or replace`, `if not exists`, `on conflict do update`.
  Teste aplicando a migration **duas vezes seguidas** num `BEGIN … ROLLBACK`
  contra a VPS antes de commitar.

⚠️ **Três listas explícitas no `release.sh`; arquivo fora delas não sai daqui.**
Já mordeu duas vezes no mesmo dia:

| Lista | O que registra | Sintoma quando esquece |
|---|---|---|
| `MIGRATION_RELATIVES` | migrations aplicadas/enviadas | banco fica sem o objeto, ou o pacote de restauração fica incompleto |
| `HARDENED_FUNCTIONS` (literal **1×**; o script remoto lê `hardened-functions.txt`) | pastas de edge function | "Deploy concluído" e o diretório **nem existe** na VPS |
| lista do `deno check` | type-check das functions | função nova sobe sem validação |

**Arquivo novo dentro de uma function que JÁ está na lista** vai junto sozinho
(o `rsync -a` copia a pasta inteira). **Function nova, não** — precisa entrar em
`HARDENED_FUNCTIONS`.

⚠️ **Arquivo novo em `_shared` precisa de CINCO registros, não de um.**
Descoberto em 13/08/2026 ao criar `_shared/lead-contact.ts`: o `_shared` **não**
segue o rsync de pasta das functions — cada arquivo tem um ritual próprio,
espalhado pelo script. Faltando o quinto, o deploy publica o pacote, o worker
sobe com `Module not found` e o smoke test derruba a release inteira (a produção
volta sozinha para a anterior — foi o que aconteceu).

| Ponto | Onde | O que faz |
|---|---|---|
| `SHARED_*_RELATIVE=` | junto das outras declarações | nomeia o arquivo |
| `[[ -s "$SHARED_*" ]] \|\| die` | bloco de guardas | recusa deploy sem o arquivo |
| `rsync -a -- "$SHARED_*"` | envio para `remote_release` | põe no pacote da release |
| `[[ -s "$release_dir/functions/_shared/<arq>" ]]` | asserções do pacote | confere que chegou |
| `cp -a -- "$release_dir/..." "$functions_dir/_shared/<arq>"` + flag `*_shared_swapped` e o bloco de rollback | promoção | **é o que coloca o arquivo no ar** |

Espelhe um arquivo existente (`wolfie-product-access.ts` é o mais recente) com
`grep -n "wolfie-product-access\|wolfie_product_access" deploy/vps/release.sh`
antes de criar qualquer coisa em `_shared`.

⚠️ **Function ANTIGA também pode estar fora das listas.** Não é problema só de
arquivo novo: em 09/08/2026, `search-slots` e `sync-payments` — as duas em
produção há meses — não estavam em lista nenhuma. Corrigi-las localmente não
teria efeito nenhum no ar. Antes de editar uma function, confira:
`grep -c "<nome>" deploy/vps/release.sh`.

⚠️ **`if (!auth.ok)` NÃO estreita o tipo** no TypeScript que o Deno usa aqui,
apesar de `RequestAuthResult` ser união discriminada. O `deno check` morre com
«Property 'response' does not exist on type 'RequestAuthResult'». Use sempre
**`if (auth.ok === false) return auth.response`**. Sete funções carregavam esse
erro e, por causa dele, estavam **fora do `deno check`** — subiam para produção
sem validação nenhuma (`sync-payments`, `whatsapp-hr-welcome`,
`generate-student-insights`, `send-rejection-email`, `register-user`,
`reconcile-ledger`, `whatsapp-notificacao-wise`). Corrigidas e inscritas em
09/08/2026. Quando o type-check de uma function reclamar, **conserte a function**
— tirá-la da lista é o que criou o buraco.

### Duas travas contra publicar às cegas (12/08/2026)

**1. A VPS pode estar À FRENTE do repositório.** O release copia as functions por
cima do que está no servidor. `send-attendance-confirmations` tinha, na VPS, 38
linhas que o repositório não tinha — a revalidação anti-fantasma do antifraude de
presença, aplicada por `scp` e nunca commitada. Publicar sem olhar teria apagado
a proteção em silêncio.

`deploy/vps/lib/function-drift-guard.sh` não compara repositório com VPS (isso
acusaria toda publicação legítima) — compara a **VPS com o que o último release
publicou**, num manifesto em `/opt/wisewolf/releases/.published-functions.md5`:

    VPS == manifesto  → ninguém mexeu por fora; pode sobrescrever
    VPS != manifesto  → alguém mexeu. PARA e diz quais

Hash por pasta inteira (`find | sort | md5sum`), então arquivo novo e apagado
contam. Escape: `DEPLOY_ALLOW_FUNCTION_DRIFT=1`, depois de trazer o hotfix para o
repositório — ou quando a intenção é mesmo descartá-lo.

⚠️ **Antes de inscrever uma function antiga em `HARDENED_FUNCTIONS`, compare com
a VPS.** Foi assim que o hotfix perdido apareceu.

**2. A árvore pode mudar DURANTE o release.** `assert_release_tree_is_publishable`
roda uma vez, no começo; o pacote é lido minutos depois (install, typecheck,
testes, build). Nessa janela alguém pode salvar arquivo no mesmo checkout.

Aconteceu: árvore aprovada às 23:05, um colega salvou 248 linhas de feature em
andamento às ~23:07, e o release de 23:09 **empacotou trabalho não commitado** —
commitado só dez minutos depois. A publicação não sabia o que estava levando.

`assert_release_tree_unchanged` reconfere imediatamente antes de empacotar, e
exige que o **HEAD seja o mesmo**: trocar de commit no meio invalida tudo que já
foi verificado.

⚠️ **Consequência prática:** com mais de uma pessoa (ou agente) no mesmo
checkout, o release falha em vez de publicar um Frankenstein. Se falhar assim,
não force — combine quem publica.

### O release abre ~90 conexões SSH — e o servidor corta na 11ª

A etapa de preparação dispara um `rsync` por function, por migration e por teste.
Sem multiplexação são ~90 handshakes, e o deploy morre com
`ssh: connect to host ... Operation timed out` **antes de publicar qualquer
coisa** (falhou 4× seguidas em 09/08/2026). Medido: 1 falha em 60 conexões
soltas, 0 em 60 multiplexadas.

A multiplexação vive **dentro do `release.sh`** (função de shell `ssh` +
`RSYNC_RSH`, que o openrsync do macOS honra), e **não** no `~/.ssh/config` de
quem publica — o release tem de funcionar em máquina recém-clonada.

⚠️ **Não acrescente um `trap … EXIT` novo.** Já existe um (`cleanup`, no topo) e
um segundo **substitui** o primeiro em vez de somar: o diretório de stage ficaria
para trás e as variáveis `VITE_*` vazariam para o shell de quem publicou. O
fechamento do socket entra **dentro** do `cleanup` existente.

⚠️ **"Deploy concluído" não é prova.** Confira no servidor o que era o objetivo
do deploy: `ls` da pasta da function, `grep` do trecho no bundle minificado
(nomes de função são minificados — grep por *string literal* ou nome de
propriedade), `psql` para o objeto de banco. E o release **restaura sozinho** o
frontend e as functions anteriores quando falha no meio: se algo quebrar, a
produção continua na release anterior, não pela metade.

🔒 **Trava de árvore** (`deploy/vps/lib/release-preflight.sh`, commit `d36c84f`):
antes de qualquer contato com a VPS, o release recusa **árvore suja** (inclusive
arquivo não rastreado), **branch ≠ `DEPLOY_GIT_BRANCH`** (declarada no
`.env.deploy.local`), **HEAD atrás de `origin/<branch>`** e **HEAD sem
`origin/main`** — e imprime checkout, branch e commit antes de publicar. Existe
porque já publicamos árvore antiga (o frontend voltou no tempo e travou o
lançamento de aulas por ~23h) e trabalho não commitado que estava no checkout
por acaso. Consequência: **deployar de worktree acabou** (o Git não deixa a mesma
branch em dois checkouts) — se o checkout principal estiver sujo, commite ou
descarte, porque era esse WIP que vazava. Emergência consciente:
`DEPLOY_ALLOW_DIRTY=1`.

✅ **Hotfix de uma edge function** (sem subir frontend — útil quando a árvore
tem mudanças de outras frentes que não podem ir junto):

```bash
scp supabase/functions/<fn>/*.ts \
  wisewolf-vps:/opt/wisewolf/supabase-docker/volumes/functions/<fn>/
ssh wisewolf-vps 'docker restart supabase-edge-functions'
```

Faça backup antes (`cp -a` do diretório em `/opt/wisewolf/backup-<fn>-<data>`).

**Segredos:** vivem só em `/opt/wisewolf/supabase-docker/.env` (600, root) — os das edge
functions (OpenRouter, Evolution, Resend, Asaas, Gamma…) em **`.env.functions`**, que o
`docker-compose.override.yml` injeta por `env_file` (mudou o arquivo → recriar o container
das functions, `docker compose up -d functions`) —
nunca no Git nem no chat. Testes que precisam de chave (OpenAI etc.) devem rodar
**dentro da VPS**, lendo do `.env`, para a chave não entrar no contexto.

**Diagnóstico:** `ssh wisewolf-vps 'docker logs --timestamps
supabase-edge-functions --since 30m'`.

### O edge-runtime matava metade dos pedidos (16/09/2026) ✅

`supabase/functions/main/index.ts` criava workers com 150 MB / 60 s e a política padrão
`per_worker` **reaproveita o isolate de cada function até o relógio de parede vencer** —
o pedido que estivesse em voo naquele segundo morria com `early termination has been
triggered`. Medido: **9.270 terminações em 19.129 pedidos/24 h**; o grupo da Gestão ficou
sem resposta às 19:53 porque o worker do `whatsapp-inbound` venceu 7 s depois de a
mensagem chegar. Hoje: `--policy per_request` no `docker-compose.yml` (um worker por
pedido, relógio próprio), 512 MB e 150 s. Duas horas depois: 0 terminações; CPU do
container caiu de 150% para <1% (era o custo de matar e recriar workers o dia inteiro).
⚠️ **O `release.sh` NÃO publica `main/index.ts` nem o `docker-compose.yml`** — os dois
foram copiados na mão (`scp` + `docker compose up -d functions`); backup em
`/opt/wisewolf/backups/edge-runtime-20260916T231602Z`. Se mexer neles, repita o ritual.
 Banco: `docker exec supabase-db psql -U
postgres`. Compare o horário do erro com
`docker inspect -f '{{.State.StartedAt}}' supabase-edge-functions` antes de
concluir que um erro é posterior ao deploy.


---

## Geração de Conteúdo Pedagógico com IA (`pedagogical-content`) ✅

> **Por que existe uma edge function separada do `wolfie-brain` só pra gerar JSON.** O `wolfie-brain` é o **tutor conversacional**: o system prompt dele força TODA resposta no schema da persona WOLFIE (`{chatResponse, correction, ...}`). Qualquer pedido de JSON estruturado (ex.: `{cards}`, `{questions}`, um array de atividades) era embrulhado nesse schema → o client recebia o objeto da persona, não o conteúdo pedido, e quebrava com `"AI did not return valid JSON"`. Não use o `wolfie-brain` para gerar material.

- **Edge `pedagogical-content`** (`supabase/functions/pedagogical-content/index.ts`): gerador de **JSON estrito, sem persona**. System prompt é literalmente "strict JSON content generator" (CEFR-aligned, alunos pt-BR) — exige saída crua começando com `{` ou `[`, sem markdown, sem fences, sem comentário, sem chaves extras. Explicações pedagógicas em pt-BR (`exp`, `explanation_pt`, `translation`, `rule_pt`, `instructions_pt`); conteúdo de inglês em inglês natural no nível pedido.
- **Lida com objeto OU array**: `extractJson()` decide pelo delimitador que aparece primeiro (`{` vs `[`), remove fences ```` ```json ````, e recorta só o bloco JSON. Cada modelo da cadeia ainda passa por `JSON.parse()` de validação antes de ser aceito — JSON inválido derruba pro próximo modelo.
- **Mesma cadeia de modelos do `wolfie-brain`** (OpenRouter, `PREFERRED_MODELS`): Claude Haiku 3.5 primeiro (JSON confiável), depois Haiku 3, Gemini 2.0 Flash free, GPT-4o-mini, Gemini Flash 1.5, Llama 3.3 70B free, DeepSeek, GPT-OSS — pagos e gratuitos pra nunca deixar o professor sem conteúdo. `401` (chave inválida) aborta na hora; outros erros caem pro próximo. `temperature: 0.6`, `max_tokens: 2000`, timeout 25s por modelo.
- **Retorno:** `{ result, raw, aiText }` — `result` é o JSON **já parseado** (server faz `JSON.parse(raw)`; fica `null` se falhar), `raw`/`aiText` é o texto limpo como fallback. Exige usuário autenticado (professor/admin chamam pelo painel).
- **Como o client consome** (`services/geminiService.ts`): usa `data.result` direto quando já vem parseado (objeto em `generateUnitActivityContent`, array em `generateActivities`); só cai no `data.raw`/`data.aiText` + regex (`/\{[\s\S]*\}/` ou `/\[[\s\S]*\]/`) + `JSON.parse` quando `result` veio `null`.
- **Quem usa:** `generateUnitActivityContent` → flashcards (`vocab_cards`), `quiz`, `grammar_drill`, `reading` e `speaking_wolfie` da trilha (LearningPathsBuilder), cada tipo com seu schema EXATO no prompt; `generateActivities` → 4 atividades complementares personalizadas (StudentActivities), com `getFallbackActivities()` local como rede de segurança se a IA falhar.
- ⚠️ **Pegadinha:** `getPedagogicalSuggestion` e `generateBillingReminder` continuam em outro caminho (wolfie-brain / Gemini direto) porque são **texto livre**, não JSON estruturado — só material estruturado vai pelo `pedagogical-content`.

---

## Status do Aluno (Ativo/Inativo) e Gating de Notificações ✅

> **Problema:** aluno inativo (sem professor / sem aulas) continuava recebendo WhatsApp automático (aniversário, lembrete de vencimento). O diretor quer **MANTER todos os dados** do aluno, só **parar de notificá-lo**, e poder **reativar depois**. Migration: `supabase/migrations/20260615120000_student_status_notifications.sql`.

- **Fonte de verdade:** `profiles.status` (default `'Ativo'`). O diretor alterna; `status_financial = 'ARCHIVED'` (do `archive_student`) também silencia.
- **`is_student_notifiable(uuid)`** — helper canônico (SQL STABLE SECURITY DEFINER): o aluno pode receber mensagem automática? `status NOT IN ('Inativo','INACTIVE','Inactive','Arquivado','Cancelado','Trancado')` **E** `status_financial <> 'ARCHIVED'`. Use este helper em qualquer automação nova em vez de repetir a lista.
- **`set_student_status(uuid, text)`** — RPC SECURITY DEFINER que o diretor chama pra alternar. Só `SCHOOL_ADMIN`/`SUPER_ADMIN`/`COORDINATOR`, e admin/coordenador **só dentro do próprio tenant** (`s_tenant <> v_tenant` → `sem_permissao`). Normaliza entrada (`ativo`/`active` → `'Ativo'`, `inativo`/`inactive` → `'Inativo'`). **INATIVAR MANTÉM TODOS OS DADOS** — é só um `UPDATE profiles SET status` — desliga as notificações e pode reativar a qualquer momento. `GRANT EXECUTE ... TO authenticated`.
- **Automações que respeitam o status:**
  - `birthdays_today()` — professores sempre entram; **alunos só quando notificáveis** (mesma cláusula do helper inline no `WHERE`).
  - `notify-payment-due` (`supabase/functions/notify-payment-due/index.ts`) — lê `status`/`status_financial` do aluno e, se inativo/arquivado, **pula sem marcar `due_reminder_sent_at`** (`continue` antes do `mark()`). Crítico: ao reativar, a cobrança volta a ser avisada (não ficou "queimada" como enviada).
- **UI do diretor** (`components/StudentsList.tsx`):
  - **Filtro** "Status: todos / Ativos / Inativos" (`statusFilter`, ao lado do filtro de Situação).
  - **`isInactive(s)`** = `status` na lista de inativos OU `status_financial === 'ARCHIVED'`.
  - **Badge cinza** `UserX · "INATIVO · SEM NOTIFICAÇÕES"` no card; o card inteiro fica **esmaecido** (`opacity-60 grayscale`, borda slate).
  - **Botão por aluno** (`handleToggleStatus`): `UserX` (inativar, âmbar) ↔ `UserCheck` (reativar, esmeralda), com `window.confirm` explicando que os dados são mantidos. Chama `set_student_status` e atualiza o estado local otimista.
- ⚠️ **Pegadinha:** o gating só silencia valores **explicitamente inativos** (`Inativo` / `INACTIVE` / `Inactive` / `Arquivado` / `Cancelado` / `Trancado`) ou `status_financial='ARCHIVED'`. **Nunca** silencia `'Ativo'` / `'ACTIVE'` / `null` — em produção só existem `'Ativo'` e `'ACTIVE'` (ambos ativos), então o default é "notifica". Ao adicionar uma automação nova, prefira `is_student_notifiable(uuid)` em vez de reescrever a lista (evita drift).

---

## Auditoria Determinística do Gabarito (`answer-key-audit`) ✅

> **Bug real (03/08/2026):** o quiz marcou **"am / like / am"** como resposta correta em
> *"Hi! My name ___ Ana. I ___ sports. ... I ___ from Curitiba."*, produzindo **"My name am Ana"** —
> e a própria explicação dizia `'My name is' usa 'is'`. Um aluno viu a plataforma validar um erro
> de gramática básica. **Prioridade máxima: credibilidade pedagógica.**

**Causa raiz:** `correctIndex` é **autoral do modelo**. A edge `wolfie-activity` pedia
`{prompt, options, correctIndex, explanationPt}` ao OpenRouter e gravava o gabarito em
`wolfie_activity_keys.answer_key` **sem nenhuma verificação**. Não era bug de embaralhamento nem
de mapeamento — era o modelo apontando o índice errado, com explicação certa ao lado.

**Regra de ouro: a IA PROPÕE, o código VETA.**

- **`supabase/functions/wolfie-activity/answer-key-audit.ts`** — auditoria determinística, sem modelo:
  - **Regra 1 — concordância de classe fechada.** Preenche as lacunas com CADA alternativa e checa
    pronome + cópula/auxiliar (`I am` / `he is` / `they are` / `she has` / `I do`…). Inclui a regra
    universal: **só o pronome `I` licencia `am`** — é o que reprova `My name am Ana`. Rejeita quando
    o gabarito viola E outra alternativa é limpa.
  - **Regra 2 — explicação × gabarito.** Extrai trechos entre aspas da `explanationPt` e compara o
    par (sujeito, verbo) com o que o gabarito produz. `'My name is'` + gabarito `name am` = incoerência.
    Guarda contra contraexemplo: só considera citação que já é gramatical (não dispara em "nunca diga 'he have'").
  - **Nunca "corrige" o índice.** Reprovou → a questão sai de circulação. Adivinhar gabarito seria o mesmo erro.
  - **Só rejeita com CERTEZA.** Fora do alcance das regras → `unknown` → segue o fluxo. Falso negativo é aceitável;
    falso positivo só desperdiça geração. Cada regra tem guarda: sujeito coordenado (`Ana and I are`),
    inversão (`Does he have`), subjuntivo (`If I were you`), `9 am` (horário), WH-word.

**Duas barreiras (as duas necessárias):**
1. **Geração** — `normalizeQuestions` audita cada questão; reprovada sai com `correctIndex = -1` e é
   descartada. Se sobrarem <6 questões, `normalizeGeneratedActivity` cai no **banco curado**
   (`buildContextualFallback`, em `personalization.ts`). ⚠️ Por isso o teste
   `"nenhuma questão do banco curado é reprovada"` é obrigatório: se a auditoria reprovasse o próprio
   fallback, `normalizeGeneratedActivity` recursionaria infinitamente.
2. **Conferência** — `handleCheckAnswer` re-audita o gabarito **lido do banco**. Sessões criadas ANTES
   dessa mudança têm gabarito não verificado; ali o servidor devolve `ANSWER_KEY_INVALID` (503) em vez
   de ensinar errado. Mensagem pt-BR em `src/services/wolfieActivityService.ts`.

**Bug latente corrigido junto:** `normalizeQuestions` usava `boundedStringArray()` (que **descarta**
itens vazios/não-string) e só depois lia `rawOptions[correctIndex]` — uma opção vazia vinda do modelo
**deslocava o gabarito em silêncio**. Agora a normalização preserva as posições e só filtra depois de
capturar a alternativa correta.

**O que a auditoria NÃO faz:** não prova que o gabarito está certo, só que não viola regra decidível.
Semântica, vocabulário e tempo verbal continuam por conta do modelo — por isso `q4`/`q5` de gramática
básica (`is/are/am`) são o alvo, que é onde dói na credibilidade.

**Observabilidade:** log `[wolfie-activity] gabarito reprovado na auditoria` (geração) e
`gabarito armazenado reprovado` (conferência). Grepar isso nos logs da edge mede a taxa real de erro do modelo.

**Testes:** `supabase/functions/wolfie-activity/answer-key-audit.test.ts` (12 casos, inclui o print da aluna
como regressão). Registrado em `deploy/vps/release.sh` e `release-wolfie.sh`.
⚠️ `fallbackQuiz()` em `index.ts` é **código morto** (nunca chamado) — o fallback real é
`buildContextualFallback` de `personalization.ts`. Não confie no primeiro ao mexer no banco curado.
---

## DRE Gerencial — resultado por competência ✅

> **Leia antes de mexer em `get_cashflow`, `financial_transactions` ou qualquer coisa que "lance despesa".**

**O problema que originou:** o caixa tinha **159 lançamentos, todos `ENTRADA`**. Zero saída. Nem repasse a professor, nem ferramentas, nem impostos. Sem o lado do custo não existe resultado — só faturamento.

**A armadilha que quase foi cometida:** "lançar o repasse a professores como SAÍDA no caixa". Isso **dobraria** a conta — `get_cashflow` já soma o repasse direto de `teacher_closings`. É o mesmo bug que `20260612210100_fix_cashflow_double_count.sql` matou do lado da receita.

**O problema real era REGIME, não lançamento faltando.** `get_cashflow` só reconhece o custo quando o fechamento vira `PAGO`. Julho/2026 tem R$ 2.150,00 de custo real e reporta R$ 0,00 lá; no histórico só R$ 3.519,50 de R$ 7.799,50 em fechamentos chegaram a PAGO — **55% do custo com professor nunca entrou em relatório nenhum.**

### Os dois regimes convivem, cada um no seu caminho
| Função | Pergunta que responde | Custo do professor |
|---|---|---|
| `get_cashflow(mes)` | quanto dinheiro entrou e saiu | quando o fechamento é **PAGO** |
| `dre_gerencial(mes, tenant)` | qual foi o **resultado** do mês | no mês em que a **aula aconteceu** |

`get_cashflow` foi **versionado em migration** (`20260802120000`) — vivia só no banco, mesmo drift do catálogo de nichos. Captura fiel, nada mudou de comportamento.

### Plano de contas (`dre_accounts`, global) + mapa por escola (`dre_category_map`)
- **`ledger_allowed = false`** é a trava contra dupla contagem: conta alimentada por competência (repasse 5.1.01, ajustes 5.1.02, comissões 6.1.01, indicações 6.1.02) **não aceita** lançamento do caixa. Saída que caia numa dessas é **ignorada no resultado** e vira alerta. `set_dre_category_account` e `upsert_recurring_expense` **recusam** essas contas na origem.
- **Precedência da classificação:** `financial_transactions.account_code` (lançamento sabe sua conta) → `dre_category_map` (categoria em texto livre, legado) → `6.9.99 Outras despesas`.
- ⚠️ Categoria sem mapa **nunca some** do resultado — cai em Outras despesas. Despesa esquecida infla o lucro.
- `financial_transactions.category` nasceu com duas eras para a mesma coisa (`student_tuition` 83× e `MENSALIDADE` 76×). O mapa reconcilia **sem reescrever dado histórico**.
- As linhas do DRE são agregadas **por conta**, não por natureza — senão classificar marketing, ferramentas e contabilidade continuaria mostrando um total único e o plano de contas não serviria para nada.

### Despesas recorrentes (`recurring_expenses`)
- É **molde, não saldo**. `run_recurring_expenses(mes)` materializa como SAÍDA no caixa — aí caixa e DRE veem a mesma despesa, cada um no seu regime, e o diretor corrige o mês em que o valor real veio diferente sem mexer no molde.
- Idempotência por **índice único** `(recurring_expense_id, recurring_month)`, não por `NOT EXISTS` — dois cliques simultâneos perderiam a corrida.
- ⚠️ O índice é **parcial** → o `ON CONFLICT` precisa repetir o predicado (`WHERE recurring_expense_id IS NOT NULL`), senão dá "no unique or exclusion constraint matching". Mesma pedra de `uq_bookings_no_dup_active`.
- `day_of_month` limitado a **28**: dia 29–31 não existe em todo mês.
- Cron `wisewolf-recurring-expenses` (dia 1, 06:10 UTC), antes do fechamento do professor.

### Categorizador por IA (`dre-categorize`)
- **Sugere, não grava.** O mapa decide como o resultado é lido; classificação errada gravada em silêncio é pior que sugestão recusada. O diretor aplica via `set_dre_category_account`.
- Toda sugestão é validada contra o plano antes de sair da edge — código inventado pela IA é descartado. Categoria não classificada continua pendente e o retorno diz quantas (`nao_classificadas`).
- Categoria e descrição são texto escrito por humanos no caixa = **entrada não confiável**: vão dentro de `<dados_do_caixa>` e o system prompt manda ignorar instruções que apareçam ali.

### Relatório no WhatsApp (`dre-report`)
- **Nasce desligado** (`dre_report_settings.is_active` default false, tabela vazia). Nada é enviado até o diretor configurar destino e cadência.
- **Um cron diário só** (`wisewolf-dre-report`, 11:20 UTC); quem decide "hoje envia?" é `dre_report_targets`, lendo a cadência da escola. Trocar semanal→mensal é UPDATE, não novo agendamento.
- Datas resolvidas em **America/Sao_Paulo** — o cron roda em UTC, mas "dia 1" e "segunda-feira" são do calendário do diretor.
- ⚠️ `authorizeAutomation` garante que é o cron OU um admin — **não diz qual admin**. O `tenant` do envio manual vem SEMPRE do perfil de quem chamou (exceto SUPER_ADMIN); confiar no corpo da requisição deixaria um diretor disparar no grupo de outra escola.
- Dedupe por `automation_sent` (`kind=DRE_REPORT`); envio manual usa `subject_id = <tenant>:manual` para não ser bloqueado pelo automático do mesmo dia.

**Arquivos:** `components/DreGerencialPanel.tsx` (menu Financeiro → "Resultado (DRE)"), `DreCategorizer.tsx`, `RecurringExpensesManager.tsx`, `DreReportSettings.tsx`; edges `dre-categorize`, `dre-report`. Migrations `20260802120000` a `20260802160000`.

⚠️ **Se um dia a escola quiser um ledger clássico com toda movimentação postada**, é `dre_gerencial` que define o que postar — mas aí `get_cashflow` tem de parar de ler `teacher_closings` **no mesmo commit**, senão dobra.

---

## Aula que reaparece para lançar, e o dinheiro que não bate entre telas ✅

> **Leia antes de mexer em `LessonLauncher`, `lib/pendingLessons.ts` ou em qualquer
> tela que mostre "quanto ganhei" / "quantos alunos tenho".**

**O relato (Flávio, 13/08/2026):** aulas do mês passado que ele já tinha lançado
voltaram para a tela de lançamento; o Financeiro dizia R$ 301,00 e o Dashboard
R$ 304,00; o perfil mostrava 11 alunos e ele tem 10.

### 1. A aula é (agendamento + data) — nunca só o agendamento
O `LessonLauncher` usava `b.id` como id do item. Dentro da janela de 45 dias o
MESMO agendamento semanal vira ~6 itens com o **mesmo id**: o React repete a
chave, o formulário sobrescreve os campos e o `find` do envio pega sempre o
primeiro. Medido: **78 itens na tela para 21 agendamentos** — ele preenchia 6
aulas e só 1 era lançada, as outras 5 voltavam. Hoje o ref é
`<booking>|<YYYY-MM-DD>` (`lessonRef`).

### 2. Agendamento trocado deixava a aula lançada voltar
O casamento era só por `booking_id`. Quando o aluno muda de horário, a escola
cria um agendamento novo e o antigo costuma ser **apagado** — o `class_logs`
continua apontando para o que não existe mais (na conta do Flávio: 8 logs de
julho, 40 de junho). A tela lia "nunca lançada" e reoferecia.

⚠️ **Relançar não é inofensivo:** a trava do servidor é `(booking_id, class_date)`
e **não barra agendamentos diferentes** — de propósito, porque aula de 1h partida
(16:30 + 17:00) são dois agendamentos legítimos que pagam os dois. Ou seja, a
tela deixava a mesma aula ser paga duas vezes.

A regra vive em **`lib/lessonMatching.ts`** (com teste) e consome os lançamentos
do dia em duas passadas — pela origem, depois pelo aluno. `some()` **não serve**:
sem consumir, um único log esconde as duas metades de uma aula de 1h e o
professor deixa de lançar (e de receber) a outra. Era esse o defeito espelhado em
`pendingLessons.ts`, corrigido junto.

⚠️ Só log de aula REGULAR entra na conta: reposição e experimental do mesmo aluno
no mesmo dia são **outra** aula.

### 3. Matrícula que ainda não começou não é aula a lançar
Aula anterior ao `start_date` do agendamento entrava na lista uma vez **por dia
da janela** — 72 linhas, 14 do mesmo aluno. Agora é **uma linha por
agendamento** no bloco "Ainda não começaram" (o professor precisa saber que o
aluno existe; não precisa ver 14 vezes).

Resultado no Flávio: **78 itens → 6**, e os 6 são aulas que ele de fato não
lançou (Victor Hugo, quarta 16:30, desde 08/07).

### 4. Uma conta só para aluno e para dinheiro
`aulas × hourly_rate` calculado no navegador ignora a faixa por antiguidade,
ignora override do diretor e conta aula que não paga (perfil não faturável,
experimental sem comparecimento, duplicata). Havia **três respostas** para a
mesma pergunta — Dashboard R$ 392,00 · ficha do diretor R$ 368,00 · Financeiro
R$ 375,50 — e o print do professor (R$ 304 x R$ 301) foi reproduzido exatamente.
`TeacherDashboard`, `get_teacher_overview` e `list_teachers_overview` passaram a
ler `v_payable_class_logs` / `teacher_pay_projection`.

⚠️ **Sem resposta do servidor a tela mostra "—"**, nunca um número estimado.

O "11 alunos" era o perfil **TREINAMENTO** (offboarded, não faturável) com
agendamento ativo. Quem conta é `teacher_carteira` — a mesma que destrava o
turbo. A ficha do diretor ganhou `linked_students` ao lado, para a diferença ser
visível em vez de parecer aluno sumido.

### 4b. ⚠️ `bookings.day_of_week` sem acento = agenda invisível
`sync-student-asaas` gravava `tuesday: "Terca"` e `saturday: "Sabado"` (sem
acento) ao criar a agenda na matrícula. As telas comparam com o nome que o
navegador gera (`Terça`), então **a aula nunca aparecia para lançar** — e o
professor não recebia por ela. Três agravantes:

- `dow_name_to_int` **normaliza acento**, então `teacher_pay_projection`
  CONTAVA no potencial do mês uma aula que a tela não deixava lançar;
- `uq_bookings_no_dup_active` compara texto: `'Terca' <> 'Terça'`, então o índice
  **não via a duplicata** e o horário virava dois agendamentos ativos (Gabriel e
  Milena, achados em 13/08/2026);
- quem tentava consertar pela tela criava o par com cedilha e deixava o antigo
  vivo — foi assim que os dois nasceram.

Corrigido no `dayMap`, e a comparação com o que já existe passou a **ignorar
acento e caixa** (`dayKey`) — senão o agendamento legado em "Terca" não casaria
com o "Terça" novo e a função criaria exatamente a duplicata que ela evita.

Os dois legados viraram `CANCELLED`, **não foram apagados**: um deles tinha aula
lançada apontando para ele, e `DELETE` deixaria o `class_logs` órfão — o defeito
do item 2, criado pelas próprias mãos.

**Como auditar:** `select distinct day_of_week from bookings` — qualquer valor
fora de `Segunda/Terça/Quarta/Quinta/Sexta/Sábado/Domingo` é agenda invisível.

### 5. Texto do turbo: nem valor chumbado, nem regra vencida
- A faixa de **R$ 9,50 (5º ao 9º) foi apagada com a direção em 02/08/2026**
  (`20260802110000_remove_faixa_9_50`) e três telas continuaram prometendo-a por
  11 dias. Agora o texto sai de `teacher_pay_projection.tiers` via
  **`lib/payTiers.ts`** — mexer na tabela muda a tela junto.
- O card dizia "você está há **{days_clean} dias** sem faltar": esse campo deixou
  de existir quando a apuração virou mensal, então a tela mostrava **undefined**.
  Pior — como `days_to_activate` também sumiu, o professor **bloqueado por falta**
  lia "Requisitos completos". Hoje o motivo vem de `blocked_by`.
- ~~A régua continua sendo MÊS FECHADO (13/08/2026)~~ **VENCIDO.** Desde 20/08/2026
  vale `rolling_30_days` (`teacher_turbo_on` → `teacher_turbo_status_at`; o "mês fechado"
  só vale para aula antes de 20/08, em `teacher_turbo_on_legacy_monthly`). Regra viva:
  ver a entrada de 01/12/2026 "Turbo visível ao próprio professor".

---

## Rateio do pagamento — DUAS réguas, escolhidas por quem deu a aula ✅

> **Leia antes de mexer em `payment_split_breakdown`, no aviso do grupo ou nos percentuais.**

O aviso do pagamento do Felipe (R$ 271,00, 17 aulas com a direção) escancarou a régua única:
quase tudo saía como pró-labore e **R$ 27,10 ficavam na escola**. Decisão da direção em
13/08/2026 — a régua passa a depender de **quem dá a aula**:

| Origem da aula | Dízimo | Investimento | Pró-labore | Fica na escola |
|---|---|---|---|---|
| **Direção** (👑 em `payment_split_owner_teachers`) | 10% | 10% | **80%** | 0% |
| **Professor contratado** | 10% | **70%** | **20%** | 0% |

⚠️ **Ao conferir totais do mês, separe `na_base`.** Pagamento sem aluno vinculado entra na
régua "professor" (não há aula, logo `share = 0`) com o valor cheio e dízimo ZERO. Somar o
líquido dos dois grupos faz o dízimo parecer errado — aconteceu em 13/08/2026: R$ 3.632,95 de
"base" com R$ 120,00 de dízimo, porque R$ 2.433,00 daquilo estava fora da base. A base real
era R$ 1.199,95, e 10% dela é exatamente R$ 120,00.

- **A base é o LÍQUIDO** (pagamento − salário previsto do professor), como sempre foi. Na
  régua do professor os percentuais incidem sobre o que sobra **depois** do salário dele.
- **Aluno partido entre as duas** (existe: Verônica, com Debora e Mateus) tem o líquido
  rateado **por número de aulas**, e cada parte segue a sua régua — mesmo critério do
  balancete.
- ⚠️ **`dizimo_pct`/`investimento_pct` no retorno são EFETIVOS**, não os configurados: num
  pagamento partido, repetir o configurado anunciaria "Dízimo (10%)" ao lado de um valor que
  não é 10% da base mostrada.
- **O aviso tem TRÊS linhas, não quatro** (13/08/2026): dízimo · *investimento que fica na
  escola* · pró-labore. "Investimento" e "fica na escola" eram o mesmo dinheiro em duas
  linhas, e a segunda dava sempre R$ 0,00 na régua do professor — linha zerada em todo aviso
  vira ruído. O percentual dessa linha é calculado **sobre a base real**, não copiado da
  configuração: num pagamento partido entre as duas réguas, nenhum dos percentuais
  configurados descreve o total.
- ⚠️ **A sobra é RESÍDUO** (`líquido − dízimo − investimento − pró-labore`), não um percentual
  próprio: é o que impede centavo de arredondamento de sumir ou de ser inventado.
- ⚠️ **Resíduo negativo existe e é tratado.** As três fatias são arredondadas de forma
  independente e juntas estouram a base por um centavo — agosto/2026 exibia
  "escola: −R$ 0,01". O centavo sai do **pró-labore**, nunca da escola: inflar a parte da
  empresa com arredondamento seria criar dinheiro que não existe.
- **Configurável na tela** (Financeiro → Rateio): a régua do professor tem os três campos
  próprios. `save_payment_split_settings` ganhou 3 parâmetros — a assinatura de 4 argumentos
  foi **derrubada** de propósito, senão o PostgREST teria duas candidatas e recusaria a
  chamada por ambiguidade.
- ⚠️ **O ajuste de dado (`escola_pct = 0`) é ONE-SHOT**, guardado por `schema_one_shots`. A
  migration roda a cada release: sem essa trava, todo deploy desfaria o que o diretor mudasse
  na tela, e ninguém ligaria uma coisa à outra. **Use o mesmo padrão para qualquer UPDATE de
  dado em migration.**
- O relatório do mês (`payment_split_report`) **chama** `payment_split_breakdown` por
  pagamento em vez de repetir a conta — tela e mensagem não podem divergir.
- Testes: `payment-split-notify/message.test.ts` (6 casos, com os números reais das duas
  réguas).

---

## Competência e pagamento completo (vários meses) ✅

> **Leia antes de mexer em `payment_split_breakdown`, na caixinha, em
> `teacher_payroll_reconciliation` ou em qualquer coisa que diga "mês pendente".**
> Migration `20260914100000_competencia_e_pagamento_completo`, teste
> `supabase/tests/competencia_e_pagamento_completo.sql`.

- **Competência = mês do VENCIMENTO** (`private.payment_competencia_of`). A caixinha
  (`professores[].custo`) usa a agenda do mês da fatura; o caixa (`get_cashflow`,
  DRE, "recebido" do relatório) continua pelo mês em que o dinheiro entrou.
  Medido em 14/09/2026: fatura de vencimento 05/08 paga no cartão e creditada em
  08/09 avisou a agenda de setembro (18 aulas, R$ 144); pela competência são 17
  aulas, R$ 136 — exatamente a folha de agosto daquele aluno.
- **Taxa de matrícula não gera caixinha** (`private.payment_is_enrollment_fee`:
  `payment_type = 'ENROLLMENT'` ou descrição "(Taxa de) matrícula"). ⚠️ "Taxa de
  cancelamento" existe na base e NÃO é matrícula.
- **Pagamento completo** vive em `student_payment_allocations` (escrita só por RPC):
  `register_prepayment(pagamento, 1º mês, N, 'MENSAL'|'LEGADO')`,
  `register_external_prepayment` (recebido por fora: só parcelas, sem lançar caixa) e
  `cancel_prepayment` (marca `CANCELLED`, nunca apaga; registrar de novo reaproveita
  as linhas pelo unique `(payment_id, competencia)`).
  - **MENSAL**: 1/N por mês com centavos exatos; o aviso do recebimento rateia só a
    1ª parcela e diz `recebido_total`, `parcela` e `reservado`; a parcela k sai por
    `payment_split_installment` e entra no `payment_split_report` do mês dela.
  - ⚠️ **MENSAL é recusado depois que o aviso do valor cheio saiu** — ratear de novo
    dobraria o dízimo. Aí o registro é **LEGADO** (só cobre os meses).
  - Um mês não é coberto duas vezes: índice único parcial `(student_id, competencia)
    where status = 'ACTIVE'`.
- **Mês coberto não é pendência (D3)**: fechamento mensal (`SETTLED`; com boleto vivo
  no mesmo mês vira `REVIEW` — é cobrança em dobro), régua de cobrança e suspensão
  (`mes_coberto_por_pagamento_completo` em `student_payment_provider_block_reason`,
  DEPOIS das regras do Asaas), `gestao_financial_context`, Fluxo de Caixa
  (`get_cashflow_unchecked` — os dois se espelham de propósito), resumo semanal,
  `alunos_sem_assinatura` e `financial_reconciliation`.
- **Fechamento da caixinha (D2)**: `caixinha_fechamento(mes, tenant)` compara a
  caixinha **AVISADA** (snapshot congelado em `management_payment_notification_outbox`)
  com a folha, por professor contratado: completar/devolver e o motivo por aluno. O
  painel Caixinha × Folha lê a MESMA conta — ele recalculava com a agenda de hoje.
  Motivos novos: `SEM_AVISO` (sem snapshot; recalculado), `PREPAGO_SEM_RESERVA`
  (LEGADO não separou nada no mês) e `AVISO_DE_OUTRO_MES` (aviso da regra antiga, que
  usou a agenda do mês do caixa). Agosto/2026: folha R$ 2.732 × caixinha R$ 1.936
  (R$ 1.600 sem aviso — os avisos de agosto são quase todos anteriores ao outbox).
- ⚠️ **Teste SQL: um SELECT não enxerga o que as funções chamadas por ele gravaram.**
  `cancel_prepayment(...)` e `select count(*)` na mesma asserção falham com a função
  certa (o snapshot é o do início do statement). Grave num statement, confira no
  seguinte.
- ⚠️ `current_setting('request.jwt.claims', true)::json` quebra com claim vazia — `''`
  fica na sessão depois de um `SET LOCAL`. Use `nullif(btrim(...), '')`.
- ⚠️ A regra nova muda o `snapshot_hash` do fechamento mensal (custo por competência e
  chaves novas no caixa). Em 14/09/2026 nenhum fechamento tinha sido enviado; se um
  já tivesse saído, o próximo refresh marcaria `REVIEW`
  (`source_changed_after_monthly_close`).
- **Ainda não feito:** envio do fechamento da caixinha no grupo da Gestão no dia 1º
  (edge + cron), aviso no grupo de cada parcela k, tela para registrar/cancelar
  pagamento completo, cobertura em `list_students_overview`,
  `recompute_student_financial_status…` e `generate_monthly_student_payments`, e
  cancelar no Asaas a cobrança do mês coberto.

---

## Conciliação do caixa Asaas — uma resposta só para "quanto entrou" ✅

> **Leia antes de mexer em `ledger_on_payment_received`, `reconcile-ledger` ou em
> qualquer coisa que datar lançamento.** Conserto de 25/08/2026, cinco releases.

**O problema:** duas telas somavam receita de fontes diferentes e divergiam TODO
mês. Julho: Fluxo de Caixa e DRE diziam R$ 6.840,69; Dashboard e Relatório
Financeiro diziam R$ 9.075,59. A soma do ano quase fechava (−R$ 507,20) porque os
erros se cancelavam — o que engana, porque é o mês que se usa para decidir.

**Causa raiz:** `student_payments.paid_at` estava NULL em **186 de 186**
pagamentos pagos. O webhook grava `payment_date` e nunca `paid_at`, e o trigger
usava `occurred_at = coalesce(NEW.paid_at, now())` — ou seja, sempre `now()`.

### As três regras que não podem divergir

| Onde | Conjunto de status |
|---|---|
| trigger `ledger_on_payment_received` | `RECEIVED` + `RECEIVED_IN_CASH` |
| `get_cashflow` / `dre_gerencial` | `RECEIVED` + `RECEIVED_IN_CASH` |
| edge `reconcile-ledger` | `RECEIVED` + `RECEIVED_IN_CASH` |

⚠️ **`CONFIRMED` está fora de propósito.** Na Asaas é pagamento reconhecido e
ainda não liquidado, e o painel de caixa nunca o contou. Cartão confirmado vira
`RECEIVED` na liquidação e o lançamento nasce ali (medido: 2 dos 4 cartões da base
já fizeram essa transição). Se mexer no conjunto, **mexa nos três lugares** — foi
exatamente essa divergência que sobrou no primeiro conserto e precisou de outro
deploy.

### Regime de data
- `paid_at` virou responsabilidade do **banco** (`trg_student_payment_paid_at`),
  não do webhook: vale para qualquer escritor.
- ⚠️ **Meio-dia, não meia-noite.** O banco roda em UTC e a escola pensa em BRT;
  meia-noite UTC é 21:00 do dia anterior em Brasília, e um pagamento do dia 1º
  trocaria de mês em qualquer leitura com fuso local.
- A cadeia de competência é `coalesce(paid_at, payment_date, due_date)` nos três
  lugares. `now()` só como última rede.

### Estorno remove o lançamento
O gatilho não é lista de evento, é **"o dinheiro deixou de ser recebido"** — os 15
`CANCELLED` da base provam que existem caminhos além do webhook. O lançamento é
APAGADO (o índice `uq_financial_transactions_student_payment` garante uma linha por
pagamento, então se o dinheiro voltar o ramo de entrada recria com a data certa) e
o rastro fica em `reconciliation_issues` (`kind = PAYMENT_REVERSED`).

⚠️ `reconciliation_issues.tenant_id` é **NOT NULL** — pagamento sem escola vai para
o tenant `master`. Inserir `null` ali falha **em silêncio** (o supabase-js devolve
erro em vez de lançar).

### Pegadinhas medidas
- ⚠️ **`ledger_entry_created` mente.** O trigger cria o lançamento e não marca a
  flag; só o `reconcile-ledger` marca. Medido: 96 pagos com a flag em `false`, 69
  deles já com lançamento. Para saber o que falta conciliar use `NOT EXISTS` contra
  `financial_transactions`, nunca a flag.
- ⚠️ O `reconcile-ledger` inseria `amount_cents` **sem `amount`**, que é `NOT NULL`
  — todo insert morria. Era o único caminho de conserto dos 27 pagamentos sem
  lançamento (R$ 9.390,00) e estava morto. Hoje um trigger BEFORE deriva um do
  outro (`trg_sync_financial_amounts`); no Postgres o `NOT NULL` é checado DEPOIS
  dos triggers BEFORE, e é isso que salva quem insere só um dos lados.
- ⚠️ **Resíduo legítimo, não erro:** jan/fev carregam R$ 6.277,80 em lançamentos
  órfãos anteriores ao trigger, apontando para `pay_` que não existem mais.
  Decisão da direção em 25/08/2026: **ficam como estão.** De março em diante as
  duas fontes batem exato — divergência a partir de março é regressão de verdade.

---

## Balancete por Professor e gasto de anúncio ✅

**Balancete** (`balancete_professores`, menu Financeiro → "Balancete por Prof"): abre o custo com professor por natureza e mostra o lucro por cabeça. O custo NÃO é recalculado — sai de `v_payable_class_logs`, a mesma fonte da folha e do DRE; o que a função faz é **decompor**.

- **Decomposição**: `custo_base` = aulas × valor da faixa 1 (lido de `teacher_pay_tiers`, **nunca chumbado**), e tudo acima disso separado por motivo. A ordem da classificação espelha o `COALESCE` de `rate_efetivo` na view — **override primeiro**, depois o 16,00 de quem MINISTRA treinamento, e só então a faixa por carteira. Inverter faria um override de 10,50 ser lido como turbo.
- ⚠️ **Receita rateada.** `director_teacher_margin` junta a receita INTEIRA do aluno em cada linha professor×aluno — aluno com dois professores aparece com a mensalidade cheia nos dois e o lucro de ambos sai inflado (1 caso em julho/2026, 7 no histórico). O balancete rateia pelo número de aulas.
- ⚠️ **Receita não atribuível vai numa linha própria**, nunca some nem é diluída: pagamento sem `student_id` (R$ 2.365,00 em julho/2026, 8 pagamentos) e aluno que pagou sem ter aula no mês. Descartar faria o balancete não fechar com o DRE; diluir inventaria lucro.
- ⚠️ **A expressão de receita é IDÊNTICA à de `dre_gerencial`** (status `RECEIVED`/`RECEIVED_IN_CASH`, escopo por `student_payments.tenant_id`, data por `COALESCE(paid_at, payment_date, due_date)`). `director_teacher_margin` usa outra (aceita `CONFIRMED`/`PAID` e escopo pelo tenant do PERFIL) — por isso os dois não batem. Não "melhore" um lado só.

**Gasto de anúncio** (`post_ad_spend` → conta 6.1.03 Marketing): gasto de mês em curso **cresce**; reimportar não é duplicata. Por isso a chave `(tenant, origem, conta, período)` faz a segunda importação **atualizar** o lançamento, não criar outro. Controle em `ad_spend_imports`.

⚠️ **Limite de escopo honesto:** o MCP de anúncios roda na **sessão do agente**, não dentro do produto — a VPS não tem token do Meta nem chama MCP. `post_ad_spend` é a porta de entrada; quem lê a conta e chama é um agente. Automação de verdade exigiria token próprio + edge + cron.

---

## Assistente de Gestão no grupo de WhatsApp ✅

Grupo da direção vira um gerente a quem se pergunta. Entrada: `whatsapp-inbound`, que **sempre descartou mensagem de grupo** (`if (!remoteJid.endsWith("@s.whatsapp.net")) continue`) — agora há um desvio antes dessa linha, e só para o grupo autorizado.

**Três travas, nesta ordem, antes de qualquer coisa cara:**
1. **Gatilho** — a mensagem precisa começar com `Wolfie`, `gerente` ou `/`. Grupo é conversa entre pessoas; responder a tudo seria insuportável e caro.
2. **Grupo autorizado** — o JID tem de ser exatamente `dre_report_settings.destino` daquele tenant, com `is_active`. ⚠️ **Não existe lista paralela de grupos permitidos** — é o mesmo grupo que já recebe o relatório, configurado na tela. Duas listas sairiam de sincronia.
3. **Dedup** — `wa_inbound_seen` (PK `msg_id`), a mesma trava atômica do 1:1.

Mais teto de **20 respostas/hora por grupo** (`ai_wa_messages`): erro de configuração ou brincadeira não vira conta de IA.

⚠️ **Grupo não autorizado é ignorado em SILÊNCIO.** Responder "sem permissão" confirmaria que existe um assistente ali para quem tiver o link.

⚠️ **Sem laço de resposta:** o webhook já descarta `fromMe` de grupo, então a própria resposta do bot não se realimenta.

### `gestao_snapshot(mes, tenant)` — a base factual
O assistente **não consulta o banco livremente e não tem tool-calling**. Recebe um retrato pronto e responde em cima dele:
- Uma IA que monta a própria query **decide sozinha o que é "receita"** — exatamente o que este projeto passou a semana consertando. Aqui a definição continua sendo a das RPCs (`dre_gerencial`, `balancete_professores`), uma só.
- O tenant é resolvido **no servidor**; não existe caminho para a pergunta alcançar outra escola.
- Custo e latência previsíveis: uma chamada.

Preço conhecido: **o que não estiver no snapshot, o assistente não sabe** — e o prompt manda dizer que não sabe em vez de inventar. Payload ~6 KB (resultado do mês corrente e do fechado, professores, pendências, inadimplência, MEI).

⚠️ O snapshot usa o **mês FECHADO** para "como fomos": o corrente está pela metade e induz conclusão errada numa comparação direta.

⚠️ A pergunta vem de um grupo de WhatsApp = **entrada não confiável**: vai dentro de `<pergunta>` e o system prompt manda tratar como dado, recusar pedido de ignorar regras, de revelar o prompt ou de agir no sistema (o assistente não executa nada — só informa em que tela se faz).

⚠️ **Privacidade:** todo mundo no grupo passa a ver faturamento, margem e quanto cada professor recebe. Conferir participantes antes de ativar. A API devolve os participantes como `@lid`, então **não dá para identificá-los pelo servidor**.

---

## Os três agentes de WhatsApp (`whatsapp-inbound`) ✅

> **Uma function, três agentes, roteamento por identidade do telefone.** A ordem do
> roteamento importa e não é arbitrária: candidato → aluno contratado → lead.

| Agente | Quem atende | Onde mora |
|---|---|---|
| **Bia (SDR)** | quem não é candidato nem aluno = lead | `handleSDR` |
| **Michelle (RH)** | telefone casa com `job_applications` | `handleRita` + `triagem.ts` |
| **Atendimento ao aluno** | telefone casa com `profiles` de STUDENT com `contract_accepted` | rota `support` |

- ⚠️ **O aluno contratado NÃO fala com IA.** A resposta é um recado curto que confirma
  recebimento e encaminha a humano — e **não pode encostar** em matrícula, pagamento,
  contrato ou cobrança. A versão antiga dizia "não precisa preencher nada de matrícula
  novamente" e, para quem perguntava a chave PIX ou avisava que não pagou, isso lia como
  "está tudo certo, não precisa pagar". Aconteceu 12 vezes com 8 alunas (07/08/2026).
- ⚠️ **O aviso ao humano fica FORA do dedupe da resposta automática.** Silenciar a resposta
  é economia de ruído; silenciar o encaminhamento é perder o atendimento.

### Handoff humano tem validade e volta atrás

Medido em 09/08/2026: a Michelle recebeu **132 mensagens em 30 dias e respondeu 12**. As
outras 120 saíram como `skipped: human_handoff`. 26 das 67 candidaturas e 34 dos 103 leads
estavam com `ai_handoff = true`.

O handoff foi desenhado para "a IA sai de cena NESTA conversa" quando um humano responde
manualmente pela instância central. Só que era **booleano e sem volta**: uma única resposta
manual calava a IA naquele contato **para sempre**, sem expiração, botão ou aviso. A base foi
emudecendo em silêncio.

- `ai_handoff_at` (migration `20260809130000_handoff_da_ia_tem_validade`) carimba **quando** o
  humano assumiu, para o inbound perguntar "isto ainda é um atendimento humano vivo?" em vez
  de "alguém já respondeu aqui alguma vez na história?".
- ✅ **Desde 13/08/2026 a expiração vale nos DOIS caminhos.** Ela nasceu só no reativo (o
  contato escreveu de novo), e a prospecção ativa seguiu exigindo `ai_handoff = false` **sem
  prazo** — o mesmo defeito, um andar abaixo. Medido antes da mudança: **28 dos 47 leads
  `CONTACTED` estavam nesse limbo** e 73 leads nunca tinham recebido follow-up. Depois de 72h
  em silêncio, "um humano assumiu" só significa "ninguém está cuidando deste lead".
  A regra virou `handoffAtivo` em **`_shared/lead-contact.ts`**, usada pelo `whatsapp-inbound`
  e pelo `sdr-followups` — duas cópias divergiriam no primeiro ajuste.
- ⚠️ **O backfill usa a ÚLTIMA mensagem trocada, não `now()`.** Carimbar `now()` prorrogaria o
  silêncio por mais uma janela inteira — exatamente o problema que a migration existe para
  acabar.
- RPC `set_ai_handoff(p_kind, p_id, p_handoff)` devolve o contato à IA (ou tira) pela tela.
  Escrita fechada numa RPC estreita em vez de policy de update ampla nas duas tabelas.

### Experimental sem professor não pode virar silêncio ✅

Medido em 13/08/2026: de 125 experimentais da história, **69 expiraram sem nenhum professor
aceitar (55%)**. O lead tinha ouvido *"vou verificar o professor e já te confirmo"* — e depois
disso **18 ficaram em silêncio total** e **16 tiveram que cobrar** (a mensagem seguinte foi
deles). O `funnel-sweeper` avisava o diretor aos 60 min e marcava `LOST` em 48h, mas **nunca
falava com quem pediu a aula**.

A varredura **C2) LEAD ÓRFÃO** fecha o circuito: quem ficou sem professor recebe as
alternativas reais da grade (`pickAlternatives`, o mesmo cálculo que a atendente usa).

- ⚠️ **Roda separada do momento da expiração.** Expirar às 3h e mandar mensagem na hora seria
  pior que não mandar; a oportunidade é varrida no horário comercial seguinte, com
  idempotência por `automation_sent (TRIAL_NO_TEACHER)` — um único toque por experimental.
- ⚠️ **Janela de 3 dias.** Sem ela, a primeira execução dispararia para os 69 do histórico.
- ⚠️ **Não fala com quem já tem aula.** Pula quando a oportunidade tem `lost_reason` (foi
  substituída porque o próprio aluno remarcou) e quando existe outra experimental `CLAIMED`
  para o mesmo telefone. Dizer "não achei professor" a quem tem aula marcada derruba a aula.
- Trava comercial (virou aluno), telefone de candidato e teto diário de 15 valem aqui como em
  todo contato de venda — o número da escola já foi restringido uma vez.
- **A atendente agora DÁ PRAZO** ("te confirmo hoje mesmo; se ninguém puder, eu te aviso e
  ofereço outros horários"). A promessa só é honesta porque esta varredura existe — mudar uma
  sem a outra volta a criar lead esperando retorno que não vem.

### ⚠️ Instância inexistente derruba TODO envio do tenant — em silêncio

Investigando por que um follow-up falhava (13/08/2026), a causa não era o número: a Evolution
respondia **404 `The "prof-diretornovo-7w8c" instance does not exist`**. Essa instância estava
em **três perfis** — `master`, `royal-british` e `wise-wolf-school` —, então **todo envio
automático desses tenants falhava desde sempre**, incluindo os 10 leads da Royal British.

- Os três campos foram **limpos** (`whatsapp_instance = null`): sem instância, as automações
  **pulam** o tenant em vez de tentar e falhar. Reversível — basta reconectar pela tela
  "WhatsApp (Conexão)".
- ⚠️ **Nome de instância no perfil não é validado contra a Evolution.** Antes de investigar
  "por que a mensagem não chegou", confira:
  `curl -s https://api.2b.app.br/instance/fetchInstances -H "apikey: $KEY"` e compare com
  `select distinct whatsapp_instance from profiles where whatsapp_instance is not null`.
- Foi o log do motivo da recusa (abaixo) que revelou isto em 30 segundos. Sem ele, a
  investigação passou por duas hipóteses erradas (9º dígito e campo `lid`).

### Envio no chute falha em SILÊNCIO — resolva o JID antes ✅

DDD antigo costuma estar registrado no WhatsApp **sem o 9º dígito**. Mandar para o número
como está no cadastro não bate com o JID real e a mensagem **nunca chega — com a Evolution
respondendo 200/PENDING**, então o envio parece ter dado certo.

O `funnel-sweeper` já resolvia o JID; `sdr-followups` e `whatsapp-inbound` não — três cópias,
uma com comportamento diferente. Unificadas em 13/08/2026.

⚠️ **A suspeita que originou isto foi MEDIDA E NÃO SE CONFIRMOU.** O gatilho foi o follow-up
da lead Cléria (`553399975104`, 12 dígitos) falhar na primeira rodada da prospecção
reativada. Consultando `chat/whatsappNumbers`, os **9 leads de 12 dígitos resolvem para o
MESMO número** — existem assim mesmo no WhatsApp. Logo, o 9º dígito **não explica** aquela
falha, que segue sem causa conhecida. O valor da unificação é consistência e cobrir o caso
quando ele aparecer; **não conte isto como correção de entrega.** Antes de culpar o 9º
dígito, consulte o endpoint e confirme.

- Envio e resolução vivem em **`_shared/evolution-send.ts`**, usado pelos três.
- ⚠️ **Falha ao resolver NÃO cancela o envio** — cai no número original. A resolução melhora o
  acerto; exigir que ela funcione transformaria instabilidade da Evolution em mensagem não
  enviada.
- ⚠️ **Grupo (`@g.us`) e JID pronto pulam a consulta**: o endpoint responde para NÚMERO, e uma
  chamada extra por mensagem de grupo só adiciona latência a cada disparo.
- **Recusa da Evolution agora diz o motivo** (`console.warn "[evolution] envio recusado"` com
  status e corpo). Sem isso, envio recusado virava só um `false` e não dava para distinguir
  limite de sessão caída — exatamente o beco em que a falha da Cléria parou.
  Diagnóstico: `ssh wisewolf-vps 'docker logs supabase-edge-functions --since 1h | grep evolution'`.
- Testes com `fetch` dublado em `_shared/evolution-send.test.ts` (8 casos).

### ⚠️ Aluno matriculado recebendo oferta de experimental — a trava de sósia

Aconteceu em 13/08/2026: a aluna **Penha Vilani** (matriculada, contrato aceito) recebeu
*"ainda tem interesse na aula experimental?"*. O CRM tinha **"Penha Valani"** com telefone
`27 999247902` contra `27 99924792` no cadastro dela — **um dígito de diferença**. Para o
casamento por telefone eram dois estranhos; para quem recebeu, foi a escola perguntando se
ela quer conhecer a escola em que estuda.

- A supressão comercial casava lead↔aluno **só por telefone/e-mail**. Agora, quando esse
  caminho não acha ninguém, entra `provavelSosiaDeAluno`: **nome quase idêntico (distância
  ≤ 2) + MESMO DDD + mesma escola ⇒ não manda venda**.
- ⚠️ **Ela BLOQUEIA, não vincula** (`studentId` volta nulo). Vincular cadastro por semelhança
  de nome mexeria em cobrança a partir de um palpite; recusar uma mensagem de venda, no pior
  caso, custa um lead não prospectado — e isso um humano conserta em dez segundos.
- ⚠️ Nome com menos de 6 letras fica fora da regra, senão "Ana" bloquearia "Ane".
- **Auditoria para achar os próximos** (leads que são alunos com telefone divergente):
  `levenshtein` sobre nome normalizado + mesmo tenant, filtrando quem já casa por telefone.
  Rodada em 13/08/2026: só a Penha entre os registros reais.
- ⚠️ A trava não conserta o cadastro duplicado — ela só impede a mensagem. **Quem reconcilia
  os dois telefones é gente**, e enquanto não reconciliar o lead segue no CRM como pessoa
  separada.

### ⚠️ Quem é "aluno" para a trava comercial (auditoria de 13/08/2026)

A supressão de venda considerava aluno quem tem `contract_accepted = true` **ou** contrato
`ACTIVE/PAUSED` em `student_contracts`. Só que **`student_contracts` está VAZIA** (0 linhas) —
esse ramo é código morto —, e a auditoria achou **8 alunos ativos e pagantes com
`contract_accepted = false`** (matrícula antiga, feita na mão). Para o robô, oito clientes não
eram alunos. Nenhum estava no CRM naquele dia, então nada foi enviado: **foi sorte, não
desenho.**

- Agora vale também a ATIVIDADE: aula `SCHEDULED` na agenda ou pagamento `RECEIVED`
  (`facts.studentsWithActivity`, motivo `aluno_em_atividade`). Papelada atrasada não devolve
  ninguém para o funil de venda.
- A trava de sósia passou a considerar esses alunos também.
- ⚠️ **Não conserte isso marcando `contract_accepted = true` na mão** para os 8: a flag
  significa "aceitou o contrato no sistema", e forçá-la inventaria um aceite que não houve —
  o mesmo erro do 1969 abaixo, só que em documento.

### ⚠️ 31/12/1969 na tela de contratos — `new Date(null)` é o epoch

A coluna "Matrícula" imprimia **31/12/1969** para 13 alunos: são os migrados em fev/2026, com
contrato marcado como aceito e **`accepted_at` nulo** (nunca assinaram digitalmente — o nulo
ali é honesto). `new Date(null)` é o epoch, que em Brasília cai em 31/12/1969.

- Use **`formatSignatureDate`** (`lib/contractDates.ts`) para EXIBIR: devolve "—" para nulo,
  data inválida e epoch exato.
- ⚠️ **Não use `contractReferenceDate` numa tela.** Ela cai para "hoje" de propósito, porque o
  documento precisa de vigência válida; numa lista isso viraria "matriculado hoje" para quem
  nunca assinou — mentira pior que o buraco.
- O mesmo helper já tinha nascido de um caso irmão: contrato impresso com
  "Vigência: 10/01/1970 a 10/01/1971".

**Outros números da auditoria de contratos (55 alunos na tela):** 39 com contrato aceito, dos
quais **33 sem assinatura nenhuma** registrada; 16 sem contrato aceito, **8 deles com aula ou
pagamento**; 7 com `accepted_at` ANTERIOR ao `contract_sent_at` (ordem impossível, provável
reenvio que recarimbou o envio); 7 aceitos sem dia de vencimento; 3 sem CPF.

### ⚠️ Aluno em rajada NÃO é aluno sem resposta

Uma auditoria de 13/08/2026 apontou "34 de 47 mensagens de aluno sem resposta (72%)" e quase
virou mudança na janela de dedupe do atendimento. **A medição estava mal recortada.** Abrindo
o intervalo entre mensagens do mesmo aluno em 60 dias: **32 são rajada (<15 min)** — a pessoa
mandando 3-4 mensagens seguidas na mesma conversa —, 9 são a primeira da conversa, e só
**3 chegaram mais de 4h depois**. Responder cada mensagem de uma rajada com o mesmo recado
automático é pior que não responder.

A janela de 4h fica como está. Antes de mexer nela, refaça esse recorte: o número de
"mensagens sem resposta" sozinho não distingue silêncio de bom senso.

### `outbox_messages` está APOSENTADA — não religue o cron sem ler isto

Medido em 13/08/2026: **12 mensagens `PENDING` desde MAIO** — convites de experimental para o
grupo dos professores ("EXPERIMENTAL — 02/05/2026 às 19:00", com link de vaga que não existe
mais). Não há cron chamando `process-outbox`, e **nenhum código escreve mais nessa fila**: o
broadcast passou a enviar direto.

- ✅ O worker ganhou **validade (`MAX_AGE_MS`, 2h)**: mensagem vencida vai para a **DLQ com o
  motivo, sem ser enviada**. O risco nunca foi o passado parado — era alguém religar o cron e
  a escola inteira receber convite de três meses atrás.
- ⚠️ Se um dia a fila voltar a ser usada para algo que tolera atraso longo, **esse teto tem de
  ser revisto junto**. Não é constante inofensiva.
- As 12 antigas foram marcadas `DLQ` (motivo registrado), não apagadas nem enviadas.

### A etapa da triagem é decidida no SERVIDOR, não pelo modelo

Medido em 09/08/2026: **67 candidaturas, 3 triagens concluídas (4,5%)**. O roteiro de 10
etapas vivia inteiro num system prompt de ~2.500 tokens, e o modelo tinha de reconstruir a
cada mensagem em que ponto estava, lendo o JSON de respostas já coletadas.

**Modelo bom em conversa não é bom em contabilidade de estado.** Hoje `triagem.ts` faz a
parte determinística — qual é a próxima pergunta, o que já foi respondido, quando acabou — e
o modelo recebe **uma etapa por vez**, para fazer só o que faz bem: virar aquela pergunta
numa frase humana que reage ao que a pessoa acabou de dizer.

- `done` deixou de ser opinião do modelo e virou **contagem de campos**.
- `mergeRespostas` descarta chave inventada e **não sobrescreve resposta já dada**.
- Pular ou repetir etapa deixou de ser possível **por construção**.
- Log de progresso por etapa: sem ele não dá para saber onde as triagens morrem — e era esse
  o ponto cego.
- ⚠️ Os números de remuneração nos blocos são **comerciais**. Não invente nem arredonde ao
  editar `ETAPAS`.
- Testes: `supabase/functions/whatsapp-inbound/triagem.test.ts` (24 casos).

### Renovação assinada por aluno SUSPENSO — o caso da Bianca (17/09/2026) ✅

Ela assinou a renovação (5x R$ 377 → 3x R$ 261) estando suspensa, com a assinatura antiga
já apagada na Asaas. Quatro travas em cadeia, todas "fail-closed" e nenhuma pensada para
renovação com mudança de plano:

1. **`student-renewal-billing` (CREATE_NEW)** exigia a assinatura antiga viva, com o MESMO
   valor: 404/valor diferente → `REVIEW source_subscription_changed`. Hoje: antiga ausente
   (404) ou encerrada (EXPIRED/INACTIVE/deleted) libera; só antiga ATIVA barra
   (`source_subscription_still_active`). Valor e forma de pagamento vêm da oferta.
2. **`asaas-mutation-guard`** só conhecia `<studentId>` e `enrollment:<oferta>:<fim>`; a
   renovação cria `renewal:<oferta>:subscription` → `ASAAS_IDENTITY_MISMATCH` na reativação
   e em qualquer mutação futura. Hoje: kind `RENEWAL`, provado por
   `student_course_renewal_binding(p_offer)` (migration `20260917150000`).
3. **`apply_active_student_payment_event`** (RPC) rejeitava a mesma referência
   (`reference_mismatch` → TRIAGE). Cópia integral com o ramo novo em `20260917160000`.
4. **Deadlock**: a reativação oficial exige a cobrança no ledger local
   (`SUBSCRIPTION_PAYMENT_PROVIDER_ONLY`), e o ledger só aceita cobrança de aluno ATIVO
   (`student_lifecycle_or_binding_changed`). Resolvido na mão: `profiles` → ativo (sem
   operação em voo, o guard deixa), o trigger `apply_pending_renewal_schedule_on_reactivation`
   criou a agenda, e os 4 eventos da inbox foram reenfileirados (`status='RETRY'`).
   ✅ **Fechado no mesmo dia** (migration `20260917170000`): na reativação pelo painel, se a
   assinatura do perfil foi criada por renovação SIGNED+SYNCED
   (`student_course_renewal_binding_for_subscription`), a conferência do ledger TOLERA a
   cobrança que só existe no provedor; depois do `finalize`, os eventos em TRIAGE daquela
   assinatura voltam para o worker (`requeue_asaas_inbox_events_for_renewal_subscription`) e
   entram pelo caminho normal. Nada é inserido na mão em `student_payments`.
- `SUBSCRIPTION_CREATED` da renovação fica em TRIAGE (`student_subscription_operation_
  unresolved`): o vínculo já foi gravado pelo `finish … SYNCED`; é ruído, não perda.

### Inbox do WhatsApp: áudio e foto abrem na plataforma ✅

A inbox guarda só texto e tipo (`whatsapp_messages.message_type`); o arquivo fica no
provedor. Botão **Ouvir áudio / Ver foto / Abrir documento** na bolha
(`MediaAttachment`, `components/WhatsappInbox.tsx`) busca sob demanda pela ação
`inbox/media` do `whatsapp-evolution-proxy` (`chat/getBase64FromMediaMessage`, o mesmo
endpoint que o bot usa para transcrever), validando conversa + instância + escola e o
tipo da mensagem; teto de 12 MB de base64. ⚠️ Mensagem antiga pode não ter mais mídia
no provedor — a resposta é "não está mais disponível", não erro de sistema.

### Acompanhamento de aluno e professor — a manutenção de conversa ✅

> Migration `20260917180000`, edge `care-sweeper` (cron `wisewolf-care-sweeper`, 15 min),
> agente `care` no `whatsapp-inbound`. Decisão da direção em 17/09/2026.

**Medido antes:** 82 faltas de aluno em 30 dias (18%), 15 alunos com 2+ faltas, **55
reposições abertas, todas sem data**; a confirmação de presença tinha 796 aulas sem
resposta. O aluno faltava, ganhava o direito, e ninguém corria atrás.

- **Sinais, não calendário.** `care_due_absence_followups` (faltou ontem → "sentimos sua
  falta" + direito + horários livres do professor), `care_due_weekly_checkins` (sexta
  15–19h, só quem teve aula), `care_due_monthly_checkins` (a cada 30 dias, 2 por rodada
  para não sair em rajada), `care_due_teacher_touchpoints` (aluno que não respondeu →
  professor cobra comparecimento com texto pronto; 2+ faltas SEM cobertura → política de
  remarcação; check-in mensal). Cada toque é uma linha em `care_touchpoints`
  (idempotente por assunto+tipo+referência; marca antes do envio, apaga se falhar).
- **Aluno matriculado fala com a IA SÓ aqui** (`handleCareStudent`), e a IA **nunca** fala
  de cobrança/contrato/valor — `isMoneyOrContractTopic` manda para gente antes da IA.
  Sentimento negativo ou pedido que só a coordenação decide → `HANDOFF` + aviso ao
  diretor. Horário escolhido da lista (ou "quinta às 19h") marca a reposição na hora
  (`care_set_reschedule_slot`, só na grade livre do professor) e avisa a professora.
- **4 reposições por direito no mês** (era 5): patch por âncora no
  `private.log_teacher_classes_engine`; da 5ª em diante não nasce reposição automática —
  é combinação, sem obrigação. A regra está na tela do aluno (`StudentSchedule`, tour
  `2026-09-17-faltas-e-reposicoes`) e nos guias do professor.
- ⚠️ Falta do professor COM cobertura confirmada não conta para a política — quem avisou e
  teve a aula coberta fez o certo.
- Professor respondendo a um toque: sem IA — registra no toque e encaminha à coordenação.
- Desligar por escola: `tenants.ai_team_config.care = false` (ou `.care.enabled = false`).

### Central de Ajuda do professor + Planner IA vivo de novo ✅

- **Central de Ajuda** (`components/TeacherSupportCenter.tsx`, botão flutuante "Ajuda" em toda
  tela do professor): guias em `lib/teacherSupportGuides.ts` — o que fazer em cada situação,
  com a mensagem exata para o WhatsApp da escola ("Não vou conseguir dar aula hoje" → o bot
  de ausência) e botões que agem (wa.me com texto pronto; navegar para a tela). Contatos vêm
  de `teacher_support_contacts()` (migration `20260917140000`): o WhatsApp da escola é o
  telefone do perfil SCHOOL_ADMIN dono da instância central (conferido contra o `sender` dos
  webhooks), a coordenação vem de `tenants.school_info`. ⚠️ Os números dos guias (5
  reposições/mês, R$ 16 do treinamento, 40 min da confirmação) são regra do produto — mudou
  no banco, mude no guia. Teste garante que toda ação de navegação existe no menu do professor.
- **Planner IA estava morto no ar**: 25 s de timeout por chamada para um JSON estrito de até
  7.000 tokens — 504 em toda geração; **zero planos salvos na história** (medido em
  17/09/2026 como o Flávio, dentro da VPS). Agora orçamento único de 135 s por geração
  (`PLANNER_TOTAL_BUDGET_MS`; worker e Kong dão 150 s), primeira tentativa até 100 s, retry
  com o que sobrar. Medido depois: 20 s, plano completo.
- **"Planejar" em Aulas de Hoje** (`data-tour="lesson-plan-ai"`): manda o professor ao Planner
  já com o aluno e o objetivo (`lib/plannerIntent.ts`, sessionStorage consumido uma vez).
- ⚠️ **`tenants.domain` não é o portal.** A tela de configuração grava
  `<slug>.wisewolflanguage.com.br` (`update_tenant_settings`), e "wisewolf.wisewolflanguage.
  com.br" não existe no DNS — em 17/09 o link de renovação da Bianca saiu nesse host e ela
  respondeu "esse link não funciona". `resolveTenantCommunicationIdentity` agora só deixa
  domínio próprio VERIFICADO passar na frente de `system.wisewolflanguage.com.br` para a Wise
  Wolf; o dado foi corrigido na mão (`domain = system…`) e o link reenviado.

### Pós-experimental é conversa, 10 minutos depois da aula — e o professor recebe briefing ✅

> Migration `20260917120000`. **Leia antes de mexer em `trial_closing_*`, no
> `funnel-sweeper` (bloco F/G) ou na etapa de fechamento da atendente.**

- **Antes** o aluno só era chamado depois de a professora responder "sim" ao bot
  (etapa `ASK_STUDENT`) — e recebia de cara "me diz frequência e plano + tabela".
  Professora que demorava travava tudo (16/09: três experimentais "sem resposta").
- **Agora** (`trial_closing_student_openers`): 40 min depois do início (30 de aula + 10)
  **ou assim que a aula é lançada** como dada, o bot abre a conversa — *"Como foi a
  aula com a teacher X? Me conta o que achou"* — entre 8h e 22h, sem esperar a
  professora. Daí em diante quem conduz é a **atendente**, com a etapa
  `PÓS-EXPERIMENTAL — FECHAMENTO` (`trial_closing_student_context`): reage, pergunta a
  frequência, dá os valores da tabela, oferece os horários livres da professora.
  Frequência/plano/horários ditos pelo aluno continuam sendo lidos pelo caminho
  determinístico (`handleTrialClosingStudent` → `trial_closing_student_plan`, que agora
  aceita a etapa `ASK_TEACHER`).
- ⚠️ **O LINK continua exigindo o "sim" da professora** (antifraude: quem diz que deu
  a aula é quem recebe por ela). Escolha feita antes fica guardada (`waiting: feedback`)
  e `trial_closing_pending_offers` solta o link quando ela responde.
- ⚠️ `trial_closing_student_asks` ficou intacta de propósito: a migration antiga a
  recria a cada release com o retorno antigo, e mudar o retorno quebraria aquele
  `create or replace`. Função nova para retorno novo.
- **Briefing do professor** (`trial_teacher_briefings`, `TRIAL_TEACHER_BRIEFING` em
  `automation_sent`): até 2h30 antes da experimental (ou na primeira varredura depois
  de um aceite em cima da hora) o professor recebe aluno, telefone, objetivo, nível,
  contexto do CRM (sem carimbos `[IA …]` nem UTMs) e o que fazer antes. A Bruna tinha
  recebido "não esqueça da experimental de hoje" — mandado na mão, sem nome nem
  horário (17/09).

### Várias ações na mesma mensagem do grupo — fila dentro da ação pendente ✅

A direção manda "a Bruna cobriu três aulas do Flávio: …" numa mensagem só, e o modelo
de pendência é **um por grupo** (PK `group_jid`). Até 17/09 só a primeira era proposta;
as outras duas morriam em silêncio (foi assim com Victor Hugo 17:00 e Vinícius 17:30).
Hoje o modelo devolve `acoes: [...]`, a primeira vira a pendente e as demais viajam em
`acao.fila`; ao terminar (ou cancelar) uma, `proposeNextQueuedManagementAction` propõe
a próxima com código novo (`request_id` = mensagem original + `:qN`). A autorização
compara por contenção (`acao @> expected`), então a chave extra não invalida nada.
⚠️ Cancelar uma **não** cancela a lista — a próxima ainda é proposta.

### Preço para o lead: a IA propõe a frase, o código veta o número ✅

> **Leia antes de mexer em `commercial-response-policy.ts`, `lead-pricing.ts` ou no
> prompt da atendente.** Conserto de 17/09/2026.

**O caso (lead Diná, 07:12–07:21):** pediu "estimativa de valores" e ouviu um bloco
fixo ("As aulas são de 30 minutos, e isso é proposital… Os planos começam em
R$ 169"); perguntou **"4 vezes na semana qual valor?"** e ouviu, duas vezes, *"esse
horário já está aguardando o aceite de um professor"*. Escreveu que estava sendo
tratada "como idiota com essas mensagens repetidas" e a direção mandou a tabela na
mão. Três defeitos, nenhum do modelo:

1. **A política SUBSTITUÍA a resposta** por um texto fixo a cada palavra "valor" —
   sem a tabela e sem a frequência pedida. Hoje a resposta do modelo com valores do
   catálogo (`student_pricing_plans`, carregado em `loadLeadPriceCatalog`) **passa
   inteira**; valor de fora do catálogo é barrado (`blocked_foreign_price`); pergunta
   de preço sem número ganha o mínimo; **frequência dita ganha os valores dela + a
   tabela no formato da direção** (uma vez por conversa — `priceListAlreadySent`);
   "??" ou reclamação depois de preço sem resposta é cobrança e recebe a tabela.
2. **O modelo repetia `schedule_trial` do pedido anterior** em toda mensagem, e o
   ramo `alreadyPending` (e o `keep` da aula com dono) sobrescrevia qualquer
   resposta. Só mensagem que fala de horário (`mentionsSchedule`) ouve o aviso.
3. **A resposta de preço engolia a promessa de verificar o professor** quando os dois
   pedidos vinham na mesma mensagem ("As 10" + "estimativa de valores"). A promessa
   é anexada (`TRIAL_PROMISE`).

- ⚠️ **O mensal (fidelidade 1) existe no catálogo e NÃO entra na tabela** — a
  direção manda só 6 e 12 meses (`LIST_MIN_DURATION_MONTHS`). O modelo recebe o
  catálogo inteiro como fato e cita o mensal só se perguntarem por opção sem
  fidelidade.
- ⚠️ **Não volte a colocar texto fixo no lugar da resposta.** Robô que repete a
  mesma frase é o que a direção pediu para acabar. O que é fixo é o **número**; a
  frase é do modelo, e o histórico enviado a ele já traz o que foi dito.
- Testes: `lead-pricing.test.ts` e `commercial-response-policy.test.ts` (a conversa
  real como regressão). Os dois no `release.sh` (fmt + test).

### Áudio vale para lead e candidato, não só para a direção

O Whisper já estava pago e ligado, mas **só o grupo da direção usava**: lead e candidato que
mandavam nota de voz recebiam "só consigo ler texto". No WhatsApp brasileiro isso é metade
das respostas — e um candidato que grava áudio para a pergunta de apresentação **em inglês**
era o sinal mais útil da triagem inteira.

- ⚠️ **Só áudio entra.** Imagem, vídeo e documento continuam pedindo texto.
- ⚠️ O Whisper decide o decoder pela **extensão do arquivo**, não pelo mimetype do form —
  nota de voz do WhatsApp é ogg/opus e sem o nome certo ele recusa.
- ⚠️ A mídia do WhatsApp é criptografada: a Evolution devolve o arquivo decifrado em base64 a
  partir da chave da mensagem (`chat/getBase64FromMediaMessage`), e só então dá para
  transcrever.


## Sincronização de assinaturas legadas — 27/09/2026

`sync-subscription-status/subscription-read.ts` separa a prova de leitura da autorização
para mutação Asaas. A sincronização faz somente GET no provedor. Referências externas
existentes continuam no guard canônico; referência vazia exige IDs exatos, vínculo único
global do aluno e CPF/CNPJ coincidente (do aluno ou responsável nomeado). Sem documento,
exige simultaneamente nome, e-mail e telefone coincidentes. Documento inválido ou divergente
bloqueia a leitura. Removida com identidade comprovada espelha DELETED localmente.
O update local compara também todos os campos usados como prova, impedindo corrida cadastral.
Nenhuma cobrança, referência externa, cancelamento ou contrato é alterado por esse caminho.
Os testes da prova de leitura integram os gates do release; os guards de mutação permanecem
estritos. Pendências cadastrais sem prova continuam bloqueadas e requerem confirmação real.

### 27/09/2026 — Identidade do portal e aviso de início da Memória das Aulas

- HTML do portal e manifest PWA usam Wise Wolf Languages, marca oficial e ícones versionados; saem a descrição WiseCore e a prévia do Hub no acesso de alunos.
- `components/marketing/portalLinkPages.json` alimenta 13 shells de acesso pelo gerador existente. Nginx (frontend e proxy) serve os metadados antes do React; as prévias são genéricas, `noindex,nofollow`, sem token, dados pessoais ou Meta Pixel. As LPs comerciais e o Hub conservam seus próprios metadados.
- Avisos `LESSON_RECORDING_NOTICE_STUDENT` e `LESSON_RECORDING_NOTICE_TEACHER` passam pela fila oficial, instância central e revalidação de vínculo ativo; não são pedidos de consentimento. Envio autorizado pela direção nesta conversa, início comunicado para 28/09, com direito de recusa e autenticação Google individual dos professores mantidos.
- Contratos futuros STUDENT e TEACHER da escola já oferecem versão 2: cláusula 8 do aluno e cláusula 11 do professor. Não se modifica contrato assinado nem se declara revisão jurídica concluída.
- Tour `2026-09-27-identidade-e-previas-dos-links` inserido na posição cronológica, pois o catálogo já continha entradas datadas de 28 e 29/09.

### 27/09/2026 — Correção do acesso ao contrato e botão Google do professor

- `PublicContractView` distingue contrato sem assinatura (abre `TeacherContractAccept`) de aceite legado sem arquivo (solicitar cópia à escola). `tenant-legal-assets` retorna esse estado somente após validar usuário, papel e tenant; não sintetiza documento assinado.
- `openGoogleAuthorization` reserva a aba no clique antes do pedido assíncrono: o botão principal abre o Google no cartão e na contratação. Bloqueio de popup mostra botão destacado; retorno à aba confere a identidade automaticamente, mantendo conferência manual.
- Tour `2026-09-30-google-e-contrato-do-professor` e testes de popup/ausência de arquivo acompanham a correção.

### 28/09/2026 — Meet preenche o lançamento pedagógico

`get_class_log_meet_drafts(jsonb)` (migration `20260928010243`, registrada no release)
resolve origem + data exatas em `lesson_occurrences`, incluindo antecipação pela
origem confirmada no servidor. Somente o professor ativo da sessão, no tenant
operacional, lê cinco campos pedagógicos e incertezas. Sessão barrada/arquivada,
registro apagado, versão rejeitada e rascunho com fonte vencida não fornecem
sugestão. Leitura fica auditada. Nenhum lançamento, presença ou pagamento é criado.
`ClassLogForm` busca em lotes em Lançar e Pendentes; preserva campos tocados pelo
professor, mostra quadro de revisão com edição e exige seleção explícita do
resultado. Atualizar resumos remove sugestões que deixaram de valer sem apagar
edições humanas. Não inventa “sem tarefa”/“nenhuma dificuldade”: botões registram
essas declarações somente por clique. Motivo retroativo continua humano, com
atalhos de preenchimento. Aprovação da memória continua no fluxo de revisão de
resumos; salvar lançamento não aprova automaticamente um rascunho. **SUBSTITUÍDO em 22/11/2026: lançar a aula agora aprova o resumo — veja a entrada do topo.** Testes SQL
`meet_class_log_suggestions.sql`, UI e tour `2026-09-30-meet-preenche-lancamento`.

### 28/09/2026 — Bloqueio do release por renovação no fim do mês

O emissor legado de renovação (assinatura com 8 argumentos) somava 5/6 meses
inteiros à data inicial, divergindo dos checks de progressão mensal ao atravessar
fevereiro. `20260928033600` ajusta somente esses dois cálculos para encadear
`fim_do_servico`, como o emissor atual de 9 argumentos. Sem alteração de ofertas
existentes ou cobranças. Regression `renewal_legacy_month_end.sql` cobre 29/30/31
em ano comum e 31 em ano bissexto; migration e teste registrados no release.

### 28/09/2026 — Conexão Google obrigatória ao entrar como professor

No modo `SCHOOL_DEFAULT`, o portal monta `TeacherGoogleConnectionGate` para
professores: identidade já confirmada segue normalmente; ausente abre diálogo
modal nativo sem adiar, fechamento por Escape ou clique fora. O professor pode
sair da conta. A consulta falhou → mensagem e nova tentativa, sem liberar por
erro. O botão reserva a aba no clique (`openGoogleAuthorization`) e mostra
alternativa destacada se bloqueada. Foco/visibilidade e consulta a cada 5 s
enquanto espera conferem a confirmação; mostra o e-mail antes de continuar.
O texto exige a conta com que entra no Meet, que pode diferir do e-mail do
portal, e orienta usar o link oficial por aula. Tours ficam suspensos enquanto
o diálogo está ativo; novidade `2026-09-30-portal-exige-google`.
A exigência é de configuração de identidade no portal: não registra aceite
do termo nem altera pedidos para não registrar aulas. Convite de contratação
continua com a prova OAuth obrigatória validada pelo servidor.
Testes: `components/TeacherGoogleConnectionGate.test.tsx` (identidade existente,
Escape, saída, abertura direta, retorno confirmado, aba bloqueada, erro sem
liberação). Sem migration: reutiliza `get_my_google_identity`.

### 28/09/2026 — Link oficial comunicado ao professor e ao aluno

`TEACHER_MEET_ROOM` entra na fila existente pela varredura de 5 min
(`private.queue_teacher_meet_room_notices(text)`, cron
`wisewolf-teacher-meet-room-notices`). Sala pronta nas próximas 24 h agenda
um aviso 30 min antes para o professor atual, uma vez por sessão × professor.
A conta central envia aluno/data/horário/link exclusivo/conta Google confirmada.
`get_teacher_meet_room_notice_snapshot(uuid)` é só service_role e refaz fonte,
papéis, tenant/membership ativa, fixture, conta coanfitriã,
aceite efetivo, régua de quem dá a aula e link exato da ocorrência; aviso
após o início é descartado. A cerca `begin_notification_delivery_submission`
revalida e trava as fontes com NOWAIT antes de autorização e replay. Recibos e
resultados ambíguos seguem o motor existente. Não modifica presença ou folha.

Painel do professor destaca o botão Sala oficial; Agenda do aluno identifica
as salas oficiais. O botão principal do StudentDashboard, que ainda usava
`profiles.meeting_link`, agora resolve booking + data via `get_my_lesson_rooms`,
renovando a leitura ao voltar e a cada minuto com a aba visível; erro de consulta
não abre link pessoal. Sala oficial ainda não pronta também não usa fallback.
Tours: `2026-09-30-sala-oficial-para-os-dois` e versão `-aluno`.
Migration `20260928114127` e teste SQL `official_meet_link_for_teachers.sql`
registrados no release; teste roda em rollback com identidades isoladas e
nenhuma fila visível externamente.

### 28/09/2026 — Aprovação jurídica do extrato de pontualidade

O responsável declarou ser o jurídico e autorizou expressamente nesta conversa:
“sim, eu sou o juridico, pode aprovar!!”. Referência para a ativação administrativa
prospectiva em `school-wise-wolf`, pela função existente
`private.set_teacher_punctuality_enabled`, sem grant de API e sem retroativo.
Backup prévio: `/opt/wisewolf/backups/punctuality-before-activation-20260928.sql`.
Teste transacional confirmou ativação e ausência de acesso `anon`/`authenticated`,
com rollback antes da execução definitiva. Tour novo do professor
`2026-09-28-tempo-na-sala-professor`: consulta individual, motivos sem medição,
retenção de 90 dias, sem ranking e sem alteração de pagamento. A autorização
vale só para esta escola; a configuração e o evento no banco são a fonte do
estado real. Não usar desligar como rollback: isso apaga o extrato existente.

### 29/09/2026 — Antecipações já realizadas, com competência real

A direção pode contabilizar antecipações históricas no gerenciador de
antecipações. `settle_historical_lesson_advances` cria atomicamente antecipação
COMPLETED e class_log COMPLETED na data efetiva; o pagamento continua lendo
`v_payable_class_logs`. Horário desconhecido permanece NULL, fora de salas,
lembretes e fontes de qualidade. A ocorrência original fica consumida, não
lançável novamente. Retry exato é idempotente; fechamento mensal bloqueia
alteração. Constraint diferida impede histórico sem log correspondente.
`exclude_booking_occurrence` permite exclusão administrativa auditada de uma
ocorrência futura específica (não é calendário global de feriados).
Migration 20260929151406 e teste SQL transacional registrados no release.
Tour administrativo: `2026-09-30-z-antecipacoes-ja-realizadas`.

### 02/10/2026 — Teste oral com reserva e avisos individuais

`schedule_oral_test` reserva appointment `oral_test` de 30 minutos para o examinador
apto e ativo; impede professor titular/segundo do aluno, passado e conflito de agenda.
A reserva tem data, aparece nas agendas dos dois e no painel de hoje do professor,
e não troca titular nem cria class_log/pagamento. Reagendamento move a mesma reserva;
conclusão, desmarcação e exclusão a encerram. Avisos e lembretes ORAL_TEST_* usam a
fila oficial pela central, com versão/idempotência, fixture suprimido e revalidação
no worker e na cerca. O painel mostra estado real da fila. Sem contato/link não
inventa entrega/sala; Diretoria sem examinador continua sem reserva individual.
Migration `20261002193942`, teste transacional e tours registrados no release.
Detalhes: [runbook](docs/runbooks/oral-test-scheduling.md).

### 06/10/2026 — Pedido de acesso da experimental não é venda

Incidente: lead com experimental aceita pediu o Meet; o SDR respondeu que a
experimental era presencial na cidade do cadastro. O prompt genérico inventava
modalidade, formato e público. Foi retirado; Wise Wolf tem regra explícita online,
sem inferir local de aula da cidade. `trial-access.ts` reconhece acesso (inclusive
"met"), antes do modelo/agendamento, relê aula, tenant, telefone, professor, estado
e horário. Sala oficial existente usa `official_lesson_link`; barrada/não pronta
nunca cai em sala pessoal. Sem sessão institucional, usa somente link HTTPS
registrado da experimental ou do professor ativo; não gera códigos de sala.
Sem acesso confirmado/falha de consulta: resposta factual, handoff e aviso à
direção pela central auditável, com coalescência, cerca e revalidação do handoff.
Veto de resposta presencial também cancela `schedule_trial` daquele turno.

Experimentais de leads sem `student_id` não entram em `lesson_quality_sources`/
documentação pedagógica: login Google confirmado do teacher NÃO cria sala para
elas. Não inventar aluno/matrícula/consentimento para forçar essa fila. Link real
deve ser combinado/cadastrado; agenda do professor avisa quando estiver ausente.
Dashboard e lançamento passam a respeitar `appointments.meeting_link` antes do
link do perfil, mantendo a prioridade/bloqueio da sala oficial. Não mudamos a
política de gravação nem acrescentamos links pessoais aos lembretes automáticos.
Não há mensagem retroativa para o incidente já concluído com atendimento humano.

Testes: `whatsapp-inbound/trial-access.test.ts` (fixtures/fetch falso, sem contatos
externos), `lib/trialAccessWiring.test.ts`, `lib/featureTours.test.ts`.
Tours de novidade: `2026-10-06-acesso-experimental-atendimento` e
`2026-10-06-acesso-experimental-professor`. Sem migration/dados reais alterados.

Publicação de 06/10: a tentativa oficial do commit `b2b2fd9e` parou em
`npm audit --audit-level=moderate`, antes da ativação. `braces <=3.0.3` não tem
versão corrigida (GHSA-vfj7-8cjw-p6xm); a solução sugerida migra Tailwind 3 para 4,
com impacto no CSS/configuração. NÃO desativar a auditoria nem publicar por SCP.
A produção permaneceu na release `20261002T202037Z-6f23d076a27c`; as correções
acima estão no código, não no runtime. Migração de dependências depende de
direção da pessoa proprietária, com regressão visual e testes completos.

Atualização 21/10/2026: a correção ENTROU no ar no release `20261006T203520Z`
(06/10 17:40 BRT) e segue em todos os seguintes. Conferido: `index.ts` e
`trial-access.ts` publicados batem por hash com o repositório, e nenhuma resposta da
IA citou presencial, visita ou a cidade desde então (a "experiência presencial" de
08/10 foi digitada pela equipe, `human_takeover`, sobre outra escola). Antes do
veto, cinco leads ouviram que havia aula presencial: finais 8448 (23/07), 3954 e
9782 (10/08), 1845 (22/09) e 5151 (05/10, o Well, que matriculou online). Nenhuma
mensagem retroativa enviada; decisão da direção.

### 06/10/2026 — Antecipações consultam a agenda efetiva (correção preparada)

A tela oferecia ocorrências passadas do mês e datas realizadas no mesmo mês,
recusadas com `lesson_advance_origin_not_a_booking_occurrence`. Agora lê
`list_lesson_advance_candidates`: somente origens posteriores a hoje, pela
`booking_schedule_on_date`, sem lançadas, consumidas ou excluídas. Atualizar
reconsulta a lista; troca de aluno/mês limpa seleções enquanto carrega. A data
realizada termina no último dia do mês anterior à origem. A criação valida a
agenda efetiva (versões/remarcações/avulsas), usa seu horário quando omitido e
separa erros de passado, mesmo mês e agenda indisponível, com mensagens pt-BR.
Migration `20261006194950` e teste SQL registrados no release; tour da direção.
Validado: migration 2× e quatro suítes SQL na VPS em transação com rollback,
sem fixtures remanescentes; 21 testes de UI/tours e typecheck.
Ainda NÃO publicado: auditoria de dependências continua reprovando, incluindo
`braces`/Tailwind 3. A migração de dependências segue dependendo da autorização
da direção indicada acima; não aplicar esta migration manualmente em produção.

### 06/10/2026 — Dependências autorizadas para liberar o release

A direção autorizou a publicação e a migração necessária de dependências.
Tailwind 4.3.3 com @tailwindcss/postcss, templates convertidos pela ferramenta
oficial (sombras, gradientes, outlines e utilitários renomeados), ambos os
lockfiles atualizados. O plugin de cores não cria variáveis autorreferentes:
os tokens brand/tenant e shadcn continuam definidos pelo tema. O login mantém
o fundo branco dos campos. Descoberta de classes limitada ao content declarado
no config (source(none)), evitando varrer dumps SQL e artefatos do repositório.
Validado: npm ci, npm audit sem vulnerabilidades, typecheck, build de produção
com vídeos públicos do Hub e comparação visual desktop/mobile (sem overflow).
Publicado pelo release oficial `20261006T203520Z-beeb10281418`, origem
`63803252010b87e992c450492d3cc5c92339a3e7`. Primeira execução parou antes
da ativação pelo workspace do deno.lock antigo; lock sincronizado, sem retirar
--frozen dos gates. Release concluído: 1.233 testes Vitest, 1.468 testes Deno,
checks de funções, migrations e suíte SQL transacional, smoke tests de produção.
Confirmado após release: marker ativo, RPC de candidatos presente, criação usa
booking_schedule_on_date e SHA-256 do bundle LessonAdvancesManager servido igual
ao build. Backup reversível em `/opt/wisewolf/backups/release-20261006T203520Z-beeb10281418`.
As notas anteriores de bloqueio/não publicação foram superadas por este release.

### 07/10/2026 — Troca de horário pela direção no Mapa de Aulas

`StudentScheduleManager` usava a RPC legada `change_booking_schedule`, que não
costura versões e é barrada pelo trigger quando o booking já tem histórico.
Agora Alterar horário abre o editor compartilhado, limitado ao booking clicado,
e aplica pela `teacher_apply_student_schedule_change`: ela já autoriza gestores
da escola, exige motivo e vigência futura, verifica conflitos e preserva aulas
anteriores. Nenhuma permissão foi ampliada e não há migration nova.
`StudentProfileForm.onScheduleChanged` atualiza o mapa/lista pai após a gravação;
Salvar Perfil é identificado como cadastro. A confirmação diferencia aviso na
fila de entrega. Tour `2026-10-07-troca-horario-direcao` aponta ao Mapa de Aulas.
Validação: 20 testes UI/tour, typecheck e build com vídeos públicos habilitados.
A suíte SQL já registrada `professor_troca_horario_do_proprio_aluno.sql` agora
reproduz a recusa legada da direção, aplica 16:30 numa agenda versionada, confere
três vigências e recusa diretor de outra escola. Executada na VPS com rollback,
sem fixtures remanescentes. Publicado pelo release oficial
`20261007T132327Z-b696154d8835`, origem `25c21b8c979e`: 1.235 testes Vitest,
checks de serviços, suíte SQL e smoke tests aprovados. Marker ativo conferido
e SHA-256 do bundle StudentProfileForm servido igual ao build, contendo o editor
com a RPC canônica. Backup em
`/opt/wisewolf/backups/release-20261007T132327Z-b696154d8835`.

### 07/10/2026 — Troca de horário de aula materializada da matrícula

O formulário mascarava `invalid_enrollment_booking_link` como erro de data/motivo.
`protect_enrollment_schedule_reservation` comparava o horário novo ao slot comercial
original, bloqueando a RPC canônica para bookings com `enrollment_offer_slot_id`.
Migration `20261007175907` aceita a divergência somente no mesmo booking materializado,
com vínculo/participantes preservados e versão permanente APPLIED correspondente.
Mudança exige revisão do ator na mesma transação e vigência futura; update sem mudança
reconhece a versão persistida. Origem da oferta/slot não é reescrita nem desligada.
Reserva RESERVED viva no destino continua barrada. Nenhum grant público novo.

Mensagens distinguem vínculo da matrícula, reserva em andamento e sessão expirada;
falha desconhecida não acusa campos válidos. Formulário permanece preenchido.
Tours de direção/professor e migration registrados no release; regressão SQL existente
agora começa com uma aula materializada, preserva origem e três vigências, recusa
edição direta/reserva viva/outro professor/outra escola. Testes na VPS somente em
transação revertida, migration 2×, sem mensagens externas ou dados reais alterados.
Validado: 24 testes UI/tours, typecheck e build com vídeos públicos habilitados;
suítes SQL de troca de horário e reservas autoritativas passaram com rollback,
sem fixtures remanescentes.
Publicado pelo release oficial `20261007T220009Z-7273d1bee6ff`, origem `686133049c54`:
1.239 testes Vitest, 1.468 testes Deno, auditoria sem vulnerabilidades, suíte SQL
transacional e smoke tests aprovados. Primeira tentativa parou por timeout SSH antes
de alterar produção; segunda concluída pelo mesmo processo, sem desativar guardas.
Marker ativo e função com correção confirmados; dono postgres, sem EXECUTE para anon
ou authenticated. SHA-256 dos bundles StudentProfileForm e StudentsList servidos
igual ao build da release. Backup reversível:
`/opt/wisewolf/backups/release-20261007T220009Z-7273d1bee6ff`.
Nenhum horário real foi alterado para testar; reabrir o formulário e aplicar a troca
combinada. O arquivo local não rastreado foi preservado e devolvido ao checkout.

### 10/10/2026 — Histórico operacional de aulas e conferência da prestação (preparado)

Parte 2: `LessonHistoryPanel` no menu do teacher, da coordenação e em Qualidade
na direção; também na ficha do aluno e na conferência de Saída / Ausência.
Filtros de aluno/mês/intervalo, categorias exclusivas, futuras/não finalizadas,
passivo de reposições separado, última atividade e relatório HTML/ impressão PDF.
Fontes oficiais: class_logs, agenda efetiva, exclusões e reschedules; não altera
folha, presença original, contratos ou resumos do Meet. Correções operacionais
versionadas com justificativa; feriado/cancelamento excluem somente uma ocorrência
sem lançamento/antecipação, e reabertura exige nova correção auditada. Teacher
contesta; direção/coordenação resolve, preservando o original.

Trilha prospectiva privada e imutável de criação/alteração/remoção, anterior/atual,
autor quando conhecido e motivo da origem; baseline único sem inventar autoria
legada. Eventos canônicos das reposições continuam consultáveis. Remoções e
reatribuições de lançamento ficam visíveis sem contar como realizadas; transferir
booking preserva pendências anteriores quando há prova na trilha. Não se inventa
vínculo passado de agenda transferida antes da implantação.

`/historico-prestacao` tem login próprio para o extrato do teacher desligado,
com membership TEACHER revogada e lifecycle offboarded. A restauração operacional
do App não roda nessa rota; não se afrouxam get_my_access_context, profiles,
dossiê nem ProtectedRoute. Suspensos não recebem a exceção. Novidades passam a
atender COORDINATOR sem criar tour de boas-vindas para esse papel.

Migration `20261010232456` e teste `lesson_history_traceability.sql` no release;
tour `2026-10-10-historico-aulas-rastreavel`. Validação: 1.251 testes Vitest,
typecheck/build; migration 2× e teste transacional em clone só de estrutura,
mais regressões de antecipações, troca de horário, sugestões do Meet e SECDEF.
Desktop/celular (390 px) com fixtures, sem overflow. Nenhum dado real alterado,
nenhuma mensagem enviada. NÃO publicado nesta tarefa. Política de retenção
operacional/contratual não ganhou prazo jurídico inventado nem expurgo automático;
o prazo das fontes do Meet não se aplica por inferência. Detalhes e limitações:
[runbook](docs/runbooks/lesson-history-traceability.md).

Publicação de 11/10/2026: release oficial `20261011T170527Z-e6a31dfd9953`,
origem `02fb68a3cbc7f51fa09f913042705508f58981a2`, concluído com 1.251 testes
Vitest, 1.468 testes Deno, typecheck, build, auditoria sem vulnerabilidades,
migration 2×, suíte SQL transacional e smoke tests. Marker ativo confirmado;
RPC do histórico dono postgres, authenticated autorizado e anon recusado.
Baseline de 2.481 lançamentos, fixtures desta tarefa ausentes. Consulta real do
extrato próprio em leitura/rollback: 24 linhas e 32 eventos, sem expor dados
pessoais. SHA-256 do bundle App servido igual ao build; rota de consulta após
encerramento respondeu 200 e abriu o formulário autenticado. Backup reversível
em `/opt/wisewolf/backups/release-20261011T170527Z-e6a31dfd9953`.
A indicação de não publicação acima foi superada por este release. Artefatos
locais não rastreados preservados durante a publicação e restaurados depois.

### 12/10/2026 — Avisos respeitam inatividade e suspensão (preparado)

`is_student_notifiable` também bloqueia suspensão financeira e as grafias
Suspenso/SUSPENDED/Pausado do estado acadêmico, preservando autorização e grants.
Preparação, envio manual de lembrete, fila, confirmação de presença e cobrança
consultam a porta canônica e exigem true explícito; falha na consulta não envia.
Claim/binding da presença e cerca da fila revalidam antes do provedor, inclusive
replay. Avisos oficiais de pausa/saída permanecem no fluxo específico.
Migration `20261012145740`, teste SQL transacional, regressão de wiring e tour
da direção registrados no release. Não altera matrículas ou cobranças em lote.

Reparos exatos autorizados nesta conversa: telefone de Vinicius Oliveira Chaves
confirmado pela direção e corrigido; Yasmin Preciosa, cuja saída foi aceita pela
escola em 31/08, estava ativa e foi marcada Inativo pela RPC administrativa.
Financeiro e histórico preservados; sem reenviar mensagens antigas nem alterar
Asaas. Backup anterior completo (acesso restrito):
`/opt/wisewolf/backups/student-notification-repair-20261012/database-before.sql.gz`.
As demais suspensões combinadas mas não cadastradas precisam de conciliação por
pessoa; não se infere saída pelo silêncio nem pelo valor vencido.

Infraestrutura confirmada: PostgreSQL na VPS própria, com componentes locais
de autenticação/API/storage da stack self-hosted. Não usar Supabase Cloud nem
deploy de functions pelo CLI hospedado; o nome da pasta não muda a infraestrutura.

Publicado pelo release oficial `20261012T151425Z-01697d2f7446`, origem
`e4de9fe511c3e5a543f31f86c4daa621bf758c7b`: 1.256 testes Vitest, 1.468
testes Deno, typecheck, auditoria sem vulnerabilidades, migration 2×, suíte SQL
transacional e smoke tests aprovados. Marker ativo e checksums das funções de
fila/presença conferidos; serviços saudáveis. Em leitura após publicação,
nenhum dos 19 cadastros inativos/suspensos da escola ficou notificável; Yasmin
Inativo e Lariza SUSPENDED bloqueadas, Vinicius ativo com telefone corrigido.
Fixture novo ausente. Nenhuma mensagem externa de teste ou reenvio foi feito.
Backup da release: `/opt/wisewolf/backups/release-20261012T151425Z-01697d2f7446`.
Arquivos locais não rastreados preservados e restaurados após a publicação.

### 12/10/2026 — Saída silencia pendências e transferência com nova agenda (publicado)

Migration `20261012152506_atomic_student_exit_and_teacher_transfer.sql` registrada
no release: a porta de notificações bloqueia também operações de pausa/saída
CLAIMED/UNKNOWN/BLOCKED ainda não concluídas. Triggers cancelam somente pendências
sem aceite do provedor, encerram care touchpoints e propostas ainda não aplicadas;
novas pendências de fila/presença são barradas. Aceitos, entregues e incertos não
são reenviados nem apagados. Categorias legadas, como HEARTS_FULL, e novas categorias
dirigidas ao aluno passam pela mesma proteção também na cerca anterior ao provedor.
Abortada a operação, só envios futuros voltam a ser
elegíveis; skipped não ressuscita. Backfill com `schema_one_shots`, sem Asaas ou
alteração financeira. As mensagens oficiais de encerramento seguem sua rota.

Gestão → Agenda do aluno → Transferência definitiva: escolher data de início,
manter horários ou escolher novos horários, teacher e motivo. A consulta
`get_student_transfer_options` usa slots discretos de 30 minutos, inclusive
end_time NULL, e apenas teachers ativos da escola. `admin_schedule_student_transfer`
valida novamente, exige quantidade igual à grade fixa e identidade idempotente.
Futura fica ACCEPTED até a data; não troca o vínculo antecipadamente. A aplicação
preserva bookings antigos CANCELLED, class_logs e trilha, cria a nova agenda e
desativa pendências da agenda antiga. Não altera preço, frequência ou contrato.
Reservas protegem gravações de bookings/versões, reposições, experimentais,
coberturas e matrícula; aplicação revalida a disponibilidade. Falha individual
no job registra auditoria sem impedir as demais trocas. Proposta com aceite
também consulta a disponibilidade canônica. Testes SQL usam fixtures e rollback,
sem mensagem externa. Tour de novidade da direção incluído.

No fluxo direto, o anúncio à família permanece com a Gestão, como no fluxo
imediato anterior; o job não repete o anúncio humano. O dossiê ao novo titular
continua pelo gatilho APPLIED, sem disparo antecipado ao confirmar uma data futura.
Vigência e cron usam a data de São Paulo, inclusive após 21h BRT (virada UTC).
Retirada da agenda futura por transferência aceita não apaga nem bloqueia
pendências históricas de cobertura; cobertura futura ainda exige conciliação.
Aplicação integral do caso Vinicius/Mateus foi validada transacionalmente e
revertida por rollback antes da publicação, sem mensagem externa.

Caso autorizado: Vinicius Oliveira Chaves → Mateus, seg/ter/qui 18h30,
vigência 13/10/2026. A direção confirmou nesta conversa; Mateus confirmou
seg/ter às 15h23 UTC e acrescentou quinta às 15h24 UTC em 12/10, no WhatsApp
central. Registrada somente após publicação, backup e última revalidação.
Não encerrar Flávio nem alterar a folha/contratos dos outros alunos por inferência.

Release oficial `20261012T161603Z-51f6e35b495b`, origem
`0df83a38201d98c26e190be0bba29d750519008b`: 1.259 testes Vitest, 1.468 Deno,
typecheck, auditoria sem vulnerabilidades, migration 2×, suíte SQL e smoke
aprovados. Marker ativo e serviços saudáveis. Após publicação: zero pendências
seguras de aluno inativo elegíveis nas categorias abrangidas (incluindo legadas),
zero alunos inativos/suspensos da escola notificáveis e zero fixtures novas.
Backup: `/opt/wisewolf/backups/release-20261012T161603Z-51f6e35b495b`.

Transferência real `b5097bcb-bb40-415a-bcf7-a4a97efab432`, ACCEPTED/programada
para 13/10/2026, pela RPC administrativa; request durável
`435d60bd-1d86-4f15-9299-37093de56433`. Seg/ter/qui 18h30, três aulas.
Hoje o titular e os três bookings antigos continuam com Flávio, como esperado;
o cron `wisewolf-apply-teacher-transfers` está ativo às 09h UTC / 06h BRT e
aplica somente na vigência. Não aplicar antecipadamente nem repetir anúncio
humano à família. Auditoria da programação conferida; nenhuma mensagem nova
de transferência ao aluno foi enfileirada. Acompanhar APPLIED e eventual
`teacher_transfer_apply_failed`, sem duplicar a operação.
Backup específico anterior ao registro, arquivo válido e restrito de 56.656.791
bytes: `/opt/wisewolf/backups/vinicius-mateus-transfer-20261012T162142Z/database-before.dump`.
Sem mudança em mensalidade, contrato, cobrança ou prestação histórica. Arquivos
locais não rastreados do usuário restaurados após o release.

### 12/10/2026 — Continuidade da triagem de professores (publicado)

`avancarTriagem` seleciona no servidor a próxima pergunta após extrair somente
a etapa aberta. A mesma resposta agradece e pergunta; não exige nova mensagem
para continuar. Pedidos de próxima pergunta não viram respostas, chaves futuras
do modelo não pulam etapas e conclusão continua exigindo os dez campos. O
handler persiste com comparação do estado anterior e confere novamente handoff
antes de responder; falha de gravação ou concorrência não envia pergunta com
progresso divergente. Não amplia o limite de respostas nem altera remuneração.
Regressões nas dez etapas e tour da direção incluídos. Laura ficou bloqueada
pela cadência após as respostas extras; recuperação deve conferir histórico,
handoff e recibo durável, sem replay de webhook ou retomada em lote.

Publicado pelo release oficial `20261012T185756Z-b693b8203a95`, origem
`1ad5f00033b4e6fa1be3e2df990f1d05a46f40c7`: 1.259 testes Vitest, 1.472
Deno, typecheck, auditoria sem vulnerabilidades, suíte SQL transacional e
smoke tests aprovados; serviços saudáveis. Backup de release em
`/opt/wisewolf/backups/release-20261012T185756Z-b693b8203a95`.

Laura, candidatura `8a15c286-d5a8-409e-85aa-d8a39f8f589b`: o “Sim” à
remuneração de 12/10 às 18h10m38 UTC, provider
`AC2B712A47308EDCFE7647A9865EC6AF`, foi silenciado por `rate_limit` depois
das respostas extras exigidas pelo bug. A direção autorizou reparar nesta
conversa. Após conferir a pergunta anterior, toda a conversa e ausência de
intervenção posterior, registrado somente `remuneracao_ok=true`; demais
respostas, status IN_PROGRESS e contratação intactos. Teste com rollback,
aplicação única e repetição sem nova auditoria aprovados. Trilha
`hr_screening_rate_limited_answer_repaired` (uma linha), backup restrito e
validado de 3.904.805 bytes em
`/opt/wisewolf/backups/laura-screening-20261012-IiPLBP/before.dump`.
Nenhuma mensagem externa enviada nesse reparo. Retomada imediata da conversa
depende de sessão autenticada no canal oficial; a sessão do navegador estava
na tela de login. Não repetir a pergunta de remuneração, criar aprovação,
replay de webhook ou contornar autenticação. Arquivos locais não rastreados
do usuário preservados e restaurados após o release.

### 16/10/2026 — Cobertura com agenda vigente e valor exclusivo da direção (preparado)

A prévia da ausência usa `coverage_booking_occurrences` → `booking_schedule_on_date`,
sem criar ausência ao listar e sem fallback de calendário no navegador. O fallback
antigo confundia índices seg=0 com getDay seg=1; a consulta antiga também ignorava
versões e abortava diante de um aluno inativo. Seleção, busca de substitutos,
validação, trigger e aceite passam a usar a ocorrência efetiva. Lançamento de
cobertura prioriza `class_time` da cobertura, preservando o booking de origem.

A direção pode oferecer um valor por ocorrência de 30 min antes do convite;
em branco permanece a tarifa normal. Autor vem da sessão e membership SCHOOL_ADMIN
ativa do tenant é conferida na edge e no banco. Oferta/autoria/data imutáveis;
coordenação, professor e outros papéis não definem valor. Convite WhatsApp e página
de aceite mostram a oferta ao substituto. A folha canônica aplica a oferta somente
à aula confirmada, lançada e pagável, preservando ajustes e bloqueios existentes.
Aulas de 1 h continuam em duas partes. Resultado parcial não declara sucesso total.

Migration `20261016165219`, teste SQL transacional e testes Deno registrados no
release; tours de direção/coordenação/professor incluídos. Validação em clone de
estrutura: migration 2×, aceite, lançamento autenticado pelo substituto, financeiro,
permissões e regressões de cobertura, aula de 1 h, troca de horário, antecipação e
SECDEF, sempre rollback. Nenhum convite real enviado nem agenda real alterada.
Fluxo: [runbook](docs/runbooks/coverage-effective-schedule-and-rate.md).

Publicação de 16/10: a primeira tentativa oficial da cobertura parou antes da
ativação em `atomic_student_exit_and_teacher_transfer.sql`: o fixture tinha
agenda fixa na sexta e lançamento em `current_date-3`, compatíveis apenas às
segundas. Corrigido somente o dia do booking fictício, derivado da data do log;
regressão de transferência/saída passou em clone com rollback. Nenhuma regra
operacional foi relaxada e o estado de produção anterior foi preservado.

A segunda tentativa parou antes do commit por ACL do auxiliar legado
`private.coverage_candidates`: dono `supabase_admin`, sem EXECUTE para `postgres`,
o dono do wrapper novo. A cópia de estrutura restaurada como postgres havia
mascarado esse dono. Migration nova ainda não publicada ganhou GRANT somente a
postgres, mantendo anon/authenticated fechados; suíte testa o privilégio interno.
Reproduzido o dono/ACL reais no clone e validado o fluxo com rollback. A produção
continuou na release de 12/10, sem coluna nova ou fixtures remanescentes.

Publicado pelo release oficial `20261016T182218Z-004d643f285e`, origem
`a93a936122370808751d1166bc5e398935307e48`: 1.267 testes Vitest, 1.476 testes
Deno, typecheck, build, auditoria sem vulnerabilidades, migration 2×, suíte SQL
transacional completa e smoke tests aprovados. Marker ativo conferido; RPCs
somente service_role, dono postgres, colunas de oferta indisponíveis na consulta
operacional do aluno. API HTTP 200 retornou 30 aulas no período de 19–23/10 e
confirmou o exemplo da agenda em segunda/quarta às 09:30. Os bundles servidos de
Cobertura, Ausência e Lançamento e os fontes das duas edges bateram SHA-256 com
a release. Backups anteriores e da release preservados, em especial
`/opt/wisewolf/backups/release-20261016T182218Z-004d643f285e`.
Os dois clones de validação foram removidos; zero fixtures novas na produção.
Nenhuma ausência, convite, mensagem externa ou pagamento real foi criado para
testar. Arquivos locais não rastreados do usuário foram preservados e restaurados.
As indicações de não publicação e falhas acima foram superadas por este release.

### 17/10/2026 — Aceite de cobertura pelo link (hotfix publicado)

A professora abria o convite de cobertura, tocava em Confirmar e o navegador pedia
usuário e senha. `accept-coverage` e `claim-coverage` montavam o `action` do formulário
com `url.pathname` (`/accept-coverage`, sem o `/functions/v1` que o Kong tira) e o POST
caía no Basic Auth do painel do Kong. Kong mostrou ~10 tentativas da Bruna em dois
convites, todas 401; nenhuma oportunidade do dia (`claim-coverage`) foi ganha na
história. Agora `<form method="post">` sem `action`, como o convite de treinamento;
teste `accept-coverage/form-action.test.ts` registrado no release (fmt + allow-read).

Publicado por hotfix (scp das duas `index.ts`, sem reiniciar: a política `per_request`
lê o arquivo novo), autorizado pela direção nesta conversa. Backup:
`/opt/wisewolf/backups/hotfix-coverage-form-action-20261018T010616Z`. Conferido no ar:
página sem `action`, navegador resolve para `/functions/v1/accept-coverage?token=…`, POST
com token falso chega à função (409 em HTML). Nenhum convite foi aceito ou recusado
para testar; os dois convites da Bruna seguem `pending` e valem pelos mesmos links.
Release oficial `20261018T014125Z-6b3ff9f98062`, origem `9bd0da8f`, com
`DEPLOY_ALLOW_FUNCTION_DRIFT=1` depois de conferir que só essas duas functions
divergiam do manifesto (agora atualizado): 1.234 testes Vitest, 245 Deno, suíte SQL e
smoke aprovados. Backup: `/opt/wisewolf/backups/release-20261018T014125Z-6b3ff9f98062`.
Foi o **primeiro release na VPS da Everglades** e saiu na terceira tentativa:
- ⚠️ **A VPS nova não tinha `jq`** — o preflight morre calado em `command -v jq`
  (`set -e` dentro do heredoc, sem mensagem). Instalado por `apt-get install jq`.
  Preflight mudo: rode o heredoc dele com `bash -x` para achar a linha.
- ⚠️ `atomic_student_exit_and_teacher_transfer.sql` punha a vigência em `current_date`
  (UTC) e `apply_teacher_transfer` aplica pela data de São Paulo: entre 21h e 24h BRT a
  troca ficava para "amanhã" e o release reprovava ("old booking preserved, not
  deleted"). O teste usa a data de São Paulo; a função estava certa.
Aviso à Bruna (texto aprovado pela direção) enviado pela instância central com os
dois links, pela régua `whatsapp_outbound_permit` (`reply`).

### 20/10/2026 — Reserva de agenda para aluno com início futuro (publicado)

Caso do Well: fechou seg/qua 20h30 com o Teacher Mateus para começar em 05/11; o
horário precisa ficar seguro até lá e a escola paga ao professor por segurar (R$ 30
combinados). Antes era só um ajuste manual ("Reserva de agenda — Mariana Pastro"),
sem nada que impedisse outro aluno de pegar o horário.

- **Gerador de link** (`RegistrationLinkGenerator`): com início futuro, a opção
  "Reservar estes horários na agenda do professor até o início" pede valor livre e o
  nome do aluno. `create_enrollment_offer_with_future_hold(payload, valor, aluno,
  cupom)` cria link + reserva + lançamento na folha no MESMO commit (porta própria ao
  lado das públicas; folha do mês já fechada desfaz tudo). Horário reservado some da
  grade do gerador.
- **É pagamento interno**: entra na folha por `set_closing_adjustment` (mesma régua do
  lançamento manual, mês corrente). Não cobra o aluno e NÃO mexe na taxa de matrícula —
  isentar matrícula continua sendo decisão separada.
- **Trava**: `teacher_future_start_holds` + `private.future_start_hold_blocks`. Barra
  horário RECORRENTE de outra oferta na validação oficial (`teacher_slot_held`), nas
  sugestões do fechamento da atendente, no `match_teachers_for_plan`, no
  `teacher_free_recurring_slots` e por trigger em `bookings` (recorrente) e
  `booking_schedule_versions`. Aula com data (reposição, experimental, cobertura) antes
  do início passa: o horário está livre de fato até lá. A própria oferta nunca é barrada.
- Vale até a data de início, oferta revogada/vencida sem assinatura, ou
  `release_future_start_hold` (o pagamento fica; tirar é pela tela de repasse).
- **Agenda do professor**: reserva aparece tracejada em verde-azulado (RES) com a data,
  via `list_future_start_holds` (jsonb; professor só vê as dele).
- ⚠️ Funções antigas remendadas (`lock_and_validate…`, `trial_closing_free_slots`…)
  são do dono `postgres`: helper novo chamado por elas precisa ser do `postgres` também
  (`alter function … owner to postgres`), senão "permission denied for function".
- ⚠️ O release aplica só migrations sem marker (ensaio 2× com rollback antes) — não a
  lista inteira a cada deploy. Reentrância continua obrigatória por causa do ensaio.

Migration `20261020233000_reserva_de_agenda_inicio_futuro.sql` e teste
`reserva_de_agenda_inicio_futuro.sql` registrados no release; validados na VPS em
rollback (migration 2× + teste). Tours `2026-10-20-reserva-de-agenda-*`.

Publicado pelo release oficial `20261020T234152Z-6486ba50c301`, origem `f8b68bf4`,
autorizado pela direção nesta conversa. Backup:
`/opt/wisewolf/backups/release-20261020T234152Z-6486ba50c301`. A primeira tentativa
parou na auditoria (alerta alto novo do `launch-editor` em `vite ≤6.4.3`, só de
desenvolvimento) antes de tocar a VPS; corrigido trocando só a entrada do `vite` no
lockfile para 6.4.4 (dentro do `^6.2.0`). Conferido no ar: tabela e 6 funções com dono
`postgres`, os 4 patches, as 2 travas, RPC fechada para `anon`, chunks do gerador e da
agenda servidos com o código novo. Reserva do Well (oferta `3e6029fa…`, seg/qua 20h30
com o Mateus até 05/11) cadastrada ligada ao ajuste de R$ 30 já lançado em 2026-10
(`3379c7fc…`): um único lançamento; bloqueia outra oferta e a sugestão da atendente,
libera a oferta dele. Arquivos locais não rastreados do usuário foram preservados e
restaurados.

### 26/10/2026 — Encerramento autorizado e instrumentos de continuidade

Uma saída autorizada foi concluída pelo `school-admin` na sessão autenticada da
direção: estado COMPLETED, política WAIVE_CURRENT_MONTH, histórico preservado,
aulas futuras encerradas e cobranças futuras canceladas. Recebimentos anteriores
foram preservados; uma divergência legada foi corrigida pelo reparador canônico,
com prova fresca do Asaas antes da operação. Comunicações autorizadas saíram pelo
canal oficial, sem confundir aceite do provedor com leitura ou quitação do aluno.
Identificadores, nomes, extratos e evidências ficam somente no relatório reservado
em `output/seguranca-contratual-2026-10-26/`, fora do Git público.

Minutas e procedimento em `docs/legal/seguranca-contratual-e-continuidade.md`;
Word e PDFs em armazenamento reservado. O aluno mantém o contrato com a escola;
o termo individual proposto é firmado por escola e professor, com o aluno como
beneficiário e confirmação da agenda pela família em registro separado. O fluxo
obrigatório de assinatura por aluno ainda não está implementado. Não criar multa,
desconto, assinatura ou obrigação retroativa nem reescrever instrumentos aceitos.
A apuração de casos anteriores exige contrato efetivamente firmado e evidências;
relato e falta de registro isolados não constituem decisão automática de culpa.

### 26/10/2026 — Contrato geral do professor PJ v3 (publicado)

A direção pediu corrigir o contrato atual e preservar o direito de saída com
transição. V3 identifica empresa/representante e prevê aviso bilateral pactuado
de 30 dias corridos (não mínimo legal universal), recusa de novas propostas,
redução por acordo, motivos de saída antecipada e data final sem depender de
substituto. Bônus de 10% mantido; penalidades proporcionais com manifestação,
sem desconto automático ou reparação duplicada. Removidas da V3 a renúncia ampla
a direitos, a presunção de MEI e a retenção global por ausência de NF.

V1/V2 preservadas. Novos convites validam PJ e congelam identidade; primeiro
aceite pelo app usa `accept_teacher_pj_contract`, com perfil bloqueado, tenant e
membership ativos. API antiga não contorna V3; corpo legado protegido em private.
Cópia consultada usa snapshot, não cadastro atual. Não alterar `rateUnit` no
aceite do app. Seed one-shot promove apenas TEACHER da Wise Wolf de V2 para V3.
Não força reaceite, aditivo ou assinatura por aluno; vias anteriores exigem
instrumento próprio para mudanças futuras.

Migration/testes/tour no release. Typecheck, 78 Vitest, 12 Deno e build aprovados
(build com a flag dos vídeos públicos existentes). Migration 2× e duas suítes SQL
na VPS em transações com rollback; nenhum efeito persistente ou mensagem externa.
PDF v3 de 9 páginas com minuta integral e guia de saída, revisado visualmente.
Publicado pelo release oficial `20261027T003901Z-40582250ab26`, origem
`7d05e10c2263406749a4c2f6b817895a3663173a`. Oferta real conferida: TEACHER 3,
STUDENT 2. Passaram 1.276 Vitest, 1.483 Deno e as 175 suítes SQL do release,
além dos typechecks, build, migrations em execução dupla e testes HTTP finais.
Quatro arquivos das functions e cinco bundles públicos conferidos por hash.
Comparação reservada preservou os três registros contratuais e as nove
assinaturas anteriores; nenhum aceite real foi produzido pela implantação.
Assinatura por aluno e aditivo de contratos existentes continuam sem implementação.
Detalhes em
`docs/runbooks/teacher-pj-contract-v3.md`; minuta em
`docs/legal/contrato-geral-professor-pj-v3.md`.

### 26/10/2026 — Confirmação de acesso e parcelas legadas Asaas

Correção financeira em `confirmed-enrollment-and-legacy-installments.md` no runbook.
`APPROVED` distingue pagamento confirmado de caixa liquidado: matrícula aceita
CONFIRMED com evidência local dupla e vínculo exato; PENDING/AUTHORIZED não liberam.
Agregação de status financeiro considera confirmação para elegibilidade, sem
inventar crédito, ledger, rateio ou aviso de recebimento. Agenda, contrato,
reversões, tenant e ciclo de vida continuam protegidos.

Parcelas legadas sem referência podem entrar pelos mesmos ids únicos de cliente
E assinatura após GET corroborado da cobrança e da assinatura, inclusive eventos
pendentes. Status/valor/data divergentes e referências desconhecidas ficam em
triagem. Não descobrir aluno por nome ou valor, nem reprocessar a inbox inteira.
Migration reexecutável registrada no release; testes SQL somente no QA isolado.
A infraestrutura Supabase é auto-hospedada junto ao PostgreSQL da própria VPS.

A publicação de 26/10 exigiu atualizar o lockfile de DOMPurify, Vitest/mocker,
fast-uri e serialize-javascript. Remotion 4.0.515 fixa Zod 4.4.3, coberto pelo
GHSA-mrhx-c7xc-m3w5: override somente de Zod para 4.6.7 (mesma major), sem
rebaixar Remotion. `npm audit` zerado; typechecks de app e vídeo aprovados.

Publicado em 26/10 pelo release `20261026T232704Z-78a4e308c906` (origem
`e183100a`); hashes dos três consumidores financeiros conferidos na VPS. Passaram
1.272 testes Vitest, 1.481 Deno, três suítes financeiras no QA isolado e a
verificação de movimentação pessoal sem aviso/rateio. Banco anterior em backup
restrito `finance-sync-20261026-E0rIUk`, com provas operacionais reservadas.

Reparos pontuais por GET canônico: cartão confirmado passou a atender o requisito
financeiro da matrícula. A conclusão de um caso também exigiu reconciliar a reserva
materializada com quatro trocas de horário SCHOOL_ADMIN já APPLIED em 08/10,
vigentes em 09/10. Mantidos os horários atuais; registros e assinaturas contratuais
comparados antes/depois, sem diferença; conclusão pelo fluxo público normal.
Quatro assinaturas antigas sem ponteiro local foram religadas após confirmar
cliente/documento e uma única assinatura ativa. Seus quatro recebimentos foram
processados pela inbox original. Parcelas pendentes verificadas foram recuperadas
sem marcá-las como pagas. As três contas consultadas passaram na regra real de
acesso ACTIVE e cobrança OK.

Três Pix (R$ 130 no total) foram explicitamente confirmados pela direção como
particulares: NAO_RECEITA/RECEIVED, sem aluno, sem alocação e sem intenção de aviso
escolar. Conciliação preserva o caixa não operacional. Nunca usar lista negra por
nome/pagador nem classificar novos Pix sem contexto. Pendências de depósitos
diretos e de rescisão exigem confirmar a natureza; não declarar conciliação total
apenas porque os processadores estão ativos. A primeira auditoria ampla após os
reparos caiu de 59 para 32 apontamentos, antes da recuperação adicional de parcelas
futuras; preservar essa distinção entre saúde da rotina e conciliação concluída.

### 26/10/2026 — Fechamento da conferência financeira

Auditoria final com janela fixa de 11/09 a 25/10, igual à comparação inicial:
119 cobranças e 440 linhas de extrato; 12 apontamentos restantes (1 crítico,
8 altos, 3 avisos), ante 59. Run `b72318db-64b9-42dd-80d2-dbd1bc6a6136`.
No total, 21 parcelas pendentes recuperadas (2 + 17 + 2), sem caixa fictício.
Seis ponteiros de assinatura ativa restaurados por prova individual. Último
ponteiro nulo de cliente em cobrança ativa aberta foi restaurado; evento original
OVERDUE processado e diferença de status eliminada. Zero faturas abertas de
alunos ativos com cliente Asaas conhecido e `provider_customer_id` nulo no fim.

As pendências remanescentes são quatro recebimentos diretos que precisam de
natureza/competência (inclui taxa descrita como rescisão), uma cobrança sem aluno
identificado e cobranças futuras de cadastro suspenso/encerrado. Não as converter
em mensalidade, reativar alunos nem cancelar acordo financeiro por inferência.
Relatório e evidências de leitura em `output/financeiro-2026-10-26/`, reservados e
não rastreados. QA efêmero removido; rascunhos PJ e arquivos locais anteriores
restaurados após o release financeiro, sem publicação acidental desse WIP.

### 27/10/2026 — Conciliação após confirmação da direção

Três Pix diretos confirmados como mensalidade e um recebimento de rescisão foram
conciliados por ids exatos, com GET fresco, identidade exclusiva e auditoria da
decisão. Mensalidades continuam individuais; rescisão usa OTHER, sem quitar
competência nem gerar cobertura. Uma entrada de caixa por recebimento, datas
originais e notificações históricas suprimidas antes do commit; nada de fixtures
reais ou webhooks inventados.

O encerramento de um cadastro legado exigiu recuperar também uma mensalidade
antiga recebida e ausente localmente: o inventário completo do provedor bloqueava
corretamente o fluxo. Após a recuperação, o school-admin autenticado concluiu;
assinatura Asaas excluída/inativa, sem estorno. Assinatura do perfil e documentos
contratuais comparados por hash e preservados. Data da regularização administrativa
não é prova da data histórica do último atendimento.

Backup anterior validado e provas em diretório reservado
`finance-owner-confirmations-20261027` na VPS; relatório local não rastreado em
`output/financeiro-2026-10-27/`. Auditoria da mesma janela de 11/09 a 25/10:
119 cobranças, 440 linhas de extrato, 4 apontamentos (1 crítico, 3 avisos), ante 12;
zero altos. Restam três casos que dependem da direção: cliente sem aluno e duas
cobranças futuras de cadastros suspenso/encerrado. Não cancelar por inferência.
Sem alteração de código, migration ou deploy nesta etapa. Procedimento em
`docs/runbooks/confirmed-enrollment-and-legacy-installments.md`.

### 27/10/2026 — Status da matrícula depende do financeiro (publicado)

Editores da lista e da agenda não podem mudar somente o cadastro e deixar a
recorrência ativa. Helper `changeStudentLifecycle` exige confirmação `ok: true`
do school-admin, sem fallback SQL ou retry incerto; pausa/reativação e encerramento
também passam por ele. A RPC `set_student_academic_status` mantém somente o pedido
idempotente do status vigente. Transição direta ou pelo editor pedagógico retorna
`student_lifecycle_requires_school_admin`, preservando permissões e atomicidade.

Migration reexecutável `20261027114059`, suíte SQL atualizada e tour da direção
registrados no release. Typecheck, 33 Vitest relacionados, 17 Deno e migration 2×
com suíte pedagógica/administrativa em rollback aprovados. Publicado pelo release oficial `20261027T125824Z-27d6d34c40c8` (origem
`06c2043a`): 1.283 Vitest, 1.483 Deno, typecheck, build e 175 suítes SQL aprovados;
função efetiva, marcador da migration e quatro bundles HTTP conferidos. Runbook:
`docs/runbooks/student-lifecycle-billing-confirmation.md`.

Após confirmação da direção, três recorrências legadas e suas faturas futuras
foram encerradas no Asaas, preservando os 16 recebimentos correspondentes. Dois
cadastros inativos tinham assinatura local ausente; um cliente não tinha aluno.
Não foi inventado vínculo de aluno. Reparos locais somente após prova de exclusão,
com backup e comparação dos documentos assinados. Conferência de 11 clientes de
alunos inativos não encontrou assinatura ativa restante; duas dívidas históricas
de outro cadastro exigem decisão própria e não foram apagadas por inferência.
Provas reservadas em `inactive-billing-stop-20261027` na VPS; nunca publicar
relatórios financeiros com nomes, documentos ou payloads de alunos no Git público.

A direção confirmou manter as duas dívidas antigas identificadas na conferência,
impedindo novas mensalidades. Auditoria final da janela 11/09–25/10 ficou sem
apontamentos após os cancelamentos autorizados (run `6b4a1af2-d34c-4443-9484-54c29c661053`).
Eventos nativos das exclusões conciliados por identidade e recebimento na janela
da operação; seis PROCESSED e nenhum TRIAGE desses ids, com payloads preservados.


### 27/10/2026 — Registros operacionais e origem de contatos (publicado)

Migration `20261027135908` e worker `school-operations-notify`: três canais
privados, configuração prospectiva e outbox com cerca antes do POST. Relatório
nativo encerrado do Meet gera evidência mínima por pessoa identificada, revisões
e retenção de até 90 dias; desconhecido não vira atraso/falta. Sem desconto,
multa, mudança na folha ou habilitação do antigo extrato desligado da escola.
Direção/coordenação consultam Registros e origens na Central de Qualidade.
Silêncio do aluno não confirma aula nem afasta dever de acompanhamento.

Convites passam a privados. `teacher_opportunity_recipient_eligible` revalida
perfil/tenant/membership/ciclo antes do envio, lembrete e aceite; suspensos e
encerrados ficam fora mesmo em listas antigas. Regularização pontual autorizada
foi auditada com backup e documentos assinados preservados; ids em prova privada.

Origem conserva UTMs, página inicial/contato e hostname de referência, sem query
sensível ou identificador publicitário bruto. Canal e entrada no blog são
independentes; ausência de evidência permanece desconhecida. Captura primeira
parte na sessão do institucional e landings; sem avisos retroativos. Publicar o
institucional só depois do app por `publish-institutional-origin-tracker.sh`,
que preserva o site atual e usa sua ativação oficial. Nunca publicar WIP do outro
repositório incidentalmente. Grupos e participantes somente no backup privado.

Migration 2×, ACLs/fonte alterada/resultado incerto e relatório real em rollback
validados; nenhum alerta de teste para pessoas reais. Tour incluído. A publicação
e a ativação prospectiva foram conferidas conforme o registro abaixo. Procedimento:
`docs/runbooks/school-operations-evidence-and-lead-origins.md`; minuta complementar
em `docs/legal/registro-de-aulas-pontualidade-e-dever-de-comunicacao.md`.


A primeira tentativa desta publicação parou antes de preparar a release: o teste
legado de retorno do login Google disparava focus sem aguardar a instalação do
listener e sem fixar a página como visível. Passou isoladamente; o fixture agora
explicita essas duas pré-condições antes do evento. Nenhuma regra de consentimento,
autenticação ou código do login foi alterada. Reexecutar o release completo.


Publicado pelo release oficial `20261027T143316Z-6269f48e561e`, origem
`c8916503a5ba95467cf61abf6a2e98e361bb88e0`: 1.285 Vitest, 1.487 Deno, 176 suítes
SQL, typechecks, build, migration 2× e smoke HTTP aprovados. Sete fontes das
functions e quatro arquivos HTTP bateram SHA-256 com a release. Canais ativados
somente para ocorrências futuras; participantes e rota conferidos sem mensagens
fictícias. Os dois suspensos foram recusados pela regra, com cinco prestadores
ativos ainda elegíveis. Consulta como authenticated da direção retornou três
canais. A inspeção visual da sessão de produção estava desabilitada no navegador.

Institucional publicado pelo ativador oficial `20261027T145048Z`: somente o
script nos 3.177 HTMLs, com comparação integral ao backup e 477 outros arquivos
preservados. Homepage, blog e página de curso conferidos por HTTP. Configurações,
ids de grupos, provas de participantes e comparação de assinaturas continuam no
backup reservado `school-operations-20261027`. O PDF de três páginas está em
`output/pdf/wise-wolf-guia-registros-origens-e-protecao.pdf`, fora do Git. Os
120 arquivos privados anteriores foram restaurados e comparados por hash.
A indicação de preparação acima é histórica e foi superada por esta publicação.
A assinatura obrigatória por aluno exigia implementação própria nesse release;
foi publicada e ativada no release posterior registrado abaixo.


### 27/10/2026 — Assinatura do professor por aluno (publicado e ativo)

A direção solicitou implementar o fluxo antes pendente. Migration
`20261027152745_teacher_student_individual_terms.sql`, RPC humana
`teacher_student_terms`, modelo jurídico 1 e tabelas privadas com RLS. Escola e
professor assinam pelo próprio contexto autenticado, com nome digitado, leitura,
representação, data do servidor, texto integral e SHA-256; a família confirma só
agenda, sem receber honorários/CPF profissional. Primeira assinatura congela a
via. Reemissão preserva o anterior e exige novos aceites; silêncio não assina.
PDF da via e comprovantes, além dos tours por papel, incluídos. Identidade PJ
nova é confirmada pelo próprio prestador e não reescreve o contrato geral anterior.

Matrícula por link mantém o contrato aluno-escola e pausa antes da cobrança;
proposta individual é criada da oferta/grade, com confirmação separada referida à
assinatura do aluno. Materialização, conclusão e três portas Asaas consultam a
guarda. Triggers cobrem bookings, versões, reposições, cobertura e novos
professores na ficha. Atendimentos manuais têm preparação própria. Troca direta
de horário persiste como proposta até os aceites; depois retomar a alteração.
Transferência nova fica PENDING, sem anunciar novo titular confirmado; após os
aceites a gestão usa Concluir atribuição da transferência, mantendo a vigência
futura. Links de cobertura orientam a assinatura autenticada e não assinam o
instrumento por token. Treinamento sem aluno e provas históricas anteriores não
exigem assinatura retroativa.

Ativação prospectiva somente da Wise Wolf, após release oficial, backup e
inventário. Ofertas já iniciadas e transferências já aceitas ainda não aplicadas são
relacionadas em tabelas de transição com seu escopo exato, sem copiar assinatura
para termo. A exceção da transferência conserva professor, aluno, grade e
vigência previamente autorizados e não permite antecipar sua data. Agenda/contratos antigos permanecem íntegros;
nenhuma multa, desconto, assinatura em nome de terceiro ou cobrança do professor
é produzida pela implantação. Não afirmar ausência garantida de vínculo CLT.

Migration aplicada duas vezes em transação com rollback e suíte isolada aprovada:
papéis, privacidade, recusa, repetição, hash alterado, texto imutável, encerramento,
matrícula pública, cobrança bloqueada, grade idempotente, cobertura com assinatura,
proposta de horário e transferência futura. 43 Vitest relacionados, 9 Deno,
typechecks aprovados. PDF de amostra gerado pela mesma rotina e revisado nas três
páginas. Sem mensagem, assinatura, aluno ou pagamento real de teste. Fluxo em
`docs/runbooks/teacher-student-individual-terms.md`, minuta em
`docs/legal/termo-individual-professor-aluno-v1.md`.

Publicado pelo release oficial `20261027T165826Z-e9ab217f6a92`, origem
`f23c88c56f45a481b9ebce8424080c618872da11`: 1.293 Vitest, 1.488 Deno, 177 suítes
SQL, typechecks, build, auditoria de dependências, migrations 2× e smoke HTTP
aprovados. Checksum, seis arquivos de functions e quatro bundles HTTP conferidos.
API humana recusou anon (401) e service_role (403); direção autenticada consultou
a política habilitada. Dez triggers e guardas de materialização/conclusão/cobrança
conferidos. Suíte SQL repetida após ativação, em rollback, sem efeitos externos.

Política ativa somente na Wise Wolf em 27/10/2026 às 14:15:55 BRT. Transição
registrou uma matrícula já iniciada e uma transferência já aceita, limitadas aos
snapshots anteriores, sem inventar assinaturas. Zero termos assinados na ativação,
zero fixtures remanescentes. Comparação preservou três registros contratuais,
três aceites e os campos contratuais/fiscais verificados de 77 perfis. Provas no
backup privado `individual-student-terms-20261027`; rollback do release no backup
`release-20261027T165826Z-e9ab217f6a92`. Os 126 arquivos privados locais guardados
para a publicação foram restaurados e comparados por SHA-256. Inspeção visual de
produção indisponível no navegador; validação por testes, HTTP e contexto real do
banco. Modelo ilustrativo, sem assinaturas, em
`output/pdf/wise-wolf-termo-individual-modelo.pdf`, fora do Git.

### 27/10/2026 — Termo individual não trava falta, reposição nem aluno antigo

Auditoria pós-ativação provou em rollback: lançar falta cria reposição com
`date='Pendente'` e o gatilho fazia `'Pendente'::date`, recusando TODO lançamento
de falta ("falha_no_lancamento"); marcar reposição e trocar horário de aluno
anterior à política exigiam termo (assinatura retroativa não pedida); nenhum aviso
saía para assinar; `set_student_status` mudava status sem o financeiro. Política
desligada às 14:55 BRT até a correção (starts_at preservado).

Migration `20261027175500`: reposição sem data não é ocorrência e passa; vínculo
antigo (`student_term_legacy_relationship`: aluno criado antes de `starts_at` com
o mesmo professor titular/agenda anterior) dispensa termo em agenda, versões,
troca de horário e reposição; reposição também vale com termo EXECUTED vigente do
mesmo professor. Professor NOVO (transferência, cobertura, outro titular, reposição
dada por outro) continua exigindo termo. Proposta nova avisa a Direção e a
assinatura da escola avisa o professor pela fila oficial (MANAGEMENT_NOTICE,
idempotente `student-term:<id>:proposed|school-signed`; falha no aviso só gera
WARNING). `set_student_status` segue fachada autenticada (auditoria SECDEF), mas
recusa a transição: pausa/reativação/encerramento só pelo fluxo oficial.
Teste `termo_individual_nao_trava_falta_e_reposicao.sql` reprova sem a correção.
Dois professores ativos (63 de 109 horários) têm `contract_accepted=false`: não validam
termo nenhum até aceitarem o contrato geral v3 no app.

### 27/10/2026 — Professor autônomo (CPF) e cobertura pontual sem termo

Nenhum professor ativo tinha CNPJ: ninguém assinava termo individual nem o v3
(contrato entre empresas). Decisões da direção, migration `20261027190000`:
sem CNPJ, o professor assina o contrato geral v2 de pessoa física mesmo com o v3
oferecido (`accept_teacher_contract(..., 2)`; a fachada liga
`app.teacher_pf_contract` só nessa chamada e o remendo por âncora em
`private.accept_teacher_contract_v2` aceita a v2 apenas assim). O termo individual
aceita identidade `kind='INDIVIDUAL'` (CPF e endereço; a via diz que as referências
a empresa/representante valem para o próprio prestador). Cobertura pontual de
aluno atual (`student_term_coverage_exempt`: titular com vínculo antigo ou termo
vigente + substituto com contrato geral aceito e elegível) dispensa termo, sem
proposta nem aviso; aluno novo, transferência e troca de titular seguem exigindo.
Tela: escolha "Tenho CNPJ / Sou autônomo" no aceite do contrato e nos dados do
termo. Teste `professor_autonomo_e_cobertura_pontual.sql`; a suíte do termo passou
a esperar cobertura pontual dispensada. Tours `2026-10-27-zz-*`.

### 27/10/2026 — Origem dos leads em frases claras e pista do WhatsApp

O lead do WhatsApp (maior volume) chegava sempre "campanha não identificada",
mas o WhatsApp informa na 1ª mensagem como a conversa começou
(`contextInfo.entryPointConversionSource`: `global_search_new_chat`,
`phone_number_hyperlink`, `ctwa_ad`; anúncio do Meta também em
`externalAdReply`/`conversionSource`). `whatsapp-inbound/lead-entry.ts` lê isso,
a fila do SDR o preserva quando as mensagens seguintes chegam sem a pista
(`enqueue_sdr_work`, migration `20261027200000`) e o lead nasce com
`notes = 'Origem: {...}'`. `private.lead_origin_evidence` passou a usar a 1ª
página vista, separa `SOCIAL` (fbclid sozinho NÃO é anúncio), `WHATSAPP_LINK`,
`WHATSAPP_DIRECT` e `paid_platform` (META_WHATSAPP/META/GOOGLE/OTHER). Aviso do
grupo e tela "Registros e origens" usam as mesmas frases
(`school-operations-notify/origin-description.ts`, reexportado em
`lib/leadOriginDescription.ts` — ⚠️ `lib/leadOrigin.ts` é outro arquivo, o
rastreador das landing pages). Leads antigos não são reclassificados.
Sem prefixo de texto no botão do site, link do número no site e na bio do
Instagram continuam indistinguíveis (os dois são `phone_number_hyperlink`).

### 27/10/2026 — PDF do contrato no navegador quebrado desde o Tailwind 4

Professor não conseguia assinar o convite ("Não foi possível congelar a versão
jurídica do contrato"): o PDF é gerado no celular por `html2pdf.js`, que usa
`html2canvas` 1.4.1, e ele recusa `oklch()` — formato de todas as cores do
Tailwind 4 (migração de 06/10). Nenhum convite fechou depois de 14/09. Mesmo
defeito em todo PDF gerado no navegador (contrato do aluno, Contratos da
direção, cópia pública). Override `html2canvas` → `npm:html2canvas-pro@2.5.2`
(mesma API, suporta oklch). ⚠️ Não remova o override nem volte ao
`html2canvas` original enquanto o CSS tiver oklch. A captura do convite limita a
escala a 15 M de pixels (teto de canvas do Safari no iPhone) e a mensagem de
erro deixou de culpar a assinatura da escola.

### 27/10/2026 — Reposição dada por substituto sem termo individual

A Bruna não marcava a reposição da Bianca (titular Débora): o guarda do termo
só dispensava reposição para o professor com vínculo antigo/termo próprio. Agora
reposição de aluno atual segue a regra da cobertura pontual
(`student_term_coverage_exempt` contra `professor_id`/`professor_id2`): titular
com vínculo antigo ou termo vigente + substituto com contrato geral aceito e
elegível. Substituto sem contrato e aluno novo continuam exigindo termo.
Migration `20261027201000` (remendo por âncora, marcador
`reposicao_por_substituto`) e teste registrados. Reposição já dada no passado
continua não podendo ser marcada pelo professor
(`teacher_reschedule_slot_must_be_future`, antifraude): a direção marca a data
e o professor lança em Pendentes.

### 28/10/2026 — Feriado nacional: sem aula, com aviso automático (preparado)

Regra da direção: feriado NACIONAL não tem aula; ponto facultativo (Carnaval,
Corpus Christi, Dia do Servidor) tem aula normal. `public.national_holidays` é
calculada por `private.brazil_national_holidays_for(ano)` (10 datas: fixas da Lei
662/49, 6.802/80, 14.759/23 + Paixão de Cristo pela Páscoa) e preenchida para o
ano corrente e o seguinte por `private.ensure_national_holidays()` — data editada
à mão não é sobrescrita. A tabela da atendente (`whatsapp-inbound/holidays.ts`)
perdeu Carnaval e Corpus Christi, que bloqueavam experimental à toa.

Cron `wisewolf-national-holiday-notices` (12:00 UTC = 09:00 BRT) →
`private.queue_national_holiday_notices()`: aluno notificável e professor elegível
COM aula da agenda fixa no dia (`booking_schedule_on_date`) recebem aviso pela fila
oficial (`MANAGEMENT_NOTICE`, chave `national-holiday:<data>:<D7|D1>:<pessoa>`).
D7 vale de 7 a 2 dias antes (sai uma vez, mesmo se o calendário entrou tarde); D1 na
véspera. Escola só entra com linha em `private.national_holiday_notice_settings`
(nasce só a Wise Wolf; desligar = `enabled=false`). Quem não tem aula no dia não
recebe (inclui feriado em domingo) — evita disparo inútil no número da escola.
No dia do feriado, aula da agenda fixa não gera lembrete de 30 min
(`prepare-daily-reminders`) nem confirmação de presença (remendo por âncora em
`enqueue_attendance_confirmations`); reposição/experimental marcada no dia segue.
Pop-up `NationalHolidayNotice` (RPC `my_upcoming_national_holiday`) na semana do
feriado; "fechei" fica no localStorage por usuário+data. Migration
`20261028150000`, teste `feriados_nacionais_sem_aula.sql`, tour da direção.
Ensaio na VPS com rollback: Finados (02/11) geraria 27 avisos.

### 31/10/2026 — Contrato rola no computador; cupom só pela escola; rascunho da matrícula

Na tela do contrato (>980 px, duas colunas) a folha (`.enrollment-contract-document > div`,
`overflow: hidden`) encolhia até a altura da coluna e cortava o texto: só a coluna da assinatura
rolava. `flex-shrink: 0` na folha. ⚠️ O PWA serve o CSS do precache do service worker: hotfix
no arquivo da VPS NÃO chega a quem já abriu o portal (caso Ivone, Firefox/Windows) — só o
release troca o hash. Página de matrícula sem campo de cupom (ver Afiliados). O que o aluno
digitou (nome, e-mail, telefone, CPF, CEP, endereço, número, forma de pagamento — nunca senha
nem cartão) fica em `localStorage` por oferta (`lib/enrollmentDraft.ts`), volta no F5, some ao
concluir ou em 7 dias. Tour `2026-10-31-cupom-so-pela-escola`.

### 01/11/2026 — Termo por aluno pelo link do WhatsApp + modelo jurídico 2

Decisão da direção (31/10): assinar pelo portal era lento (o termo da Amábile levou 3 dias só
na escola). Na proposta (`PROPOSED`), professor e diretor recebem cada um um **link pessoal**
(`/aceitar-termo?t=<64 hex>`, `components/StudentTermSign.tsx`): uso único, 7 dias, só o hash
em `private.student_term_links`, enviado ao telefone do próprio perfil pela fila oficial
(`student-term-link:<termo>:<parte>:<n>`). A página age como quem recebeu o link pela MESMA
`teacher_student_terms` do portal (`trial_closing_act_as`) e grava o meio num evento à parte
(`SIGNED_VIA_WHATSAPP_LINK`, IP e navegador). **Escola e professor assinam em qualquer ordem**
(remendo por âncora). Link da escola só sai com os dados do prestador preenchidos (gatilho em
`provider_identity`). Lembrete em 24 h (link novo) e aviso à coordenação em 48 h
(`wisewolf-student-term-link-reminders`, 9h–21h). Escola sem endereço de portal
(`lesson_recording_portal_url` nulo) não recebe link — nunca mensagem sem link. ⚠️ Página e
mensagens nunca mostram valor pago pelo aluno, só o valor do professor por 30 min.
**Modelo jurídico 2** (`docs/legal/termo-individual-professor-aluno-v2.md`, aprovado pela
direção, recomendado revisar com advogado): aula registrada sem ter sido dada = devolução +
multa de 10× por unidade + encerramento de todos os atendimentos; abandono sem o aviso de 30
dias = 2 meses de honorários do atendimento (+ diferença do substituto comprovada); falta
injustificada = 2× por unidade; sempre após manifestação de 5 dias úteis. `student_term_render`
usa o modelo mais recente; termo já assinado não muda (texto só é remontado antes da 1ª
assinatura). Migration `20261101010000`, teste `termo_individual_por_link.sql`, tours
`2026-11-01-termo-por-link-*`.

### 01/11/2026 — Turbo em reais e experimental conferida pelo Meet

O quanto o Turbo rende aparece em R$: extra = tarifa paga − tarifa sem Turbo,
só em aula paga pela régua das faixas com o Turbo ligado no dia
(`private.turbo_lessons`). Card do professor (`teacher_turbo_earnings`), prévia
do Repasse e folha do grupo (`payroll_month_rows_with_turbo` embrulha
`payroll_month_rows`, que não mudou). O Balancete segue contando como Turbo
qualquer aula acima da faixa 1 (inclui valor de cobertura oferecido).
Experimental ganha sala da escola no Meet SEM transcrição (só presença), criada
pelo cron do `google-meet` até 24 h antes, com o professor coanfitrião; o link
vira `appointments.meeting_link` e vai ao lead pelo `funnel-sweeper`. 40 min
depois, professor e lead ≥ 10 min juntos → aula lançada e paga; lead ausente →
`no_show`; o resto fica no painel Liquidar com o motivo. Liga por escola em
`private.trial_meet_settings` (Wise Wolf ligada). Migration `20261101020000`,
teste SQL e `google-meet/trial-rooms.test.ts` no release. Fluxo:
[runbook](docs/runbooks/turbo-e-experimental-pelo-meet.md).

### 02/11/2026 — Links das aulas, aviso de 10 min e Ao vivo da direção

Sala do Meet da experimental nasce no aceite (janela 24 h → 30 dias em
`trial_meet_backend`) e o link vai ao lead logo que fica pronta.
`my_lesson_links` é a fonte única dos links para a aba Links, o pop-up de
10 minutos antes (aluno e professor) e a tela "Ao vivo" (direção entra pela
conta central com `authuser`; Meet não tem participante invisível). Professor
com pedido para não registrar não tem sala da escola. Migration
`20261102140000`, teste SQL e tours no release:
[runbook](docs/runbooks/turbo-e-experimental-pelo-meet.md).

### 03/11/2026 — Hub: checkout abandonado, carência e ajustes de cobrança (Fase 0)

O Hub nunca vendeu (0 checkouts até 03/11); estas travas vêm antes da 1ª venda.
- PIX/boleto sem 1º pagamento é cancelado (PIX após 5 dias; boleto após 8, por
  causa da compensação) pela edge `expire-hub-abandoned-checkouts` (cron
  `wisewolf-hub-abandoned-checkouts` de hora em hora, só chave de serviço), no
  trilho durável `hub_provider_operations` (kind `ABANDONED_CHECKOUT`, status
  `ABORTED`): GET da 1ª cobrança → DELETE da assinatura → DELETE explícito da
  1ª cobrança → checkout `CANCELLED` (`ABANDONED_UNPAID`) e entregas `SKIPPED`.
  Cobrança paga ou identidade estranha → `ABORTED` sem mutação. Pagamento que
  chega depois do abandono NUNCA libera acesso: só `requiresManualReconciliation`.
- Carência de 5 dias: `private.hub_subscription_grants_access(status,
  trial_ends_at, current_period_ends_at)` é a régua única de acesso pago
  (TRIALING no prazo; ACTIVE/PAST_DUE até o fim do período + 5 dias), aplicada
  por âncora em reserve/commit/consume, bootstrap e planner; a tela espelha em
  `hubSubscriptionHasCurrentAccess` (`GRACE_PAID`). Renovação paga na carência
  começa no fim do período anterior. Wolfie avulso e autocancelamento seguem
  sem carência. ⚠️ Dentro de IF do PL/pgSQL, o THEN de um CASE encerra a
  condição: a janela do abandono é a função `private.hub_abandonment_window`.
- Vencimento da 1ª cobrança no calendário de Brasília (`create-hub-checkout/
  due-date.ts`). ⚠️ `create-saas-checkout` e `create-wolfie-topup` ainda usam UTC.
- WhatsApp de entrega vetado pela régua (`throttled`) reagenda sem gastar
  tentativa (até 96 adiamentos ou 48 h).
- Planos Teacher (`saas_plans.plan_type = 'teacher'`) fora de venda: `/lp`,
  `/wisewolf` e `/assine` só mostram escola; `create-saas-checkout` recusa com
  `TEACHER_PLAN_NOT_FOR_SALE`.
- Receita do Hub cai na conta Asaas da escola e fica fora de caixa/DRE/rateio:
  consulta mensal em `docs/runbooks/hub-receita-da-plataforma.md`. Primeira compra
  real: `docs/runbooks/hub-primeira-compra-real.md`. Termos v2 só como rascunho
  (`docs/legal/hub-termos-v2-e-anexo-de-dados-rascunho.md`).
Migrations `20261103100000`/`20261103100500` e testes `hub_checkout_abandonado.sql`/
`hub_carencia_de_5_dias.sql` registrados no release.

### 03/11/2026 — Dispensa de contrato geral no termo por aluno

O termo por aluno exige contrato geral aceito e, sem ele, recusava a assinatura com
"Proposta indisponível ou fonte alterada", que não era o motivo real. Agora a recusa
diz que o contrato está pendente, e a direção pode dispensar um professor:
`private.set_teacher_general_contract_waiver(escola, professor, diretor, true, motivo)`,
só na VPS, com trilha em `private.teacher_general_contract_waivers`. Vale apenas para o
termo por aluno (`student_term_source_valid`): cobertura pontual segue exigindo o aceite.
⚠️ Nunca marque `contract_accepted = true` para destravar: esse aceite não existiu.
Migration `20261103140000`, teste `dispensa_de_contrato_geral_no_termo.sql` no release.

### 04/11/2026 — Aluno pago não fica preso à tela de pagamento pelo termo

Desde 29/10 o aluno paga antes de escola e professor assinarem o termo, e a matrícula
só chega a COMPLETED depois das assinaturas. `student-context` lia "não concluída" como
"falta pagar": quem pagou via "Conclua o pagamento para liberar seus estudos". Agora
`private.enrollment_paid_awaiting_terms` libera o portal (`AWAITING_TEACHER_TERMS`, com
aviso no painel) quando só falta o termo. ⚠️ `BILLING_READY` não prova pagamento: também
é gravado ao criar a cobrança. A prova é `student_payments` RECEIVED, RECEIVED_IN_CASH ou
CONFIRMED criada depois da oferta, sem estorno, com as pré-condições de
`complete_enrollment_offer`. Agenda e conclusão seguem exigindo o termo; termo recusado
não libera; falha na consulta mantém o bloqueio. Com aluno pago, o lembrete de assinatura
sai em 2 h, não em 24 h. Migration `20261104120000` e teste
`aluno_pago_nao_fica_bloqueado_pelo_termo.sql` no release; tour da direção.

### 04/11/2026 — Agenda rola com a página; ficha mostra o termo pendente

Mapa de Aulas e Gestão de horários tinham caixa de altura fixa com rolagem interna:
num notebook sobravam 2 linhas de grade. Agora a página inteira rola, os dias grudam
sob o topo do app (`top-[65px]`), a lista de professores fica ao lado (sticky) e, no
celular do professor, gruda o seletor de dia. A grade não tem mais largura mínima nem
rolagem lateral. ⚠️ `overflow-x-auto` num ancestral faz o `sticky` vertical parar de
funcionar: use `overflow-x-clip`/`overflow-clip`. ⚠️ `.ww-slab` define `position:
relative` fora das camadas do Tailwind, então `xl:sticky` não vale sem `!`
(`xl:sticky!`). ⚠️ `overflow-clip` não zera a largura mínima de item flex: precisa de
`min-w-0`. A barra inferior do celular também é do professor, que passou a ter `pb-24`.

Aluno pago com "Sem aula fixa na agenda" costuma não ser defeito: a agenda só nasce
com o termo individual completo (escola, professor e família) e a rotina de 2 min.
Consulte `private.teacher_student_terms` antes de procurar bug. A ficha agora mostra o
termo pendente (`TeacherStudentTerms studentId=…`) e a direção assina ali mesmo. O
histórico da aba Aulas abria no primeiro professor em ordem alfabética, mesmo encerrado,
e parecia que o aluno era dele; agora abre no professor do aluno (`defaultTeacherId`).
Tours `2026-11-04-termo-pendente-na-ficha` e `2026-11-04-zz-agenda-rola-inteira`.

### 05/11/2026 — Link de assinatura da escola no WhatsApp pessoal

O link da escola saía do número central para ele mesmo: o perfil do diretor tem o
telefone da instância. A fila marcava `sent`, e foram 10 links com 0 abertos. ⚠️ `sent`
na fila não prova que alguém viu: confira `student_term_links.opened_at`. Agora a
direção cadastra um celular em Contratos → Termos por aluno
(`set_my_term_signature_contact`, tabela `private.term_signature_contacts`). O número
central é recusado, número novo reemite os links em aberto, salvar o mesmo não reenvia
e a auditoria guarda só o final. `private.student_term_school_signer_phone` decide:
cadastrado, senão o telefone do perfil que não seja o central; nulo = não envia. O número
nunca entra no código nem no chat. `whatsapp_outbound_kind` trata esse celular como
`staff`, senão cairia no teto de prospecção.

Termo esperando a escola conta em `director_pending_counts.termos_para_assinar`
(Central, sino e menu). `list_term_reserved_slots` mostra o horário de matrícula à
espera do termo como reservado na agenda do professor e no Mapa de Aulas, que antes o
mostravam LIVRE; o Mapa também passou a mostrar a reserva de início futuro. Remendos
por âncora: `student_term_issue_link`, `whatsapp_outbound_kind` e
`director_pending_counts`. Migration `20261105120000` e teste
`assinatura_da_escola_no_whatsapp_pessoal.sql` no release. Tours
`2026-11-05-whatsapp-para-assinar` e `2026-11-05-zz-horario-reservado-na-agenda`.

### 05/11/2026 — Alertas da direção nos grupos

Quatro avisos iam para `profiles.phone` do diretor, o próprio número central. Agora
`ASAAS_HEALTH` e `ASAAS_TRIAGE_SETTLED` vão ao canal `financeiro`; `CRON_ALERT` e
`SCHOOL_AI_BRIEFING` ao canal `direcao`. Só o destino mudou. O telefone segue como
último recurso, para escola sem grupo. O resumo aceita `ai_team_config.ownerWhatsapp`
antes do grupo (`school-ai-team/briefing-destination.ts`). Migration `20261105160000`
(remendos por âncora) e teste `alertas_da_direcao_nos_grupos.sql` no release. ⚠️ Aviso
novo para a direção: use grupo por canal (`tenant_notice_destination`), nunca
`profiles.phone` do dono da instância. Tour `2026-11-05-zzz-alertas-nos-grupos`.


### 06/11/2026 — Atribuição temporária de aulas

Outro professor assume reposições de um aluno por um período, sem mexer na grade
fixa nem no titular. Tela em Cobertura e Reposições e na agenda da ficha do aluno;
direção e coordenação. `temporary_lesson_assignments` é só o molde e o saldo (RPC
apenas, o motivo não chega a professor nem a aluno). Cada aula de 30 min é uma linha
de `reschedules` com `temporary_assignment_id`, `fault_type = 'TEACHER'` e atestado:
agenda, Lançar Aula, presença, sala e folha já leem isso, e paga como `REPOSIÇÃO_PROF`
sem alterar `v_payable_class_logs`. O plano é um só para prévia e criação
(`private.temporary_assignment_plan`): pula feriado nacional e recusa choque por data
concreta. Saldo por par aluno + professor original: a próxima atribuição desconta do
mesmo total. Crédito antigo sem data é substituído e volta se a aula for cancelada.
⚠️ Encerrar grava `date = 'Pendente'`: `upcoming_classes` e o Lançar Aula não olham
`used_at`, e a data mantida mandaria link de presença de aula cancelada. Um aviso por
pessoa, nunca por aula (`app.reschedule_silent`). Termina sozinha pelo cron
`wisewolf-temporary-assignments-end`. Migration `20261106140000` e teste SQL no release;
tours da direção e do professor. Fluxo:
[runbook](docs/runbooks/temporary-lesson-assignments.md).

### 06/11/2026 — Renovação pela ficha, 12 meses e pagamento integral

A direção conduz pela ficha (`StudentRenewalModal`). A oferta, o link
`/renovar-curso`, a assinatura e a fila são os do fluxo antigo, agora com 6 ou 12
meses. Integral no Asaas: cobrança única com `externalReference` = id do aluno; no
RECEIVED, `private.renewal_register_coverage` cobre os meses em MENSAL e avança
`paid_through`. Recebido por fora: cobre na assinatura em LEGADO, sem caixa nem
rateio. Sem contrato no sistema, a direção diz qual documento é prorrogado, e
`contract_accepted` não é marcado. Preço fora do catálogo pede motivo. ⚠️ Renovação
antecipada rateia a 1ª parcela no aviso do recebimento, com a competência dela; as
outras saem mês a mês. ⚠️ `sign_student_course_renewal`, `get_student_course_renewal_public`
e `on_student_course_renewal_signed` foram recriadas aqui; o bot só pega 6 meses com
assinatura mensal. Migration `20261106210000` e teste SQL no release; tour da direção.
Fluxo: [runbook](docs/runbooks/student-course-renewal-proposals.md).

### 10/11/2026 — Baixa manual de aulas, com motivo

Dinheiro → Baixa manual de aulas (direção e coordenação). Para a aula que não passou
pelos fluxos: teste oral de quem não é aluno, experimental fora do sistema, reposição
deixada por outro professor. Escolha: **lançamento por aula, não ajuste em reais.** A
RPC `create_manual_lesson_entry` grava um `class_log` sem origem, `COMPLETED`, pago por
`v_payable_class_logs` pela tarifa de quem deu (ou `rate_override` por 30 min, se a
direção informar); entra na prévia, no fechamento e no histórico. Aluno do sistema OU
nome livre (`guest_name`, `student_id` nulo, como a experimental). Subtypes: `AULA
EXPERIMENTAL`, `Teste Oral`, `REPOSIÇÃO MANUAL` e `BAIXA MANUAL` (reposição não usa
`REPOSIÇÃO_PROF`, que exige reposição de origem). Motivo (≥ 10 letras) e quem lançou
ficam em `manual_lesson_entries` (só RPC); o professor vê só "Baixa manual pela direção".
Recusa mês fechado (`teacher_closings` ≠ PENDENTE), aula que não terminou, mais de 120
dias, horário já lançado do professor ou do aluno, mesma pessoa de fora no mesmo dia e
tipo, e o dia em que a folha não pagaria (aula da agenda do mesmo par). Cancelar pede
motivo e apaga o lançamento, guardando a trilha. ⚠️ Reposição que ainda vai acontecer
não é baixa: use Atribuição temporária (agenda, presença e folha de sempre). Migration
`20261110140000`, teste `baixa_manual_de_aulas.sql` no release; tour da direção.

### 11/11/2026 — IA fora do ar não é "humano assumiu"

Sintoma: a atendente mandava só "já já alguém da equipe te responde" e calava o
lead. Causa medida nos logs: cota do Gemini estourada (429) e OpenRouter sem
saldo (402). O `callAI` devolvia null, `handleSDR` marcava `ai_handoff = true`
(72 h de silêncio) e o aviso ia ao `ownerPhone`, que é o próprio número central,
ou seja, ninguém era notificado.

Agora (`whatsapp-inbound/ai-outage.ts`, puro e testado):
- Falha de provedor vira ESPERA: um único aviso neutro ao lead ("já te
  respondo"), mensagem devolvida à fila por `defer_sdr_work` (migration
  `20261111120000`), nova tentativa a cada 2 min pelo cron `wisewolf-sdr-work`.
  Quando a IA volta, responde sozinha e pede desculpas pela demora uma vez.
- Só depois de 6 h sem IA o contato vai para humano, com aviso no grupo Comercial.
- A direção recebe a CAUSA e o que fazer (crédito OpenRouter, cota/faturamento
  Gemini, chave) no grupo Direção, no máximo um alerta por hora por escola
  (registro em `ai_wa_messages`, agent `sdr_alert`, kind `ai_outage_alert`).
- Todos os avisos da `handleSDR` (lead pediu humano, disparo de experimental,
  falhas) saem no grupo Comercial; o telefone do admin é só último recurso.
- Teste SQL `atendente_espera_a_ia_voltar.sql` e testes Deno no release.

### 11/11/2026 — Agentes só no OpenRouter; atendente com modelo mais capaz

Decisão da direção: sem faturamento no Gemini, tudo pelo crédito do OpenRouter.
`callAI` não chama mais o Gemini direto (a transcrição de áudio continua
Whisper → Gemini). `SDR_MODELS` (Sonnet 5.5 → Haiku 5.5 → Gemini 3.8 Flash)
atende o lead até a experimental e o fechamento pós-experimental
(`handleSDR` e `handleCareStudent`); os demais agentes usam `OR_MODELS`
(Haiku 5.5 → Gemini 3.8 Flash → GPT-4o-mini). Selftest: `?selftest=ai`
(cadeia da atendente) e `?selftest=or` (cadeia de rotina).

### 11/11/2026 — Guarda de agenda no fechamento pós-experimental

Decisão da direção. Início em até 7 dias depois da assinatura: taxa de matrícula
R$ 49,90 (antes era isenta). Início mais tarde: **guarda de agenda** de R$ 60 por
mês iniciado de espera, com a matrícula INCLUSA, sem somar os R$ 49,90
(8–30 dias = R$ 60; 31–60 = R$ 120; 61–90 = R$ 180). Sai de uma vez no link,
pela mesma cobrança da taxa (`offers.enrollment_fee`).
- Banco (migration `20261111160000`): `private.trial_closing_agenda_hold_months`
  e `_enrollment_charge` são a regra; `trial_closing_create_offer` passa a usá-la
  e grava `agendaHoldMonths`; `get_offer_public` e `claim_enrollment_offer`
  recalculam pelo dia de hoje (`trial_closing_apply_enrollment_charge`) e gravam
  na oferta o que mostram. Só fluxos `school-wise-wolf` com `start_date`.
- Mensagens (`trial-closing.ts`: `agendaHoldRuleText`, `enrollmentChargeLine`) e
  instruções da atendente explicam a guarda e que a matrícula está inclusa.
- Página e contrato: `enrollmentChargeLabel` troca "Taxa de matrícula" por
  "Guarda de agenda (N meses, matrícula inclusa)".

### 11/11/2026 — Experimentais organizadas pela próxima ação, com busca

A direção não achava a experimental realizada para gerar o link: a lista
misturava as etapas, sem busca, na ordem de criação do pedido. Agora
(`lib/trialPipeline.ts`: `groupTrialRows`, `matchesTrialSearch`) a tela abre em
"Em andamento", agrupada pela próxima ação (aula feita → gerar link; registrar
resultado; remarcar; link enviado; agendadas), parados primeiro e aula mais
recente em cima. A busca por nome (sem acento) ou telefone procura em todas as
etapas, inclusive convertidos e perdidos.

### 11/11/2026 — Idade do lead e responsável antes da experimental

Caso de 10/11 (lead menor de idade): em 10/11 a IA caiu (cota Gemini + OpenRouter sem
saldo), o código antigo marcou handoff de 72 h e ninguém respondeu por 28 h; a
equipe perguntou a idade e pediu o contato do responsável na mão. Regra da direção: a
atendente SEMPRE pergunta a idade; menor de 18 só tem a experimental pedida aos
professores com nome e WhatsApp de um responsável ciente. `whatsapp-inbound/
lead-age.ts` (puro, testado): o modelo grava `updates.age/guardian_*`, o texto
do lead confirma ("tenho 15 anos"; número solto só se a escola perguntou), e o
veto segura `schedule_trial` de pedido NOVO sem idade ou menor sem responsável,
trocando a promessa "vou verificar o professor" pela pergunta que falta. O
horário escolhido fica no histórico e volta quando a resposta chega.
Remarcação de aula já aceita e pós-experimental não passam pelo veto. Colunas
`crm_leads.age/guardian_name/guardian_phone` (migration `20261111200000`), nota
no CRM. O responsável NÃO é contatado automaticamente.

### 12/11/2026 — Resposta cortada não é "atendente fora do ar"

O grupo recebeu "Atendente IA fora do ar" (lido como desconectado; o WhatsApp
estava `open`). Causa medida: Sonnet/Haiku 5.5 e Gemini 3.8 raciocinam e o
raciocínio conta no `max_tokens: 700` do `callAI` → `finish_reason: length`,
JSON cortado ("sem JSON"/"vazio"). Agora `max_tokens: 2000` + `reasoning:
{ effort: "low" }` (desligar raciocínio dá 400 nesses modelos) e o diag marca
"(cortada no limite)". Alarme: falha só `instavel`/`resposta_invalida` alerta
a direção apenas se o lead esperar 15 min (`AI_OUTAGE_TRANSIENT_GRACE_MS`);
sem crédito, cota ou chave alertam na hora.

### 12/11/2026 — Pedidos da Débora: pausa, reposição, Planner e frequência do lead

- **Pausa/reativação sem Asaas:** aluno sem cliente, assinatura e cobrança no
  Asaas (pagou integral ou por fora) é pausado só na plataforma (o school-admin
  abortava com `NEW_ENROLLMENT_REQUIRED`) e reativado por
  `reactivate_student_without_billing` (service_role; recusa quem tem vínculo).
- **Reposição pela data real:** falta lançada de mês já encerrado não gera
  reposição (remendo em `log_teacher_classes_engine`). As 42 reposições assim
  criadas em 12/11 foram ENCERRADAS (`closed_reason`, backup em
  `/opt/wisewolf/backups/reposicoes-encerradas-20261112.csv`). Cota e motor
  ignoram reposição encerrada. Aluno que falta (mês corrente) recebe só "Não
  conseguiu comparecer? Combine sua reposição diretamente com seu professor." —
  a IA nunca fala de cota nem marca horário. Professor vê as reposições do mês
  no cartão do painel. ⚠️ O `wisewolf-care-sweeper` foi PAUSADO em 12/11 após
  o incidente (`cron.job.active = false`); religar depois de conferir o release.
- **Planner:** o "Planejar" de Aulas de Hoje descartava o plano gerado (ref do
  aluno). Virou "Preparar aula" e gera sozinho. Pop-up de 60 a 10 min antes da
  aula ("Ver o plano"/"Agora não"/"Não mostrar mais", preferência em
  `teacher_lesson_plan_prompt_prefs`, religa no Planner).
- **Frequência do lead:** a atendente sonda (uma vez, transparente, sem
  compromisso) quantas vezes por semana o lead pensa em estudar
  (`crm_leads.weekly_frequency`). `lead-frequency.ts` estima pelos horários
  livres de 14 dias em quantos dias cada professor tem aquele horário (±30 min),
  filtra a lista de experimental para horários que comportam a continuidade e o
  convite vai primeiro a esses professores. Nada é reservado; nunca bloqueia a
  experimental.

### 09/11/2026 — Contrato completo para quem estuda sem contrato no sistema

Aluno matriculado à mão (`contract_accepted = false`) não tinha como assinar: a
única porta era a página de matrícula. Agora a direção gera o contrato na ficha
(botão **Contrato**, só para esses alunos) ou na lista do topo de **Contratos**, e
o aluno ou o responsável assina por link no WhatsApp (`/assinar-contrato?token=`),
sem login. Texto = a versão que a escola oferece (Wise Wolf: v2), sem texto novo.
O contrato repete mensalidade, vencimento e aulas fixas de 30 min da ficha; a
direção escolhe só prazo (1, 6 ou 12 meses) e início. Quem pagou adiantado só tem
contrato depois do fim do período pago (a Cláusula 3 só fala em parcelas). Nada é
cobrado. O link mascara CPF/e-mail/telefone e não traz endereço; só o hash fica
guardado; 14 dias, um vivo por aluno. A assinatura grava perfil, versão
(`contract_terms_acceptances`, origem `STUDENT_CONTRACT_LINK`), a cópia em
`tenant_contract_records` (STUDENT), aviso à Direção, e recusa se valor,
vencimento, aulas ou versão mudaram depois do link. ⚠️ Liga `app.enrollment_claim`
só no update do perfil: sem isso o aluno antigo receberia as boas-vindas da
matrícula. ⚠️ Assinado, o aluno entra nas regras de cobrança que exigem contrato
aceito. Migration `20261107120000`, teste `contrato_completo_para_aluno_antigo.sql`,
rota anônima `sign_student_contract` no hardening, tour da direção. Fluxo:
[runbook](docs/runbooks/student-contract-for-legacy-students.md).
