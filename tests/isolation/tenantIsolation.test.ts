/**
 * Isolamento entre tenants — issue #35.
 *
 * Roda contra o projeto Supabase real (não há Postgres local no CI): cria dois
 * usuários, dois tenants e verifica, com o JWT de cada um, que a RLS impede
 * ler, escrever e apagar dados do outro. Um terceiro usuário entra por convite
 * e passa a ver a viagem do tenant que o convidou.
 *
 * Tudo que é criado tem prefixo `isolation-` e é apagado no afterAll com o
 * service role — inclusive os usuários em auth.users.
 *
 * Pulado quando as credenciais não estão no ambiente, para `npm run
 * test:isolation` não quebrar em máquina sem .env.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

const configured = Boolean(SUPABASE_URL && PUBLISHABLE_KEY && SECRET_KEY);

const run = crypto.randomUUID().slice(0, 8);
const PASSWORD = `Isolation!${crypto.randomUUID()}`;

interface Actor {
  email: string;
  userId: string;
  client: SupabaseClient;
  tenantId: string;
  tripId: string;
}

function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL!, PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function createUser(admin: SupabaseClient, label: string): Promise<{ email: string; userId: string }> {
  const email = `isolation-${run}-${label}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: `Isolation ${label}` } });
  if (error || !data.user) throw new Error(`createUser(${label}): ${error?.message}`);
  return { email, userId: data.user.id };
}

async function signIn(email: string): Promise<SupabaseClient> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`signIn(${email}): ${error.message}`);
  return client;
}

async function setupActor(admin: SupabaseClient, label: string): Promise<Actor> {
  const { email, userId } = await createUser(admin, label);
  const client = await signIn(email);

  // Mesmo caminho do app: RPC SECURITY DEFINER, nunca INSERT direto em tenants.
  const { data: tenantId, error: tenantErr } = await client.rpc('create_tenant_with_owner', { p_name: `isolation-${run}-${label}` });
  if (tenantErr || typeof tenantId !== 'string') throw new Error(`create_tenant_with_owner(${label}): ${tenantErr?.message}`);

  const { data: trip, error: tripErr } = await client
    .from('trips')
    .insert({ tenant_id: tenantId, title: `Viagem ${label}`, destination_main: 'Teste', start_date: '2027-01-10', end_date: '2027-01-20' })
    .select('id')
    .single();
  if (tripErr || !trip) throw new Error(`insert trip(${label}): ${tripErr?.message}`);

  const { error: partErr } = await client
    .from('participants')
    .insert({ trip_id: trip.id, full_name: `Pessoa ${label}`, birth_date: '1990-01-01', relationship: 'Teste' });
  if (partErr) throw new Error(`insert participant(${label}): ${partErr.message}`);

  return { email, userId, client, tenantId, tripId: trip.id };
}

describe.skipIf(!configured)('isolamento entre tenants (RLS)', () => {
  let admin: SupabaseClient;
  let a: Actor;
  let b: Actor;
  const createdUserIds: string[] = [];
  const createdTenantIds: string[] = [];

  beforeAll(async () => {
    admin = createClient(SUPABASE_URL!, SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    a = await setupActor(admin, 'a');
    b = await setupActor(admin, 'b');
    createdUserIds.push(a.userId, b.userId);
    createdTenantIds.push(a.tenantId, b.tenantId);

    // Dado sensível de tenant B, inserido por fora da UI (como o bot faz).
    await admin.from('whatsapp_messages').insert({ tenant_id: b.tenantId, direction: 'inbound', sender_phone: '5511999990000', body: 'segredo do tenant B' });
    await admin.from('ai_usage_logs').insert({ tenant_id: b.tenantId, user_name: '5511999990000', function_name: 'whatsapp_bot', provider: 'gemini', model: 'x' });
  });

  afterAll(async () => {
    if (!admin) return;
    if (b?.tenantId) await admin.storage.from('trip-documents-temp').remove([`${b.tenantId}/secret.pdf`]);
    for (const tenantId of createdTenantIds) await admin.from('tenants').delete().eq('id', tenantId);
    for (const userId of createdUserIds) await admin.auth.admin.deleteUser(userId);
  });

  it('cada usuário vê apenas as viagens do próprio tenant', async () => {
    const { data: tripsA } = await a.client.from('trips').select('id, tenant_id');
    const { data: tripsB } = await b.client.from('trips').select('id, tenant_id');
    expect(tripsA?.map(t => t.id)).toEqual([a.tripId]);
    expect(tripsB?.map(t => t.id)).toEqual([b.tripId]);
  });

  it('buscar a viagem do outro tenant pelo id devolve zero linhas (não erro)', async () => {
    const { data, error } = await a.client.from('trips').select('id').eq('id', b.tripId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it('participantes, mensagens do WhatsApp e logs de IA do outro tenant são invisíveis', async () => {
    const { data: parts } = await a.client.from('participants').select('id').eq('trip_id', b.tripId);
    const { data: msgs } = await a.client.from('whatsapp_messages').select('id').eq('tenant_id', b.tenantId);
    const { data: logs } = await a.client.from('ai_usage_logs').select('id').eq('tenant_id', b.tenantId);
    expect(parts).toEqual([]);
    expect(msgs).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('não dá para criar uma viagem dentro do tenant do outro', async () => {
    const { error } = await a.client
      .from('trips')
      .insert({ tenant_id: b.tenantId, title: 'Invasão', destination_main: 'X', start_date: '2027-01-01', end_date: '2027-01-02' });
    expect(error).not.toBeNull();
    expect(error?.code).toBe('42501'); // row-level security violation
  });

  it('update e delete na viagem do outro tenant não afetam nenhuma linha', async () => {
    await a.client.from('trips').update({ title: 'hackeado' }).eq('id', b.tripId);
    await a.client.from('trips').delete().eq('id', b.tripId);
    const { data } = await admin.from('trips').select('title').eq('id', b.tripId).single();
    expect(data?.title).toBe('Viagem b');
  });

  it('não dá para ler a lista de membros nem convidar para o tenant do outro', async () => {
    const { data: members } = await a.client.from('memberships').select('user_id').eq('tenant_id', b.tenantId);
    expect(members).toEqual([]);
    const { error } = await a.client.from('tenant_invites').insert({ tenant_id: b.tenantId, email: 'x@example.com', role: 'admin' });
    expect(error).not.toBeNull();
  });

  it('delete_tenant recusa quem não é admin do tenant', async () => {
    const { error } = await a.client.rpc('delete_tenant', { p_tenant_id: b.tenantId });
    expect(error).not.toBeNull();
    const { data } = await admin.from('tenants').select('id').eq('id', b.tenantId);
    expect(data).toHaveLength(1);
  });

  it('usuário convidado passa a ver a viagem do tenant que o convidou — e só dela', async () => {
    const cEmail = `isolation-${run}-c@example.com`;
    const { error: inviteErr } = await a.client.from('tenant_invites').insert({ tenant_id: a.tenantId, email: cEmail, role: 'participant' });
    expect(inviteErr).toBeNull();

    // Cadastro depois do convite: handle_new_user resolve o convite pendente.
    const c = await createUser(admin, 'c');
    createdUserIds.push(c.userId);
    const cClient = await signIn(c.email);

    const { data: tripsC } = await cClient.from('trips').select('id');
    expect(tripsC?.map(t => t.id)).toEqual([a.tripId]);

    const { data: fromB } = await cClient.from('trips').select('id').eq('id', b.tripId);
    expect(fromB).toEqual([]);
  });

  it('sessões de planejamento de outro tenant são invisíveis e imutáveis (SELECT, UPDATE, DELETE)', async () => {
    const { data: sessionB, error: seedErr } = await admin
      .from('itinerary_planning_sessions')
      .insert({
        tenant_id: b.tenantId,
        trip_id: b.tripId,
        created_by: b.userId,
        mode: 'scratch',
        status: 'awaiting_approval',
        draft_items: [{ draft_id: 'd-secret', title: 'Roteiro B' }],
      })
      .select('id, status')
      .single();
    expect(seedErr).toBeNull();
    expect(sessionB).not.toBeNull();

    const { data: selected, error: selectErr } = await a.client
      .from('itinerary_planning_sessions')
      .select('id')
      .eq('id', sessionB!.id);
    expect(selectErr).toBeNull();
    expect(selected).toEqual([]);

    const { data: updated } = await a.client
      .from('itinerary_planning_sessions')
      .update({ status: 'cancelled' })
      .eq('id', sessionB!.id)
      .select('id');
    expect(updated ?? []).toEqual([]);

    const { data: deleted } = await a.client
      .from('itinerary_planning_sessions')
      .delete()
      .eq('id', sessionB!.id)
      .select('id');
    expect(deleted ?? []).toEqual([]);

    const { data: intact } = await admin
      .from('itinerary_planning_sessions')
      .select('id, status')
      .eq('id', sessionB!.id)
      .single();
    expect(intact?.status).toBe('awaiting_approval');
  });

  it('não dá para enviar, listar, baixar ou apagar PDF de outro tenant em trip-documents-temp', async () => {
    const secretPath = `${b.tenantId}/secret.pdf`;
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n%isolation-test');

    const { error: uploadErr } = await a.client.storage
      .from('trip-documents-temp')
      .upload(secretPath, pdfBytes, { contentType: 'application/pdf' });
    expect(uploadErr).not.toBeNull();

    const { error: adminUploadErr } = await admin.storage
      .from('trip-documents-temp')
      .upload(secretPath, pdfBytes, { contentType: 'application/pdf', upsert: true });
    expect(adminUploadErr).toBeNull();

    const { data: listed } = await a.client.storage.from('trip-documents-temp').list(b.tenantId);
    expect(listed?.some(entry => entry.name === 'secret.pdf') ?? false).toBe(false);

    const { data: downloaded, error: dlErr } = await a.client.storage.from('trip-documents-temp').download(secretPath);
    expect(dlErr).not.toBeNull();
    expect(downloaded).toBeNull();

    const { data: removed } = await a.client.storage.from('trip-documents-temp').remove([secretPath]);
    expect(removed ?? []).toEqual([]);

    const { data: stillThere, error: verifyErr } = await admin.storage.from('trip-documents-temp').download(secretPath);
    expect(verifyErr).toBeNull();
    expect(stillThere).not.toBeNull();
  });

  it('ai_provider_configs exige admin, ai_usage_logs é append-only e viewer não grava viagem', async () => {
    // 1. ai_provider_configs: create_tenant_with_owner já cria config padrão; não-admin não pode alterar.
    const { data: cfgA, error: cfgReadErr } = await a.client
      .from('ai_provider_configs')
      .select('id, provider, model_name')
      .eq('tenant_id', a.tenantId);
    expect(cfgReadErr).toBeNull();
    expect(cfgA?.length).toBeGreaterThanOrEqual(1);

    const vEmail = `isolation-${run}-viewer@example.com`;
    const { error: viewerInviteErr } = await a.client
      .from('tenant_invites')
      .insert({ tenant_id: a.tenantId, email: vEmail, role: 'viewer' });
    expect(viewerInviteErr).toBeNull();

    const viewer = await createUser(admin, 'viewer');
    createdUserIds.push(viewer.userId);
    const viewerClient = await signIn(viewer.email);

    // Viewer pode ler config do próprio tenant, mas não pode inserir/atualizar/apagar.
    const { data: viewerCfg } = await viewerClient
      .from('ai_provider_configs')
      .select('id')
      .eq('tenant_id', a.tenantId);
    expect(viewerCfg?.length).toBeGreaterThanOrEqual(1);

    const { error: viewerInsertCfgErr } = await viewerClient.from('ai_provider_configs').insert({
      tenant_id: a.tenantId,
      provider: 'anthropic',
      model_name: 'claude-sonnet-4-5',
      is_active: true,
      is_default: false,
      daily_token_limit: 999999,
      monthly_budget_usd: 100,
      temperature: 0.5,
    });
    expect(viewerInsertCfgErr).not.toBeNull();

    const { data: viewerUpdatedCfg } = await viewerClient
      .from('ai_provider_configs')
      .update({ daily_token_limit: 999999 })
      .eq('id', cfgA![0].id)
      .select('id');
    expect(viewerUpdatedCfg ?? []).toEqual([]);

    // 2. ai_usage_logs: só o servidor grava (#120) e é append-only (sem UPDATE/DELETE
    // para authenticated, nem para admin).
    const usageRow = {
      tenant_id: a.tenantId,
      user_name: a.email,
      function_name: 'isolation_test',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      tokens_input: 10,
      tokens_output: 5,
      estimated_cost_usd: 0.0001,
    };
    const { error: memberLogInsertErr } = await a.client.from('ai_usage_logs').insert(usageRow);
    expect(memberLogInsertErr?.code).toBe('42501');

    const { error: memberReserveErr } = await a.client.rpc('reserve_ai_quota', {
      p_tenant_id: a.tenantId,
      p_rpm_limit: 0,
      p_rpd_limit: 0,
      p_daily_token_limit: 0,
      p_monthly_budget_usd: 0,
    });
    expect(memberReserveErr).not.toBeNull();

    const { data: ownLog, error: logInsertErr } = await admin
      .from('ai_usage_logs')
      .insert(usageRow)
      .select('id, tokens_input')
      .single();
    expect(logInsertErr).toBeNull();

    const { data: updatedLogs } = await a.client
      .from('ai_usage_logs')
      .update({ tokens_input: 0 })
      .eq('id', ownLog!.id)
      .select('id');
    expect(updatedLogs ?? []).toEqual([]);

    const { data: deletedLogs } = await a.client
      .from('ai_usage_logs')
      .delete()
      .eq('id', ownLog!.id)
      .select('id');
    expect(deletedLogs ?? []).toEqual([]);

    // 3. Viewer não grava em itinerary_items, tasks nem executa commit_planned_itinerary.
    const { error: viewerItemErr } = await viewerClient.from('itinerary_items').insert({
      trip_id: a.tripId,
      date: '2027-01-11',
      time_start: '09:00',
      city: 'Teste',
      title: 'Bloqueado para viewer',
      category: 'tour',
    });
    expect(viewerItemErr).not.toBeNull();

    const { error: viewerTaskErr } = await viewerClient.from('tasks').insert({
      trip_id: a.tripId,
      title: 'Tarefa bloqueada',
      category: 'general',
    });
    expect(viewerTaskErr).not.toBeNull();

    const { data: sessionA } = await admin
      .from('itinerary_planning_sessions')
      .insert({
        tenant_id: a.tenantId,
        trip_id: a.tripId,
        created_by: a.userId,
        mode: 'scratch',
        status: 'awaiting_approval',
        draft_items: [
          {
            draft_id: 'd-viewer-block',
            date: '2027-01-11',
            time_start: '10:00',
            city: 'Teste',
            title: 'Item de teste',
            category: 'tour',
          },
        ],
      })
      .select('id')
      .single();

    const { error: commitErr } = await viewerClient.rpc('commit_planned_itinerary', {
      p_session_id: sessionA!.id,
    });
    expect(commitErr).not.toBeNull();

    const { data: partsA } = await a.client.from('participants').select('id').eq('trip_id', a.tripId).limit(1);
    expect(partsA?.length).toBeGreaterThanOrEqual(1);

    const { error: viewerExpenseErr } = await viewerClient.from('expenses').insert({
      trip_id: a.tripId,
      description: 'Despesa bloqueada',
      amount: 10,
      currency: 'USD',
      amount_usd: 10,
      amount_brl: 50,
      exchange_rate: 5,
      category: 'food',
      paid_by_id: partsA![0].id,
    });
    expect(viewerExpenseErr).not.toBeNull();
    expect(viewerExpenseErr?.code).toBe('42501');

    const { error: viewerFlightErr } = await viewerClient.from('flights').insert({
      trip_id: a.tripId,
      airline: 'TestAir',
      flight_number: 'TA100',
      origin_airport: 'GRU',
      destination_airport: 'MCO',
      departure_time: '2027-01-10T10:00:00Z',
      arrival_time: '2027-01-10T18:00:00Z',
      booking_code: 'ABC123',
    });
    expect(viewerFlightErr).not.toBeNull();
    expect(viewerFlightErr?.code).toBe('42501');

    const { error: viewerDocErr } = await viewerClient.from('documents').insert({
      trip_id: a.tripId,
      title: 'Documento bloqueado',
      category: 'personal',
      file_url: 'storage://trip-documents/blocked.pdf',
    });
    expect(viewerDocErr).not.toBeNull();
    expect(viewerDocErr?.code).toBe('42501');

    const { error: viewerWaCfgErr } = await viewerClient.from('whatsapp_configs').insert({
      tenant_id: a.tenantId,
      routing_mode: 'shared_platform',
    });
    expect(viewerWaCfgErr).not.toBeNull();
    expect(viewerWaCfgErr?.code).toBe('42501');

    const { error: viewerAiLogErr } = await viewerClient.from('ai_usage_logs').insert({
      tenant_id: a.tenantId,
      user_name: viewer.email,
      function_name: 'isolation_test',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      tokens_input: 10,
      tokens_output: 5,
      estimated_cost_usd: 0.0001,
    });
    expect(viewerAiLogErr).not.toBeNull();
    expect(viewerAiLogErr?.code).toBe('42501');
  });

  it('admin não pode apagar whatsapp_messages nem escalar tenants.plan', async () => {
    const { data: msgA, error: seedMsgErr } = await admin
      .from('whatsapp_messages')
      .insert({ tenant_id: a.tenantId, direction: 'inbound', sender_phone: '5511999991111', body: 'mensagem imutavel' })
      .select('id')
      .single();
    expect(seedMsgErr).toBeNull();
    expect(msgA).not.toBeNull();

    const { data: deletedMsgs } = await a.client
      .from('whatsapp_messages')
      .delete()
      .eq('id', msgA!.id)
      .select('id');
    expect(deletedMsgs ?? []).toEqual([]);

    const { data: stillThere } = await admin
      .from('whatsapp_messages')
      .select('id')
      .eq('id', msgA!.id)
      .single();
    expect(stillThere?.id).toBe(msgA!.id);

    const { error: planErr } = await a.client
      .from('tenants')
      .update({ plan: 'enterprise' })
      .eq('id', a.tenantId);
    expect(planErr).not.toBeNull();
    expect(planErr?.code).toBe('42501');
  });

  it('convite para usuário já existente exige aceite explícito via token e não expõe profile', async () => {
    const { error: inviteErr } = await a.client
      .from('tenant_invites')
      .insert({ tenant_id: a.tenantId, email: b.email, role: 'participant' });
    expect(inviteErr).toBeNull();

    const { data: memberBefore } = await admin
      .from('memberships')
      .select('id')
      .eq('tenant_id', a.tenantId)
      .eq('user_id', b.userId);
    expect(memberBefore).toEqual([]);

    const { data: tripsBefore } = await b.client.from('trips').select('id').eq('id', a.tripId);
    expect(tripsBefore).toEqual([]);

    const { data: profileB } = await a.client.from('profiles').select('id').eq('id', b.userId);
    expect(profileB).toEqual([]);

    const { data: pendingInvites, error: listErr } = await b.client.rpc('list_my_pending_invites');
    expect(listErr).toBeNull();
    const pendingForA = (pendingInvites as Array<{ tenant_id: string; invite_token: string }> | null)?.find(
      inv => inv.tenant_id === a.tenantId,
    );
    expect(pendingForA).toBeDefined();

    const { data: acceptedTenantId, error: acceptErr } = await b.client.rpc('accept_tenant_invite', {
      p_token: pendingForA!.invite_token,
    });
    expect(acceptErr).toBeNull();
    expect(acceptedTenantId).toBe(a.tenantId);

    const { data: tripsAfter } = await b.client.from('trips').select('id').eq('id', a.tripId);
    expect(tripsAfter?.map(t => t.id)).toEqual([a.tripId]);
  });

  it('admin apaga o próprio tenant e a cascata leva mensagens e logs junto', async () => {
    const { error } = await b.client.rpc('delete_tenant', { p_tenant_id: b.tenantId });
    expect(error).toBeNull();
    const { data: msgs } = await admin.from('whatsapp_messages').select('id').eq('tenant_id', b.tenantId);
    const { data: logs } = await admin.from('ai_usage_logs').select('id').eq('tenant_id', b.tenantId);
    const { data: trips } = await admin.from('trips').select('id').eq('tenant_id', b.tenantId);
    expect(msgs).toEqual([]);
    expect(logs).toEqual([]);
    expect(trips).toEqual([]);
  });
});

if (!configured) {
  describe('isolamento entre tenants (RLS)', () => {
    it.skip('pulado: defina SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_SECRET_KEY para rodar', () => {});
  });
}
