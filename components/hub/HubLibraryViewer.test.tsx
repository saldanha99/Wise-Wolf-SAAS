import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import HubLibraryViewer, { viewerPageUrl } from './HubLibraryViewer';

vi.mock('../../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } } }));

const info = { session: 'abc.def', pages: 3, expiresIn: 900 };

describe('visualizador só leitura da Biblioteca', () => {
  it('mostra a página como imagem do serviço, sem link nem botão de baixar', () => {
    const { container } = render(<HubLibraryViewer title="Aula" accountId="a" contentId="c" asset="FULL" initial={info} onClose={() => {}} />);
    const img = screen.getByAltText('Página 1 de 3') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(viewerPageUrl('abc.def', 1));
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[download]')).toBeNull();
    expect(container.textContent?.toLowerCase()).not.toMatch(/baixar|download|pdf/);
  });

  it('navega pelas páginas e fecha', () => {
    const onClose = vi.fn();
    render(<HubLibraryViewer title="Aula" accountId="a" contentId="c" asset="FULL" initial={info} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Próxima página'));
    expect(screen.getByAltText('Página 2 de 3').getAttribute('src')).toContain('p=2');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByAltText('Página 3 de 3')).toBeTruthy();
    expect((screen.getByLabelText('Próxima página') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Fechar'));
    expect(onClose).toHaveBeenCalled();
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
