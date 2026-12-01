/**
 * Contrato completo para o aluno sem contrato no sistema: leitura do servidor,
 * textos e o caminho do que foi assinado até o documento.
 *
 * A direção emite na ficha, o aluno assina por link. Quem decide datas, valor e
 * versão do texto é o servidor (migration 20261107120000): a tela só mostra.
 */
import { addMonthsIso, renewalDateLabel } from './studentRenewal';

export type StudentContractTerm = 1 | 6 | 12;

export interface StudentContractOffer {
    id: string;
    status: 'PENDING_SIGNATURE' | 'SIGNED' | 'CANCELLED';
    term_months: number;
    monthly_fee: number;
    classes_per_week: number;
    due_day: number;
    contract_start: string;
    contract_end: string;
    expires_at: string;
    created_at: string;
    opened_at: string | null;
    signed_at: string | null;
    expired: boolean;
    notice_status: string | null;
}

export interface StudentContractContext {
    ok: true;
    student: {
        id: string;
        full_name: string;
        contract_accepted: boolean;
        monthly_fee: number | null;
        due_day: number | null;
        weekly_lessons: number;
        paid_through: string | null;
    };
    signer: { signed_as_guardian: boolean; name: string; phone_last4: string | null };
    needs_address: { postal_code: boolean; address_number: boolean };
    blockers: string[];
    start: { min: string; max: string; prepaid: boolean };
    terms_version: number;
    offer: StudentContractOffer | null;
}

export function isStudentContractContext(value: unknown): value is StudentContractContext {
    const context = value as StudentContractContext | null;
    return Boolean(context && context.ok === true && context.student && typeof context.student.id === 'string'
        && context.signer && Array.isArray(context.blockers) && context.start && typeof context.start.min === 'string');
}

export const studentContractEnd = (start: string, term: number): string => addMonthsIso(start, term);

export const studentContractTermLabel = (term: number): string => (term === 1 ? '1 mês' : `${term} meses`);

const BLOCKERS: Record<string, string> = {
    aluno_nao_encontrado: 'Aluno não encontrado.',
    contrato_ja_assinado: 'Este aluno já tem contrato assinado no sistema.',
    aluno_inativo: 'O aluno está inativo, suspenso ou saindo da escola.',
    sem_mensalidade: 'Falta a mensalidade na ficha. O contrato precisa dizer o valor que a escola cobra.',
    sem_vencimento: 'Falta o dia de vencimento na ficha.',
    sem_agenda: 'O aluno não tem aula fixa na agenda.',
    sem_endereco: 'Falta o endereço na ficha.',
    sem_nome: 'Falta o nome completo do aluno na ficha.',
    sem_cpf: 'Falta o CPF do aluno na ficha.',
    responsavel_sem_nome: 'O contratante é o responsável, e falta o nome completo dele na ficha.',
    responsavel_sem_cpf: 'O contratante é o responsável, e falta o CPF dele na ficha.',
    escola_sem_portal: 'A escola não tem endereço de portal para o link.',
};

export const studentContractBlocker = (code: string): string => BLOCKERS[code] || 'Há um dado faltando na ficha.';

const CREATE_ERRORS: Record<string, string> = {
    ...BLOCKERS,
    sem_permissao: 'Só a direção gera contrato.',
    pedido_invalido: 'Atualize a ficha e tente de novo.',
    prazo_invalido: 'Escolha o prazo do contrato.',
    inicio_antes_do_permitido: 'O início não pode ser antes de hoje nem antes do fim do período já pago.',
    inicio_muito_distante: 'O início ficou longe demais. Escolha uma data mais próxima.',
    contrato_nao_encontrado: 'Contrato não encontrado. Atualize a ficha.',
    contrato_nao_esta_pendente: 'Este contrato não está mais aguardando assinatura. Atualize a ficha.',
};

export const studentContractCreateError = (code: unknown): string =>
    (typeof code === 'string' && CREATE_ERRORS[code]) || 'Não foi possível concluir. Atualize a ficha e tente de novo.';

