# Contrato completo para aluno sem contrato no sistema

Quem foi matriculado à mão nunca assinou contrato no sistema
(`profiles.contract_accepted = false`). A única porta de assinatura era a página
de matrícula. Desde a migration `20261107120000` a direção gera o contrato pela
ficha do aluno (ou pela lista em Contratos) e o aluno assina por um link no
WhatsApp, sem login.

## O que a direção faz

1. **Contratos**: a lista "alunos estudam sem contrato no sistema" mostra quem
   tem aula fixa na agenda e nunca assinou, com o que falta em cada um. Na ficha
   do aluno aparece o botão **Contrato** para os mesmos alunos.
2. Escolhe o **prazo** (mensal, 6 ou 12 meses) e o **início**.
3. Deixa marcado o envio pelo WhatsApp da escola ou desmarca para copiar o link.
4. Confere e clica em **Gerar contrato**.

O contrato repete o que está na ficha: mensalidade, vencimento e número de aulas
fixas de 30 minutos na semana. Para mudar valor ou frequência, use **Mudar
plano** antes. Nada de cobrança é criado ou alterado.

## Regras

- **Texto**: o que a escola oferece hoje em `tenant_contract_terms` (Wise Wolf:
  versão 2, com a Cláusula 8). Não há texto novo.
- **Prazo**: 6 ou 12 meses traz a multa de 30% sobre o restante (Cláusula 6). O
  mensal renova sozinho.
- **Início**: entre hoje e 60 dias depois. Quem pagou adiantado
  (`paid_through` no futuro) só tem contrato a partir do fim do período pago,
  porque a Cláusula 3 só descreve parcelas mensais.
- **Quem assina**: o aluno, ou o responsável quando o aluno é da turma KIDS, tem
  responsável cadastrado ou é menor pela data de nascimento. O link vai para o
  WhatsApp de quem assina (o do responsável sai do atestado da escola, a mesma
  régua do termo do registro das aulas).
- **Bloqueios** (o botão mostra cada um): aluno inativo, suspenso ou saindo;
  mensalidade zero; sem vencimento; sem aula fixa; sem endereço; sem nome
  completo ou CPF de quem assina; escola sem endereço de portal.
- **Link**: 14 dias, um vivo por aluno. Gerar outro derruba o anterior. Só o
  hash fica no banco; para reenviar, gere outro.
- **Privacidade do link**: CPF, e-mail e telefone chegam mascarados e o endereço
  não chega. Falta de CEP ou número é preenchida pela pessoa na própria página e
  só completa o cadastro, nunca troca o que já existe.

## O que a assinatura grava

Numa transação (`sign_student_contract`):

- `profiles`: `contract_accepted`, `accepted_at`, `typed_signature`,
  `signature_ip`, `signature_hash`, CEP e número quando faltavam, e
  `documentation_status = APPROVED` quando estava pendente;
- `contract_terms_acceptances`: a versão, com origem `STUDENT_CONTRACT_LINK` e
  se quem assinou foi o responsável;
- `tenant_contract_records` (`STUDENT`): a cópia do que foi assinado. "Meu
  contrato" e Contratos leem daqui (`get_student_signed_contract`), porque a
  ficha muda depois e o contrato assinado não;
- aviso no grupo da Direção (`student-contract-signed:<id>`).

A assinatura recusa quando a mensalidade, o vencimento ou o número de aulas
mudaram depois do link (`condicoes_mudaram`), ou quando a escola trocou a
versão do texto (`versao_desatualizada`). Nos dois casos, gere outro link.

⚠️ A assinatura liga `app.enrollment_claim` só durante o update do perfil: sem
isso o gatilho `handle_contract_signed_hook` mandaria ao aluno antigo a mensagem
de boas-vindas da matrícula.

⚠️ Depois de assinar, o aluno passa a valer como aluno com contrato em todo o
sistema: entra nas regras de cobrança que exigem contrato aceito
(`notify-payment-due`, cobrança diária) e a renovação pela ficha deixa de pedir
documento externo.

## Arquivos

- Migration `supabase/migrations/20261107120000_contrato_completo_para_aluno_antigo.sql`
- Teste `supabase/tests/contrato_completo_para_aluno_antigo.sql`
- Edge `tenant-legal-assets`, ação `studentContract` (soma a identidade da escola
  com a assinatura temporária)
- Telas: `components/StudentContractModal.tsx`,
  `components/StudentsWithoutContract.tsx`, `components/StudentContractSign.tsx`
  (`/assinar-contrato?token=`), `components/ContractView.tsx`,
  `components/ContractManagement.tsx`
- Regras da tela: `lib/studentContract.ts`

## Consultas

Situação dos links (sem dado pessoal):

```sql
select status, count(*), max(created_at)
  from private.student_contract_offers group by 1;
```

Quem ainda estuda sem contrato, por escola: `select public.list_students_without_contract('<escola>');`
como direção, ou a lista em Contratos.
