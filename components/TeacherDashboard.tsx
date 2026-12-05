import TeacherStudentTerms from './TeacherStudentTerms';

import React, { useEffect, useState } from 'react';
import { useWolfieCheckins, WolfieCheckinNote } from './WolfieCheckinNote';
import { ReviewSummariesButton } from './ReviewSummariesButton';
import { Users, Clock, CheckCircle, TrendingUp, Calendar, ArrowRight, BookOpen, Video, Zap, AlertCircle, Lock, MessageCircle, Send, RefreshCw, Sparkles, FileText } from 'lucide-react';
import { whatsappService } from '../services/whatsappService';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { FUNCTIONS_URL, SUPABASE_ANON_KEY, supabase } from '../lib/supabase';
import { closingReportTotal, formatClosingAmount, type ClosingAdjustmentDetail } from '../lib/teacherClosingReport';
import { localMonth, localYMD } from '../lib/dateUtils';
import { lessonMeetingLink, officialLessonRoom, type LessonRoom } from '../lib/lessonRooms';
import { coverageAgendaItems, coverageCaption, coverageDisplayTime, type CoverageAgendaRow } from '../lib/coverageAgenda';
import { normalizeWeekdayToIndex } from '../lib/weekday';
import { setPlannerIntent, PLANNER_REQUEST } from '../lib/plannerIntent';
import { setTranscriptIntent } from '../lib/transcriptIntent';
import { User as UserType } from '../types';
import FinancialClosingModal from './FinancialClosingModal';
import { WolfieAssignButton } from './WolfieAssignButton';
import AutomacaoSmart from './AutomacaoSmart';
import TeacherAffiliateCard from './TeacherAffiliateCard';
import TeacherTurboCard from './TeacherTurboCard';
import KidsLinkCard from './kids/KidsLinkCard';
import RealmsLinkCard from './realms/RealmsLinkCard';
import TeacherMonthAbsencesCard from './TeacherMonthAbsencesCard';
import TeacherPunctualityCard from './TeacherPunctualityCard';
import TeacherContractAccept from './TeacherContractAccept';
import { useTeacherHandbookAck } from '../lib/useTeacherHandbookAck';

interface TeacherDashboardProps {
  user: UserType;
  tenantId?: string;
  onNavigate?: (tab: string) => void;
}

function saoPauloDateTime(value: string): { date: string; time: string } | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    date: `${byType.year}-${byType.month}-${byType.day}`,
    time: `${byType.hour}:${byType.minute}`,
  };
}

