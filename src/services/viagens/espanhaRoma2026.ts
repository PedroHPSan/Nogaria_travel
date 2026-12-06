/**
 * Viagem "Espanha e Roma — Natal 2026" (11 a 31/12/2026).
 *
 * Fonte: ROTEIRO_ESPANHA_E_ROMA_2026.pdf (roteiro aprovado pela família),
 * detalhado aqui com horários, deslocamentos, dicas práticas e as mensagens
 * do assessor no WhatsApp. É a fonte única do seed
 * `supabase/seeds/viagem_espanha_roma_2026-12.sql` — editar AQUI e regerar
 * com `npx vite-node scripts/gerarSeedViagemEspanhaRoma.ts`, nunca o SQL.
 *
 * Regras de produto travadas em espanhaRoma2026.test.ts:
 *   - Horários são locais. Madri e Roma estão no mesmo fuso em dezembro
 *     (CET, UTC+1), então um único fuso do bot (Europe/Madrid) serve a viagem.
 *   - Aviso por horário (reminder_minutes_before) só em momentos de decisão:
 *     saídas com hora marcada, entradas reservadas, check-out, aeroporto. O
 *     resto fica em 0 — cada aviso vira uma mensagem para cada adulto.
 *   - `notes` é a linha que vai no digest do WhatsApp: curta e prática. O
 *     contexto longo fica em `description` (só no app).
 *   - O que o PDF marca como "se couber", "se o tempo ajudar" ou "conforme
 *     abertura" entra como `optional`; o que tem ingresso/voucher, `confirmed`.
 */

export type Pessoa = 'barbara' | 'gabriela' | 'valentina' | 'ykila';

export type CategoriaItem = 'flight' | 'hotel' | 'park' | 'restaurant' | 'shopping' | 'tour' | 'rest' | 'transit' | 'event';

export interface ItemViagem {
  date: string;
  time_start: string;
  time_end?: string;
  city: string;
  title: string;
  category: CategoriaItem;
  description?: string;
  location?: string;
  /** Uma linha prática — aparece no digest e no aviso do WhatsApp. */
  notes?: string;
  plan_b?: string;
  status: 'planned' | 'confirmed' | 'optional';
  child_friendly: boolean;
  time_is_estimated?: boolean;
  /** Explícito em todo item: 0 desliga o aviso; >0 só em momento de decisão. */
  reminder_minutes_before: number;
  /** Ausente = todos os participantes da viagem. */
  pessoas?: Pessoa[];
  lat?: number;
  lng?: number;
}

export interface TarefaViagem {
  title: string;
  description: string;
  due_date: string;
  priority: 'high' | 'medium' | 'low';
  category: 'logistics' | 'finance' | 'tickets' | 'documents' | 'shopping' | 'general';
  responsavel?: Pessoa;
}

export interface VooViagem {
  airline: string;
  flight_number: string;
  origin_airport: string;
  destination_airport: string;
  /** ISO com offset — vira timestamptz. */
  departure_time: string;
  arrival_time: string;
  booking_code: string;
  notes: string;
}

export interface HospedagemViagem {
  name: string;
  chain?: string;
  address: string;
  city: string;
  check_in: string;
  check_out: string;
  check_in_time?: string;
  check_out_time?: string;
  status: 'confirmed' | 'planning';
  is_breakfast_included: boolean;
  notes: string;
}

export interface MensagemProgramada {
  /** Chave estável (unique por viagem) — regerar o seed não duplica nem reenvia. */
  slug: string;
  kind: 'teaser' | 'daily' | 'special';
  /** ISO com offset: -03:00 antes do embarque (família no Brasil), +01:00 na viagem. */
  send_at: string;
  /** Aceita {nome}. Formatação do WhatsApp: *negrito*, _itálico_. */
  body: string;
  /** Ausente = todos os adultos com WhatsApp. Menor nunca recebe. */
  pessoas?: Pessoa[];
}

export const VIAGEM_ESPANHA_ROMA = {
  id: 'e5a0c0de-2026-4d12-9a11-0000e5a01231',
  title: 'Espanha e Roma — Natal 2026',
  destination_main: 'Espanha e Roma',
  start_date: '2026-12-11',
  end_date: '2026-12-31',
  currency_base: 'EUR',
  status: 'confirmed',
  /** Fuso do bot durante a viagem (Madri e Roma = CET em dezembro). */
  bot_timezone: 'Europe/Madrid',
} as const;

/**
 * Valentina não existe em nenhuma viagem anterior — entra como participante
 * nova, com convite para o app. E-mail e WhatsApp dela NÃO ficam no
 * repositório (dado pessoal, LGPD): o seed os lê em tempo de execução de
 * `nogaria.valentina_email` / `nogaria.valentina_phone` (ver cabeçalho do
 * SQL) ou eles são preenchidos pelo app.
 */
export const VALENTINA = {
  full_name: 'Valentina Nogueira',
  nickname: 'Valentina',
  relationship: 'Família',
  /**
   * PROVISÓRIA: birth_date é NOT NULL e a data real não foi informada. Adulta
   * (estudante com ISIC, tarifa reduzida no Coliseu). Há tarefa para corrigir.
   */
  birth_date_provisoria: '2005-01-01',
} as const;

// Coordenadas aproximadas (nível de atração/bairro) — alimentam o clima do
// digest (weatherPointForDay) e os links de mapa. Não são endereço de GPS.
const GEO = {
  madri: { lat: 40.4168, lng: -3.7038 },
  barajas: { lat: 40.4983, lng: -3.5676 },
  toledoMirador: { lat: 39.8516, lng: -4.0207 },
  toledoCatedral: { lat: 39.8568, lng: -4.0237 },
  toledoZocodover: { lat: 39.8590, lng: -4.0225 },
  toledoAlcazar: { lat: 39.8581, lng: -4.0208 },
  sanPedro: { lat: 37.835, lng: -0.791 },
  cartagenaTeatro: { lat: 37.5994, lng: -0.9845 },
  cartagenaCastillo: { lat: 37.5998, lng: -0.9826 },
  cartagenaMuralla: { lat: 37.6033, lng: -0.9817 },
  loPaganSalinas: { lat: 37.8235, lng: -0.7720 },
  laMota: { lat: 37.8190, lng: -0.7800 },
  caboDePalos: { lat: 37.6326, lng: -0.6909 },
  murcia: { lat: 37.9839, lng: -1.1285 },
  torrevieja: { lat: 38.0050, lng: -0.6650 },
  alicanteCastillo: { lat: 38.3490, lng: -0.4780 },
  aeroportoAlicante: { lat: 38.2822, lng: -0.5582 },
  roma: { lat: 41.9028, lng: 12.4964 },
  prati: { lat: 41.9070, lng: 12.4620 },
  santAngelo: { lat: 41.9031, lng: 12.4663 },
  museusVaticanos: { lat: 41.9065, lng: 12.4536 },
  trevi: { lat: 41.9009, lng: 12.4833 },
  panteao: { lat: 41.8986, lng: 12.4769 },
  navona: { lat: 41.8992, lng: 12.4731 },
  forum: { lat: 41.8925, lng: 12.4853 },
  coliseu: { lat: 41.8902, lng: 12.4922 },
  monti: { lat: 41.8955, lng: 12.4930 },
  saoPedro: { lat: 41.9022, lng: 12.4539 },
  hospitalOrbigo: { lat: 42.4627, lng: -5.8817 },
  valgrande: { lat: 42.9900, lng: -5.7700 },
  astorga: { lat: 42.4588, lng: -6.0563 },
  salamancaPlaza: { lat: 40.9650, lng: -5.6640 },
  salamancaUniversidade: { lat: 40.9612, lng: -5.6670 },
  salamancaCatedral: { lat: 40.9605, lng: -5.6655 },
  segoviaAqueduto: { lat: 40.9480, lng: -4.1180 },
  segoviaPlaza: { lat: 40.9509, lng: -4.1250 },
  segoviaAlcazar: { lat: 40.9524, lng: -4.1325 },
  segoviaPradera: { lat: 40.9560, lng: -4.1365 },
  madriSol: { lat: 40.4169, lng: -3.7035 },
  casinoGranVia: { lat: 40.4196, lng: -3.6990 },
  xanadu: { lat: 40.2950, lng: -3.9320 },
} as const;

const ADULTOS: Pessoa[] = ['barbara', 'valentina', 'ykila'];

