/**
 * Nome do jogo de inglês para crianças (rota /realms). ÚNICO lugar com o nome que aparece para
 * aluno, professor e direção: aba, capa, cartão do professor, tour e fala de encerramento.
 *
 * "Glowtrail" é provisório (direção pedagógica, 02/12/2026); o Vinícius escolhe o nome final entre
 * Glowtrail, Lantern Pals, Little Lightkeepers, Brightstep e Hello, Lanterns! (marca não conferida).
 * O nome antigo era marca de terceiros e saiu. Nomes internos (rota, tabelas realm_*, arquivos) não
 * aparecem para ninguém e ficam como estão.
 */
export const GAME_NAME = 'Glowtrail';
export const GAME_TAGLINE = { en: 'An English adventure', pt: 'Uma aventura em inglês' } as const;
export const GAME_TITLE = `${GAME_NAME} — ${GAME_TAGLINE.en}`;
