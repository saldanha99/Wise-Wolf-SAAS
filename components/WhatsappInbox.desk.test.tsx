import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserRole, type User } from '../types';
import type {
    WhatsappConversation,
    WhatsappInboxService,
    WhatsappMessage,
} from '../services/whatsappInboxService';
import type { DeskService } from '../services/deskService';
import type { DeskTeam } from '../lib/desk';
import WhatsappInbox from './WhatsappInbox';

/**
 * Inbox no modo central de vendedores (04/12/2026), do ponto de vista do
 * vendedor: abre em "Minhas", vê a fila, assume (a IA sai) e usa resposta
 * rápida e sugestão da IA. A permissão real é do banco — aqui só a tela.
 */

const seller: User = {
    id: 'seller-1',
    tenantId: 'tenant-1',
    name: 'Vera Vendedora',
    email: 'vera@example.invalid',
    role: UserRole.COMMERCIAL,
};

const base: Omit<WhatsappConversation, 'id' | 'display_name' | 'phone' | 'remote_jid'> = {
    tenant_id: 'tenant-1',
    instance_name: 'escola-central',
    contact_kind: 'lead',
    last_message_at: '2026-12-04T12:00:00.000Z',
    last_message_preview: 'Quero saber o preço',
    unread_count: 0,
    assigned_to: null,
    human_handoff_until: null,
    archived: false,
    updated_at: '2026-12-04T12:00:00.000Z',
};

const mine: WhatsappConversation = {
    ...base,
    id: 'conv-mine',
    remote_jid: '5511911110001@s.whatsapp.net',
    phone: '5511911110001',
    display_name: 'Maria Lead',
    assigned_to: 'seller-1',
    desk_status: 'ABERTA',
    queue: 'VENDAS',
    sla_due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    waiting_since: new Date(Date.now() - 60_000).toISOString(),
};

const queued: WhatsappConversation = {
    ...base,
    id: 'conv-queue',
    remote_jid: '5511911110002@s.whatsapp.net',
    phone: '5511911110002',
    display_name: 'Paulo Fila',
    desk_status: 'ABERTA',
    queue: 'VENDAS',
};

const message: WhatsappMessage = {
    id: 'm1',
    tenant_id: 'tenant-1',
    conversation_id: 'conv-mine',
    provider_message_id: 'p1',
    client_request_id: null,
    direction: 'in',
    sender_kind: 'contact',
    message_type: 'text',
    body: 'Quero saber o preço',
    status: 'received',
    occurred_at: '2026-12-04T12:00:00.000Z',
    sent_by_user_id: null,
    error_code: null,
    updated_at: '2026-12-04T12:00:00.000Z',
};

const team: DeskTeam = {
    me: { userId: 'seller-1', kind: 'SELLER' },
    settings: {
        distributionMode: 'auto',
        queues: [
            { key: 'VENDAS', label: 'Vendas', sla_min: 5 },
            { key: 'SUPORTE', label: 'Suporte', sla_min: 15 },
        ],
        businessHours: { start: '08:00', end: '20:00', days: [1, 2, 3, 4, 5, 6] },
        autoResolveHours: 48,
    },
    members: [
        { userId: 'seller-1', name: 'Vera Vendedora', role: 'COMMERCIAL', queues: ['VENDAS'], available: true, active: true, capacity: 8, openCount: 1, lastAssignedAt: null },
        { userId: 'seller-2', name: 'Caio Vendedor', role: 'COMMERCIAL', queues: ['VENDAS'], available: true, active: true, capacity: 8, openCount: 0, lastAssignedAt: null },
    ],
    candidates: [],
};

function inboxService(rows: WhatsappConversation[]): WhatsappInboxService {
    return {
        listInstances: vi.fn().mockResolvedValue([{
            id: 'i1', instance_name: 'escola-central', status: 'open', updated_at: null, inbox_enabled: true,
        }]),
        listConversations: vi.fn().mockResolvedValue(rows),
        listMessages: vi.fn().mockResolvedValue([message]),
        enableInbox: vi.fn(),
        syncInbox: vi.fn().mockResolvedValue(undefined),
        sendText: vi.fn().mockResolvedValue({ status: 'sent' }),
        markRead: vi.fn().mockResolvedValue(undefined),
        setHandoff: vi.fn().mockResolvedValue(undefined),
        fetchMedia: vi.fn(),
        subscribe: vi.fn().mockReturnValue(() => undefined),
    };
}