export const ITENS_ESPANHA_ROMA: ItemViagem[] = [
  // ───────────── Sex, 11/12 · Madri ─────────────
  {
    date: '2026-12-11', time_start: '10:00', city: 'Madri', category: 'flight', status: 'planned',
    title: 'Chegada em Madri-Barajas (voo do Brasil)',
    description:
      'Horário provisório: atualizar quando o voo internacional for cadastrado. Desde out/2025 a primeira entrada no Espaço Schengen registra biometria (foto + digitais) no novo sistema EES — reservem tempo extra na imigração. Crianças menores de 12 anos não deixam digitais.',
    notes: 'Imigração com biometria (EES): passaportes à mão e paciência na fila.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.barajas,
  },
  {
    date: '2026-12-11', time_start: '13:30', city: 'Madri', category: 'hotel', status: 'planned',
    title: 'Check-in e descanso em Madri',
    description: 'Hospedagem de 11/12 ainda não cadastrada no app (ver tarefa). Para o jet lag: um cochilo curto (até 1h30) e luz do dia à tarde.',
    notes: 'Cochilo curto e sol à tarde: é o melhor remédio contra o jet lag.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.madri,
  },
  {
    date: '2026-12-11', time_start: '17:30', time_end: '18:30', city: 'Madri', category: 'restaurant', status: 'optional',
    title: 'Chocolate com churros na Chocolatería San Ginés',
    description: 'Clássico madrilenho desde 1894, no Pasadizo de San Ginés, a dois passos da Puerta del Sol. Fila anda rápido; a Gabi vai amar molhar o churro.',
    location: 'Pasadizo de San Ginés, 5, Madri',
    notes: 'Fila anda rápido; peçam churros e porras para dividir.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.madriSol,
  },
  {
    date: '2026-12-11', time_start: '19:30', time_end: '21:00', city: 'Madri', category: 'restaurant', status: 'planned',
    title: 'Jantar e descanso',
    description: 'Na Espanha o jantar começa tarde (21h). No dia da chegada, prefiram um mercado ou restaurante que sirva desde cedo para dormir antes das 22h.',
    notes: 'Espanhóis jantam às 21h — hoje vale jantar mais cedo e dormir.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.madri,
  },

  // ───────────── Sáb, 12/12 · Toledo → San Pedro del Pinatar ─────────────
  {
    date: '2026-12-12', time_start: '08:15', time_end: '09:15', city: 'Madri', category: 'transit', status: 'planned',
    title: 'Saída de Madri para Toledo (carro, ~1h)',
    description: 'Cadeirinha da Gabi é obrigatória na Espanha até 135 cm. Malas no porta-malas: hoje o dia termina em San Pedro del Pinatar.',
    notes: 'Malas no carro e cadeirinha da Gabi presa — hoje não volta a Madri.',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.madri,
  },
  {
    date: '2026-12-12', time_start: '09:15', time_end: '09:45', city: 'Toledo', category: 'tour', status: 'planned',
    title: 'Mirador del Valle',
    description: 'A vista-postal de Toledo, do outro lado do rio Tejo: a cidade inteira sobre a colina, com a Catedral e o Alcázar no alto. Parada de carro, 20–30 min.',
    location: 'Carretera de Circunvalación, Toledo',
    notes: 'Melhor foto da viagem: a cidade inteira do outro lado do Tejo.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.toledoMirador,
  },
  {
    date: '2026-12-12', time_start: '10:00', time_end: '11:15', city: 'Toledo', category: 'tour', status: 'planned',
    title: 'Catedral Primada de Toledo',
    description:
      'Gótica, do século XIII, com o Transparente (altar barroco iluminado por uma abertura no teto) e a Sacristia com telas de El Greco. Ingresso online evita fila. Para estacionar, o Parking de Recaredo tem escadas rolantes que sobem até o centro histórico. Se a manhã apertar, esta é a prioridade do dia.',
    location: 'Calle Cardenal Cisneros, 1, Toledo',
    notes: 'Prioridade do dia. Procurem o Transparente e os El Greco da Sacristia.',
    plan_b: 'Se atrasar, encurtar o Alcázar e manter a Catedral inteira.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.toledoCatedral,
  },
  {
    date: '2026-12-12', time_start: '11:20', time_end: '11:45', city: 'Toledo', category: 'tour', status: 'planned',
    title: 'Plaza de Zocodover + marzipã de Toledo',
    description: 'A praça central da cidade. Toledo é a capital do marzipã (mazapán), doce típico de Natal — a Confitería Santo Tomé, perto da praça, é a mais tradicional.',
    location: 'Plaza de Zocodover, Toledo',
    notes: 'Provem o marzipã — é o doce de Natal da cidade.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.toledoZocodover,
  },
  {
    date: '2026-12-12', time_start: '11:45', time_end: '12:45', city: 'Toledo', category: 'tour', status: 'planned',
    title: 'Alcázar de Toledo (Museo del Ejército)',
    description: 'Fortaleza no ponto mais alto da cidade, hoje Museu do Exército. Visita curta: pátio, mirante e uma ala do museu.',
    location: 'Calle de la Union, s/n, Toledo',
    notes: 'Visita curta: pátio e mirante bastam se a Gabi cansar.',
    plan_b: 'Ver só o exterior e o mirante, sem entrar no museu.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.toledoAlcazar,
  },
  {
    date: '2026-12-12', time_start: '12:50', time_end: '13:50', city: 'Toledo', category: 'restaurant', status: 'planned',
    title: 'Almoço em Toledo',
    description: 'Peçam o "menú del día" (entrada, prato e sobremesa a preço fixo). Pratos típicos: carcamusas (ensopado de carne) e perdiz estofada.',
    notes: 'Menú del día é o melhor custo-benefício.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.toledoZocodover,
  },
  {
    date: '2026-12-12', time_start: '14:00', time_end: '18:30', city: 'Toledo', category: 'transit', status: 'planned',
    title: 'Estrada Toledo → San Pedro del Pinatar (~4h, ~420 km)',
    description: 'Parada de descanso na metade (região de Albacete). Escurece por volta das 17h50 — a última hora é noturna.',
    notes: 'Parada na metade do caminho; escurece às 17h50.',
    child_friendly: true, reminder_minutes_before: 15, ...GEO.toledoAlcazar,
  },
  {
    date: '2026-12-12', time_start: '18:45', city: 'San Pedro del Pinatar', category: 'hotel', status: 'planned',
    title: 'Check-in em San Pedro del Pinatar (base até 18/12)',
    description: 'Hospedagem de 12 a 18/12 ainda não cadastrada no app (ver tarefa). Supermercado no caminho resolve o jantar da chegada.',
    notes: 'Base da família por 6 noites.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.sanPedro,
  },

  // ───────────── Dom, 13/12 · Cartagena + Lo Pagán ─────────────
  {
    date: '2026-12-13', time_start: '09:15', time_end: '09:55', city: 'Cartagena', category: 'transit', status: 'planned',
    title: 'San Pedro → Cartagena (~40 min)',
    description: 'Domingo: os sítios de Cartagena costumam fechar mais cedo (por volta das 14h) — por isso a manhã é dela.',
    notes: 'Domingo os museus fecham cedo — saída no horário.',
    child_friendly: true, reminder_minutes_before: 20, ...GEO.sanPedro,
  },
  {
    date: '2026-12-13', time_start: '10:00', time_end: '11:00', city: 'Cartagena', category: 'tour', status: 'planned',
    title: 'Museo del Teatro Romano',
    description: 'Teatro romano do século I a.C., redescoberto em 1988 debaixo de casas do bairro antigo. O museu (projeto de Rafael Moneo) leva ao teatro por passagens e escadas rolantes.',
    location: 'Plaza del Ayuntamiento, 9, Cartagena',
    notes: 'Ficou escondido debaixo de casas até 1988.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.cartagenaTeatro,
  },
  {
    date: '2026-12-13', time_start: '11:15', time_end: '12:15', city: 'Cartagena', category: 'tour', status: 'planned',
    title: 'Castillo de la Concepción + elevador panorâmico',
    description: 'O elevador panorâmico sobe até o Parque Torres, com vista do porto. No castelo, o centro de interpretação conta os 3 mil anos da cidade.',
    location: 'Parque Torres, Cartagena',
    notes: 'Subam pelo elevador panorâmico — a Gabi vai gostar.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.cartagenaCastillo,
  },
  {
    date: '2026-12-13', time_start: '12:30', time_end: '13:15', city: 'Cartagena', category: 'tour', status: 'planned',
    title: 'Muralla Púnica',
    description: 'Trecho da muralha de Qart Hadasht, a cidade fundada pelos cartagineses (Asdrúbal) por volta de 227 a.C. — a origem do nome "Cartagena".',
    location: 'Calle San Diego, 25, Cartagena',
    notes: 'A muralha dos cartagineses que deram nome à cidade.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.cartagenaMuralla,
  },
  {
    date: '2026-12-13', time_start: '13:30', time_end: '14:45', city: 'Cartagena', category: 'restaurant', status: 'planned',
    title: 'Almoço em Cartagena',
    description: 'Típicos: pastel de carne murciano e, para os adultos, o café asiático (café com leite condensado, conhaque, Licor 43 e canela), invenção local.',
    notes: 'Adultos: provem o café asiático, invenção de Cartagena.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.cartagenaTeatro,
  },
  {
    date: '2026-12-13', time_start: '15:00', time_end: '15:40', city: 'San Pedro del Pinatar', category: 'transit', status: 'planned',
    title: 'Cartagena → Lo Pagán (~35 min)',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.cartagenaTeatro,
  },
  {
    date: '2026-12-13', time_start: '15:45', time_end: '16:45', city: 'San Pedro del Pinatar', category: 'tour', status: 'planned',
    title: 'Salinas de San Pedro: flamingos e Molino de Quintín',
    description: 'Parque Regional Salinas y Arenales de San Pedro del Pinatar. No inverno é comum ver flamingos nas salinas. O Molino de Quintín é o moinho de vento à beira do caminho.',
    location: 'Parque Regional de las Salinas, San Pedro del Pinatar',
    notes: 'Missão da Gabi: contar os flamingos.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.loPaganSalinas,
  },
  {
    date: '2026-12-13', time_start: '16:45', time_end: '17:15', city: 'San Pedro del Pinatar', category: 'tour', status: 'optional',
    title: 'Banho de lama de Lo Pagán (se o tempo ajudar)',
    description: 'Os lodos de Lo Pagán são famosos pelas propriedades terapêuticas. Em dezembro a água e a lama estão frias: com sol forte, vale fazer só pés e mãos. Levem toalha e roupa extra.',
    notes: 'Em dezembro a lama é fria: pés e mãos já valem. Toalha no carro.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.laMota,
  },
  {
    date: '2026-12-13', time_start: '17:15', time_end: '18:00', city: 'San Pedro del Pinatar', category: 'tour', status: 'planned',
    title: 'Caminhada pela Playa de la Mota (pôr do sol)',
    description: 'Passarela de areia entre as salinas e o Mar Menor. O sol se põe por volta das 17h45 sobre o Mar Menor.',
    location: 'Playa de la Mota, Lo Pagán',
    notes: 'Pôr do sol por volta das 17h45.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.laMota,
  },
  {
    date: '2026-12-13', time_start: '18:00', time_end: '18:45', city: 'San Pedro del Pinatar', category: 'tour', status: 'optional',
    title: 'Villananitos e La Puntica (se couber)',
    description: 'Praias e calçadão de Lo Pagán. Se o dia correu, deixem para segunda (14/12), que é dia flexível.',
    notes: 'Se não couber hoje, fica para segunda.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.laMota,
  },

  // ───────────── Seg, 14/12 · Mar Menor (flexível) ─────────────
  {
    date: '2026-12-14', time_start: '10:00', time_end: '12:30', city: 'San Pedro del Pinatar', category: 'tour', status: 'planned',
    title: 'Dia flexível: salinas e praias do Mar Menor',
    description: 'Completar o que ficou de domingo (Villananitos, La Puntica, lama), principalmente se o domingo estiver corrido ou ventoso.',
    notes: 'Completar o que ficou de domingo.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.laMota,
  },
  {
    date: '2026-12-14', time_start: '13:00', time_end: '15:30', city: 'Cabo de Palos', category: 'restaurant', status: 'optional',
    title: 'Cabo de Palos: farol e arroz caldero',
    description: 'Vila de pescadores na ponta do Mar Menor (~30 min). O arroz caldero, feito com caldo de peixe de rocha e alioli, é o prato típico da região.',
    location: 'Puerto de Cabo de Palos',
    notes: 'Peçam o arroz caldero, prato típico do Mar Menor.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.caboDePalos,
  },

  // ───────────── Ter, 15/12 · Mar Menor (livre) ─────────────
  {
    date: '2026-12-15', time_start: '10:00', time_end: '18:00', city: 'San Pedro del Pinatar', category: 'rest', status: 'planned',
    title: 'Dia livre na região do Mar Menor',
    notes: 'Dia livre: escolham uma das opções abaixo ou nenhuma.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.sanPedro,
  },
  {
    date: '2026-12-15', time_start: '10:30', time_end: '14:00', city: 'Murcia', category: 'tour', status: 'optional',
    title: 'Opção: Murcia decorada para o Natal',
    description: 'Capital da região (~45 min). Catedral de Santa María, centro antigo e enfeites de Natal. Bom programa se amanhecer nublado.',
    notes: 'Boa opção se o dia amanhecer nublado.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.murcia,
  },
  {
    date: '2026-12-15', time_start: '15:30', time_end: '17:00', city: 'Torrevieja', category: 'tour', status: 'optional',
    title: 'Opção: Laguna Rosa de Torrevieja',
    description: 'Salina de cor rosada (~30 min). A intensidade do rosa depende do sol — em dia nublado, fica mais pálida.',
    notes: 'O rosa depende do sol: vão num momento ensolarado.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.torrevieja,
  },

  // ───────────── Qua, 16/12 · Livre em família ─────────────
  {
    date: '2026-12-16', time_start: '10:00', time_end: '18:00', city: 'San Pedro del Pinatar', category: 'rest', status: 'planned',
    title: 'Dia livre em família',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.sanPedro,
  },
  {
    date: '2026-12-16', time_start: '10:30', time_end: '14:30', city: 'Alicante', category: 'tour', status: 'optional',
    title: 'Opção: Castillo de Santa Bárbara, em Alicante',
    description: 'Castelo no alto do Monte Benacantil (~50 min). Um elevador escavado na rocha sobe a partir da Playa del Postiguet. Depois, a Explanada de España, com o piso de ondas.',
    location: 'Monte Benacantil, Alicante',
    notes: 'Um castelo com o nome da Bárbara — subam pelo elevador da praia.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.alicanteCastillo,
  },

  // ───────────── Qui, 17/12 · Malas ─────────────
  {
    date: '2026-12-17', time_start: '10:00', time_end: '12:00', city: 'San Pedro del Pinatar', category: 'event', status: 'planned',
    title: 'Malas e check-in online da Ryanair',
    description: 'A Ryanair cobra taxa para emitir o cartão de embarque no aeroporto: façam o check-in pelo app e conferam medidas da bagagem de mão e a regra do carrinho da Gabi.',
    notes: 'Check-in no app da Ryanair: no balcão do aeroporto é cobrado.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.sanPedro,
  },
  {
    date: '2026-12-17', time_start: '17:15', time_end: '18:00', city: 'San Pedro del Pinatar', category: 'tour', status: 'optional',
    title: 'Último pôr do sol no Mar Menor',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.laMota,
  },

  // ───────────── Sex, 18/12 · Alicante → Roma (Prati) ─────────────
  {
    date: '2026-12-18', time_start: '08:45', time_end: '09:45', city: 'Alicante', category: 'transit', status: 'planned',
    title: 'Saída para o aeroporto de Alicante (~50 min)',
    description: 'Chegar 2h antes do voo das 12h. Se o carro for alugado, a devolução no aeroporto pede mais 20–30 min.',
    notes: 'Cartões de embarque no celular; devolução do carro, se houver.',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.sanPedro,
  },
  {
    date: '2026-12-18', time_start: '12:00', time_end: '14:25', city: 'Alicante', category: 'flight', status: 'confirmed',
    title: 'Voo Ryanair Alicante → Roma',
    description: 'Chegada estimada; aeroporto de destino (Fiumicino ou Ciampino) e localizador a confirmar no cadastro do voo.',
    notes: 'Bagagem de mão dentro da medida da Ryanair.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.aeroportoAlicante,
  },
  {
    date: '2026-12-18', time_start: '15:00', time_end: '15:45', city: 'Roma', category: 'transit', status: 'planned',
    title: 'Táxi do aeroporto até Prati (malas + carrinho)',
    description: 'Peguem só o táxi branco oficial, no ponto do aeroporto. A tarifa fixa de Roma vale para destinos dentro das Muralhas Aurelianas — Prati fica logo fora, então confirmem o valor (ou o taxímetro) antes de sair.',
    location: 'Via Muzio Clementi, 48, Roma',
    notes: 'Só táxi branco oficial; combinem o valor antes (Prati fica fora da tarifa fixa).',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.prati,
  },
  {
    date: '2026-12-18', time_start: '15:45', time_end: '16:15', city: 'Roma', category: 'hotel', status: 'confirmed',
    title: 'Check-in no Muzio Private Suites (Prati)',
    description: 'Check-in a partir das 14h. Imposto municipal de R$ 392,54 pago no local. Avisem a recepção se forem chegar depois das 18h30.',
    location: 'Via Muzio Clementi, 48, Roma',
    notes: 'Taxa municipal de R$ 392,54 paga na recepção.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.prati,
  },
  {
    date: '2026-12-18', time_start: '16:30', time_end: '18:00', city: 'Roma', category: 'tour', status: 'planned',
    title: "Passeio a pé por Prati até o Castel Sant'Angelo",
    description: "O sol se põe por volta das 16h40 em Roma em dezembro: a caminhada pega o fim de tarde e a Ponte Sant'Angelo, com os anjos de Bernini, já iluminada. O castelo foi construído como mausoléu do imperador Adriano.",
    location: "Lungotevere Castello, 50, Roma",
    notes: "Pôr do sol às 16h40: a Ponte Sant'Angelo acesa é a foto da noite.",
    child_friendly: true, reminder_minutes_before: 0, ...GEO.santAngelo,
  },
  {
    date: '2026-12-18', time_start: '19:00', time_end: '20:30', city: 'Roma', category: 'restaurant', status: 'planned',
    title: 'Jantar em Prati',
    description: 'Pizza al taglio e supplì (bolinho de arroz com mozzarella) agradam a Gabi; para os adultos, cacio e pepe ou carbonara.',
    notes: 'Supplì para a Gabi; cacio e pepe para os adultos.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.prati,
  },

  // ───────────── Sáb, 19/12 · Vaticano e centro histórico ─────────────
  {
    date: '2026-12-19', time_start: '09:00', time_end: '09:25', city: 'Roma', category: 'event', status: 'confirmed',
    title: 'Chegada aos Museus Vaticanos — Corredor 2',
    description: 'Viale Vaticano. Usar o Corredor 2, à direita da entrada principal. Depois da segurança, apresentar o voucher no balcão Visite Guidate. Ombros e joelhos cobertos.',
    location: 'Viale Vaticano, Roma',
    notes: 'Corredor 2 → balcão Visite Guidate. Voucher + ISIC/libretto da Valentina.',
    child_friendly: true, reminder_minutes_before: 45, ...GEO.museusVaticanos,
  },
  {
    date: '2026-12-19', time_start: '09:30', time_end: '12:30', city: 'Roma', category: 'tour', status: 'confirmed',
    title: 'Visita guiada aos Jardins e Museus Vaticanos (reservado)',
    description:
      'Visita em italiano. Voucher de €80 em nome de Bárbara e Valentina. A entrada da Gabi (4 anos) e a passagem pela Capela Sistina precisam ser confirmadas com tours.musei@scv.va. Ykila espera na cafeteria ao lado; o reencontro é para o almoço. Na Sistina: silêncio e nada de fotos.',
    location: 'Musei Vaticani, Viale Vaticano, Roma',
    notes: 'Ykila espera na cafeteria ao lado. Na Sistina: silêncio e sem fotos.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, pessoas: ['barbara', 'valentina', 'gabriela'], ...GEO.museusVaticanos,
  },
  {
    date: '2026-12-19', time_start: '12:45', time_end: '13:45', city: 'Roma', category: 'restaurant', status: 'planned',
    title: 'Almoço em família perto do Vaticano',
    notes: 'Reencontro com a Ykila.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.museusVaticanos,
  },
  {
    date: '2026-12-19', time_start: '14:15', time_end: '14:50', city: 'Roma', category: 'tour', status: 'planned',
    title: 'Fontana di Trevi',
    description: 'Tradição: jogar a moeda com a mão direita por cima do ombro esquerdo garante a volta a Roma. Se quiserem encurtar a caminhada, táxi até a Trevi e o circuito começa dali. Confiram se a área junto à fonte está com acesso controlado/pago (a prefeitura passou a cobrar em 2026).',
    location: 'Piazza di Trevi, Roma',
    notes: 'Moeda com a mão direita por cima do ombro esquerdo.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.trevi,
  },
  {
    date: '2026-12-19', time_start: '15:05', time_end: '15:50', city: 'Roma', category: 'tour', status: 'planned',
    title: 'Panteão (Piazza della Rotonda)',
    description: 'Templo romano de quase 1.900 anos, com a maior cúpula de concreto não armado do mundo e o óculo aberto no topo. Ingresso pago para adultos; menores não pagam.',
    location: 'Piazza della Rotonda, Roma',
    notes: 'Olhem para cima: o buraco da cúpula nunca teve vidro.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.panteao,
  },
  {
    date: '2026-12-19', time_start: '16:00', time_end: '17:15', city: 'Roma', category: 'tour', status: 'planned',
    title: 'Piazza Navona e o mercado de Natal',
    description: 'A praça tem a forma do antigo estádio de Domiciano. Em dezembro recebe o tradicional mercadinho de Natal, com doces e a Befana, a "bruxa boa" que traz presentes às crianças italianas.',
    location: 'Piazza Navona, Roma',
    notes: 'Mercadinho de Natal: procurem a Befana com a Gabi.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.navona,
  },
  {
    date: '2026-12-19', time_start: '17:30', time_end: '18:00', city: 'Roma', category: 'transit', status: 'planned',
    title: 'Volta a Prati (táxi ou ~25 min a pé)',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.navona,
  },

  // ───────────── Dom, 20/12 · Fórum Romano, Palatino e Coliseu ─────────────
  {
    date: '2026-12-20', time_start: '09:00', time_end: '09:30', city: 'Roma', category: 'transit', status: 'planned',
    title: 'Táxi de Prati até o Fórum Romano',
    notes: 'Ingressos nominais e documentos de todos na bolsa.',
    child_friendly: true, reminder_minutes_before: 20, ...GEO.prati,
  },
  {
    date: '2026-12-20', time_start: '09:30', time_end: '11:45', city: 'Roma', category: 'tour', status: 'confirmed',
    title: 'Fórum Romano e Palatino',
    description: 'Fórum e Palatino compartilham uma única entrada, e a manhã do dia 20 está dentro da janela do ingresso. O Palatino era o bairro dos imperadores — a palavra "palácio" vem daí. Com a Gabi, percurso curto se o piso ou a subida complicarem o carrinho.',
    location: 'Via della Salara Vecchia, 5/6, Roma',
    notes: 'Uma entrada só para os dois. Piso irregular: percurso curto com o carrinho.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.forum,
  },
  {
    date: '2026-12-20', time_start: '11:45', time_end: '12:45', city: 'Roma', category: 'restaurant', status: 'planned',
    title: 'Almoço e descanso perto do Coliseu',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.coliseu,
  },
  {
    date: '2026-12-20', time_start: '13:15', time_end: '13:30', city: 'Roma', category: 'event', status: 'planned',
    title: 'Chegar à entrada do Coliseu',
    description: 'Ingressos nominais: levem os documentos de identificação de todos.',
    location: 'Piazza del Colosseo, Roma',
    notes: 'Ingressos nominais + documentos. Entrada às 13h45.',
    child_friendly: true, reminder_minutes_before: 20, ...GEO.coliseu,
  },
  {
    date: '2026-12-20', time_start: '13:45', time_end: '15:00', city: 'Roma', category: 'tour', status: 'confirmed',
    title: 'Coliseu (entrada reservada)',
    description: 'Ingressos emitidos somam €20: Bárbara €18, Valentina €2 (tarifa reduzida — confirmar o documento de elegibilidade) e Gabi gratuito. Inaugurado no ano 80, recebia cerca de 50 mil espectadores.',
    location: 'Piazza del Colosseo, Roma',
    notes: 'Valentina: documento da tarifa reduzida à mão.',
    child_friendly: true, reminder_minutes_before: 0, pessoas: ['barbara', 'valentina', 'gabriela'], ...GEO.coliseu,
  },
  {
    date: '2026-12-20', time_start: '15:15', time_end: '16:45', city: 'Roma', category: 'tour', status: 'planned',
    title: 'Passeio a pé por Monti + lanche',
    description: 'Bairro de ruas estreitas e cafés logo atrás do Coliseu. Gelato obrigatório. Volta de táxi a Prati se a Gabi estiver cansada.',
    notes: 'Gelato obrigatório. Táxi de volta se a Gabi cansar.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.monti,
  },

  // ───────────── Seg, 21/12 · São Pedro → Alicante → Hospital de Órbigo ─────────────
  {
    date: '2026-12-21', time_start: '07:30', time_end: '09:15', city: 'Roma', category: 'tour', status: 'planned',
    title: 'Praça e Basílica de São Pedro',
    description: 'A Basílica abre cedo (7h) e a fila da segurança é menor nesse horário. Em dezembro a praça recebe a árvore de Natal e o presépio do Vaticano. Ombros e joelhos cobertos. Ajustem a visita à fila para voltar a tempo do check-out.',
    location: 'Piazza San Pietro, Cidade do Vaticano',
    notes: 'Cedo a fila é menor. Ombros e joelhos cobertos.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.saoPedro,
  },
  {
    date: '2026-12-21', time_start: '09:45', time_end: '10:30', city: 'Roma', category: 'hotel', status: 'confirmed',
    title: 'Check-out do Muzio (até 10h30)',
    description: 'Peçam para deixar as malas na recepção até a hora do táxi para o aeroporto.',
    notes: 'Deixem as malas guardadas na recepção até a hora do táxi.',
    child_friendly: true, reminder_minutes_before: 20, ...GEO.prati,
  },
  {
    date: '2026-12-21', time_start: '12:30', time_end: '13:45', city: 'Roma', category: 'restaurant', status: 'planned',
    title: 'Almoço em Prati',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.prati,
  },
  {
    date: '2026-12-21', time_start: '15:00', time_end: '15:45', city: 'Roma', category: 'transit', status: 'planned',
    title: 'Táxi para o aeroporto com as malas',
    description: 'Aeroporto (Fiumicino ou Ciampino) a confirmar no cadastro do voo. Chegar 2h antes das 18h05.',
    notes: 'Confiram o aeroporto (FCO ou CIA) no cartão de embarque.',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.prati,
  },
  {
    date: '2026-12-21', time_start: '18:05', time_end: '20:15', city: 'Roma', category: 'flight', status: 'confirmed',
    title: 'Voo Roma → Alicante',
    notes: 'Pijama da Gabi na bagagem de mão: a viagem segue de carro à noite.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.roma,
  },
  {
    date: '2026-12-21', time_start: '20:45', city: 'Alicante', category: 'transit', status: 'planned',
    title: 'Pai da Valentina busca no aeroporto → Hospital de Órbigo',
    description: 'Trajeto longo (Alicante a León, perto de 800 km), com chegada na madrugada de 22/12. Cadeirinha da Gabi no carro, paradas a cada 2h e revezamento ao volante se possível — o motorista vem de um dia inteiro.',
    notes: 'Viagem longa à noite: cadeirinha da Gabi e paradas a cada 2h.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.aeroportoAlicante,
  },

  // ───────────── 22 a 28/12 · Hospital de Órbigo, neve, Natal e Salamanca ─────────────
  {
    date: '2026-12-22', time_start: '11:00', time_end: '18:00', city: 'Hospital de Órbigo', category: 'rest', status: 'planned',
    title: 'Dia livre para descanso e família',
    description: 'Chegada de madrugada. Hoje de manhã é o sorteio da Lotería de Navidad ("El Gordo"), transmitido na TV com as crianças do Colégio de San Ildefonso cantando os números — a Espanha inteira para para ver.',
    notes: 'Descanso. É o dia do sorteio do "El Gordo" — vale ver na TV.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-22', time_start: '16:30', time_end: '17:30', city: 'Hospital de Órbigo', category: 'tour', status: 'optional',
    title: 'Ponte medieval de Hospital de Órbigo',
    description: 'Uma das pontes medievais mais longas da Espanha, no Caminho de Santiago. Em 1434, o cavaleiro Suero de Quiñones desafiou todos os cavaleiros que quisessem atravessá-la — o "Passo Honroso".',
    notes: 'A ponte do cavaleiro do Passo Honroso, de 1434.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-23', time_start: '08:30', time_end: '10:00', city: 'Hospital de Órbigo', category: 'transit', status: 'optional',
    title: 'Saída para Valgrande-Pajares (~1h30)',
    description: 'Antes de sair: conferir se a estação abriu (boletim de neve) e as condições do Puerto de Pajares na DGT. Correntes podem ser exigidas no acesso.',
    notes: 'Confiram abertura da estação e estrada (DGT) antes de sair.',
    plan_b: 'Se não abrir ou a estrada estiver ruim, trocar para 26/12 (data de reserva).',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-23', time_start: '10:00', time_end: '15:00', city: 'Valgrande-Pajares', category: 'park', status: 'optional',
    title: 'Neve em Valgrande-Pajares',
    description: 'Estação de esqui das Astúrias. Para a Gabi, a área de trenó e boneco de neve rende mais que aula de esqui. Roupa impermeável, luvas, gorro, óculos de sol e protetor solar.',
    notes: 'Luvas, gorro, roupa impermeável e protetor solar (a neve reflete).',
    plan_b: 'Data de reserva: 26/12.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.valgrande,
  },
  {
    date: '2026-12-23', time_start: '15:30', time_end: '17:00', city: 'Valgrande-Pajares', category: 'transit', status: 'optional',
    title: 'Volta para Hospital de Órbigo',
    notes: 'Voltem antes de escurecer (por volta das 18h).',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.valgrande,
  },
  {
    date: '2026-12-24', time_start: '20:00', city: 'Hospital de Órbigo', category: 'event', status: 'planned',
    title: 'Véspera de Natal (Nochebuena) em família',
    description: 'No dia 24 o comércio fecha mais cedo — compras até o começo da tarde. Na mesa espanhola: turrón, polvorones e mazapán.',
    notes: 'Comércio fecha cedo hoje: compras até o começo da tarde.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-25', time_start: '12:00', city: 'Hospital de Órbigo', category: 'event', status: 'planned',
    title: 'Natal em família',
    notes: 'Quase tudo fechado hoje: dia de casa e família.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-26', time_start: '08:30', time_end: '17:00', city: 'Valgrande-Pajares', category: 'park', status: 'optional',
    title: 'Data de reserva para a neve',
    description: 'Se já tiverem ido no dia 23, dia livre em família.',
    notes: 'Só se a neve não rolou no dia 23.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.valgrande,
  },
  {
    date: '2026-12-26', time_start: '11:00', time_end: '14:00', city: 'Astorga', category: 'tour', status: 'optional',
    title: 'Opção: Astorga — Palácio de Gaudí e Museu do Chocolate',
    description: 'A ~20 min de Hospital de Órbigo. Palácio Episcopal desenhado por Gaudí, catedral e o Museo del Chocolate (Astorga tem tradição chocolateira). Conferir horários de feriado.',
    notes: 'Gaudí + Museu do Chocolate a 20 min. Conferir horário de feriado.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.astorga,
  },
  {
    date: '2026-12-27', time_start: '09:00', time_end: '11:00', city: 'Salamanca', category: 'transit', status: 'planned',
    title: 'Saída para Salamanca (~2h)',
    notes: 'Bate-volta: ~2h por trecho.',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-27', time_start: '11:00', time_end: '11:30', city: 'Salamanca', category: 'tour', status: 'planned',
    title: 'Plaza Mayor de Salamanca',
    description: 'Uma das praças mais bonitas da Espanha, barroca, do século XVIII.',
    location: 'Plaza Mayor, Salamanca',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaPlaza,
  },
  {
    date: '2026-12-27', time_start: '11:35', time_end: '11:55', city: 'Salamanca', category: 'tour', status: 'planned',
    title: 'Casa de las Conchas',
    description: 'Palácio do fim do século XV com a fachada coberta por mais de 300 conchas, símbolo dos peregrinos de Santiago.',
    location: 'Calle Compañía, 2, Salamanca',
    notes: 'Desafio da Gabi: contar as conchas da parede.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaPlaza,
  },
  {
    date: '2026-12-27', time_start: '12:00', time_end: '12:25', city: 'Salamanca', category: 'tour', status: 'planned',
    title: 'Fachada da Universidade — achem a rã!',
    description: 'A Universidade de Salamanca (1218) é uma das mais antigas da Europa. Diz a tradição que o estudante que acha a pequena rã esculpida sobre uma caveira na fachada passa nos exames.',
    location: 'Patio de Escuelas, Salamanca',
    notes: 'Quem achar a rã sobre a caveira passa de ano!',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaUniversidade,
  },
  {
    date: '2026-12-27', time_start: '12:30', time_end: '13:50', city: 'Salamanca', category: 'tour', status: 'planned',
    title: 'Plaza de Anaya e Catedrais (Velha e Nova)',
    description: 'Se escolherem uma visita por dentro, priorizem as catedrais. Na Puerta de Ramos da Catedral Nova há um astronauta esculpido numa restauração de 1992 — mais uma caça ao tesouro.',
    location: 'Plaza de Anaya, Salamanca',
    notes: 'Procurem o astronauta esculpido na porta da Catedral Nova.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaCatedral,
  },
  {
    date: '2026-12-27', time_start: '14:00', time_end: '15:15', city: 'Salamanca', category: 'restaurant', status: 'planned',
    title: 'Almoço em Salamanca',
    description: 'Típico: hornazo (pão recheado de embutidos) e presunto de Guijuelo.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaPlaza,
  },
  {
    date: '2026-12-27', time_start: '17:45', time_end: '18:30', city: 'Salamanca', category: 'tour', status: 'optional',
    title: 'Plaza Mayor iluminada',
    description: 'Fiquem até o começo da noite (escurece perto das 18h) para ver a praça acesa, ou voltem depois do lanche.',
    notes: 'Escurece perto das 18h — vale esperar a praça acender.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaPlaza,
  },
  {
    date: '2026-12-27', time_start: '18:30', time_end: '20:30', city: 'Salamanca', category: 'transit', status: 'planned',
    title: 'Volta para Hospital de Órbigo (~2h)',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.salamancaPlaza,
  },
  {
    date: '2026-12-28', time_start: '10:00', time_end: '18:00', city: 'Hospital de Órbigo', category: 'rest', status: 'planned',
    title: 'Dia livre em família e malas prontas',
    description: 'Dia de los Santos Inocentes: as "pegadinhas" de 28/12 são o 1º de abril da Espanha — desconfiem das notícias de hoje.',
    notes: 'Malas prontas hoje: amanhã a saída é às 8h.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.hospitalOrbigo,
  },

  // ───────────── Ter, 29/12 · Hospital de Órbigo → Segóvia → Madri ─────────────
  {
    date: '2026-12-29', time_start: '08:00', time_end: '11:00', city: 'Segóvia', category: 'transit', status: 'planned',
    title: 'Saída de Hospital de Órbigo para Segóvia com as malas (~3h)',
    notes: 'Malas no carro; ~3h até Segóvia, fora as paradas.',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.hospitalOrbigo,
  },
  {
    date: '2026-12-29', time_start: '11:00', time_end: '11:30', city: 'Segóvia', category: 'tour', status: 'planned',
    title: 'Aqueduto Romano (Plaza del Azoguejo)',
    description: 'Do século I/II, com quase 30 m de altura no ponto mais alto e pedras encaixadas sem argamassa. É o cartão-postal da cidade.',
    location: 'Plaza del Azoguejo, Segóvia',
    notes: 'Pedras encaixadas sem cimento há quase 2 mil anos.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.segoviaAqueduto,
  },
  {
    date: '2026-12-29', time_start: '11:30', time_end: '12:50', city: 'Segóvia', category: 'tour', status: 'planned',
    title: 'Calle Real até a Plaza Mayor e a Catedral',
    description: 'Caminhada a pé pelo centro histórico, com pausa para a Gabi. A Catedral, gótica tardia, é chamada de "Dama das Catedrais".',
    notes: 'Pausa da Gabi no meio do caminho.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.segoviaPlaza,
  },
  {
    date: '2026-12-29', time_start: '13:00', time_end: '14:15', city: 'Segóvia', category: 'restaurant', status: 'planned',
    title: 'Almoço: cochinillo asado segoviano',
    description: 'O leitão assado é o prato de Segóvia, tradicionalmente cortado com a borda de um prato para mostrar que está macio. O Mesón de Cándido, ao pé do Aqueduto, é o mais famoso (reservar). Sobremesa: ponche segoviano.',
    notes: 'Cochinillo e ponche segoviano. Reserva recomendada.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.segoviaAqueduto,
  },
  {
    date: '2026-12-29', time_start: '14:30', time_end: '16:00', city: 'Segóvia', category: 'tour', status: 'planned',
    title: 'Alcázar de Segóvia (palácio e museu)',
    description: 'Conforme disponibilidade — reservar palácio e museu; a subida à Torre de Juan II (escada longa) fica opcional. O castelo é apontado como uma das inspirações dos castelos de contos de fada da Disney.',
    location: 'Plaza Reina Victoria Eugenia, Segóvia',
    notes: 'Palácio + museu; torre opcional (escadaria longa).',
    plan_b: 'Sem ingresso no horário, ver o Alcázar de fora a partir da Pradera de San Marcos.',
    child_friendly: true, reminder_minutes_before: 30, ...GEO.segoviaAlcazar,
  },
  {
    date: '2026-12-29', time_start: '16:05', time_end: '16:25', city: 'Segóvia', category: 'tour', status: 'optional',
    title: 'Mirador de la Pradera de San Marcos',
    description: 'Parada rápida de carro com a vista clássica do Alcázar como a proa de um navio. Só se ainda houver luz e disposição.',
    notes: 'A vista do Alcázar como proa de navio.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.segoviaPradera,
  },
  {
    date: '2026-12-29', time_start: '16:30', time_end: '18:00', city: 'Madri', category: 'hotel', status: 'planned',
    title: 'Segóvia → Madri (~1h15) e check-in',
    description: 'Hospedagem de 29 a 31/12 ainda não cadastrada no app (ver tarefa).',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.madri,
  },
  {
    date: '2026-12-29', time_start: '18:45', time_end: '20:15', city: 'Madri', category: 'tour', status: 'optional',
    title: 'Luzes de Natal: Plaza Mayor → Puerta del Sol → Gran Vía',
    description: 'Mercado de Natal na Plaza Mayor e as luzes do centro. Para a Gabi: o Cortylandia, show de bonecos animados na fachada do El Corte Inglés da Calle Preciados, com sessões ao longo do dia.',
    notes: 'Cortylandia (Calle Preciados) é o show de Natal das crianças.',
    plan_b: 'Se a chegada apertar, fazer as luzes no fim da tarde do dia 30.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.madriSol,
  },
  {
    date: '2026-12-29', time_start: '20:30', time_end: '22:00', city: 'Madri', category: 'event', status: 'planned',
    title: 'Casino Gran Vía (Gran Vía, 24)',
    description: 'Única visita a cassino do roteiro. Só maiores de 18, com documento original. Um adulto fica com a Gabi ou vocês se revezam.',
    location: 'Gran Vía, 24, Madri',
    notes: 'Só maiores de 18 com passaporte original; revezem com a Gabi.',
    child_friendly: false, reminder_minutes_before: 0, pessoas: ADULTOS, ...GEO.casinoGranVia,
  },

  // ───────────── Qua, 30/12 · Atlantis Aquarium ─────────────
  {
    date: '2026-12-30', time_start: '09:15', time_end: '09:50', city: 'Madri', category: 'transit', status: 'planned',
    title: 'Ida ao intu Xanadú (Arroyomolinos, ~35 min)',
    child_friendly: true, reminder_minutes_before: 20, ...GEO.madri,
  },
  {
    date: '2026-12-30', time_start: '10:00', time_end: '12:30', city: 'Madri', category: 'tour', status: 'planned',
    title: 'Atlantis Aquarium (intu Xanadú)',
    description: 'O passeio principal da Gabi em Madri. Conferir abertura e comprar ingressos antes (ver tarefa). O mesmo shopping tem a Madrid SnowZone, pista de neve coberta — plano B perfeito se a neve das Astúrias não tiver rolado.',
    location: 'intu Xanadú, Arroyomolinos, Madri',
    notes: 'Neve não rolou? A pista de neve coberta fica no mesmo shopping.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.xanadu,
  },
  {
    date: '2026-12-30', time_start: '12:30', time_end: '13:45', city: 'Madri', category: 'restaurant', status: 'planned',
    title: 'Almoço no centro comercial',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.xanadu,
  },
  {
    date: '2026-12-30', time_start: '15:00', time_end: '18:00', city: 'Madri', category: 'rest', status: 'planned',
    title: 'Tarde livre: descanso e malas',
    notes: 'Malas do voo de volta prontas hoje.',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.madri,
  },
  {
    date: '2026-12-30', time_start: '18:00', time_end: '19:30', city: 'Madri', category: 'tour', status: 'optional',
    title: 'Luzes de Natal (se não deu no dia 29)',
    child_friendly: true, reminder_minutes_before: 0, ...GEO.madriSol,
  },

  // ───────────── Qui, 31/12 · Retorno ─────────────
  {
    date: '2026-12-31', time_start: '09:00', city: 'Madri', category: 'transit', status: 'planned',
    title: 'Check-out e ida ao aeroporto de Madri-Barajas',
    description: 'Horário provisório: ajustar ao voo internacional (chegar 3h antes). Atualizar quando o voo for cadastrado.',
    notes: 'Chegar 3h antes do voo internacional.',
    time_is_estimated: true, child_friendly: true, reminder_minutes_before: 0, ...GEO.barajas,
  },
];

