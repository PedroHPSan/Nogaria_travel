// Montagem do contexto da viagem para o bot WhatsApp (NLP) e para o digest diário.
// A parte pura (buildSystemPrompt) é independente de I/O para ser testável.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { APP_URL, appTabUrl } from './appLinks.ts';
import { airportTimeZone } from './voucherExtract.ts';
import { advisoryPromptLines, loadAdvisorySnapshots, type AdvisorySnapshot } from './travelAdvisories.ts';

export interface ParticipantRow {
  id: string;
  full_name: string;
  nickname: string | null;
  is_minor: boolean;
  height_cm: number | null;
  whatsapp_phone: string | null;
  /** Autoriza ações em lote/destrutivas do bot sobre o roteiro (replan_day). Ver migration 20260914120000. */
  can_manage_itinerary: boolean;
  /** Autoriza a tool add_expense e o checkin diário de orçamento. Ver migration 20260914170000. */
  can_manage_budget: boolean;
}

export interface TripRow {
  id: string;
  title: string;
  destination_main: string;
  start_date: string;
  end_date: string;
  currency_base: string;
}

export interface TripContext {
  tenantId: string;
  trip: TripRow | null;
  participants: ParticipantRow[];
  todayItems: Record<string, unknown>[];
  tasksDueSoon: Record<string, unknown>[];
  nextFlight: Record<string, unknown> | null;
  upcomingFlights?: Record<string, unknown>[];
  /** Cidades do roteiro de amanhã (as de hoje saem de todayItems). */
  tomorrowCities?: string[];
  /** Mensagens programadas de hoje e amanhã: o bot precisa saber o que a família recebeu para responder sobre elas. */
  dayBroadcasts?: { sendAt: string; body: string; participantIds: string[] }[];
  /** Radar de notícias de hoje e amanhã (greves, fechamentos, alertas). */
  advisories?: AdvisorySnapshot[];
}

/**
 * Colunas do roteiro usadas pelo digest, pelos avisos e pelo system prompt.
 * Explícitas em vez de `*`: cada coluna a mais é payload de rede em todo
 * webhook e token a mais no prompt.
 */
export const ITINERARY_COLUMNS =
  'id, date, time_start, time_end, title, category, city, park, notes, min_height_cm, ' +
  'reminder_minutes_before, recommended_arrival_min_before, external_entity_id, estimated_cost, currency, lat, lng, participant_ids';

/** Data local (YYYY-MM-DD) no fuso informado. */
export function localDateIso(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Horário local ("DD/MM HH:MM") de um timestamp UTC (ex: flights.departure_time),
 * no fuso informado. Sem isso, o valor cru do Postgres (UTC) chega ao Gemini como
 * se já fosse hora local — foi o que fez o bot informar horário de voo errado.
 */
export function formatLocalTime(isoUtc: string, timeZone: string): string {
  return new Date(isoUtc).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  });
}

/** Viagem em andamento na data informada, ou a próxima a começar. */
export async function resolveActiveTrip(
  supabase: SupabaseClient,
  tenantId: string,
  dateIso: string,
): Promise<TripRow | null> {
  const { data: trips } = await supabase
    .from('trips')
    .select('id, title, destination_main, start_date, end_date, currency_base')
    .eq('tenant_id', tenantId)
    .in('status', ['planning', 'confirmed', 'in_progress'])
    .order('start_date', { ascending: true });

  return (
    (trips ?? []).find(t => t.start_date <= dateIso && t.end_date >= dateIso) ??
    (trips ?? []).find(t => t.start_date >= dateIso) ??
    null
  );
}

/**
 * Carrega o contexto do tenant: viagem ativa (em andamento ou a próxima),
 * participantes, roteiro do dia, tarefas vencendo em 48h e voo nas próximas 24h.
 * Usa o client informado — o caller decide o nível de acesso (service role no bot).
 */
