-- Plataforma (super admin): motivo das recusas da Meta e aviso de limite da IA
-- por mensagem, para a taxa do bot e os envios automáticos não esconderem
-- falhas. Só troca a RPC admin_trip_activity; nada de conteúdo sai do banco
-- (o código da Meta é um número; ai_limit é um booleano).

create or replace function public.admin_trip_activity(p_trip_id uuid, p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;

  select tr.tenant_id into v_tenant from public.trips tr where tr.id = p_trip_id;
  if v_tenant is null then
    raise exception 'trip_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'timezone', (select c.timezone from public.whatsapp_configs c where c.tenant_id = v_tenant limit 1),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', coalesce(nullif(trim(p.nickname), ''), p.full_name),
        'minor', p.birth_date > (current_date - interval '18 years'),
        'has_whatsapp', coalesce(p.whatsapp_phone, '') <> '',
        'verified', p.whatsapp_verified_at is not null
      ) order by p.full_name)
      from public.participants p
      where p.trip_id = p_trip_id
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(m order by m->>'created_at')
      from (
        select jsonb_build_object(
          'created_at', w.created_at,
          'direction', w.direction,
          'kind', w.kind,
          'sender_key', coalesce(
            pm.id::text,
            'x:' || left(md5(public.canonical_phone(w.sender_phone)), 10)
          ),
          'delivery_failed', coalesce(w.payload->>'delivery_status', '') = 'failed',
          -- Primeiro erro devolvido pela Meta no status assíncrono (whatsapp-webhook).
          'failure_code', case
            when jsonb_typeof(w.payload->'meta_errors'->0->'code') = 'number'
              then (w.payload->'meta_errors'->0->>'code')::int
          end,
          -- Resposta de chat que só avisou do limite de IA (rpm, rpd, tokens ou orçamento).
          'ai_limit', coalesce(w.payload->>'ai_budget', '') <> ''
        ) as m
        from public.whatsapp_messages w
        left join lateral (
          select p.id
          from public.participants p
          where p.trip_id = p_trip_id
            and public.canonical_phone(w.sender_phone) <> ''
            and public.canonical_phone(p.whatsapp_phone) = public.canonical_phone(w.sender_phone)
          limit 1
        ) pm on true
        where w.tenant_id = v_tenant
          and w.created_at >= p_since
        order by w.created_at desc
        limit 5000
      ) r
    ), '[]'::jsonb),
    'ai', coalesce((
      select jsonb_agg(a order by a->>'timestamp')
      from (
        select jsonb_build_object(
          'timestamp', l."timestamp",
          'function_name', l.function_name,
          'cost_usd', l.estimated_cost_usd,
          'latency_ms', l.latency_ms,
          'tools_called', l.tools_called
        ) as a
        from public.ai_usage_logs l
        where l.tenant_id = v_tenant
          and l."timestamp" >= p_since
        order by l."timestamp" desc
        limit 5000
      ) r
    ), '[]'::jsonb),
    'itinerary', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'title', i.title,
        'date', i.date,
        'time_start', i.time_start,
        'time_end', i.time_end,
        'status', i.status,
        'counts_toward_completion', i.counts_toward_completion,
        'done_count', (
          select count(*) from jsonb_each_text(i.participant_status) s where s.value = 'done'
        ),
        'outcome', o.status
      ) order by i.date, i.time_start)
      from public.itinerary_items i
      left join public.itinerary_item_outcomes o on o.itinerary_item_id = i.id
      where i.trip_id = p_trip_id
        and i.date >= (p_since at time zone 'UTC')::date - 1
        and i.date <= current_date + 1
    ), '[]'::jsonb),
    'views', coalesce((
      select jsonb_agg(v order by v->>'created_at')
      from (
        select jsonb_build_object(
          'created_at', e.created_at,
          'screen', e.screen,
          'user_id', e.user_id
        ) as v
        from public.app_usage_events e
        where e.tenant_id = v_tenant
          and (e.trip_id is null or e.trip_id = p_trip_id)
          and e.created_at >= p_since
        order by e.created_at desc
        limit 5000
      ) r
    ), '[]'::jsonb),
    'views_since', (
      select min(e.created_at) from public.app_usage_events e where e.tenant_id = v_tenant
    )
  );
end;
$$;

revoke execute on function public.admin_trip_activity(uuid, timestamptz) from public, anon;
grant execute on function public.admin_trip_activity(uuid, timestamptz) to authenticated;
