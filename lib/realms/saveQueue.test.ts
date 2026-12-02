import { describe, expect, it } from 'vitest';
import { createSaveQueue } from './saveQueue';

/** Servidor falso com a mesma regra do realm_save: só aceita a versão esperada atual. */
function fakeServer() {
  let version = 0;
  const calls: number[] = [];
  let running = 0, overlap = false;
  const save = async (expected: number) => {
    running++; if (running > 1) overlap = true;
    calls.push(expected);
    await new Promise(r => setTimeout(r, 5));
    running--;
    if (expected !== version) return { ok: false as const, reason: 'version_conflict' };
    version++;
    return { ok: true as const, version };
  };
  return { save, calls, get version() { return version; }, get overlap() { return overlap; } };
}

describe('createSaveQueue', () => {
  it('saves pedidos juntos não se sobrepõem nem dão conflito falso', async () => {
    const srv = fakeServer();
    let local = 0;
    const q = createSaveQueue(async () => { const r = await srv.save(local); if (r.ok) local = r.version; return r.ok; });
    const results = await Promise.all([q.request(), q.request(), q.request()]);
    expect(results).toEqual([true, true, true]);
    expect(srv.overlap).toBe(false);
    expect(srv.calls).toEqual([0, 1]); // 1º save + 1 regravação do que chegou no meio
  });

  it('sem a fila, dois saves juntos davam conflito (o defeito)', async () => {
    const srv = fakeServer();
    const r = await Promise.all([srv.save(0), srv.save(0)]);
    expect(r.map(x => x.ok)).toEqual([true, false]);
  });

  it('erro de rede vira false e libera a fila (Revisor)', async () => {
    let n = 0;
    const q = createSaveQueue(async () => { if (++n === 1) throw new Error('offline'); return true; });
    expect(await q.request()).toBe(false);
    expect(await q.request()).toBe(true);
  });

  it('falha para a fila e libera o próximo pedido', async () => {
    let n = 0;
    const q = createSaveQueue(async () => (++n === 1 ? false : true));
    expect(await q.request()).toBe(false);
    expect(q.busy).toBe(false);
    expect(await q.request()).toBe(true);
  });
});