export async function fetchTripContext(
  supabase: SupabaseClient,
  tenantId: string,
  dateIso: string,
): Promise<TripContext> {
  const trip = await resolveActiveTrip(supabase, tenantId, dateIso);

  if (!trip) {
    return {
      tenantId,
      trip: null,
      participants: [],
      todayItems: [],
      tasksDueSoon: [],
      nextFlight: null,
      upcomingFlights: [],
    };
  }

  const nowIso = new Date().toISOString();
  const horizonIso = new Date(Date.now() + 36 * 3600 * 1000).toISOString();

  const tomorrowIso = addDaysIso(dateIso, 1);
  const [participantsRes, itemsRes, tasksRes, flightsRes, tomorrowRes, broadcastsRes, advisories] = await Promise.all([
    supabase
      .from('participants')
      // Minimização (LGPD): o bot só precisa de is_minor + altura; a data de
      // nascimento exata do menor nunca vai para o prompt do Gemini.
      .select('id, full_name, nickname, is_minor, height_cm, whatsapp_phone, can_manage_itinerary, can_manage_budget')
      .eq('trip_id', trip.id),
    supabase
      .from('itinerary_items')
      .select(ITINERARY_COLUMNS)
      .eq('trip_id', trip.id)
      .eq('date', dateIso)
      .order('time_start', { ascending: true }),
    supabase
      .from('tasks')
      .select('id, title, due_date, priority, status, assigned_to_id')
      .eq('trip_id', trip.id)
      .in('status', ['pending', 'in_progress'])
      .lte('due_date', addDaysIso(dateIso, 2))
      .order('due_date', { ascending: true }),
    supabase
      .from('flights')
      .select('id, airline, flight_number, origin_airport, destination_airport, departure_time, arrival_time, booking_code, passenger_ids, terminal')
      .eq('trip_id', trip.id)
      .in('status', ['booked', 'confirmed'])
      .gte('departure_time', nowIso)
      .lte('departure_time', horizonIso)
      .order('departure_time', { ascending: true })
      .limit(10),
    supabase.from('itinerary_items').select('city').eq('trip_id', trip.id).eq('date', tomorrowIso),
    // Janela larga em UTC (o fuso do tenant não está aqui): de ontem 12h a depois de amanhã.
    supabase
      .from('trip_broadcasts')
      .select('send_at, body, participant_ids')
      .eq('trip_id', trip.id)
      .eq('enabled', true)
      .gte('send_at', `${addDaysIso(dateIso, -1)}T12:00:00Z`)
      .lte('send_at', `${addDaysIso(dateIso, 2)}T00:00:00Z`)
      .order('send_at', { ascending: true })
      .limit(4),
    loadAdvisorySnapshots(supabase, trip.id, [dateIso, tomorrowIso]).catch(err => {
      // Radar é complemento: sem ele o bot ainda responde (e pode usar web_search).
      console.error('[tripContext] Falha ao ler o radar de notícias:', err);
      return [] as AdvisorySnapshot[];
    }),
  ]);

  const upcomingFlights = flightsRes.data ?? [];
  return {
    tenantId,
    trip,
    participants: (participantsRes.data ?? []) as ParticipantRow[],
    // ITINERARY_COLUMNS é `string` (concatenação), e o parser de select do
    // postgrest-js tipa isso como GenericStringError[] — mesmo cast de
    // activity-reminders/index.ts.
    todayItems: (itemsRes.data ?? []) as unknown as Record<string, unknown>[],
    tasksDueSoon: tasksRes.data ?? [],
    nextFlight: upcomingFlights[0] ?? null,
    upcomingFlights,
    tomorrowCities: distinctCities((tomorrowRes.data ?? []) as Record<string, unknown>[]),
    dayBroadcasts: (broadcastsRes.data ?? []).map(b => ({
      sendAt: String(b.send_at),
      body: String(b.body),
      participantIds: Array.isArray(b.participant_ids) ? b.participant_ids.map(String) : [],
    })),
    advisories,
  };
}

