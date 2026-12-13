-- =========================================================================
-- Primeiro super admin da plataforma (tela "Plataforma", migration
-- 20261213213000_platform_admin_observability).
--
-- Dá acesso de super admin à conta do Pedro na Nogaria (o login de admin dele
-- no app). O e-mail não fica no repositório: o seed casa pelo SHA-256 do
-- e-mail em minúsculas e exige exatamente UMA conta com esse hash — se achar
-- zero ou mais de uma, aborta sem conceder nada.
--
-- Para conferir o hash de um e-mail:
--   printf '%s' 'email@dominio' | sha256sum
--
-- Como aplicar: GitHub Actions → Supabase → Run workflow,
-- seed = platform_admin, confirmar_seed = sim. Rodar de novo não duplica.
--
-- Para dar ou tirar acesso de outra pessoa depois, insira/apague em
-- public.platform_admins pelo psql (service role) — o app não escreve lá.
-- =========================================================================
do $seed$
declare
  c_email_sha256 constant text :=
    '75a93b57cb3ac248e7deff2a2fa274a21ad1778d74cd1075af07b416f138fca6';
  v_count integer;
  v_user uuid;
begin
  select count(*), min(u.id::text)::uuid into v_count, v_user
  from auth.users u
  where u.email is not null
    and encode(sha256(convert_to(lower(btrim(u.email)), 'UTF8')), 'hex') = c_email_sha256;

  if v_count = 0 then
    raise exception 'Nenhuma conta com o e-mail esperado — nada foi concedido.';
  end if;
  if v_count > 1 then
    raise exception '% contas casam com o e-mail esperado — nada foi concedido.', v_count;
  end if;

  insert into public.platform_admins (user_id, note)
  values (v_user, 'bootstrap: conta do Pedro na Nogaria')
  on conflict (user_id) do nothing;

  raise notice 'Super admin: usuário %.', v_user;
end
$seed$;