const TeacherDashboard: React.FC<TeacherDashboardProps> = ({ user, tenantId, onNavigate }) => {
  // Treinamento obrigatório: lembrete no Início até o professor confirmar a leitura.
  const { acknowledged: handbookRead } = useTeacherHandbookAck(user?.id);
  // monthlyEarnings é `null` quando o servidor não respondeu: a tela mostra "—"
  // em vez de inventar um número. Valor de aula não se estima no navegador.
  const [stats, setStats] = useState<{
    activeStudents: number;
    classesToday: number;
    monthlyEarnings: number | null;
    closingAdjustments: ClosingAdjustmentDetail[];
    closingDiffers: boolean;
    completionRate: number;
  }>({
    activeStudents: 0,
    classesToday: 0,
    monthlyEarnings: null,
    closingAdjustments: [],
    closingDiffers: false,
    completionRate: 100
  });
  const [upcomingLessons, setUpcomingLessons] = useState<any[]>([]);
  // Check-in do Wolfie na véspera da aula (só leitura, só alunos deste professor).
  const wolfieCheckins = useWolfieCheckins(
    upcomingLessons.map((aula) => aula.studentId).filter(Boolean),
  );
  const [chartData, setChartData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [sentReminders, setSentReminders] = useState<Set<string>>(new Set());
  const [complianceLocked, setComplianceLocked] = useState({ isLocked: false, reason: '' });
  const [teacherWa, setTeacherWa] = useState<{ automation: boolean | null }>({ automation: null });
  // Estado por aula: 'sending' | 'sent' | 'error'
  const [dispatching, setDispatching] = useState<Record<string, 'sending' | 'sent' | 'error'>>({});
  // Aceite de contrato PJ pendente (contas criadas sem passar pelo onboarding nascem com
  // contract_accepted=false e não tinham caminho de regularização).
  const [contractPending, setContractPending] = useState(false);
  const [showContractModal, setShowContractModal] = useState(false);

  const effectiveTenantId = tenantId || user.tenantId;

  // Busca somente o modo. Os demais dados do envio ficam no servidor.
  useEffect(() => {
    if (!user?.id) return;
    // Fail-safe: enquanto a preferência não foi confirmada pelo servidor, o
    // disparo manual fica bloqueado para não concorrer com uma possível AUTO.
    setTeacherWa(previous => ({ ...previous, automation: null }));
    (async () => {
      const { data } = await supabase
        .from('profiles')
        .select('date_automation_enabled')
        .eq('id', user.id)
        .single();
      if (data) {
        setTeacherWa({
          automation: typeof data.date_automation_enabled === 'boolean'
            ? data.date_automation_enabled
            : null,
        });
      }
    })();
  }, [user?.id]);

  // Verifica se o professor ainda não aceitou o contrato PJ (regularização).
  useEffect(() => {
    if (!user?.id) return;
    (async () => {
      const { data } = await supabase
        .from('profiles')
        .select('contract_accepted')
        .eq('id', user.id)
        .single();
      setContractPending(data ? data.contract_accepted !== true : false);
    })();
  }, [user?.id]);

  // O navegador envia apenas a identidade da ocorrência; destino, instância,
  // template, horário e link são validados e montados no servidor.
  const handleDispatch = async (aula: any, key: string) => {
    setDispatching(prev => ({ ...prev, [key]: 'sending' }));
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData?.session?.access_token) {
        throw new Error('Sessão expirada. Entre novamente.');
      }

      const response = await fetch(`${FUNCTIONS_URL}/send-class-notification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${sessionData.session.access_token}`,
          'apikey': SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          action: 'CLASS_REMINDER',
          source_id: aula.source_id,
          source_type: aula.source_type,
          class_date: aula.class_date,
        }),
      });

      const rawBody = await response.text();
      let fnData: any = {};
      try {
        fnData = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        fnData = { raw: rawBody };
      }

      if (!response.ok) {
        const reason = fnData?.error
          ? `${fnData.error}`
          : `status_${response.status}`;
        if (reason === "whatsapp_instance_unavailable") {
          throw new Error("Seu WhatsApp não está conectado para disparos de aluno. Verifique a conexão em Conexão Pessoal.");
        }
        if (reason === "evolution_api_key_not_configured") {
          throw new Error("Erro de configuração do provedor de WhatsApp (API key).");
        }
        if (reason === "invalid_student_phone") {
          throw new Error("Número do aluno inválido.");
        }
        if (reason === "notification_already_claimed") {
          throw new Error(
            "Este envio já foi solicitado, mas o WhatsApp ainda não confirmou a entrega.",
          );
        }
        const detail = fnData?.provider_response
          ? ` (${fnData.provider_response})`
          : fnData?.status
          ? ` [provider status ${fnData.status}]`
          : '';
        throw new Error(`${reason}${detail}`);
      }
      if (fnData?.error) throw new Error(fnData.error);
      if (
        fnData?.delivery !== 'accepted' ||
        typeof fnData?.provider_message_id !== 'string' ||
        !fnData.provider_message_id.trim()
      ) {
        throw new Error('O WhatsApp não confirmou o envio. A solicitação não será repetida automaticamente.');
      }
      setDispatching(prev => ({ ...prev, [key]: 'sent' }));
    } catch (err: any) {
      console.error('Erro ao disparar:', err);
      setDispatching(prev => ({ ...prev, [key]: 'error' }));
      alert(`Erro ao disparar: ${err.message || 'tente novamente'}`);
    }
  };

  // Client-side watchdog removed in favor of Server-side Automation (Cron 6am-6:30am)
  // See supabase/functions/prepare-daily-reminders

  useEffect(() => {
    if (user && (tenantId || user.tenantId)) {
      fetchDashboardData();
    }
  }, [user, tenantId]);

  const fetchDashboardData = async () => {
    setLoading(true);
    try {
      // 1. Check Compliance Lock First
      const { data: pendingClosings } = await supabase
        .from('teacher_closings')
        .select('*')
        .eq('teacher_id', user.id)
        .in('status', ['PAID_WAITING_NF', 'REJECTED']);

      let isLocked = false;
      let lockReason = '';

      if (pendingClosings && pendingClosings.length > 0) {
        const fiveDaysAgo = new Date();
        fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5);

        const overdueClosing = pendingClosings.find(c => new Date(c.updated_at) < fiveDaysAgo);

        if (overdueClosing) {
          isLocked = true;
          lockReason = overdueClosing.status === 'REJECTED'
            ? 'Você possui uma nota fiscal rejeitada há mais de 5 dias. Regularize para visualizar seus ganhos.'
            : 'Você possui um pagamento recebido sem nota fiscal emitida há mais de 5 dias. Envie a NF para liberar o acesso.';
        }
      }
      setComplianceLocked({ isLocked, reason: lockReason });


      // 2. Fetch Dashboard Stats
      const now = new Date();
      const todayISO = localYMD(now);
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

      // 1. Fetch Bookings for stats
      const { data: bookings } = await supabase
        .from('bookings')
        .select('student_id, day_of_week, time_slot, module, start_date')
        .eq('teacher_id', user.id)
        .eq('tenant_id', effectiveTenantId)
        .eq('status', 'SCHEDULED')
        .or(`start_date.lte.${todayISO},start_date.is.null`);

      const uniqueStudents = new Set(bookings?.map(b => b.student_id));

      // 2. Classes Today
      const todayIndex = (now.getDay() + 6) % 7;
      const { data: todayOccurrences, error: occurrencesError } = await supabase.rpc('list_teacher_lesson_booking_occurrences', {
        p_from: todayISO, p_to: todayISO,
      });
      if (occurrencesError) throw occurrencesError;
      const todayBookings = todayOccurrences || [];
      const { data: lessonRooms, error: roomsError } = await supabase.rpc('get_my_lesson_rooms', { p_from: todayISO, p_to: todayISO });
      if (roomsError) throw roomsError;

      const { data: todayRepos } = await supabase
        .from('reschedules')
        .select(`
          *,
          student:student_id(id, full_name, avatar_url, module, meeting_link, phone)
        `)
        .eq('teacher_id', user.id)
        .eq('date', todayISO)
        .eq('tenant_id', effectiveTenantId);

      // Coberturas de HOJE, nos dois sentidos. A que este professor ASSUMIU entra
      // na lista (é aula dele hoje, mesmo sendo agendamento de outro); a que ele
      // CEDEU sai (quem dá é o substituto). Até 18/09/2026 nada disso aparecia
      // aqui — o substituto abria o Início e via "sem aulas".
      const { data: coverageRows, error: coverageError } = await supabase
        .from('class_coverages')
        .select(`
          id, booking_id, class_date, class_time, status, notes, original_teacher_id, cover_teacher_id,
          student:student_id(id, full_name, phone, avatar_url, module, meeting_link),
          original_teacher:original_teacher_id(full_name),
          cover_teacher:cover_teacher_id(full_name)
        `)
        .eq('tenant_id', effectiveTenantId)
        .eq('class_date', todayISO)
        .eq('status', 'confirmed');
      if (coverageError) throw coverageError;
      const todayCoverages = coverageAgendaItems((coverageRows || []) as unknown as CoverageAgendaRow[], user.id);
      const cededBookingIds = new Set(
        todayCoverages.filter(c => c.papel === 'cedida' && c.bookingId).map(c => c.bookingId as string)
      );
      const assumedToday = todayCoverages.filter(c => c.papel === 'assumida');

      // Lançamentos do mês — usados para a AGENDA (esconder da lista "próximas
      // aulas" o que já foi lançado) e para o gráfico da semana. Não servem mais
      // para calcular dinheiro: ver o bloco logo abaixo.
      const { data: logs } = await supabase
        .from('class_logs')
        .select('presence, subtype, class_date, created_at, booking_id, reschedule_id, appointment_id, payment_hold')
        .eq('teacher_id', user.id)
        .gte('class_date', startOfMonth);

      // 3. Ganhos e carteira: UMA fonte só, a mesma do Financeiro e da folha.
      //
      // Este bloco calculava `aulas × hourly_rate` aqui no navegador. Isso ignora
      // a faixa por antiguidade (do 10º aluno em diante a aula vale mais), ignora
      // override do diretor e conta aula que não paga (perfil não faturável,
      // experimental sem comparecimento, duplicata). Em 12/08/2026 o professor viu
      // R$ 304,00 aqui e R$ 301,00 no Financeiro, e abriu chamado — com razão.
      // A regra do projeto é antiga: NUNCA estimar valor de aula no cliente.
      //
      // `active_students` vem junto porque é a mesma carteira que destrava o turbo.
      // Contar `bookings` distintos trazia o perfil de TREINAMENTO e mostrava 11
      // para quem tem 10 — bem no limite da regra dos 10 alunos.
      const [{ data: projection, error: projectionErr }, { data: closingReport, error: closingReportError }] =
        await Promise.all([
          supabase.rpc('teacher_pay_projection', { p_teacher: user.id }),
          supabase.rpc('get_teacher_closing_report', { p_teacher_id: user.id, p_month: localMonth(now) }),
        ]);

      if (projectionErr) throw projectionErr;

      const monthlyEarnings = closingReportError ? null : closingReportTotal(closingReport);
      setStats({
        activeStudents: Number(projection?.active_students ?? uniqueStudents.size),
        classesToday: (todayBookings.filter((o: any) => !cededBookingIds.has(o.booking_id)).length + (todayRepos?.length || 0) + assumedToday.length),
        monthlyEarnings,
        closingDiffers: !closingReportError && closingReport?.closing != null && monthlyEarnings !== Number(closingReport?.resumo?.valor_total),
        closingAdjustments: closingReportError ? [] : closingReport?.resumo?.ajustes_detalhe ?? [],
        completionRate: 100
      });

      // 4. Upcoming Lessons
      const currentHour = now.getHours();
      const currentMin = now.getMinutes();
      const currentTimeStr = `${currentHour.toString().padStart(2, '0')}:${currentMin.toString().padStart(2, '0')}`;

      const { data: bComplete } = await supabase
        .from('bookings')
        .select(`
          id, day_of_week, time_slot,
          student:student_id(id, full_name, avatar_url, module, meeting_link, phone)
        `)
        .eq('teacher_id', user.id)
        .eq('tenant_id', effectiveTenantId)
        .eq('status', 'SCHEDULED')
        .or(`start_date.lte.${todayISO},start_date.is.null`);

      const todayFixed = (todayOccurrences || []).flatMap((occurrence: any) => {
        const booking = (bComplete || []).find((row: any) => row.id === occurrence.booking_id);
        return booking ? [{ ...booking, time_slot: occurrence.start_time, lesson_advance_id: occurrence.lesson_advance_id }] : [];
      });

      // 3. Trials Today (from appointments table)
      const { data: trials } = await supabase
        .from('appointments')
        .select(`
          id, start_time, student_name, student_phone, type, status, meeting_link
        `)
        .eq('teacher_id', user.id)
        .in('type', ['experimental', 'oral_test'])
        .eq('status', 'scheduled')
        .gte('start_time', `${todayISO}T00:00:00-03:00`)
        .lt('start_time', `${localYMD(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))}T00:00:00-03:00`)
        .eq('tenant_id', effectiveTenantId);

      const upcomingRegular = (todayFixed as any[])
        .filter(b => !cededBookingIds.has(b.id))
        .filter(b => b.time_slot >= currentTimeStr && !logs?.some(l => l.booking_id === b.id && l.class_date === todayISO))
        .map(b => ({
          name: (b.student as any)?.full_name || 'Desconhecido',
          studentId: (b.student as any)?.id || null,
          time: b.time_slot,
          module: (b.student as any)?.module || 'N/A',
          img: (b.student as any)?.avatar_url || `https://ui-avatars.com/api/?name=${(b.student as any)?.full_name}`,
          officialRoom: !!officialLessonRoom((lessonRooms || []) as LessonRoom[], 'booking', b.id, todayISO)?.meeting_uri,
          meet: lessonMeetingLink((lessonRooms || []) as LessonRoom[], 'booking', b.id, todayISO, (b.student as any)?.meeting_link),
          phone: (b.student as any)?.phone,
          type: b.lesson_advance_id ? 'ANTECIPAÇÃO' : 'REGULAR',
          source_id: b.id,
          source_type: 'BOOKING',
          class_date: todayISO,
        }));

      const upcomingRepos = (todayRepos || [])
        .filter(r => r.time >= currentTimeStr && !logs?.some(l => l.reschedule_id === r.id && l.class_date === todayISO))
        .map(r => ({
          name: (r.student as any)?.full_name || 'Reposição',
          time: r.time,
          module: (r.student as any)?.module || 'N/A',
          img: (r.student as any)?.avatar_url || `https://ui-avatars.com/api/?name=${(r.student as any)?.full_name || 'R'}`,
          officialRoom: !!officialLessonRoom((lessonRooms || []) as LessonRoom[], 'reschedule', r.id, todayISO)?.meeting_uri,
          meet: lessonMeetingLink((lessonRooms || []) as LessonRoom[], 'reschedule', r.id, todayISO, (r.student as any)?.meeting_link),
          phone: (r.student as any)?.phone,
          type: 'REPOSIÇÃO',
          source_id: r.id,
          source_type: 'RESCHEDULE',
          class_date: todayISO,
        }));

      const upcomingTrials = (trials || [])
        .map(t => ({ row: t, local: saoPauloDateTime(t.start_time) }))
        .filter(({ row: t, local }) => local?.date === todayISO && local.time >= currentTimeStr && !logs?.some(l => l.appointment_id === t.id && l.class_date === todayISO))
        .map(({ row: t, local }) => ({
          name: t.student_name || 'Aula Experimental',
          time: local?.time || '',
          module: t.type === 'oral_test' ? 'TESTE ORAL' : 'EXPERIMENTAL',
          img: `https://ui-avatars.com/api/?name=${t.student_name || 'E'}`,
          officialRoom: !!officialLessonRoom((lessonRooms || []) as LessonRoom[], 'appointment', t.id, todayISO)?.meeting_uri,
          meet: t.type === 'oral_test' ? t.meeting_link : lessonMeetingLink((lessonRooms || []) as LessonRoom[], 'appointment', t.id, todayISO, t.meeting_link || user.meeting_link),
          phone: t.student_phone,
          type: t.type === 'oral_test' ? 'ORAL_TEST' : 'TRIAL',
          source_id: t.id,
          source_type: 'APPOINTMENT',
          class_date: todayISO,
        }));

      // Cobertura assumida hoje: fica na lista até o horário combinado (ou o
      // slot) passar, e some quando a aula já foi lançada.
      const upcomingCoverages = assumedToday
        .filter(c => coverageDisplayTime(c) >= currentTimeStr)
        .filter(c => !logs?.some(l => l.booking_id === c.bookingId && l.class_date === todayISO))
        .map(c => ({
          name: c.studentName,
          studentId: c.studentId,
          time: coverageDisplayTime(c),
          module: coverageCaption(c),
          img: c.studentAvatar,
          officialRoom: !!officialLessonRoom((lessonRooms || []) as LessonRoom[], 'booking', c.bookingId || '', todayISO)?.meeting_uri,
          meet: lessonMeetingLink((lessonRooms || []) as LessonRoom[], 'booking', c.bookingId || '', todayISO, c.studentMeetingLink),
          phone: c.studentPhone,
          type: 'COBERTURA',
          source_id: c.coverageId,
          source_type: 'COVERAGE',
          class_date: todayISO,
        }));

      setUpcomingLessons([...upcomingRegular, ...upcomingRepos, ...upcomingTrials, ...upcomingCoverages]
        .sort((a, b) => a.time.localeCompare(b.time))
      );

      // 5. Weekly Chart Data (Last 7 days)
      const last7DaysLogs = (logs || []).filter(l => {
        const logDate = new Date(l.created_at);
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        return logDate >= sevenDaysAgo;
      });

      const dayShortNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
      const weeklyData = dayShortNames.map((name, index) => {
        const count = last7DaysLogs.filter(l => new Date(l.created_at).getDay() === index).length;
        return { name, aulas: count };
      });

      // Rotate weekly data so today is at the end or in correct order
      const rotatedData = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const dayIndex = d.getDay();
        const count = last7DaysLogs.filter(l => new Date(l.created_at).toLocaleDateString() === d.toLocaleDateString()).length;
        rotatedData.push({ name: dayShortNames[dayIndex], aulas: count });
      }
      setChartData(rotatedData);

      // 6. Check for Closing Popup Trigger
      // Logic: Strictly on the LAST DAY OF THE MONTH to ensure sync.
      // Also allow in the first 5 days of next month as a fallback if they missed it.

      const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      const isLastDay = now.getDate() === lastDayOfMonth.getDate();
      const isFirstDays = now.getDate() <= 5;

      if (isLastDay || isFirstDays) {
        // localMonth (NUNCA toISOString): o professor fecha o mês à noite e, depois das
        // 21h do dia 31, o UTC já está no mês seguinte — o modal abria o mês errado
        // (agosto no dia 31/07) e o fechamento de julho nunca era confirmado.
        let targetMonth = '';
        if (isLastDay) {
          // It is TODAY, the last day
          targetMonth = localMonth(now);
        } else {
          // It is the start of next month, closing the previous one
          targetMonth = localMonth(new Date(now.getFullYear(), now.getMonth() - 1, 1));
        }

        // Check database for status
        const { data: closing } = await supabase
          .from('teacher_closings')
          .select('status, teacher_confirmation_status')
          .eq('teacher_id', user.id)
          .eq('month_year', targetMonth)
          .maybeSingle();

        // If no closing record OR (status is PENDING/REJECTED AND not yet confirmed by teacher) => Show Modal
        const isConfirmed = closing?.teacher_confirmation_status === 'OK' || closing?.teacher_confirmation_status === 'CONTESTADO';

        if (!closing || ((closing.status === 'PENDENTE' || closing.status === 'REJEITADO') && !isConfirmed)) {
          // Additional check: If it is strictly the last day, ensure we are not showing it too early in the day if needed.
          // For now, showing it anytime on the last day is correct.
          setClosingModalMonth(targetMonth);
          setShowClosingModal(true);
        }
      }

    } catch (err) {
      console.error('Dashboard Fetch Error:', err);
    } finally {
      setLoading(false);
    }
  };

  const [showClosingModal, setShowClosingModal] = useState(false);
  const [closingModalMonth, setClosingModalMonth] = useState('');

  return (
    <div className="space-y-6 md:space-y-8 animate-fade-in-up font-sans">
      <TeacherStudentTerms compact />

      {/* Financial Closing Modal */}
      {showClosingModal && (
        <FinancialClosingModal
          user={user}
          tenantId={tenantId}
          month={closingModalMonth}
          onClose={() => setShowClosingModal(false)}
          onSuccess={() => {
            setShowClosingModal(false);
            fetchDashboardData();
          }}
        />
      )}

      {handbookRead === false && (
        <div className="bg-gradient-to-r from-[#000F66] to-[#1A2690] text-white p-4 md:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-4 shadow-lg">
          <div className="p-2 bg-white/10 rounded-xl self-start">
            <AlertCircle size={24} />
          </div>
          <div className="flex-1">
            <h3 className="font-bold">Treinamento obrigatório pendente</h3>
            <p className="text-sm text-white/80">
              Leia o Manual do Professor: Teacher Exchange, reposições, feriados, avisos de ausência, aula experimental e o que não é papel do professor.
            </p>
          </div>
          <button
            onClick={() => onNavigate?.('teacher-handbook')}
            className="bg-[#E31B23] text-white px-6 py-3 rounded-xl text-xs font-bold hover:brightness-110 transition-all shadow-lg whitespace-nowrap self-start sm:self-auto"
          >
            Ler o manual
          </button>
        </div>
      )}

      {user?.id && <TeacherMonthAbsencesCard teacherId={user.id} onOpen={() => onNavigate?.('reschedules')} />}
      {user?.id && <TeacherTurboCard teacherId={user.id} />}

      {/* Aceite de contrato PJ pendente — banner de regularização */}
      {contractPending && (
        <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-4 animate-in slide-in-from-top-4">
          <div className="p-2 bg-amber-100 dark:bg-amber-900/30 rounded-xl text-amber-600 dark:text-amber-400 self-start">
            <AlertCircle size={24} />
          </div>
          <div className="flex-1">
            <h3 className="font-bold text-amber-700 dark:text-amber-400">Aceite do contrato pendente</h3>
            <p className="text-sm text-amber-700/80 dark:text-amber-300/80 font-medium">
              Você ainda não assinou o contrato de prestação de serviços PJ. É rápido e necessário para regularizar seu cadastro.
            </p>
          </div>
          <button
            onClick={() => setShowContractModal(true)}
            className="bg-amber-600 text-white px-6 py-3 rounded-xl text-xs font-bold hover:bg-amber-700 transition-all shadow-lg whitespace-nowrap self-start sm:self-auto"
          >
            Revisar e assinar
          </button>
        </div>
      )}

      {showContractModal && user?.id && (
        <TeacherContractAccept
          userId={user.id}
          onClose={() => setShowContractModal(false)}
          onAccepted={() => { setShowContractModal(false); setContractPending(false); }}
        />
      )}

      {/* Header Section */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <h2 className="text-2xl font-(family-name:--font-display) font-extrabold text-brand-text tracking-wide">
            Olá, {user.name?.split(' ')[0] || 'Prof.'} 👋
          </h2>
          <p className="text-brand-muted text-sm mt-1">
            Resumo da sua performance e agenda de hoje.
          </p>
        </div>

        {/* Quick Actions */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate?.('lessons')}
            className="flex items-center gap-2 bg-brand-accent text-white px-6 py-3 rounded-xl text-xs font-bold hover:bg-brand-accent-hover transition-all shadow-lg"
          >
            <BookOpen size={16} />
            <span>Lançar Aulas</span>
          </button>
          <ReviewSummariesButton onOpen={() => onNavigate?.('lesson-sessions')} />
          <button
            onClick={() => onNavigate?.('schedule')}
            className="flex items-center gap-2 bg-brand-surface text-brand-muted px-6 py-3 rounded-xl text-xs font-bold border border-brand-border hover:bg-brand-surface-2 transition-all"
          >
            <Calendar size={16} />
            <span>Agenda</span>
          </button>
        </div>
      </header>

      {/* Compliance Lock Banner */}
      {complianceLocked.isLocked && (
        <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 p-4 rounded-2xl flex items-center gap-4 animate-in slide-in-from-top-4">
          <div className="p-2 bg-red-100 dark:bg-red-900/30 rounded-xl text-red-600 dark:text-red-400">
            <AlertCircle size={24} />
          </div>
          <div className="flex-1">
            <h3 className="font-bold text-red-700 dark:text-red-400">Regularização Necessária</h3>
            <p className="text-sm text-red-600 dark:text-red-300 font-medium">
              {complianceLocked.reason}
            </p>
          </div>
          <button
            onClick={() => onNavigate?.('invoices')}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-widest rounded-xl transition-colors shadow-lg shadow-red-600/20"
          >
            Resolver Agora
          </button>
        </div>
      )}

      {/* Stats Cards - Glass Style */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {[
          { label: 'Alunos Ativos', value: stats.activeStudents, icon: Users, color: 'bg-blue-100 text-blue-600' },
          { label: 'Aulas Hoje', value: stats.classesToday, icon: Clock, color: 'bg-purple-100 text-purple-600' },
          {
            label: 'Ganhos (Mês)',
            value: stats.monthlyEarnings == null
              ? '—'
              : formatClosingAmount(stats.monthlyEarnings),
            icon: TrendingUp,
            color: 'bg-emerald-100 text-emerald-600',
            isFinancial: true
          },
          { label: 'Conclusão', value: `${stats.completionRate}%`, icon: CheckCircle, color: 'bg-amber-100 text-amber-600' },
        ].map((stat, i) => (
          <div key={i} className="group relative bg-brand-surface border border-brand-border rounded-2xl p-5 overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl cursor-default">
            <div
              className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none rounded-2xl"
              style={{ background: `radial-gradient(ellipse at 80% 0%, var(--brand-accent) 0%, transparent 65%)`, opacity: 0.1 }}
            />
            <div
              className="absolute top-0 left-4 right-4 h-px opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              style={{ background: `linear-gradient(90deg, transparent, var(--brand-accent), transparent)`, opacity: 0.5 }}
            />
            <div className="flex justify-between items-start mb-4">
              <div className={`p-3 rounded-2xl ${stat.color}`}>
                <stat.icon size={24} strokeWidth={1.5} />
              </div>
            </div>

            <div className={stat.isFinancial && complianceLocked.isLocked ? 'blur-md select-none opacity-50 transition-all duration-500' : ''}>
              <h3 className="text-3xl font-extrabold text-brand-text mb-1 tracking-tight">{stat.value}</h3>
              <p className="text-xs text-brand-muted font-medium uppercase tracking-widest">{stat.label}</p>
              {stat.isFinancial && !complianceLocked.isLocked && stats.closingAdjustments.length > 0 && (
                <div className="mt-3 border-t border-brand-border pt-3 text-xs">
                  {stats.closingDiffers && <p className="mb-2 font-semibold">Ajustes da apuração atual</p>}
                  <ul aria-label={stats.closingDiffers ? 'Ajustes da apuração atual' : 'Ajustes do fechamento'} className="space-y-2">
                    {stats.closingAdjustments.map((adjustment, index) => (
                      <li key={index} className="flex justify-between gap-2">
                        <span>{adjustment.descricao}</span>
                        <span className="shrink-0 font-bold">{formatClosingAmount(adjustment.valor)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {stat.isFinancial && complianceLocked.isLocked && (
              <div className="absolute inset-0 flex items-center justify-center bg-brand-surface/50 backdrop-blur-xs z-10">
                <div className="flex flex-col items-center gap-1">
                  <Lock size={20} className="text-brand-muted" />
                  <span className="text-[10px] font-black uppercase tracking-widest text-brand-muted">Bloqueado</span>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart Section */}
        <div className="lg:col-span-2 bg-brand-surface p-6 md:p-8 rounded-2xl border border-brand-border">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h3 className="text-sm font-bold text-brand-text">Volume de Aulas</h3>
              <p className="text-xs text-brand-muted mt-1">Comparativo semanal</p>
            </div>
          </div>
          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer
              width="100%"
              height="100%"
              minWidth={0}
              minHeight={0}
              debounce={100}
              initialDimension={{ width: 800, height: 288 }}
            >
              <LineChart data={chartData.length > 0 ? chartData : [{ name: '...', aulas: 0 }]}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" className="dark:stroke-slate-800" />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#94a3b8', fontWeight: '600' }}
                  dy={10}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#94a3b8', fontWeight: '600' }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '16px',
                    border: 'none',
                    backgroundColor: '#1e293b',
                    color: '#f8fafc',
                    boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)'
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="aulas"
                  stroke="#2E3FA8"
                  strokeWidth={4}
                  dot={{ r: 4, fill: '#2E3FA8', strokeWidth: 2, stroke: '#fff' }}
                  activeDot={{ r: 6, fill: '#2E3FA8' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right Column */}
        <div className="space-y-6">
          <AutomacaoSmart />

          {/* Affiliate Link Card */}
          <TeacherAffiliateCard user={user} />

          {/* Extrato de pontualidade: só aparece com o extrato ligado para a escola
              (desligado até o jurídico liberar — migration 20260928120000). */}
          <TeacherPunctualityCard />

          {/* iZolve Kids: link do jogo infantil para mandar no chat do Meet. */}
          <KidsLinkCard />
          <RealmsLinkCard />

          {/* Schedule Section */}
          <div data-tour="today-lessons" className="bg-brand-surface p-6 md:p-8 rounded-2xl border border-brand-border flex flex-col relative overflow-hidden">
            <div className="flex justify-between items-center mb-6 relative z-10">
              <h3 className="text-sm font-bold text-brand-text">Aulas de Hoje</h3>
              <div className="flex items-center gap-2">
                {teacherWa.automation === true ? (
                  <span className="flex items-center gap-1 text-[10px] bg-emerald-500/10 text-emerald-600 px-3 py-1 rounded-full font-bold border border-emerald-500/20" title="Os lembretes são enviados automaticamente 30 min antes de cada aula">
                    <Zap size={10} className="fill-current" /> AUTO · 30min
                  </span>
                ) : teacherWa.automation === false ? (
                  <span className="flex items-center gap-1 text-[10px] bg-amber-500/10 text-amber-600 px-3 py-1 rounded-full font-bold border border-amber-500/20" title="Modo manual: clique em Disparar para enviar o lembrete">
                    <MessageCircle size={10} className="fill-current" /> MANUAL
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[10px] bg-slate-500/10 text-brand-muted px-3 py-1 rounded-full font-bold border border-brand-border" title="Verificando a configuração antes de liberar disparos">
                    <RefreshCw size={10} className="animate-spin" /> VERIFICANDO
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-4 flex-1 overflow-y-auto pr-1 relative z-10 custom-scrollbar">
              {upcomingLessons.length > 0 ? upcomingLessons.map((aula, i) => {
                const dispatchKey = `${aula.source_type}:${aula.source_id}:${aula.class_date}`;
                const dispatchState = dispatching[dispatchKey];
                return (
                <div key={i} className={`flex items-center gap-4 p-4 rounded-xl border transition-all group ${aula.type === 'TRIAL'
                  ? 'border-brand-accent/40 bg-brand-accent/5'
                  : aula.type === 'COBERTURA'
                    ? 'border-amber-400/50 bg-amber-400/5'
                    : 'border-brand-border bg-brand-surface-2 hover:border-brand-accent/30'}`}>
                  <div className="relative shrink-0">
                    <img src={aula.img} className="w-12 h-12 rounded-xl object-cover shadow-xs" alt={aula.name} />
                    <div className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 border-2 border-brand-surface rounded-full ${aula.type === 'TRIAL' ? 'bg-brand-accent' : aula.type === 'COBERTURA' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-brand-text truncate">{aula.name}</p>
                    <div className="flex items-center gap-2 mt-1 text-xs text-brand-muted">
                      <span className="flex items-center gap-1 font-medium bg-brand-surface border border-brand-border px-2 py-0.5 rounded-md shadow-xs">
                        <Clock size={10} className={aula.type === 'TRIAL' ? 'text-brand-accent' : 'text-brand-muted'} /> {aula.time}
                      </span>
                      {aula.type === 'TRIAL' ? (
                        <span className="text-[9px] font-black bg-brand-accent text-white px-2 py-0.5 rounded-md uppercase tracking-wider animate-pulse">Experimental</span>
                      ) : aula.type === 'COBERTURA' ? (
                        <span className="truncate text-amber-600 dark:text-amber-400 font-semibold" title={aula.module}>{aula.module}</span>
                      ) : (
                        <span className="truncate">{aula.module}</span>
                      )}
                    </div>
                    {aula.studentId && wolfieCheckins[aula.studentId] && (
                      <WolfieCheckinNote checkin={wolfieCheckins[aula.studentId]} />
                    )}
                    {aula.type === 'TRIAL' && !aula.meet && (
                      <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300" role="alert">
                        Sem link de acesso cadastrado. Confirme a sala com a coordenação e envie o link real ao aluno antes da experimental.
                      </p>
                    )}
                  </div>

                  <div className="flex gap-2 items-center shrink-0">
                    {/* Em modo AUTO o botão manual fica oculto para impedir que
                        o mesmo lembrete seja enviado pelos dois caminhos. */}
                    {/* Cobertura não tem lembrete daqui: a edge só conhece booking/reposição/experimental. */}
                    {teacherWa.automation === false && (
                      aula.source_type !== 'COVERAGE' && aula.type !== 'ORAL_TEST' && <button
                        onClick={() => handleDispatch(aula, dispatchKey)}
                        disabled={dispatchState === 'sending' || dispatchState === 'sent'}
                        className={`px-3 h-10 rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xs border text-xs font-bold ${
                          dispatchState === 'sent'
                            ? 'bg-emerald-500 border-emerald-500 text-white cursor-default'
                            : dispatchState === 'error'
                              ? 'bg-red-50 border-red-200 text-red-600'
                              : dispatchState === 'sending'
                                ? 'bg-brand-surface border-brand-border text-brand-muted cursor-wait'
                                : 'bg-emerald-500 hover:bg-emerald-600 border-emerald-500 text-white'
                        }`}
                        title="Disparar lembrete desta aula"
                      >
                        {dispatchState === 'sending' ? (
                          <><RefreshCw size={14} className="animate-spin" /> Enviando</>
                        ) : dispatchState === 'sent' ? (
                          <><CheckCircle size={14} /> Enviado</>
                        ) : dispatchState === 'error' ? (
                          <><AlertCircle size={14} /> Tentar</>
                        ) : (
                          <><Send size={14} /> Disparar</>
                        )}
                      </button>
                    )}
                    {aula.studentId && (
                      <WolfieAssignButton
                        studentId={aula.studentId}
                        studentName={aula.name}
                        compact
                      />
                    )}
                    {aula.studentId && aula.type !== 'TRIAL' && (
                      <button
                        type="button"
                        data-tour="lesson-plan-ai"
                        onClick={() => {
                          setPlannerIntent({
                            studentId: aula.studentId as string,
                            studentName: aula.name,
                            request: PLANNER_REQUEST(aula.time, aula.name),
                            autoGenerate: true,
                          });
                          onNavigate?.('lesson-planner-ai');
                        }}
                        className="min-h-10 px-3 rounded-xl bg-brand-accent/10 text-brand-accent hover:bg-brand-accent/20 flex items-center justify-center gap-2 transition-all shadow-xs border border-brand-accent/30 text-xs font-bold"
                        title="A IA monta o plano desta aula a partir das aulas anteriores do aluno"
                      >
                        <Sparkles size={16} />
                        <span>Preparar aula</span>
                      </button>
                    )}
                    {aula.studentId && aula.type !== 'TRIAL' && (
                      <button
                        type="button"
                        data-tour="lesson-last-transcript"
                        onClick={() => {
                          setTranscriptIntent({ studentId: aula.studentId as string, studentName: aula.name, openLatest: true });
                          onNavigate?.('lesson-transcripts');
                        }}
                        className="min-h-10 px-3 rounded-xl bg-brand-surface hover:bg-brand-surface-2 text-brand-text flex items-center justify-center gap-2 transition-all shadow-xs border border-brand-border text-xs font-bold"
                        title="Transcrição e resumo da última aula deste aluno"
                      >
                        <FileText size={16} />
                        <span>Última aula</span>
                      </button>
                    )}
                    {aula.meet && (
                      <a
                        href={aula.meet}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-tour="teacher-official-meet-link"
                        className="min-h-10 rounded-xl bg-brand-accent px-3 text-white flex items-center justify-center gap-2 transition-all shadow-xs"
                        title={aula.officialRoom ? "Link oficial desta aula. Entre com sua conta Google confirmada." : "Sala combinada para esta aula"}
                      >
                        <Video size={18} /><span className="text-xs font-bold">{aula.officialRoom ? 'Sala oficial' : 'Entrar na sala'}</span>
                      </a>
                    )}
                  </div>
                </div>
              ); }) : (
                <div className="flex flex-col items-center justify-center h-48 text-brand-muted opacity-60">
                  <Calendar size={40} strokeWidth={1.5} className="mb-3" />
                  <p className="text-[10px] font-bold uppercase tracking-widest">Sem aulas futuras</p>
                </div>
              )}
            </div>

            <button
              onClick={() => onNavigate?.('schedule')}
              className="w-full mt-6 py-4 text-xs font-bold text-brand-text bg-brand-surface-2 border border-brand-border rounded-xl hover:bg-brand-surface transition-all uppercase tracking-widest flex items-center justify-center gap-2"
            >
              Ver Agenda Completa <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TeacherDashboard;
