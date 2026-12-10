-- #119: `viewer` usa IA em modo leitura e precisa contar na cota do tenant.
-- #120: reserve_ai_quota persiste a reserva dentro do lock; log_ai_usage é a
-- finalização (exige a reserva: uso único, mesmo tenant, no TTL). Escrita de uso
-- é só do servidor: as três RPCs são de service_role, que reserva em nome de
-- `p_user_id`, e `authenticated` não grava em ai_usage_logs por nenhum caminho.
-- Roda com `supabase test db` contra a stack local.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Dados como postgres (sem RLS): três tenants, um viewer, um organizer, um estranho.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'viewer@teste.local', '{}'),
  ('a0000000-0000-4000-8000-000000000002', 'organizer@teste.local', '{}'),
  ('a0000000-0000-4000-8000-000000000003', 'estranho@teste.local', '{}');
insert into public.tenants (id, name, slug) values
  ('b0000000-0000-4000-8000-000000000001', 'Família Teste', 'familia-teste-119'),
  ('b0000000-0000-4000-8000-000000000002', 'Outra Família', 'outra-familia-120'),
  ('b0000000-0000-4000-8000-000000000003', 'Família Rajada', 'familia-rajada-120');
insert into public.memberships (tenant_id, user_id, role) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'viewer'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'organizer'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'viewer'),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'organizer');

-- Ids de reserva guardados entre as asserções.
create temporary table t_res (label text primary key, id uuid);
grant all on t_res to service_role;

-- ---------------------------------------------------------------- cliente (JWT do usuário)
-- Organizer, que escreve no tenant: era quem ainda podia inflar a cota.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';

select throws_ok(
  $$select public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0)$$,
  '42501',
  null,
  'membro não reserva cota pelo PostgREST (nem com limites zerados)'
);

select throws_ok(
  $$select public.log_ai_usage(gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'm', 1, 1, 0)$$,
  '42501',
  null,
  'membro não finaliza uso pelo PostgREST'
);

select throws_ok(
  $$select public.release_ai_quota(gen_random_uuid())$$,
  '42501',
  null,
  'membro não libera reserva pelo PostgREST'
);

select throws_ok(
  $$insert into public.ai_usage_logs (tenant_id, user_name, function_name, provider, model, tokens_input)
    values ('b0000000-0000-4000-8000-000000000001', 'x', 'copilot_web', 'gemini', 'm', 999999)$$,
  '42501',
  null,
  'organizer não grava uso direto em ai_usage_logs'
);

select throws_ok(
  $$select * from public.ai_quota_reservations$$,
  '42501',
  null,
  'cliente não lê ai_quota_reservations direto'
);

select lives_ok(
  $$select count(*) from public.ai_usage_logs where tenant_id = 'b0000000-0000-4000-8000-000000000001'$$,
  'membro continua lendo o uso do próprio tenant'
);

-- ---------------------------------------------------------------- servidor (service_role)
reset role;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';

insert into t_res
select 'v1', (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0,
  'a0000000-0000-4000-8000-000000000001')->>'reservation_id')::uuid;

select isnt(
  (select id from t_res where label = 'v1'),
  null,
  'service_role reserva em nome do viewer membro'
);

select throws_ok(
  $$select public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0,
      'a0000000-0000-4000-8000-000000000003')$$,
  '42501',
  null,
  'reserva em nome de quem não é membro do tenant é recusada'
);

select throws_ok(
  $$select public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 0, 0, 0, 0,
      'a0000000-0000-4000-8000-000000000001')$$,
  '42501',
  null,
  'membro de outro tenant não reserva neste'
);