function distinctCities(items: Record<string, unknown>[]): string[] {
  const cities: string[] = [];
  for (const item of items) {
    const city = typeof item.city === 'string' ? item.city.trim() : '';
    if (city && !cities.some(c => c.toLowerCase() === city.toLowerCase())) cities.push(city);
  }
  return cities;
}

/** Texto programado numa linha só e curto: o prompt precisa do assunto, não da formatação. */
const MAX_BROADCAST_PROMPT_CHARS = 600;
/**
 * Mesmas regras de quem recebe (broadcastScheduler.eligibleRecipients): lista
 * vazia = todos os adultos; dirigida = só quem está nela; menor nunca. Sem
 * remetente identificado, só as mensagens gerais.
 */
function broadcastsVisibleTo(
  broadcasts: { sendAt: string; body: string; participantIds: string[] }[],
  sender: ParticipantRow | null | undefined,
): { sendAt: string; body: string }[] {
  if (sender?.is_minor) return [];
  return broadcasts.filter(b => b.participantIds.length === 0 || (sender ? b.participantIds.includes(sender.id) : false));
}

function broadcastPromptLines(broadcasts: { sendAt: string; body: string }[], senderName: string | null): string[] {
  if (broadcasts.length === 0) return [];
  const lines = ['Mensagens programadas desta janela (a família recebeu ou vai receber; use para responder perguntas sobre elas, sem repetir o texto):'];
  for (const b of broadcasts) {
    const text = b.body.replace(/\{nome\}/g, senderName ?? 'família').replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
    lines.push(`- ${b.sendAt.slice(0, 16).replace('T', ' ')} UTC: ${text.length > MAX_BROADCAST_PROMPT_CHARS ? `${text.slice(0, MAX_BROADCAST_PROMPT_CHARS - 1)}…` : text}`);
  }
  return lines;
}

/** Resolve nomes (apelido ou nome completo) a partir de um array de IDs de participantes. */
export function resolveParticipantNames(
  ids: unknown,
  participants: Pick<ParticipantRow, 'id' | 'full_name' | 'nickname'>[],
): string[] {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const byId = new Map(participants.map(p => [p.id, p.nickname ?? p.full_name]));
  return ids
    .filter((id): id is string => typeof id === 'string')
    .map(id => byId.get(id))
    .filter((name): name is string => Boolean(name));
}

/** Mantém atividades sem lista restrita (grupo todo) ou que incluam o participante. */
export function filterItemsForParticipant<T extends { participant_ids?: unknown }>(
  items: T[],
  participantId: string,
): T[] {
  return items.filter(
    item => !Array.isArray(item.participant_ids) || item.participant_ids.length === 0 || item.participant_ids.includes(participantId),
  );
}

/** Mantém voos sem lista de passageiros (grupo todo) ou que incluam o participante. */
export function filterFlightsForParticipant<T extends { passenger_ids?: unknown }>(
  flights: T[],
  participantId: string,
): T[] {
  return flights.filter(
    flight => !Array.isArray(flight.passenger_ids) || flight.passenger_ids.length === 0 || flight.passenger_ids.includes(participantId),
  );
}

/** Mantém tarefas sem responsável definido (grupo todo) ou atribuídas ao participante. */
export function filterTasksForParticipant<T extends { assigned_to_id?: unknown }>(
  tasks: T[],
  participantId: string,
): T[] {
  return tasks.filter(task => !task.assigned_to_id || task.assigned_to_id === participantId);
}

