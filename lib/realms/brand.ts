/**
 * Nome do jogo de inglês para crianças (rota /realms). ÚNICO lugar com o nome que aparece para
 * aluno, professor e direção: aba, capa, tela de bloqueio, cartão do professor e tour.
 *
 * "Hello, Lanterns!" foi escolhido pelo Vinícius em 02/12/2026 (substitui o provisório "Glowtrail";
 * disponibilidade de marca não conferida). O nome antigo era marca de terceiros e saiu. Nomes internos
 * (rota, tabelas realm_*, arquivos) não aparecem para ninguém e ficam como estão.
 */
export const GAME_NAME = 'Hello, Lanterns!';
export const GAME_TAGLINE = { en: 'An English adventure', pt: 'Uma aventura em inglês' } as const;
export const GAME_TITLE = `${GAME_NAME} — ${GAME_TAGLINE.en}`;
