-- Teste da migration 20261202230000: o modelo do Wolfie tem preço.
\set ON_ERROR_STOP on
begin;
do $t$
declare r record;
begin
  select * into r from public.ai_model_pricing where model = 'gpt-6-luna';
  if not found then raise exception 'gpt-6-luna sem preço'; end if;
  if r.input_usd_per_1m <> 0.10 or r.output_usd_per_1m <> 0.50 or r.cached_usd_per_1m <> 0.01 then
    raise exception 'preço do gpt-6-luna diferente do oficial: % / % / %',
      r.input_usd_per_1m, r.output_usd_per_1m, r.cached_usd_per_1m;
  end if;
end
$t$;
rollback;