function deskHarness(): DeskService {
    return {
        team: vi.fn().mockResolvedValue(team),
        quickReplies: vi.fn().mockResolvedValue({
            mine: [{ shortcut: 'preco', title: 'Preço', text: 'Oi {nome}, o plano mensal é...' }],
            team: [],
        }),
        take: vi.fn().mockResolvedValue({}),
        pullNext: vi.fn().mockResolvedValue({ ok: true, conversation: null }),
        transfer: vi.fn().mockResolvedValue({}),
        returnToAi: vi.fn().mockResolvedValue({}),
        resolve: vi.fn().mockResolvedValue({}),
        reopen: vi.fn().mockResolvedValue({}),
        snooze: vi.fn().mockResolvedValue({}),
        setMeta: vi.fn().mockResolvedValue({}),
        suggest: vi.fn().mockResolvedValue({ suggestion: 'Oi Maria! Já te passo os valores.' }),
        setMyAvailability: vi.fn().mockResolvedValue({ ...team, members: team.members.map((m) => m.userId === 'seller-1' ? { ...m, available: false } : m) }),
    } as unknown as DeskService;
}

afterEach(() => vi.restoreAllMocks());

describe('<WhatsappInbox /> na central de vendedores', () => {
    it('vendedor abre em "Minhas" e vê a fila à parte', async () => {
        const desk = deskHarness();
        render(<WhatsappInbox user={seller} tenantId="tenant-1" service={inboxService([mine, queued])} desk={desk} />);

        expect(await screen.findByText('Maria Lead')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('button', { name: /Minhas 1/ })).toHaveAttribute('aria-pressed', 'true'));
        expect(screen.queryByText('Paulo Fila')).not.toBeInTheDocument();
        // Vendedor não sincroniza a caixa inteira (o proxy recusa).
        expect(screen.queryByRole('button', { name: /Sincronizar/ })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Fila 1/ }));
        expect(screen.getByText('Paulo Fila')).toBeInTheDocument();
        expect(screen.queryByText('Maria Lead')).not.toBeInTheDocument();
    });

    it('assumir chama a central; depois disso a resposta rápida e a sugestão preenchem o campo', async () => {
        const desk = deskHarness();
        const service = inboxService([mine]);
        render(<WhatsappInbox user={seller} tenantId="tenant-1" service={service} desk={desk} />);

        fireEvent.click(await screen.findByRole('button', { name: /Maria Lead/ }));
        const bar = await screen.findByText('Com você');
        expect(bar).toBeInTheDocument();
        expect(screen.getByLabelText('Digite uma mensagem')).toBeDisabled();

        // Depois de assumir, a lista volta com o atendimento humano ativo.
        vi.mocked(service.listConversations).mockResolvedValue([
            { ...mine, human_handoff_until: new Date(Date.now() + 72 * 3_600_000).toISOString() },
        ]);
        fireEvent.click(screen.getByRole('button', { name: 'Assumir e responder' }));
        await waitFor(() => expect(desk.take).toHaveBeenCalledWith('tenant-1', 'conv-mine'));
        await waitFor(() => expect(screen.getByLabelText('Digite uma mensagem')).toBeEnabled());

        const composer = screen.getByLabelText('Digite uma mensagem');
        fireEvent.change(composer, { target: { value: '/pre' } });
        const list = screen.getByRole('listbox', { name: 'Respostas rápidas' });
        fireEvent.click(within(list).getByRole('button', { name: /\/preco/ }));
        expect(composer).toHaveValue('Oi Maria, o plano mensal é...');

        fireEvent.click(screen.getByRole('button', { name: 'Sugerir resposta com IA' }));
        await waitFor(() => expect(composer).toHaveValue('Oi Maria! Já te passo os valores.'));
        expect(desk.suggest).toHaveBeenCalledWith('tenant-1', 'conv-mine');
        expect(service.sendText).not.toHaveBeenCalled();
    });

    it('transferir para um colega manda pessoa e setor', async () => {
        const desk = deskHarness();
        render(<WhatsappInbox user={seller} tenantId="tenant-1" service={inboxService([mine])} desk={desk} />);
        fireEvent.click(await screen.findByRole('button', { name: /Maria Lead/ }));
        fireEvent.click(await screen.findByRole('button', { name: /Transferir/ }));
        fireEvent.change(screen.getByLabelText('Pessoa'), { target: { value: 'seller-2' } });
        fireEvent.click(screen.getByRole('button', { name: /Confirmar/ }));
        await waitFor(() => expect(desk.transfer).toHaveBeenCalledWith('tenant-1', 'conv-mine', 'seller-2', 'VENDAS'));
    });

    it('sem central a inbox continua como antes (botão de assumir antigo)', async () => {
        render(<WhatsappInbox user={{ ...seller, role: UserRole.SCHOOL_ADMIN }} tenantId="tenant-1" service={inboxService([queued])} />);
        fireEvent.click(await screen.findByRole('button', { name: /Paulo Fila/ }));
        expect(await screen.findByRole('button', { name: /Assumir atendimento/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Minhas/ })).not.toBeInTheDocument();
    });
});
