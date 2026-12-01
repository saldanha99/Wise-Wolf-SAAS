-- Rollback de supabase/migrations/20261201200000_turbo_visivel_ao_proprio_professor.sql
-- Definições EXATAS em produção antes da mudança (lidas em 01/12/2026 com pg_get_functiondef) + grant antigo.
-- Rodar como supabase_admin: docker exec -i supabase-db psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < este_arquivo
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

  IF NOT COALESCE(v_role IN ('SCHOOL_ADMIN', 'COORDINATOR', 'SUPER_ADMIN'), false) THEN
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

CREATE OR REPLACE FUNCTION public.teacher_pay_projection_unchecked(p_teacher uuid, p_month text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_month text; v_start date; v_end date; v_tenant text;
        v_logged_n int; v_logged numeric; v_pot_base numeric; v_pot_turbo numeric;
        v_active int; v_next int; v_next_rate numeric; v_base numeric; v_tiers jsonb;
BEGIN
  v_month := COALESCE(p_month, to_char(current_date,'YYYY-MM'));
  v_start := (v_month||'-01')::date;
  v_end   := (date_trunc('month', v_start) + INTERVAL '1 month - 1 day')::date;

  SELECT tenant_id INTO v_tenant FROM profiles WHERE id = p_teacher;
  SELECT rate INTO v_base FROM teacher_pay_tiers WHERE tenant_id = v_tenant AND min_students = 1;
  v_base := COALESCE(v_base, 0);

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

  IF v_active < 10 THEN v_pot_turbo := v_pot_base; END IF;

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

GRANT EXECUTE ON FUNCTION public.teacher_turbo_status_at(uuid, date) TO authenticated;
commit;