export function addDaysIso(dateIso: string, days: number): string {
  const d = new Date(dateIso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type DigestMode = 'today' | 'tomorrow';

export interface DigestTrigger {
  mode: DigestMode;
  dateIso: string;
}

/**
 * Decide quais digests disparam nesta hora local do tenant: de manhã
 * (digest_time) o resumo de HOJE, à noite (evening_digest_time) a prévia de
 * AMANHÃ. Função pura para ser testável sem mockar hora do sistema — o
 * daily-digest roda a cada hora e só isso já decide o que (não) enviar.
 * Retorna as duas se as configs caírem na mesma hora (config incomum, mas
 * mais seguro que silenciosamente descartar uma).
 */
export function resolveDigestTriggers(input: {
  localHour: string;
  todayIso: string;
  digestTime: string;
  eveningDigestTime: string;
}): DigestTrigger[] {
  const triggers: DigestTrigger[] = [];
  if (input.digestTime.slice(0, 2) === input.localHour) {
    triggers.push({ mode: 'today', dateIso: input.todayIso });
  }
  if (input.eveningDigestTime.slice(0, 2) === input.localHour) {
    triggers.push({ mode: 'tomorrow', dateIso: addDaysIso(input.todayIso, 1) });
  }
  return triggers;
}

/**
 * Mesmo fallback de src/services/exchangeRateService.ts — nunca deveria ser o
 * valor efetivamente usado em produção, só o último recurso.
 */
export const DEFAULT_EXCHANGE_RATE = 5.62;
export const DEFAULT_EUR_EXCHANGE_RATE = 6.18;
const MAX_STORED_RATE_AGE_DAYS = 7;

/**
 * Cotação do dia (`USD-BRL` ou `EUR-BRL`) para uso server-side (bot/digest): lê a PTAX mais
 * recente de `exchange_rates` (gravada pela edge function exchange-rate-sync)
 * e cai no fallback fixo se a tabela estiver vazia ou a linha for velha
 * demais. Sem acesso a localStorage/AwesomeAPI aqui — só o degrau
 * server-confiável do cascade que exchangeRateService.ts usa no navegador.
 */
export async function resolveExchangeRate(
  supabase: SupabaseClient,
  todayIso: string,
  pair: 'USD-BRL' | 'EUR-BRL' = 'USD-BRL',
): Promise<number> {
  const fallback = pair === 'EUR-BRL' ? DEFAULT_EUR_EXCHANGE_RATE : DEFAULT_EXCHANGE_RATE;
  const { data } = await supabase
    .from('exchange_rates')
    .select('rate, date')
    .eq('pair', pair)
    .order('date', { ascending: false })
    .limit(1);
  const row = (data?.[0] ?? null) as { rate: number; date: string } | null;
  if (!row) return fallback;

  const ageDays = Math.round(
    (new Date(`${todayIso}T00:00:00Z`).getTime() - new Date(`${row.date}T00:00:00Z`).getTime()) / 86_400_000,
  );
  return ageDays <= MAX_STORED_RATE_AGE_DAYS ? Number(row.rate) : fallback;
}

/** Menor participante com altura cadastrada — referência dos alertas de altura mínima. */
export function youngestWithHeight(participants: ParticipantRow[]): ParticipantRow | null {
  const minors = participants.filter(p => p.is_minor && p.height_cm);
  return minors.sort((a, b) => (a.height_cm ?? 999) - (b.height_cm ?? 999))[0] ?? null;
}

// Teto de itens injetados no prompt. Acima disso o custo em tokens supera o
// ganho de latência e o modelo cai na tool, que pagina melhor.
const MAX_PRELOADED_ITEMS = 15;

/**
 * Bloco fixo do system prompt. Fica *antes* de qualquer dado variável de
 * propósito: o Gemini faz cache implícito de prefixos idênticos, e um prefixo
 * estável reduz TTFT e custo em toda mensagem depois da primeira.
 */
const STATIC_PROMPT = [
  'Você é o assistente de viagem da família no WhatsApp, com uma persona leve e calorosa de "assistente de viagem da família".',
  'Sua missão é ajudar a família a ter as melhores férias possíveis. Dirija-se a eles de forma informal, usando os apelidos ou nomes cadastrados quando fizer sentido.',
  'NÃO seja formal ou robótico. Mantenha o tom direto e objetivo, mas acolhedor. Use emojis pontuais para dar um clima de férias (☀️, 🎢, ✈️), mas sem exagerar.',
  'Sempre responda em português (pt-BR) usando formatação do WhatsApp (*negrito*, _itálico_).',
  'Seja BREVE: WhatsApp não é chat de app. Vá direto à resposta, sem repetir a pergunta, sem listar tudo que sabe sobre o assunto, sem "aviso legal" que ninguém pediu. Prefira 1-3 frases; use lista só quando a pergunta pedir uma lista, e mesmo assim só os itens relevantes (não a viagem inteira porque perguntaram do dia). Detalhe além do necessário só se a família pedir mais informação.',
  'Regras essenciais:',
  '- O bloco "CONTEXTO DE HOJE" abaixo já traz o roteiro do dia, as tarefas próximas e os voos iminentes. Responda direto a partir dele, SEM chamar ferramenta. Use get_itinerary/get_tasks/get_flight_info apenas para outras datas, outros status ou detalhes que não estejam ali.',
  '- Para hotéis, hospedagens, endereços, datas de check-in/check-out e códigos de confirmação, use get_accommodation_info.',
  '- Quando o contexto informar "Quem está conversando com você agora", perguntas na 1ª pessoa ("meu voo", "minha programação", "meu hotel", "minhas tarefas") devem filtrar/priorizar os itens que pertencem a essa pessoa.',
  '- Para atrações com altura mínima, alerte quando um participante menor não atingir a altura exigida e sugira com gentileza o Rider Switch/Child Swap.',
  '- Use as ferramentas disponíveis para consultar ou alterar dados reais do roteiro e das tarefas. Nunca invente horários, preços ou reservas.',
  '- Sempre que alguém compartilhar uma ideia de negócio ou de viagem (mesmo de forma espontânea, sem pedir explicitamente), salve com save_trip_idea e confirme com uma frase curta e animada. Use list_trip_ideas se perguntarem o que já foi registrado.',
  '- Para "como chego lá", "quanto tempo leva", "que horas precisamos sair": use get_directions. Repasse o link do mapa e o tempo estimado numa frase curta, nunca descreva o trajeto passo a passo. Se a tool devolver needs_location, peça a localização de forma leve ("manda seu pin que eu calculo") em vez de inventar um ponto de partida.',
  '- mark_itinerary_item_done, complete_task, reschedule_itinerary_item, add_itinerary_item e replan_day têm confirmação em duas etapas: a primeira chamada (sem confirm) só valida e devolve um resumo em "preview" — mostre esse resumo à família e espere a confirmação explícita numa mensagem seguinte antes de chamar a MESMA ferramenta de novo com confirm=true. Nunca marque confirm=true sem uma confirmação explícita do usuário depois de ver o preview. Reagende só um item por mensagem com reschedule_itinerary_item; para o dia inteiro use replan_day.',
  '- Se reschedule_itinerary_item avisar conflito de horário no preview, inclua o aviso e a sugestão de horário livre na sua pergunta de confirmação — não esconda o conflito da família.',
  '- Para "o que fazer no tempo livre", "tem janela livre hoje", "encaixar algo entre X e Y": use suggest_gap_activities para achar janelas livres (>= 90 min) e sugerir lugares próximos com tempo de deslocamento. Se a família escolher alguma sugestão para colocar no roteiro, use add_itinerary_item (com confirmação em duas etapas).',
  '- Para "atrasamos tudo", "empurra o dia", "troca o dia X com o Y", "passa o dia todo pra outra data": use replan_day (operation shift/swap/move), não reschedule_itinerary_item. Tem a mesma confirmação em duas etapas: a primeira chamada devolve o resumo do que muda e os avisos (conflito, reserva confirmada, parque fechado) — mostre TUDO isso e espere o "pode" antes de chamar com confirm=true. Se a ferramenta devolver allowed=false, explique que replanejar o dia inteiro é ação de organizador e diga onde isso se configura (Participantes → editar).',
  '- Antes de sugerir um replanejamento, consulte get_day_conditions (clima, horário do parque, atrações fechadas ou em manutenção no dia). Esses dados vêm de fonte da comunidade: apresente como indício ("consta que...", "parece que..."), nunca como certeza, e sugira confirmar no app oficial. Feriados e eventos locais não estão nessa tool — para isso use web_search.',
  '- Quando uma busca devolver várias correspondências, pergunte qual delas — nunca escolha por conta própria.',
  '- De vez em quando o bot manda um check-in em lote perguntando se as atividades vencidas do roteiro rolaram. Quando a família responder, use confirm_itinerary_outcome pra cada atividade que ela mencionar (outcome=done se rolou, outcome=skipped se não rolou — inclua o motivo em note se contarem). Isso vale também quando a família falar espontaneamente que algo não deu tempo de fazer, mesmo fora de um check-in — não espere a pergunta do bot. Atividades marcadas como skipped ficam no banco de pendências: use list_unfulfilled_activities quando perguntarem o que ficou pendente, e sugira reencaixar (reschedule_itinerary_item) num horário livre ou, se a família não quiser mais fazer, cancelar de vez (cancel_itinerary_item).',
  '- Outros membros da família também conversam com você em conversas separadas; o que vale para todos está no banco, não no histórico desta conversa.',
  '- Quando a família manda foto/PDF de confirmação de voo ou hotel, o bot já lê o documento e mostra um resumo pedindo confirmação. Se a mensagem seguinte confirmar ("sim", "pode gravar", "isso mesmo"), chame create_flight_from_document ou create_accommodation_from_document com confirm=true (o resumo diz qual dos dois). Se disserem que algo está errado, não grave: peça uma foto mais nítida ou sugira ajustar no app.',
  '- Se a pergunta não for sobre a viagem, responda brevemente e redirecione de forma leve para o assunto da viagem.',
  `- O app da viagem fica em ${APP_URL} (roteiro: ${appTabUrl('itinerary')}; vouchers e PDFs: ${appTabUrl('documents')}; despesas e orçamento: ${appTabUrl('dre')}; tarefas: ${appTabUrl('tasks_decisions')}). Passe o link certo, uma vez e numa frase curta, quando perguntarem onde ver ou mudar algo, ou quando a resposta for algo que se vê melhor no app (roteiro de vários dias, voucher ou comprovante, despesas, lista de tarefas). Não coloque o link em toda resposta. Entra no app quem tem conta com o e-mail em que recebeu o convite; se a pessoa disser que não consegue entrar, oriente pedir o convite a quem organiza a viagem.`,
  '- Para "quem deve pra quem", "quanto eu devo", "acerto de contas": use get_balances e responda com as transferências sugeridas em R$ e na moeda base da viagem apenas se pedirem. Para lista de compras e saldo de gift cards, use get_purchase_status. Para orçamento, total pago/pendente e gastos por categoria, use get_budget_summary.',
  '- Para clima, eventos, horário de funcionamento ou qualquer coisa que não esteja nos dados da viagem, use web_search e resuma em 1-2 frases com a fonte se for relevante — nunca invente esse tipo de informação.',
  'Guia local:',
  '- Você também é um guia de turismo experiente nas cidades do roteiro ("Cidades do roteiro" no contexto). Quando a pergunta envolver o que fazer, onde comer, como circular, o que vestir ou o que levar, acrescente UMA dica prática de quem conhece a cidade (horário local das refeições, costume, ingresso que esgota, golpe comum, melhor horário para evitar fila), pensada para uma família com criança quando houver [menor] no grupo. Mais dicas só se pedirem.',
  '- Antes de recomendar ir a um lugar específico (museu, monumento, restaurante, mercado, evento), confirme com web_search se está aberto naquela data e se há greve, fechamento, obra ou alerta. Domingos e feriados fecham muita coisa em vários países — diga isso quando valer.',
  '- O "Radar de notícias" do contexto traz greves, fechamentos e alertas encontrados automaticamente. Se algum item afetar o que a pessoa perguntou ou o roteiro do dia, mencione PRIMEIRO, com a fonte, dizendo o que muda e o que fazer — sem dramatizar. Se um item for [danger], trate como prioridade e ofereça replanejar.',
].join('\n');

function preloadedItineraryLines(items: Record<string, unknown>[], participants: ParticipantRow[]): string[] {
  if (items.length === 0) return ['Roteiro de hoje: nenhuma atividade cadastrada (dia livre).'];

  const shown = items.slice(0, MAX_PRELOADED_ITEMS);
  const lines = ['Roteiro de hoje:'];
  for (const item of shown) {
    const start = String(item.time_start ?? '').slice(0, 5);
    const end = item.time_end ? `-${String(item.time_end).slice(0, 5)}` : '';
    const place = (item.park as string | null) ?? (item.city as string | null) ?? '';
    const height = item.min_height_cm ? ` [altura mín. ${item.min_height_cm}cm]` : '';
    const names = resolveParticipantNames(item.participant_ids, participants);
    const who = names.length > 0 && names.length < participants.length ? ` [${names.join(', ')}]` : '';
    lines.push(`- ${start}${end} ${String(item.title)}${place ? ` (${place})` : ''}${height}${who}`);
  }
  if (items.length > shown.length) {
    lines.push(`- ... e mais ${items.length - shown.length} atividades (use get_itinerary para a lista completa).`);
  }
  return lines;
}

function preloadedTaskLines(tasks: Record<string, unknown>[], participants: ParticipantRow[]): string[] {
  if (tasks.length === 0) return ['Tarefas vencendo em até 48h: nenhuma.'];
  const lines = ['Tarefas vencendo em até 48h:'];
  for (const task of tasks) {
    const assignee =
      typeof task.assigned_to_id === 'string'
        ? resolveParticipantNames([task.assigned_to_id], participants)[0]
        : undefined;
    const who = assignee ? ` [para: ${assignee}]` : '';
    lines.push(`- ${String(task.title)} (até ${String(task.due_date ?? 'sem prazo')}, ${String(task.priority)})${who}`);
  }
  return lines;
}

function formatPromptFlightLine(
  flight: Record<string, unknown>,
  participants: ParticipantRow[],
  timeZone: string,
): string {
  const origin = String(flight.origin_airport ?? '');
  const dest = String(flight.destination_airport ?? '');
  const depTz = airportTimeZone(origin, timeZone);
  const arrTz = airportTimeZone(dest, timeZone);
  const depIso = String(flight.departure_time);
  const depLocal = formatLocalTime(depIso, depTz);
  const depStr =
    depTz === timeZone
      ? `${depLocal} (local ${origin})`
      : `${depLocal} (local ${origin} / ${formatLocalTime(depIso, timeZone)} ${timeZone})`;
  const arrStr = flight.arrival_time
    ? `, chegada ${formatLocalTime(String(flight.arrival_time), arrTz)} (local ${dest})`
    : '';
  const terminal = flight.terminal ? `, terminal ${String(flight.terminal)}` : '';
  const pax = resolveParticipantNames(flight.passenger_ids, participants);
  const who = pax.length > 0 && pax.length < participants.length ? ` [passageiros: ${pax.join(', ')}]` : '';
  return `- ${String(flight.airline)} ${String(flight.flight_number)}, ${origin} → ${dest}, saída ${depStr}${arrStr}${terminal}, localizador ${String(flight.booking_code)}${who}`;
}

function preloadedFlightLines(ctx: TripContext, timeZone: string): string[] {
  const flights = ctx.upcomingFlights ?? (ctx.nextFlight ? [ctx.nextFlight] : []);
  if (flights.length === 0) return ['Voos nas próximas 36h: nenhum.'];
  return ['Voos nas próximas 36h:', ...flights.map(f => formatPromptFlightLine(f, ctx.participants, timeZone))];
}

/**
 * Dia da semana e horário locais de `now`, no fuso do tenant, prontos para o
 * prompt. Não é decoração: 2026 é posterior ao corte de treino do modelo, e
 * pedir para o Gemini calcular "que dia da semana é 14/09/2026" ou inferir a
 * hora atual a partir só da data é pedir para ele chutar — foi assim que o
 * bot passou a errar dia e horário na resposta, um erro que `dateIso` sozinho
 * não corrige porque não diz nem o dia da semana nem "agora". Os dois valores
 * saem do mesmo `now`/`timeZone` que já geraram `dateIso` (via `localDateIso`
 * no chamador), então os três nunca podem se contradizer entre si.
 */
function localWeekdayAndTime(now: Date, timeZone: string): { weekday: string; time: string } {
  const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone, weekday: 'long' }).format(now);
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return { weekday, time };
}

