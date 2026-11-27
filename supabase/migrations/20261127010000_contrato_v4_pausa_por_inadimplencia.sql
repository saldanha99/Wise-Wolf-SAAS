-- Contrato do aluno v4: Cláusula 10 — Da Inadimplência e da Pausa das Aulas.
--
-- Decisão do Vinícius (27/11/2026): os contratos NOVOS dizem o que acontece
-- com o atraso — pausa das aulas a partir do 7º dia útil (com aviso), horário
-- e professor reservados por 15 dias e depois liberados, e, passados 30 dias,
-- rescisão por inadimplência e negativação com comunicação prévia. Quem já
-- assinou continua com a versão gravada no aceite (o texto não muda nem é
-- reassinado). A cobrança diária só fala em perder o horário/professor e em
-- negativação para quem assinou a v4 (`notify-payment-due/daily.ts`).
--
-- Reexecutável: roda de novo em todo ensaio do release.

insert into public.contract_terms_versions (contract_kind, version, includes_lesson_recording, description)
values ('STUDENT', 4, true, 'Inclui a Cláusula 10 — Da Inadimplência e da Pausa das Aulas (pausa a partir do 7º dia útil, horário reservado por 15 dias, rescisão e negativação após 30 dias); o Foro passa a ser a Cláusula 11.')
on conflict (contract_kind, version) do nothing;

update public.tenant_contract_terms
   set terms_version = 4, decided_at = now(),
       note = 'Vinícius, 27/11/2026: contratos novos com a cláusula da inadimplência e da pausa das aulas (v4).'
 where tenant_id = 'school-wise-wolf' and contract_kind = 'STUDENT' and terms_version = 3;
