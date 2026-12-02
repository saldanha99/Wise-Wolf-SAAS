-- Preço do gpt-6-luna, modelo de texto do Wolfie (wolfie-brain) desde
-- 02/12/2026, quando o Vinícius pediu o Wolfie na chave da OpenAI.
--
-- Tabela oficial da OpenAI (developers.openai.com/api/docs/models/gpt-6-luna),
-- conferida em 02/12/2026, por 1M de tokens:
--   entrada US$ 0,10 · cache US$ 0,01 · saída US$ 0,50
-- (mesmo preço do Claude Haiku 5.5 que o Wolfie usava). Prompts acima de 272K
-- tokens custam mais, mas o Wolfie fica muito abaixo disso.
--
-- Só adiciona; não altera preço já cadastrado.

INSERT INTO public.ai_model_pricing
  (model, input_usd_per_1m, output_usd_per_1m, cached_usd_per_1m) VALUES
  ('gpt-6-luna', 0.10, 0.50, 0.01)
ON CONFLICT (model) DO NOTHING;
