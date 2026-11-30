# Refação do catálogo do Hub no estilo v2 (livros)

Pipeline (piloto em andamento, 01/12/2026):
1. Copiar o PDF atual do bucket `hub-library` (só leitura).
2. `node pdftext.cjs <livro.pdf> text.json` — texto de cada página com posição e tamanho (pdf.js no Chromium).
3. `python3 page2md.py text.json livro.md` — markdown por página, respeitando 2 colunas e consertando ligaduras (fi/fl/ff).
4. Claude converte cada unidade para JSON estruturado (abertura, diálogo, vocabulário, exercício + gabarito) olhando as
   páginas rasterizadas (`sheetn.cjs`). O conteúdo pedagógico não muda.
5. Gerador de livro (a fazer) com o tema claro da conversação; mesmas conferências (PDF × tela, quebras, alturas).

Regras: 1 PDF novo por PDF atual; neutro (exame/editora → "exam-style", "proficiency test"); nada vai ao catálogo sem OK.
