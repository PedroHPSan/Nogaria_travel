-- =========================================================================
-- Primeiro super admin da plataforma (tela "Plataforma", migration
-- 20261213213000_platform_admin_observability).
--
-- Dá acesso de super admin ao administrador mais antigo do grupo dono da
-- viagem "Espanha e Roma — Natal 2026" (e5a0c0de-2026-4d12-9a11-0000e5a01231).
-- É o dono da conta que criou o grupo. Nenhum e-mail fica no repositório.
--
-- Como aplicar: GitHub Actions → Supabase → Run workflow,
-- seed = platform_admin, confirmar_seed = sim. Rodar de novo não duplica.
--
-- Para dar ou tirar acesso de outra pessoa depois, insira/apague em
-- public.platform_admins pelo psql (service role) — o app não escreve lá.
-- =========================================================================
do $seed$
declare
  c_trip constant uuid := 'e5a0c0de-2026-4d12-9a11-0000e5a01231';
  v_tenant uuid;
  v_user uuid;
begin
  select t.tenant_id into v_tenant from public.trips t where t.id = c_trip;
  if v_tenant is null then
    raise exception 'Viagem % não encontrada — rode o seed da Espanha antes.', c_trip;
  end if;

  select m.user_id into v_user
  from public.memberships m
  where m.tenant_id = v_tenant and m.role = 'admin'
  order by m.created_at
  limit 1;

  if v_user is null then
    raise exception 'O grupo % não tem administrador.', v_tenant;
  end if;

  insert into public.platform_admins (user_id, note)
  values (v_user, 'bootstrap: admin mais antigo do grupo da viagem Espanha e Roma')
  on conflict (user_id) do nothing;

  raise notice 'Super admin: usuário % (admin mais antigo do grupo %).', v_user, v_tenant;
end
$seed$;
