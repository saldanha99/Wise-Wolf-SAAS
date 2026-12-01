import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import HubLibraryViewer, { viewerPageUrl } from './HubLibraryViewer';

vi.mock('../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } } }));

const info = { session: 'abc.def', pages: 3, expiresIn: 900 };

const fetchMock = vi.fn(async (url: string) => new Response(new Blob([`img:${url}`], { type: 'image/webp' }), { status: 200 }));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => new Response(new Blob([`img:${url}`], { type: 'image/webp' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  URL.createObjectURL = vi.fn((b: Blob) => `blob:${(b as Blob).size}-${Math.random()}`);
  URL.revokeObjectURL = vi.fn();
});

const requested = () => fetchMock.mock.calls.map((c) => String(c[0]));

describe('visualizador só leitura da Biblioteca', () => {
  it('mostra a página como imagem do serviço, sem link nem botão de baixar', async () => {
    const { container } = render(<HubLibraryViewer title="Aula" accountId="a" contentId="c" asset="FULL" initial={info} onClose={() => {}} />);
    const img = await screen.findByAltText('Página 1 de 3') as HTMLImageElement;
    expect(img.getAttribute('src')).toMatch(/^blob:/);
    expect(requested()[0]).toBe(viewerPageUrl('abc.def', 1));
    // A próxima página já vem adiantada, para virar sem espera.
    expect(requested()).toContain(viewerPageUrl('abc.def', 2));
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[download]')).toBeNull();
    expect(container.textContent?.toLowerCase()).not.toMatch(/baixar|download|pdf/);
  });

  it('navega pelas páginas e fecha', async () => {
    const onClose = vi.fn();
    render(<HubLibraryViewer title="Aula" accountId="a" contentId="c" asset="FULL" initial={info} onClose={onClose} />);
    await screen.findByAltText('Página 1 de 3');
    fireEvent.click(screen.getByLabelText('Próxima página'));
    expect((await screen.findByAltText('Página 2 de 3')).getAttribute('src')).toMatch(/^blob:/);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByAltText('Página 3 de 3')).toBeTruthy();
    expect(requested().filter((u) => u.endsWith('p=3'))).toHaveLength(1);
    expect((screen.getByLabelText('Próxima página') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Fechar'));
    expect(onClose).toHaveBeenCalled();
  });

  it('página adiantada que falha mostra o erro quando vira a página atual', async () => {
    let fail2: (r: Response) => void = () => {};
    fetchMock.mockImplementation(async (url: string) => (url.endsWith('p=2')
      ? new Promise<Response>((res) => { fail2 = res; })
      : new Response(new Blob(['x'], { type: 'image/webp' }), { status: 200 })));
    render(<HubLibraryViewer title="Aula" accountId="a" contentId="c" asset="FULL" initial={info} onClose={() => {}} />);
    await screen.findByAltText('Página 1 de 3');
    fireEvent.click(screen.getByLabelText('Próxima página'));
    fail2(new Response('', { status: 429 }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('bloqueia Ctrl+P / Ctrl+S e o clique direito', () => {
    render(<HubLibraryViewer title="Aula" accountId="a" contentId="c" asset="PREVIEW" initial={info} onClose={() => {}} />);
    const print = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, cancelable: true });
    window.dispatchEvent(print);
    expect(print.defaultPrevented).toBe(true);
    const save = new KeyboardEvent('keydown', { key: 's', metaKey: true, cancelable: true });
    window.dispatchEvent(save);
    expect(save.defaultPrevented).toBe(true);
    const ctx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    screen.getByRole('dialog').dispatchEvent(ctx);
    expect(ctx.defaultPrevented).toBe(true);
  });
});
