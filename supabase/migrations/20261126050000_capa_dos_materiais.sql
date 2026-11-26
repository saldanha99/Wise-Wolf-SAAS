-- Capa dos materiais da biblioteca da escola.
--
-- A capa é a 1ª página do PDF em miniatura (webp), guardada no bucket privado
-- `material-covers` em `<tenant>/<material_id>.webp`. Quem gera é um job com a
-- chave de serviço; a tela só lê. Material sem capa mostra o ícone do tipo.
--
-- Reexecutável: roda de novo em todo ensaio do release.

alter table public.pedagogical_materials
  add column if not exists cover_path text;

comment on column public.pedagogical_materials.cover_path is
  'Miniatura da 1ª página no bucket material-covers (<tenant>/<id>.webp). Nula = sem capa, a tela mostra o ícone.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('material-covers', 'material-covers', false, 512000, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Leitura: qualquer pessoa logada da própria escola (operacional). Escrita só
-- pela chave de serviço, que não passa por RLS: não há policy de escrita.
drop policy if exists material_covers_tenant_read on storage.objects;
create policy material_covers_tenant_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'material-covers'
    and (storage.foldername(name))[1] = public._my_tenant_id()
    and public._my_tenant_is_operational()
  );