export const TAREFAS_ESPANHA_ROMA: TarefaViagem[] = [
  {
    title: 'Autorização de viagem internacional da Gabi',
    description:
      'Criança brasileira que viaja ao exterior sem um dos pais precisa da autorização do que não viaja, com firma reconhecida em cartório (Resolução CNJ nº 131/2011), ou do passaporte com a autorização expressa. Confirmar se se aplica e levar o original.',
    due_date: '2026-12-04', priority: 'high', category: 'documents', responsavel: 'barbara',
  },
  {
    title: 'Conferir as regras de entrada no Espaço Schengen (EES e ETIAS)',
    description:
      'O EES (registro biométrico na fronteira) está em operação desde out/2025. O ETIAS, autorização eletrônica para quem não precisa de visto, tinha início previsto para o fim de 2026: conferir no site oficial (travel-europe.europa.eu) se já é exigido de brasileiros antes do embarque.',
    due_date: '2026-12-04', priority: 'high', category: 'documents', responsavel: 'barbara',
  },
  {
    title: 'Cadastrar o voo internacional de ida (chegada 11/12) e de volta (31/12)',
    description: 'Sem o voo no app, o digest não avisa do embarque e os horários de 11/12 e 31/12 seguem provisórios.',
    due_date: '2026-12-03', priority: 'high', category: 'logistics', responsavel: 'barbara',
  },
  {
    title: 'Cadastrar as hospedagens de Madri (11/12 e 29–31/12) e de San Pedro del Pinatar (12–18/12)',
    description: 'Só o Muzio (Roma) e a casa de Hospital de Órbigo estão no app.',
    due_date: '2026-12-03', priority: 'high', category: 'logistics', responsavel: 'barbara',
  },
  {
    title: 'Vaticano: e-mail para tours.musei@scv.va sobre a Gabi e a Capela Sistina',
    description: 'Confirmar a entrada da Gabi (4 anos) na visita dos Jardins e como fica a passagem pela Capela Sistina.',
    due_date: '2026-12-05', priority: 'high', category: 'tickets', responsavel: 'barbara',
  },
  {
    title: 'Carro de 12 a 18/12 com cadeirinha da Gabi',
    description: 'Na Espanha a cadeirinha é obrigatória até 135 cm. Vale também para o carro do pai da Valentina na noite de 21/12.',
    due_date: '2026-12-05', priority: 'high', category: 'logistics', responsavel: 'barbara',
  },
  {
    title: 'Atualizar data de nascimento e passaporte da Valentina no app',
    description: 'A data de nascimento cadastrada é provisória (campo obrigatório). Corrigir na tela de Participantes.',
    due_date: '2026-12-05', priority: 'medium', category: 'documents', responsavel: 'valentina',
  },
  {
    title: 'Seguro-viagem com cobertura na Europa',
    description: 'Não é visto, mas a imigração pode pedir comprovante. Cobertura mínima de referência: €30 mil.',
    due_date: '2026-12-05', priority: 'medium', category: 'documents', responsavel: 'barbara',
  },
  {
    title: 'Separar o ISIC ou o libretto universitario da Valentina',
    description: 'Exigido pelo voucher do Vaticano (19/12) e para a tarifa reduzida do Coliseu (20/12).',
    due_date: '2026-12-09', priority: 'medium', category: 'documents', responsavel: 'valentina',
  },
  {
    title: 'Coliseu: conferir o documento de elegibilidade da Valentina (ingresso de €2)',
    description: 'O ingresso de €2 é tarifa reduzida: confirmar qual documento comprova a elegibilidade e levá-lo no dia 20/12.',
    due_date: '2026-12-10', priority: 'medium', category: 'tickets', responsavel: 'valentina',
  },
  {
    title: 'Voo Roma → Alicante de 21/12: localizador e aeroporto (FCO ou CIA)',
    description: 'Cadastrar o voo com o localizador real e conferir de qual aeroporto de Roma ele sai.',
    due_date: '2026-12-10', priority: 'high', category: 'logistics', responsavel: 'barbara',
  },
  {
    title: 'Euros em espécie para táxis, gorjetas e a taxa do Muzio',
    description: 'Cartão é aceito quase sempre, mas táxi e mercadinho de Natal pedem dinheiro trocado.',
    due_date: '2026-12-09', priority: 'low', category: 'finance',
  },
  {
    title: 'Reservar o Alcázar de Segóvia — 29/12 por volta das 14h30',
    description: 'Palácio e museu; a torre fica opcional.',
    due_date: '2026-12-15', priority: 'medium', category: 'tickets', responsavel: 'barbara',
  },
  {
    title: 'Ryanair: check-in online e regras de bagagem e carrinho (voo de 18/12)',
    description: 'Emitir o cartão de embarque no aeroporto é cobrado. Conferir medidas da bagagem de mão e a regra do carrinho para criança de 4 anos.',
    due_date: '2026-12-16', priority: 'high', category: 'logistics', responsavel: 'barbara',
  },
  {
    title: 'Muzio: avisar a recepção se a chegada passar das 18h30',
    description: 'Check-in a partir das 14h; a taxa municipal (R$ 392,54) é paga no local.',
    due_date: '2026-12-17', priority: 'medium', category: 'logistics', responsavel: 'barbara',
  },
  {
    title: 'Valgrande-Pajares: acompanhar a abertura da estação e separar roupa de neve',
    description: 'A abertura depende da neve. Roupa impermeável, luvas, gorro e óculos de sol para todos.',
    due_date: '2026-12-20', priority: 'medium', category: 'general',
  },
  {
    title: 'Atlantis Aquarium: conferir abertura e comprar ingressos para 30/12',
    description: 'Conferir também o horário do voo de 31/12 antes de fechar o dia 30.',
    due_date: '2026-12-20', priority: 'medium', category: 'tickets', responsavel: 'barbara',
  },
  {
    title: 'Reservar o almoço de cochinillo em Segóvia (29/12)',
    description: 'O Mesón de Cándido, ao pé do Aqueduto, é o mais tradicional e lota no fim de ano.',
    due_date: '2026-12-20', priority: 'low', category: 'general',
  },
];