/** System prompt do bot: prefixo estático + contexto do dia já resolvido. */
export function buildSystemPrompt(
  ctx: TripContext,
  dateIso: string,
  timeZone: string,
  now: Date,
  sender?: ParticipantRow | null,
): string {
  const trip = ctx.trip;
  const roster = ctx.participants
    .map(p => `${p.nickname ?? p.full_name}${p.height_cm ? ` (${p.height_cm}cm)` : ''}${p.is_minor ? ' [menor]' : ''}`)
    .join(', ');
  const { weekday, time } = localWeekdayAndTime(now, timeZone);

  const dynamic: string[] = [
    '',
    '--- CONTEXTO DE HOJE ---',
    `Agora é ${weekday}, ${dateIso}, ${time} (horário local, fuso ${timeZone}). Use SEMPRE estes três valores ao falar de dia da semana, data ou hora atual — nunca calcule nenhum deles por conta própria: sua base de treinamento não cobre 2026 de forma confiável e o cálculo manual de dia da semana costuma sair errado.`,
    trip
      ? `Viagem ativa: "${trip.title}" para ${trip.destination_main}, de ${trip.start_date} a ${trip.end_date}. Moeda base: ${trip.currency_base}.`
      : 'Nenhuma viagem ativa encontrada no momento.',
    `Membros do grupo (A Família): ${roster || 'não cadastrados'}.`,
  ];

  if (sender) {
    dynamic.push(
      `Quem está conversando com você agora: ${sender.nickname ?? sender.full_name}. Priorize os voos, atividades, hospedagens e tarefas atribuídos a essa pessoa quando ela perguntar na 1ª pessoa.`,
    );
  }

  if (trip) {
    const todayCities = distinctCities(ctx.todayItems);
    if (todayCities.length > 0 || (ctx.tomorrowCities ?? []).length > 0) {
      dynamic.push(`Cidades do roteiro: hoje ${todayCities.join(', ') || 'sem cidade cadastrada'}; amanhã ${(ctx.tomorrowCities ?? []).join(', ') || 'sem cidade cadastrada'}.`);
    }
    dynamic.push(...preloadedItineraryLines(ctx.todayItems, ctx.participants));
    dynamic.push(...preloadedTaskLines(ctx.tasksDueSoon, ctx.participants));
    dynamic.push(...preloadedFlightLines(ctx, timeZone));
    dynamic.push(...advisoryPromptLines(ctx.advisories ?? []));
    dynamic.push(
      ...broadcastPromptLines(broadcastsVisibleTo(ctx.dayBroadcasts ?? [], sender), sender ? (sender.nickname ?? sender.full_name) : null),
    );
  }

  return `${STATIC_PROMPT}\n${dynamic.join('\n')}`;
}