select throws_ok(
  $$select public.log_ai_usage(null, 'b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'm', 1, 1, 0)$$,
  '42501',
  null,
  'finalizar sem reserva é recusado'
);

select throws_ok(
  $$select public.log_ai_usage(gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'm', 1, 1, 0)$$,
  '42501',
  null,
  'finalizar com reserva inexistente é recusado'
);

select throws_ok(
  format($$select public.log_ai_usage(%L, 'b0000000-0000-4000-8000-000000000002', 'copilot_web', 'gemini',
      'm', 1, 1, 0)$$, (select id from t_res where label = 'v1')),
  '42501',
  null,
  'reserva de um tenant não finaliza uso em outro tenant'
);

select throws_ok(
  format($$select public.log_ai_usage(%L, 'b0000000-0000-4000-8000-000000000001', 'whatsapp_bot', 'gemini',
      'm', 1, 1, 0)$$, (select id from t_res where label = 'v1')),
  '22023',
  null,
  'function_name fora da allowlist é recusado'
);

select throws_ok(
  format($$select public.log_ai_usage(%L, 'b0000000-0000-4000-8000-000000000001', 'price_research', 'gemini',
      'm', -1, 1, 0)$$, (select id from t_res where label = 'v1')),
  '22023',
  null,
  'consumo negativo é recusado'
);

select lives_ok(
  format($$select public.log_ai_usage(%L, 'b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'gemini-3.5-flash', 900, 150, 0.0042, 2400, 1, 'get_itinerary')$$, (select id from t_res where label = 'v1')),
  'a reserva do viewer é finalizada com o consumo real'
);

select throws_ok(
  format($$select public.log_ai_usage(%L, 'b0000000-0000-4000-8000-000000000001', 'copilot_web', 'gemini',
      'm', 1, 1, 0)$$, (select id from t_res where label = 'v1')),
  '42501',
  null,
  'reserva é de uso único'
);

-- A reserva abaixo (v2) vê o uso finalizado de v1 e nenhuma reserva pendente.
insert into t_res
select 'v2', (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0,
  'a0000000-0000-4000-8000-000000000001')->>'reservation_id')::uuid;

select is(
  (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0,
    'a0000000-0000-4000-8000-000000000001')->>'daily_tokens_used')::int,
  1050,
  'tokens finalizados pelo viewer entram no limite diário'
);

select is(
  (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000001', 0, 0, 0, 0,
    'a0000000-0000-4000-8000-000000000001')->>'rpd_used')::int,
  3,
  'RPD conta o uso finalizado (1) mais as reservas em voo (v2 e a da asserção anterior)'
);

-- ---------------------------------------------------------------- rajada (#120)
-- Limite de 3 req/min: as 3 primeiras reservas ficam em voo (nenhuma finalizada)
-- e mesmo assim a 4a e a 5a já são negadas.
insert into t_res
select 'burst' || g, (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 3, 0, 0, 0,
  'a0000000-0000-4000-8000-000000000002')->>'reservation_id')::uuid
  from generate_series(1, 3) g;

select is(
  (select count(id)::int from t_res where label like 'burst%'),
  3,
  'as 3 primeiras reservas da rajada são emitidas'
);

select is(
  public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 3, 0, 0, 0,
    'a0000000-0000-4000-8000-000000000002')->>'reason',
  'rpm_limit',
  '4a requisição é negada por RPM enquanto as anteriores estão em voo'
);

select is(
  public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 0, 3, 0, 0,
    'a0000000-0000-4000-8000-000000000002')->>'reason',
  'rpd_limit',
  'a mesma rajada também esgota o RPD'
);

select is(
  public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 3, 0, 0, 0,
    'a0000000-0000-4000-8000-000000000002')->>'reservation_id',
  null,
  'reserva negada não emite id'
);

select lives_ok(
  format($$select public.release_ai_quota(%L)$$, (select id from t_res where label = 'burst1')),
  'liberar a reserva'
);

select is(
  (public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 3, 0, 0, 0,
    'a0000000-0000-4000-8000-000000000002')->>'allowed')::boolean,
  true,
  'reserva liberada devolve a vaga de RPM'
);

-- ---------------------------------------------------------------- expiração
reset role;
update public.ai_quota_reservations
   set created_at = now() - interval '16 minutes'
 where id = (select id from t_res where label = 'burst2');
set local role service_role;

select throws_ok(
  format($$select public.log_ai_usage(%L, 'b0000000-0000-4000-8000-000000000003', 'price_research', 'gemini',
      'm', 1, 1, 0)$$, (select id from t_res where label = 'burst2')),
  '42501',
  null,
  'reserva expirada não finaliza'
);

-- ---------------------------------------------------------------- bot do WhatsApp
select is(
  public.reserve_ai_quota('b0000000-0000-4000-8000-000000000003', 0, 0, 0, 0)->>'reservation_id',
  null,
  'sem p_user_id (bot do WhatsApp) consulta a cota sem deixar reserva órfã'
);

-- ---------------------------------------------------------------- servidor decide autoria e horário
select results_eq(
  $$select user_name::text, function_name::text, tokens_input from public.ai_usage_logs
     where tenant_id = 'b0000000-0000-4000-8000-000000000001'$$,
  $$values ('viewer@teste.local', 'copilot_web', 900)$$,
  'user_name vem de quem reservou e a finalização grava uma linha só'
);

select * from finish();
rollback;