const SIGN_ERRORS: Record<string, string> = {
    link_invalido: 'Este link não é válido. Peça um novo à escola.',
    link_expirado: 'Este link expirou. Peça um novo à escola.',
    link_substituido: 'Este link foi substituído. Use o link mais recente enviado pela escola.',
    contrato_ja_assinado: 'Este contrato já foi assinado.',
    aluno_inativo: 'Este contrato não está mais disponível. Fale com a escola.',
    condicoes_mudaram: 'As condições mudaram depois que este link foi gerado. Peça um novo à escola.',
    versao_desatualizada: 'O contrato da escola foi atualizado. Peça um novo link à escola.',
    assinatura_invalida: 'Digite o nome completo igual ao que aparece no contrato.',
    cep_invalido: 'Informe o CEP com 8 números.',
    numero_invalido: 'Informe o número do endereço (ou S/N).',
};

export const studentContractSignError = (code: unknown): string =>
    (typeof code === 'string' && SIGN_ERRORS[code]) || 'Não foi possível assinar agora. Tente de novo em instantes.';

export const studentContractOpenError = (code: unknown): string =>
    (typeof code === 'string' && SIGN_ERRORS[code]) || 'Não foi possível abrir o contrato. Tente de novo em instantes.';

export function studentContractOfferSituation(offer: StudentContractOffer): { label: string; tone: 'ok' | 'wait' | 'bad' } {
    if (offer.status === 'SIGNED') return { label: 'Assinado', tone: 'ok' };
    if (offer.expired) return { label: 'Link vencido', tone: 'bad' };
    if (offer.opened_at) return { label: 'Link aberto, falta assinar', tone: 'wait' };
    return { label: 'Aguardando o aluno', tone: 'wait' };
}

