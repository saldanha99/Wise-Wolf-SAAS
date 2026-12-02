/**
 * Um save por vez. O jogo salva sozinho a cada 15 s, ao trocar de aba e ao receber item/missão; dois saves
 * juntos mandavam a MESMA versão esperada e o segundo voltava `version_conflict`, que a tela mostra como
 * "aberto em outra janela" e para de salvar (achado no teste de 02/12/2026). Agora o pedido que chega com
 * um save em andamento só marca "sujo" e é gravado logo depois, com a versão nova.
 */
export function createSaveQueue(runOnce: () => Promise<boolean>) {
  let inflight: Promise<boolean> | null = null;
  let dirty = false;
  return {
    /** Grava o estado atual; devolve true quando tudo o que foi pedido ficou gravado. */
    request(): Promise<boolean> {
      if (inflight) { dirty = true; return inflight; }
      inflight = (async () => {
        try {
          do {
            dirty = false;
            // Erro de rede (promise rejeitada) conta como "não salvou": a tela nunca fica presa em "Saving…".
            if (!(await runOnce().catch(() => false))) return false;
          } while (dirty);
          return true;
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
    get busy() { return inflight !== null; },
  };
}
