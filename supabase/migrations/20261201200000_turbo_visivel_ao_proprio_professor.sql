-- Turbo visível ao próprio professor (01/12/2026). Só a TELA; a regra do Turbo
-- (rolling_30_days, carteira mínima, contestação) não muda.
--
-- 1. Desde 20260826100000, teacher_turbo_status só respondia a SCHOOL_ADMIN,
--    COORDINATOR e SUPER_ADMIN. O card do professor lê o status por
--    teacher_pay_projection -> teacher_turbo_status e recebia
--    {"status":"UNKNOWN","blocked_by":"sem_permissao"}: a tela mostrava
--    "Turbo bloqueado" e "0 dias sem falta" para TODOS os professores, inclusive
--    para quem estava com o Turbo ligado (caso Mateus, 01/12). Agora o professor
--    lê o PRÓPRIO status (auth.uid() = p_teacher, mesmo tenant ativo). Um
--    professor continua sem ler o de outro.
-- 2. teacher_turbo_status_at é SECURITY DEFINER sem checagem própria e estava
--    com EXECUTE para authenticated: qualquer usuário logado lia o status de
--    qualquer professor por ela. Nenhuma tela chama essa função; quem usa são
--    funções SECURITY DEFINER (rodam como dono). Fica só para service_role.
-- 3. teacher_pay_projection_unchecked ainda comparava a carteira com 10 alunos
--    para o "potencial do mês com Turbo". A régua da Wise Wolf é 7 desde
--    09/09/2026 (mesma CASE de teacher_turbo_status_at).
--
-- Rollback: deploy/vps/one-shots/20261201-turbo-visivel-ao-professor-rollback.sql

begin;

CREATE OR REPLACE FUNCTION public.teacher_turbo_status(p_teacher uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_role text;
  v_jwt_role text;
  v_tenant text;
  v_teacher_tenant text;
BEGIN
  v_jwt_role := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role',
    ''
  );

  IF v_jwt_role = 'service_role' THEN
    v_role := 'SUPER_ADMIN';
  ELSE
    v_role := public._my_role();
    v_tenant := public._my_tenant_id();
  END IF;

  -- Direção/coordenação leem a escola; o professor lê só o próprio status.
  IF NOT COALESCE(
    v_role IN ('SCHOOL_ADMIN', 'COORDINATOR', 'SUPER_ADMIN')
    OR (v_role = 'TEACHER' AND p_teacher IS NOT NULL AND p_teacher = auth.uid()),
    false
  ) THEN
    RETURN jsonb_build_object('active', false, 'status', 'UNKNOWN', 'blocked_by', 'sem_permissao');
  END IF;

  SELECT p.tenant_id INTO v_teacher_tenant
  FROM public.profiles p
  WHERE p.id = p_teacher;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('active', false, 'status', 'UNKNOWN', 'blocked_by', 'professor_invalido');
  END IF;

  IF v_role <> 'SUPER_ADMIN' AND v_teacher_tenant IS DISTINCT FROM v_tenant THEN
    RETURN jsonb_build_object('active', false, 'status', 'UNKNOWN', 'blocked_by', 'sem_permissao');
  END IF;

  RETURN public.teacher_turbo_status_at(p_teacher, public.teacher_turbo_business_date());
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.teacher_turbo_status_at(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_turbo_status_at(uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.teacher_pay_projection_unchecked(p_teacher uuid, p_month text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_month text; v_start date; v_end date; v_tenant text;
        v_logged_n int; v_logged numeric; v_pot_base numeric; v_pot_turbo numeric;
        v_active int; v_next int; v_next_rate numeric; v_base numeric; v_tiers jsonb;
        v_required int;
BEGIN
  v_month := COALESCE(p_month, to_char(current_date,'YYYY-MM'));
  v_start := (v_month||'-01')::date;
  v_end   := (date_trunc('month', v_start) + INTERVAL '1 month - 1 day')::date;

  SELECT tenant_id INTO v_tenant FROM profiles WHERE id = p_teacher;
  SELECT rate INTO v_base FROM teacher_pay_tiers WHERE tenant_id = v_tenant AND min_students = 1;
  v_base := COALESCE(v_base, 0);
  -- Mesma carteira mínima de teacher_turbo_status_at (7 na Wise Wolf desde 09/09/2026).
  v_required := CASE WHEN v_tenant = 'school-wise-wolf' AND v_end >= DATE '2026-09-09' THEN 7 ELSE 10 END;

  SELECT count(*), COALESCE(sum(v.rate_efetivo),0) INTO v_logged_n, v_logged
  FROM v_payable_class_logs v
  WHERE v.teacher_id = p_teacher AND to_char(v.class_date,'YYYY-MM') = v_month;

  SELECT count(*) INTO v_active FROM teacher_carteira(p_teacher);

  WITH aulas_previstas AS (
    SELECT b.student_id
    FROM bookings b
    CROSS JOIN generate_series(v_start, v_end, '1 day') d
    WHERE b.teacher_id = p_teacher AND b.student_id IS NOT NULL
      AND COALESCE(b.status,'SCHEDULED') = 'SCHEDULED'
      AND dow_name_to_int(b.day_of_week) = EXTRACT(dow FROM d)::int
      AND (b.start_date IS NULL OR d >= b.start_date)
  )
  SELECT COALESCE(count(*),0) * v_base,
         COALESCE(sum(COALESCE(
           (SELECT t.rate FROM teacher_pay_tiers t
             WHERE t.tenant_id = v_tenant AND t.min_students <= c.rnk
             ORDER BY t.min_students DESC LIMIT 1), v_base)), 0)
    INTO v_pot_base, v_pot_turbo
  FROM aulas_previstas a
  LEFT JOIN teacher_carteira(p_teacher) c ON c.student_id = a.student_id;

  IF v_active < v_required THEN v_pot_turbo := v_pot_base; END IF;

  SELECT min_students, rate INTO v_next, v_next_rate FROM teacher_pay_tiers
   WHERE tenant_id = v_tenant AND min_students > v_active ORDER BY min_students ASC LIMIT 1;

  -- Faixas reais da escola, em ordem — a fonte do texto mostrado ao professor.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('min_students', t.min_students, 'rate', t.rate)
                            ORDER BY t.min_students), '[]'::jsonb)
    INTO v_tiers FROM teacher_pay_tiers t WHERE t.tenant_id = v_tenant;

  RETURN jsonb_build_object(
    'month', v_month, 'turbo', teacher_turbo_status(p_teacher),
    'lessons_logged', v_logged_n, 'amount_logged', round(v_logged,2),
    'amount_potential_base', round(v_pot_base,2), 'amount_potential_turbo', round(v_pot_turbo,2),
    'active_students', v_active, 'next_tier_at', v_next, 'next_tier_rate', v_next_rate,
    'students_to_next', CASE WHEN v_next IS NULL THEN NULL ELSE v_next - v_active END,
    'base_rate', v_base, 'tiers', v_tiers
  );
END; $function$;

commit;