export const VOOS_ESPANHA_ROMA: VooViagem[] = [
  {
    airline: 'Ryanair',
    flight_number: 'A CONFIRMAR',
    origin_airport: 'ALC',
    destination_airport: 'ROM',
    departure_time: '2026-12-18T12:00:00+01:00',
    arrival_time: '2026-12-18T14:25:00+01:00',
    booking_code: 'A CONFIRMAR',
    notes: 'Número do voo, localizador, aeroporto de Roma (ROM = código da cidade) e chegada estimada a confirmar.',
  },
  {
    airline: 'A confirmar',
    flight_number: 'A CONFIRMAR',
    origin_airport: 'ROM',
    destination_airport: 'ALC',
    departure_time: '2026-12-21T18:05:00+01:00',
    arrival_time: '2026-12-21T20:15:00+01:00',
    booking_code: 'A CONFIRMAR',
    notes: 'Horários do roteiro. Companhia, localizador e aeroporto de Roma (FCO ou CIA) a confirmar.',
  },
];

export const HOSPEDAGENS_ESPANHA_ROMA: HospedagemViagem[] = [
  {
    name: 'Muzio Private Suites by Premium Suites Collection',
    chain: 'Premium Suites Collection',
    address: 'Via Muzio Clementi, 48 — Prati',
    city: 'Roma',
    check_in: '2026-12-18',
    check_out: '2026-12-21',
    check_in_time: '14:00',
    check_out_time: '10:30',
    status: 'confirmed',
    is_breakfast_included: false,
    notes: 'Três noites confirmadas. Imposto municipal de R$ 392,54 pago no local. Avisar a recepção se a chegada passar das 18h30.',
  },
  {
    name: 'Casa da família em Hospital de Órbigo',
    address: 'Hospital de Órbigo (León) — endereço a completar',
    city: 'Hospital de Órbigo',
    check_in: '2026-12-22',
    check_out: '2026-12-29',
    status: 'confirmed',
    is_breakfast_included: false,
    notes: 'Chegada na madrugada de 22/12 (vindo de Alicante com o pai da Valentina); saída na manhã de 29/12.',
  },
];