// ─── A página de assinatura ──────────────────────────────────────────────────
export interface StudentContractSigningView {
    status: 'PENDING_SIGNATURE';
    contratanteName: string;
    dependentName: string | null;
    signedAsGuardian: boolean;
    cpfMasked: string;
    emailMasked: string;
    phoneMasked: string;
    needsPostalCode: boolean;
    needsAddressNumber: boolean;
    planName: string;
    termMonths: number;
    monthlyFee: number;
    totalValue: number;
    classesPerWeek: number;
    dueDay: number;
    contractStart: string;
    contractEnd: string;
    termsVersion: number;
    expiresAt: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Falha fechada: resposta estranha não vira contrato para assinar. */
export function parseStudentContractSigningView(value: unknown): StudentContractSigningView {
    const v = (value ?? {}) as Record<string, unknown>;
    const term = Number(v.term_months);
    const fee = Number(v.monthly_fee);
    const total = Number(v.total_value);
    const frequency = Number(v.classes_per_week);
    const dueDay = Number(v.due_day);
    const version = Number(v.terms_version);
    if (v.status !== 'PENDING_SIGNATURE' || typeof v.contratante_name !== 'string' || !v.contratante_name.trim()
        || ![1, 6, 12].includes(term) || !(fee > 0) || !(total > 0)
        || !Number.isInteger(frequency) || frequency < 1 || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31
        || !Number.isInteger(version) || version < 1
        || typeof v.contract_start !== 'string' || !ISO_DATE.test(v.contract_start)
        || typeof v.contract_end !== 'string' || !ISO_DATE.test(v.contract_end)
        || typeof v.cpf_masked !== 'string' || /\d{3}/.test(v.cpf_masked)) {
        throw new Error('invalid_contract');
    }
    return {
        status: 'PENDING_SIGNATURE',
        contratanteName: v.contratante_name,
        dependentName: typeof v.dependent_name === 'string' && v.dependent_name ? v.dependent_name : null,
        signedAsGuardian: v.signed_as_guardian === true,
        cpfMasked: v.cpf_masked,
        emailMasked: typeof v.email_masked === 'string' ? v.email_masked : '',
        phoneMasked: typeof v.phone_masked === 'string' ? v.phone_masked : '',
        needsPostalCode: v.needs_postal_code === true,
        needsAddressNumber: v.needs_address_number === true,
        planName: typeof v.plan_name === 'string' ? v.plan_name : '',
        termMonths: term,
        monthlyFee: fee,
        totalValue: total,
        classesPerWeek: frequency,
        dueDay,
        contractStart: v.contract_start,
        contractEnd: v.contract_end,
        termsVersion: version,
        expiresAt: typeof v.expires_at === 'string' ? v.expires_at : '',
    };
}

const money2 = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** O endereço não vem para o link: aparece completo depois, com login. */
export const HIDDEN_ADDRESS_NOTE = 'Endereço do seu cadastro (aparece completo em “Meu contrato”, no portal)';

export function signingViewDocumentProps(view: StudentContractSigningView) {
    return {
        studentName: view.contratanteName,
        studentCPF: view.cpfMasked,
        studentAddress: HIDDEN_ADDRESS_NOTE,
        studentEmail: view.emailMasked,
        studentPhone: view.phoneMasked,
        dependentName: view.dependentName ?? undefined,
        planName: view.planName,
        planValue: money2(view.monthlyFee),
        totalValue: money2(view.totalValue),
        planDuration: view.termMonths,
        startDate: renewalDateLabel(view.contractStart),
        endDate: renewalDateLabel(view.contractEnd),
        dueDay: view.dueDay,
        classFrequency: view.classesPerWeek,
        termsVersion: view.termsVersion,
    };
}

// ─── O que foi assinado, de volta ao documento ───────────────────────────────
export interface SignedStudentContract {
    party: {
        name: string;
        cpf: string;
        email: string;
        phone: string;
        address: string;
        dependentName: string | null;
        signedAsGuardian: boolean;
    };
    commercial: {
        planName: string;
        termMonths: number;
        monthlyFee: number;
        totalValue: number;
        classesPerWeek: number;
        dueDay: number;
        contractStart: string;
        contractEnd: string;
        contractTermsVersion: number;
    };
    acceptedAt: string;
    acceptedIp: string | null;
    /** Id do registro congelado da assinatura: protocolo do PDF quando não há assinatura no Asaas. */
    recordId: string | null;
}

/** Cópia incompleta devolve `null`: a tela cai no caminho de sempre. */
export function parseSignedStudentContract(value: unknown): SignedStudentContract | null {
    if (!value || typeof value !== 'object') return null;
    const row = value as Record<string, any>;
    const party = row.party;
    const commercial = row.commercial;
    if (!party || !commercial || typeof row.accepted_at !== 'string'
        || typeof commercial.contractStart !== 'string' || typeof commercial.contractEnd !== 'string'
        || !Number.isInteger(commercial.contractTermsVersion) || !(Number(commercial.monthlyFee) > 0)) {
        return null;
    }
    return {
        party: {
            name: String(party.name || ''),
            cpf: String(party.cpf || ''),
            email: String(party.email || ''),
            phone: String(party.phone || ''),
            address: String(party.address || ''),
            dependentName: party.dependentName ? String(party.dependentName) : null,
            signedAsGuardian: party.signedAsGuardian === true,
        },
        commercial: {
            planName: String(commercial.planName || ''),
            termMonths: Number(commercial.termMonths),
            monthlyFee: Number(commercial.monthlyFee),
            totalValue: Number(commercial.totalValue),
            classesPerWeek: Number(commercial.classesPerWeek),
            dueDay: Number(commercial.dueDay),
            contractStart: commercial.contractStart,
            contractEnd: commercial.contractEnd,
            contractTermsVersion: commercial.contractTermsVersion,
        },
        acceptedAt: row.accepted_at,
        acceptedIp: typeof row.accepted_ip === 'string' ? row.accepted_ip : null,
        recordId: typeof row.record_id === 'string' && row.record_id ? row.record_id : null,
    };
}

/** 55 + DDD + número, como vem do WhatsApp, em (11) 99999-0000. */
const displayPhone = (digits: string): string => {
    const local = digits.replace(/^55(?=\d{10,11}$)/, '');
    const match = /^(\d{2})(\d{4,5})(\d{4})$/.exec(local);
    return match ? `(${match[1]}) ${match[2]}-${match[3]}` : digits;
};

/** Mesmas props do documento, sempre a partir da cópia congelada na assinatura. */
export function signedContractDocumentProps(signed: SignedStudentContract) {
    const { party, commercial } = signed;
    return {
        studentName: party.name,
        studentCPF: party.cpf,
        studentAddress: party.address,
        studentEmail: party.email,
        studentPhone: displayPhone(party.phone),
        dependentName: party.dependentName ?? undefined,
        planName: commercial.planName,
        planValue: money2(commercial.monthlyFee),
        totalValue: money2(commercial.totalValue),
        planDuration: commercial.termMonths,
        startDate: renewalDateLabel(commercial.contractStart),
        endDate: renewalDateLabel(commercial.contractEnd),
        dueDay: commercial.dueDay,
        classFrequency: commercial.classesPerWeek,
        acceptedAt: signed.acceptedAt,
        userIp: signed.acceptedIp ?? undefined,
        termsVersion: commercial.contractTermsVersion,
        contractRecordId: signed.recordId ?? undefined,
    };
}
