-- #119: `viewer` usa IA em modo leitura e precisa contar na cota do tenant.
-- Roda com `supabase test db` contra a stack local (não está no verify:local — ver #124).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- Dados como postgres (sem RLS): um tenant, um viewer, um organizer e um estranho.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'viewer@teste.local', '{}'),
  ('a0000000-0000-4000-8000-000000000002', 'organizer@teste.local', '{}'),
  ('a0000000-0000-4000-8000-000000000003', 'estranho@teste.local', '{}');
insert into public.tenants (id, name, slug) values
  ('b0000000-0000-4000-8000-000000000001', 'Família Teste', 'familia-teste-119');
insert into public.memberships (tenant_id, user_id, role) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'viewer'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'organizer');

-- ---------------------------------------------------------------- viewer
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is(
  (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0)->>'rpd_used')::int,
  0,
  'cota do tenant começa zerada'
);

select throws_ok(
  $$insert into public.ai_usage_logs (tenant_id, user_name, function_name, provider, model)
    values ('b0000000-0000-4000-8000-000000000001', 'x', 'copilot_web', 'gemini', 'm')$$,
  '42501',
  null,
  'viewer continua sem insert direto em ai_usage_logs'
);

select lives_ok(
  $$select public.log_ai_usage('b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'gemini-3.5-flash', 900, 150, 0.0042, 2400, 1, 'get_itinerary')$$,
  'viewer registra uso pela RPC'
);

select is(
  (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0)->>'rpd_used')::int,
  1,
  'uso do viewer entra na contagem de reserve_ai_quota'
);

select is(
  (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0)->>'daily_tokens_used')::int,
  1050,
  'tokens do viewer entram no limite diário'
);

select throws_ok(
  $$select public.log_ai_usage('b0000000-0000-4000-8000-000000000001', 'whatsapp_bot', 'gemini',
      'm', 1, 1, 0)$$,
  '22023',
  null,
  'function_name fora da allowlist é recusado'
);

select throws_ok(
  $$select public.log_ai_usage('b0000000-0000-4000-8000-000000000001', 'price_research', 'gemini',
      'm', -1, 1, 0)$$,
  '22023',
  null,
  'consumo negativo é recusado'
);

-- ---------------------------------------------------------------- não membro
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}';

select throws_ok(
  $$select public.log_ai_usage('b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'm', 1, 1, 0)$$,
  '42501',
  null,
  'quem não é membro do tenant não registra uso nele'
);

-- ---------------------------------------------------------------- servidor decide autoria
reset role;
select results_eq(
  $$select user_name::text, function_name::text from public.ai_usage_logs
     where tenant_id = 'b0000000-0000-4000-8000-000000000001'$$,
  $$values ('viewer@teste.local', 'copilot_web')$$,
  'user_name vem de auth.users, não do chamador'
);

select * from finish();
rollback;