// ─────────────────────────────────────────────────────────────────────────
// Mensagens do assessor no WhatsApp
//
// Tom: anfitriã calorosa e curiosa, que conhece a família pelo nome. Cada
// mensagem tem uma história curta + uma dica prática + um convite a
// responder. O convite não é enfeite: a Meta só entrega texto livre dentro
// da janela de 24h desde a última mensagem da pessoa, e cada resposta
// renova essa janela para o digest e os avisos do dia seguinte.
//
// Cadência: 1 teaser por dia antes do embarque (19h30 de Brasília) e 1
// "clima do dia" por dia de viagem, no momento em que faz sentido — nunca
// na janela de silêncio (22h–8h locais). A Gabi aparece nas mensagens, mas
// não as recebe: é menor e não tem WhatsApp.
// ─────────────────────────────────────────────────────────────────────────

export const MENSAGENS_ESPANHA_ROMA: MensagemProgramada[] = [
  // ── Antes do embarque (19h30 em Brasília) ──
  {
    slug: 'teaser-01-boas-vindas', kind: 'teaser', send_at: '2026-12-01T19:30:00-03:00',
    body:
      '✨ Oi, {nome}! Aqui é a assessora de viagem da *Nogária*.\n\n' +
      'Faltam *10 dias* para *Espanha e Roma*: Madri, Toledo, o Mar Menor, Roma, Natal em Hospital de Órbigo, Salamanca e Segóvia. Até o embarque eu passo aqui uma vez por dia com uma curiosidade do roteiro e uma dica prática.\n\n' +
      'Me responde com um *"bora!"* para eu saber que você está recebendo 😊',
  },
  {
    slug: 'teaser-01b-convite-valentina', kind: 'special', send_at: '2026-12-01T19:45:00-03:00', pessoas: ['valentina'],
    body:
      '{nome}, você já está na viagem! 🎒\n\n' +
      'O roteiro completo, as tarefas e os ingressos ficam no app da Nogária: *https://nogaria-travel.vercel.app*\n\n' +
      'Crie sua conta com o e-mail em que você recebeu o convite — ele já está lá e você entra direto na viagem. Duas tarefas são suas: o ISIC (ou o libretto) e o documento da tarifa reduzida do Coliseu.',
  },
  {
    slug: 'teaser-02-toledo', kind: 'teaser', send_at: '2026-12-02T19:30:00-03:00',
    body:
      '🏰 *Faltam 9 dias.* Primeira parada: *Toledo*, sábado, 12/12.\n\n' +
      'Toledo foi chamada de "cidade das três culturas": cristãos, judeus e muçulmanos viveram ali lado a lado durante séculos. A foto que todo mundo conhece sai do *Mirador del Valle*, do outro lado do rio Tejo — é a nossa primeira parada do dia.\n\n' +
      '🍬 Dica: Toledo é a capital do *marzipã*, o doce de Natal da Espanha.\n\n' +
      '{nome}, você é do time doce ou do time salgado?',
  },
  {
    slug: 'teaser-03-mar-menor', kind: 'teaser', send_at: '2026-12-03T19:30:00-03:00',
    body:
      '🦩 *Faltam 8 dias.* De 12 a 18/12 a base é *San Pedro del Pinatar*, no *Mar Menor*.\n\n' +
      'O Mar Menor é uma das maiores lagoas de água salgada da Europa. Nas salinas de Lo Pagán, no inverno, é comum ver *flamingos* — missão oficial da Gabi: contar quantos aparecem.\n\n' +
      'E tem o famoso *banho de lama* de Lo Pagán. Em dezembro ela é fria, então pés e mãos já contam 😅\n\n' +
      '{nome}, encara a lama?',
  },
  {
    slug: 'teaser-04-roma', kind: 'teaser', send_at: '2026-12-04T19:30:00-03:00',
    body:
      '🏛️ *Faltam 7 dias.* De 18 a 21/12: *Roma*, hospedagem em Prati, a uma caminhada do Vaticano.\n\n' +
      'O *Coliseu* foi inaugurado no ano 80 e recebia cerca de 50 mil pessoas. A entrada de vocês está marcada para domingo, 20/12, às *13h45*, com o Fórum Romano e o Palatino de manhã.\n\n' +
      '🪙 Na Fontana di Trevi, a tradição é jogar a moeda com a mão direita por cima do ombro esquerdo — é o que garante a volta a Roma.\n\n' +
      '{nome}, primeira vez em Roma?',
  },
  {
    slug: 'teaser-05-vaticano', kind: 'teaser', send_at: '2026-12-05T19:30:00-03:00',
    body:
      '🎨 *Faltam 6 dias.* Sábado, 19/12: *Jardins e Museus Vaticanos*, visita guiada às 9h30.\n\n' +
      'Michelangelo levou quatro anos (1508–1512) para pintar o teto da *Capela Sistina*. Lá dentro é silêncio e nada de fotos.\n\n' +
      '📌 Pendência importante: confirmar com *tours.musei@scv.va* a entrada da Gabi nos Jardins e a passagem pela Sistina. Já está nas tarefas do app.\n\n' +
      '{nome}, me conta: quem vai cuidar das fotos oficiais da viagem?',
  },
  {
    slug: 'teaser-06-neve-natal', kind: 'teaser', send_at: '2026-12-06T19:30:00-03:00',
    body:
      '❄️ *Faltam 5 dias.* Depois de Roma vem o Natal em *Hospital de Órbigo*, com bate-volta à neve em *Valgrande-Pajares*, nas Astúrias, no dia 23 (reserva no dia 26).\n\n' +
      'E no dia 22 a Espanha inteira para diante da TV: é o sorteio da *Lotería de Navidad*, o "El Gordo", com crianças cantando os números premiados.\n\n' +
      '🧤 Já separaram luvas, gorro e roupa impermeável? Na neve, óculos de sol e protetor também — ela reflete muito.\n\n' +
      '{nome}, já viu neve de pertinho?',
  },
  {
    slug: 'teaser-07-salamanca', kind: 'teaser', send_at: '2026-12-07T19:30:00-03:00',
    body:
      '🐸 *Faltam 4 dias.* Domingo, 27/12: bate-volta a *Salamanca*.\n\n' +
      'A Universidade de Salamanca é de 1218, uma das mais antigas da Europa. Na fachada há uma *rã* minúscula esculpida sobre uma caveira — diz a lenda que o estudante que a encontra passa nos exames. E na porta da Catedral Nova tem até um *astronauta*, esculpido numa restauração de 1992.\n\n' +
      'Caça ao tesouro garantida para a Gabi. {nome}, aposta que acha a rã primeiro?',
  },
  {
    slug: 'teaser-08-segovia', kind: 'teaser', send_at: '2026-12-08T19:30:00-03:00',
    body:
      '🏰 *Faltam 3 dias.* No caminho de volta, 29/12: *Segóvia*.\n\n' +
      'O *Aqueduto* tem quase 2 mil anos e pedras encaixadas sem nenhuma argamassa. E o *Alcázar* é apontado como uma das inspirações dos castelos de conto de fadas da Disney — a Gabi vai reconhecer.\n\n' +
      '🍽️ O prato da cidade é o *cochinillo* (leitão assado), cortado com a borda de um prato de tão macio. Vale reservar.\n\n' +
      '{nome}, já tem foto escolhida para o fundo de tela?',
  },
  {
    slug: 'teaser-09-checklist', kind: 'teaser', send_at: '2026-12-09T19:30:00-03:00',
    body:
      '🧳 *Faltam 2 dias — checklist da assessora:*\n\n' +
      '• Passaportes de todos (e a autorização de viagem da Gabi, se for o caso)\n' +
      '• Seguro-viagem e cartões avisados da viagem\n' +
      '• ISIC ou libretto da Valentina (Vaticano e Coliseu)\n' +
      '• Adaptador de tomada: Espanha e Itália usam os tipos C/F (Itália também o L)\n' +
      '• Casacos: Madri e Roma ficam entre 3 °C e 13 °C; o Mar Menor é mais ameno; em León, perto de zero\n' +
      '• Alguns euros em espécie para táxi e mercadinhos\n\n' +
      '{nome}, me diz o que ainda falta que eu te ajudo a fechar.',
  },
  {
    slug: 'teaser-10-vespera', kind: 'teaser', send_at: '2026-12-10T19:30:00-03:00',
    body:
      '✈️ *Amanhã é o dia, {nome}!*\n\n' +
      'Na chegada a Madri, a imigração agora registra foto e digitais na primeira entrada na Europa (sistema EES) — contem com fila e passaportes à mão. Crianças menores de 12 anos não deixam digitais.\n\n' +
      '😴 Contra o jet lag: dormir no avião, cochilo curto na chegada e sol à tarde. A partir de amanhã eu mando o roteiro de cada dia de manhã e uma prévia à noite.\n\n' +
      'Boa viagem! Responde aqui quando pousarem 🛬',
  },

  // ── Durante a viagem (hora de Madri/Roma, UTC+1) ──
  {
    slug: 'dia-11-madri', kind: 'daily', send_at: '2026-12-11T15:00:00+01:00',
    body:
      '🇪🇸 *¡Bienvenidos a Madrid, {nome}!*\n\n' +
      'Hoje o programa é descansar. Se der vontade de sair no fim da tarde: *chocolate com churros na San Ginés*, a dois passos da Puerta del Sol, servindo desde 1894.\n\n' +
      'Lembrete: espanhol janta às 21h. Hoje vale jantar cedo e dormir — amanhã a saída para Toledo é às *8h15*, já com as malas.',
  },
  {
    slug: 'dia-12-toledo', kind: 'daily', send_at: '2026-12-12T09:20:00+01:00',
    body:
      '🏰 *Bom dia de Toledo, {nome}!*\n\n' +
      'A ordem do dia: Mirador del Valle → *Catedral Primada* → Zocodover → Alcázar → almoço → estrada às *14h*.\n\n' +
      'Se a manhã apertar, a Catedral é a prioridade. Procurem o *Transparente*, um altar barroco iluminado por uma abertura no teto, e os El Greco da Sacristia. Para subir ao centro, o Parking de Recaredo tem escadas rolantes.\n\n' +
      'Depois: ~4h até San Pedro del Pinatar. Escurece às 17h50.',
  },
  {
    slug: 'dia-13-cartagena', kind: 'daily', send_at: '2026-12-13T08:30:00+01:00',
    body:
      '⚓ *Hoje é Cartagena, {nome}!*\n\n' +
      'A cidade tem 3 mil anos: os cartagineses a fundaram como *Qart Hadasht*, e o *Teatro Romano* ficou escondido debaixo de casas até 1988. Saída às *9h15*: domingo os museus fecham por volta das 14h.\n\n' +
      '☕ Adultos: o *café asiático* (leite condensado, conhaque, Licor 43 e canela) foi inventado lá.\n\n' +
      'À tarde, salinas de Lo Pagán, flamingos e pôr do sol na Playa de la Mota às 17h45.',
  },
  {
    slug: 'dia-14-mar-menor', kind: 'daily', send_at: '2026-12-14T10:00:00+01:00',
    body:
      '🌊 *Dia flexível no Mar Menor, {nome}.*\n\n' +
      'Hoje é para completar o que ficou de domingo: Villananitos, La Puntica e, se o sol ajudar, a lama.\n\n' +
      '🍚 Sugestão para o almoço: *Cabo de Palos* (~30 min), com o farol e o *arroz caldero*, o prato típico da região.\n\n' +
      'O que a família decidiu? Me conta que eu atualizo o roteiro.',
  },
  {
    slug: 'dia-15-livre', kind: 'daily', send_at: '2026-12-15T10:00:00+01:00',
    body:
      '☀️ *Dia livre, {nome}.* Duas ideias, sem compromisso:\n\n' +
      '• *Murcia* (~45 min): catedral e centro decorado para o Natal — boa se o dia amanhecer nublado.\n' +
      '• *Laguna Rosa de Torrevieja* (~30 min): a salina rosada fica mais bonita com sol.\n\n' +
      'Ou só praia e descanso — também vale. Me fala o que escolherem.',
  },
  {
    slug: 'dia-16-santa-barbara', kind: 'daily', send_at: '2026-12-16T10:00:00+01:00',
    body:
      '🏰 *{nome}, curiosidade do dia:* em Alicante (~50 min) existe o *Castillo de Santa Bárbara*, no alto do Monte Benacantil. Um elevador escavado na rocha sobe direto da Playa del Postiguet.\n\n' +
      'Uma visita com o nome da Bárbara — se a família quiser passear hoje, fica a sugestão. Senão, dia livre em família.',
  },
  {
    slug: 'dia-17-malas-roma', kind: 'daily', send_at: '2026-12-17T18:00:00+01:00',
    body:
      '🧳 *Amanhã é Roma, {nome}!*\n\n' +
      'Hoje à noite:\n' +
      '• *Check-in online da Ryanair* — no balcão do aeroporto é cobrado\n' +
      '• Bagagem de mão dentro da medida\n' +
      '• Saída para o aeroporto de Alicante às *8h45* (voo às 12h)\n\n' +
      'Em Roma, só táxi branco oficial do ponto do aeroporto. Responde "ok" quando os cartões de embarque estiverem no celular ✅',
  },
  {
    slug: 'dia-18-roma', kind: 'daily', send_at: '2026-12-18T16:00:00+01:00',
    body:
      '🇮🇹 *Benvenuti a Roma, {nome}!*\n\n' +
      'O sol se põe às *16h40* — hora perfeita para descer a pé por Prati até o *Castel Sant\'Angelo*. Ele foi construído como mausoléu do imperador Adriano, e a ponte em frente tem os anjos de Bernini, iluminados à noite.\n\n' +
      '🍕 No jantar: *supplì* (bolinho de arroz com mozzarella) para a Gabi e cacio e pepe para os adultos.\n\n' +
      'Amanhã: Museus Vaticanos às *9h*, Corredor 2.',
  },
  {
    slug: 'dia-19-vaticano', kind: 'daily', send_at: '2026-12-19T08:00:00+01:00',
    body:
      '🎨 *Dia do Vaticano, {nome}!*\n\n' +
      '• *9h* — Viale Vaticano, *Corredor 2* (à direita da entrada principal) → balcão *Visite Guidate*\n' +
      '• Voucher + *ISIC/libretto da Valentina*\n' +
      '• Ombros e joelhos cobertos\n' +
      '• Ykila espera na cafeteria ao lado e o reencontro é no almoço\n\n' +
      'À tarde: Trevi → Panteão → *Piazza Navona*, que em dezembro tem o mercadinho de Natal e a *Befana*, a bruxa boa que traz presentes às crianças italianas.',
  },
  {
    slug: 'dia-20-coliseu', kind: 'daily', send_at: '2026-12-20T08:00:00+01:00',
    body:
      '🏛️ *Hoje é Roma antiga, {nome}!*\n\n' +
      '*9h30* Fórum Romano + Palatino (uma entrada só) → almoço → *13h45* Coliseu, com ingressos nominais e documentos.\n\n' +
      'Curiosidade: o Palatino era o bairro dos imperadores, e é dele que vem a palavra "palácio".\n\n' +
      'Valentina: documento da tarifa reduzida à mão. Depois, gelato em Monti 🍨',
  },
  {
    slug: 'dia-21-sao-pedro', kind: 'daily', send_at: '2026-12-21T07:00:00+01:00',
    body:
      '⛪ *Último dia em Roma, {nome}.* O dia é longo, então vai a ordem:\n\n' +
      '• *Cedo* — Praça e Basílica de São Pedro (a árvore e o presépio de Natal estão na praça)\n' +
      '• *Até 10h30* — check-out; malas guardadas na recepção\n' +
      '• *15h* — táxi para o aeroporto · *18h05* voo para Alicante\n' +
      '• À noite, o pai da Valentina busca vocês e segue para Hospital de Órbigo\n\n' +
      '💤 Pijama da Gabi na bagagem de mão: ela dorme no carro. Paradas a cada 2h para o motorista.',
  },
  {
    slug: 'dia-22-orbigo', kind: 'daily', send_at: '2026-12-22T12:30:00+01:00',
    body:
      '🌉 *Bem-vindos a Hospital de Órbigo, {nome}.* Hoje é só descanso.\n\n' +
      'Se der vontade de sair no fim da tarde: a *ponte medieval* da cidade, no Caminho de Santiago. Em 1434, o cavaleiro Suero de Quiñones desafiou a duelo todo cavaleiro que quisesse atravessá-la — o famoso "Passo Honroso".\n\n' +
      '🎟️ E hoje saiu o *El Gordo*! Alguém da família comprou décimo?',
  },
  {
    slug: 'dia-23-neve', kind: 'daily', send_at: '2026-12-23T08:00:00+01:00',
    body:
      '❄️ *Dia de neve, {nome}?*\n\n' +
      'Antes de sair (8h30):\n' +
      '• Boletim da estação: Valgrande-Pajares abriu?\n' +
      '• Estrada do Puerto de Pajares na DGT (podem pedir correntes)\n' +
      '• Luvas, gorro, roupa impermeável, óculos e protetor\n\n' +
      'Para a Gabi, trenó e boneco de neve rendem mais que aula de esqui. Se não der hoje, a reserva é dia 26. Me conta como ficou!',
  },
  {
    slug: 'dia-24-nochebuena', kind: 'special', send_at: '2026-12-24T17:00:00+01:00',
    body:
      '🎄 *Feliz Nochebuena, {nome}!*\n\n' +
      'Na Espanha a grande ceia é hoje à noite. Na mesa: turrón, polvorones e mazapán — aquele de Toledo, lembra?\n\n' +
      'Hoje não tem roteiro, só família. Que seja uma noite linda 💛',
  },
  {
    slug: 'dia-25-natal', kind: 'special', send_at: '2026-12-25T11:00:00+01:00',
    body:
      '🎁 *Feliz Natal, {nome}!*\n\n' +
      'Quase tudo fecha hoje na Espanha: dia de casa, família e sobremesa. Amanhã tem a data de reserva da neve ou, se ela já rolou, *Astorga* (~20 min): palácio de Gaudí e Museu do Chocolate.\n\n' +
      'Manda uma foto do Natal de vocês? 📸',
  },
  {
    slug: 'dia-26-reserva', kind: 'daily', send_at: '2026-12-26T09:00:00+01:00',
    body:
      '⛷️ *{nome}, hoje é a data de reserva da neve.*\n\n' +
      'Se a neve já rolou no dia 23, uma ideia leve: *Astorga*, a 20 min — Palácio Episcopal desenhado por Gaudí, catedral e o *Museo del Chocolate*, porque Astorga tem tradição chocolateira. Conferir horários de feriado.\n\n' +
      'Amanhã: Salamanca, saída às *9h*.',
  },
  {
    slug: 'dia-27-salamanca', kind: 'daily', send_at: '2026-12-27T08:15:00+01:00',
    body:
      '🐸 *Hoje é Salamanca, {nome}!* Saída às *9h* (~2h).\n\n' +
      'Roteiro a pé: Plaza Mayor → Casa de las Conchas (mais de 300 conchas) → *fachada da Universidade* → Plaza de Anaya e Catedrais.\n\n' +
      '🔎 Caça ao tesouro da Gabi: a *rã* sobre a caveira na fachada da Universidade e o *astronauta* na Puerta de Ramos da Catedral Nova.\n\n' +
      'Se puderem, fiquem até escurecer (~18h) para ver a Plaza Mayor iluminada.',
  },
  {
    slug: 'dia-28-inocentes', kind: 'daily', send_at: '2026-12-28T10:00:00+01:00',
    body:
      '🤡 *Cuidado hoje, {nome}:* 28/12 é o *Día de los Santos Inocentes*, o 1º de abril da Espanha. Desconfiem das notícias e das pegadinhas da família 😄\n\n' +
      'Dia livre e de *malas prontas*: amanhã a saída para Segóvia é às *8h*, com bagagem.',
  },
  {
    slug: 'dia-29-segovia', kind: 'daily', send_at: '2026-12-29T07:30:00+01:00',
    body:
      '🏰 *Dia de Segóvia e Madri, {nome}!*\n\n' +
      '• *8h* — saída com as malas (~3h)\n' +
      '• *11h* — Aqueduto → Calle Real → Plaza Mayor\n' +
      '• *13h* — almoço: *cochinillo* e ponche segoviano\n' +
      '• *14h30* — Alcázar (palácio e museu; torre opcional)\n' +
      '• Fim da tarde — Madri, luzes de Natal e *Cortylandia* para a Gabi\n' +
      '• *20h30* — Casino Gran Vía, só adultos, com passaporte original',
  },
  {
    slug: 'dia-30-aquario', kind: 'daily', send_at: '2026-12-30T08:15:00+01:00',
    body:
      '🐠 *Último dia inteiro, {nome}!*\n\n' +
      'Manhã no *Atlantis Aquarium*, no intu Xanadú — o passeio da Gabi. Se a neve não tiver rolado, no mesmo shopping fica a *Madrid SnowZone*, pista de neve coberta ⛄\n\n' +
      'Tarde de descanso e malas. Se ontem não deu, as luzes de Natal ficam para o fim da tarde de hoje.',
  },
  {
    slug: 'dia-31-despedida', kind: 'special', send_at: '2026-12-31T08:00:00+01:00',
    body:
      '🍇 *Hora de voltar, {nome}.*\n\n' +
      'Foram 21 dias, dois países, um Natal em família e uma rã encontrada (ou não? 😄). Cheguem ao aeroporto *3h antes* do voo internacional.\n\n' +
      'Tradição espanhola para a virada: *12 uvas* nas 12 badaladas da meia-noite, uma por badalada. Se estiverem no ar, vale pela hora da Espanha.\n\n' +
      'Obrigada por viajar com a Nogária. Feliz Ano-Novo! ✨',
  },
];
