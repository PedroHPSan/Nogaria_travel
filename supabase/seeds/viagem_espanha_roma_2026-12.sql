-- =========================================================================
-- Viagem "Espanha e Roma — Natal 2026" — 2026-12-11 a 2026-12-31
--
-- GERADO por scripts/gerarSeedViagemEspanhaRoma.ts a partir de
-- src/services/viagens/espanhaRoma2026.ts. Editar o módulo TS e regerar,
-- nunca editar este arquivo à mão.
--
-- O que este seed faz, em ordem:
--   1. Descobre o tenant da família (o que tem Bárbara e Gabriela numa
--      viagem anterior) e cria/atualiza a viagem e5a0c0de-2026-4d12-9a11-0000e5a01231.
--   2. Importa Bárbara e Gabriela (e Ykila, se existir no tenant) copiando o
--      cadastro mais recente de cada uma; cria a Valentina se ela não existir
--      (data de nascimento PROVISÓRIA — há tarefa para corrigir).
--   3. Convida a Valentina para o tenant (tenant_invites, papel participant)
--      e grava o WhatsApp dela — SÓ se os contatos vierem na sessão (abaixo).
--      Contato pessoal não fica no repositório; sem eles, o seed avisa e o
--      convite/telefone são feitos pelo app (Conta → Equipe; Participantes).
--   4. Recria TODO o roteiro da viagem (apaga e insere itinerary_items).
--   5. Insere tarefas, voos e hospedagens que ainda não existirem (por título,
--      trecho+horário e nome) — rodar de novo não duplica nem reabre tarefa.
--   6. Agenda as mensagens do assessor (trip_broadcasts, upsert por slug —
--      as já entregues não são reenviadas).
--   7. Liga o bot do tenant e muda o fuso para Europe/Madrid (Madri e Roma
--      = CET em dezembro). DEPOIS DA VIAGEM, voltar o fuso pelo app
--      (Conta → Bot do WhatsApp).
--
-- Como aplicar, com os contatos da Valentina (mesma sessão do psql):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
--     -c "set nogaria.valentina_email = '<e-mail>'" \
--     -c "set nogaria.valentina_phone = '<+55 DDD número>'" \
--     -f supabase/seeds/viagem_espanha_roma_2026-12.sql
-- Sem contatos: GitHub Actions → Supabase → Run workflow, seed = espanha,
-- confirmar_seed = sim (e completar convite e telefone pelo app).
--
-- ATENÇÃO: o passo 4 apaga o roteiro inteiro da viagem (e os
-- participant_status/avisos ligados a ele). Rodar antes de 11/12; depois
-- disso, editar pelo app.
-- =========================================================================

do $seed$
declare
  c_trip      constant uuid := 'e5a0c0de-2026-4d12-9a11-0000e5a01231';
  d           constant jsonb := $dados$
{
  "viagem": {
    "id": "e5a0c0de-2026-4d12-9a11-0000e5a01231",
    "title": "Espanha e Roma — Natal 2026",
    "destination_main": "Espanha e Roma",
    "start_date": "2026-12-11",
    "end_date": "2026-12-31",
    "currency_base": "EUR",
    "status": "confirmed",
    "bot_timezone": "Europe/Madrid"
  },
  "valentina": {
    "full_name": "Valentina Nogueira",
    "nickname": "Valentina",
    "relationship": "Família",
    "birth_date_provisoria": "2005-01-01"
  },
  "itens": [
    {
      "date": "2026-12-11",
      "time_start": "10:00",
      "city": "Madri",
      "category": "flight",
      "status": "planned",
      "title": "Chegada em Madri-Barajas (voo do Brasil)",
      "description": "Horário provisório: atualizar quando o voo internacional for cadastrado. Desde out/2025 a primeira entrada no Espaço Schengen registra biometria (foto + digitais) no novo sistema EES — reservem tempo extra na imigração. Crianças menores de 12 anos não deixam digitais.",
      "notes": "Imigração com biometria (EES): passaportes à mão e paciência na fila.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4983,
      "lng": -3.5676,
      "time_end": null,
      "location": null,
      "plan_b": null,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-11",
      "time_start": "13:30",
      "city": "Madri",
      "category": "hotel",
      "status": "planned",
      "title": "Check-in e descanso em Madri",
      "description": "Hospedagem de 11/12 ainda não cadastrada no app (ver tarefa). Para o jet lag: um cochilo curto (até 1h30) e luz do dia à tarde.",
      "notes": "Cochilo curto e sol à tarde: é o melhor remédio contra o jet lag.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4168,
      "lng": -3.7038,
      "time_end": null,
      "location": null,
      "plan_b": null,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-11",
      "time_start": "17:30",
      "time_end": "18:30",
      "city": "Madri",
      "category": "restaurant",
      "status": "optional",
      "title": "Chocolate com churros na Chocolatería San Ginés",
      "description": "Clássico madrilenho desde 1894, no Pasadizo de San Ginés, a dois passos da Puerta del Sol. Fila anda rápido; a Gabi vai amar molhar o churro.",
      "location": "Pasadizo de San Ginés, 5, Madri",
      "notes": "Fila anda rápido; peçam churros e porras para dividir.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4169,
      "lng": -3.7035,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-11",
      "time_start": "19:30",
      "time_end": "21:00",
      "city": "Madri",
      "category": "restaurant",
      "status": "planned",
      "title": "Jantar e descanso",
      "description": "Na Espanha o jantar começa tarde (21h). No dia da chegada, prefiram um mercado ou restaurante que sirva desde cedo para dormir antes das 22h.",
      "notes": "Espanhóis jantam às 21h — hoje vale jantar mais cedo e dormir.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4168,
      "lng": -3.7038,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "08:15",
      "time_end": "09:15",
      "city": "Madri",
      "category": "transit",
      "status": "planned",
      "title": "Saída de Madri para Toledo (carro, ~1h)",
      "description": "Cadeirinha da Gabi é obrigatória na Espanha até 135 cm. Malas no porta-malas: hoje o dia termina em San Pedro del Pinatar.",
      "notes": "Malas no carro e cadeirinha da Gabi presa — hoje não volta a Madri.",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 40.4168,
      "lng": -3.7038,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "09:15",
      "time_end": "09:45",
      "city": "Toledo",
      "category": "tour",
      "status": "planned",
      "title": "Mirador del Valle",
      "description": "A vista-postal de Toledo, do outro lado do rio Tejo: a cidade inteira sobre a colina, com a Catedral e o Alcázar no alto. Parada de carro, 20–30 min.",
      "location": "Carretera de Circunvalación, Toledo",
      "notes": "Melhor foto da viagem: a cidade inteira do outro lado do Tejo.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 39.8516,
      "lng": -4.0207,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "10:00",
      "time_end": "11:15",
      "city": "Toledo",
      "category": "tour",
      "status": "planned",
      "title": "Catedral Primada de Toledo",
      "description": "Gótica, do século XIII, com o Transparente (altar barroco iluminado por uma abertura no teto) e a Sacristia com telas de El Greco. Ingresso online evita fila. Para estacionar, o Parking de Recaredo tem escadas rolantes que sobem até o centro histórico. Se a manhã apertar, esta é a prioridade do dia.",
      "location": "Calle Cardenal Cisneros, 1, Toledo",
      "notes": "Prioridade do dia. Procurem o Transparente e os El Greco da Sacristia.",
      "plan_b": "Se atrasar, encurtar o Alcázar e manter a Catedral inteira.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 39.8568,
      "lng": -4.0237,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "11:20",
      "time_end": "11:45",
      "city": "Toledo",
      "category": "tour",
      "status": "planned",
      "title": "Plaza de Zocodover + marzipã de Toledo",
      "description": "A praça central da cidade. Toledo é a capital do marzipã (mazapán), doce típico de Natal — a Confitería Santo Tomé, perto da praça, é a mais tradicional.",
      "location": "Plaza de Zocodover, Toledo",
      "notes": "Provem o marzipã — é o doce de Natal da cidade.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 39.859,
      "lng": -4.0225,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "11:45",
      "time_end": "12:45",
      "city": "Toledo",
      "category": "tour",
      "status": "planned",
      "title": "Alcázar de Toledo (Museo del Ejército)",
      "description": "Fortaleza no ponto mais alto da cidade, hoje Museu do Exército. Visita curta: pátio, mirante e uma ala do museu.",
      "location": "Calle de la Union, s/n, Toledo",
      "notes": "Visita curta: pátio e mirante bastam se a Gabi cansar.",
      "plan_b": "Ver só o exterior e o mirante, sem entrar no museu.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 39.8581,
      "lng": -4.0208,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "12:50",
      "time_end": "13:50",
      "city": "Toledo",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço em Toledo",
      "description": "Peçam o \"menú del día\" (entrada, prato e sobremesa a preço fixo). Pratos típicos: carcamusas (ensopado de carne) e perdiz estofada.",
      "notes": "Menú del día é o melhor custo-benefício.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 39.859,
      "lng": -4.0225,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "14:00",
      "time_end": "18:30",
      "city": "Toledo",
      "category": "transit",
      "status": "planned",
      "title": "Estrada Toledo → San Pedro del Pinatar (~4h, ~420 km)",
      "description": "Parada de descanso na metade (região de Albacete). Escurece por volta das 17h50 — a última hora é noturna.",
      "notes": "Parada na metade do caminho; escurece às 17h50.",
      "child_friendly": true,
      "reminder_minutes_before": 15,
      "lat": 39.8581,
      "lng": -4.0208,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-12",
      "time_start": "18:45",
      "city": "San Pedro del Pinatar",
      "category": "hotel",
      "status": "planned",
      "title": "Check-in em San Pedro del Pinatar (base até 18/12)",
      "description": "Hospedagem de 12 a 18/12 ainda não cadastrada no app (ver tarefa). Supermercado no caminho resolve o jantar da chegada.",
      "notes": "Base da família por 6 noites.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.835,
      "lng": -0.791,
      "time_end": null,
      "location": null,
      "plan_b": null,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "09:15",
      "time_end": "09:55",
      "city": "Cartagena",
      "category": "transit",
      "status": "planned",
      "title": "San Pedro → Cartagena (~40 min)",
      "description": "Domingo: os sítios de Cartagena costumam fechar mais cedo (por volta das 14h) — por isso a manhã é dela.",
      "notes": "Domingo os museus fecham cedo — saída no horário.",
      "child_friendly": true,
      "reminder_minutes_before": 20,
      "lat": 37.835,
      "lng": -0.791,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "10:00",
      "time_end": "11:00",
      "city": "Cartagena",
      "category": "tour",
      "status": "planned",
      "title": "Museo del Teatro Romano",
      "description": "Teatro romano do século I a.C., redescoberto em 1988 debaixo de casas do bairro antigo. O museu (projeto de Rafael Moneo) leva ao teatro por passagens e escadas rolantes.",
      "location": "Plaza del Ayuntamiento, 9, Cartagena",
      "notes": "Ficou escondido debaixo de casas até 1988.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.5994,
      "lng": -0.9845,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "11:15",
      "time_end": "12:15",
      "city": "Cartagena",
      "category": "tour",
      "status": "planned",
      "title": "Castillo de la Concepción + elevador panorâmico",
      "description": "O elevador panorâmico sobe até o Parque Torres, com vista do porto. No castelo, o centro de interpretação conta os 3 mil anos da cidade.",
      "location": "Parque Torres, Cartagena",
      "notes": "Subam pelo elevador panorâmico — a Gabi vai gostar.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.5998,
      "lng": -0.9826,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "12:30",
      "time_end": "13:15",
      "city": "Cartagena",
      "category": "tour",
      "status": "planned",
      "title": "Muralla Púnica",
      "description": "Trecho da muralha de Qart Hadasht, a cidade fundada pelos cartagineses (Asdrúbal) por volta de 227 a.C. — a origem do nome \"Cartagena\".",
      "location": "Calle San Diego, 25, Cartagena",
      "notes": "A muralha dos cartagineses que deram nome à cidade.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.6033,
      "lng": -0.9817,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "13:30",
      "time_end": "14:45",
      "city": "Cartagena",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço em Cartagena",
      "description": "Típicos: pastel de carne murciano e, para os adultos, o café asiático (café com leite condensado, conhaque, Licor 43 e canela), invenção local.",
      "notes": "Adultos: provem o café asiático, invenção de Cartagena.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.5994,
      "lng": -0.9845,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "15:00",
      "time_end": "15:40",
      "city": "San Pedro del Pinatar",
      "category": "transit",
      "status": "planned",
      "title": "Cartagena → Lo Pagán (~35 min)",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.5994,
      "lng": -0.9845,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "15:45",
      "time_end": "16:45",
      "city": "San Pedro del Pinatar",
      "category": "tour",
      "status": "planned",
      "title": "Salinas de San Pedro: flamingos e Molino de Quintín",
      "description": "Parque Regional Salinas y Arenales de San Pedro del Pinatar. No inverno é comum ver flamingos nas salinas. O Molino de Quintín é o moinho de vento à beira do caminho.",
      "location": "Parque Regional de las Salinas, San Pedro del Pinatar",
      "notes": "Missão da Gabi: contar os flamingos.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.8235,
      "lng": -0.772,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "16:45",
      "time_end": "17:15",
      "city": "San Pedro del Pinatar",
      "category": "tour",
      "status": "optional",
      "title": "Banho de lama de Lo Pagán (se o tempo ajudar)",
      "description": "Os lodos de Lo Pagán são famosos pelas propriedades terapêuticas. Em dezembro a água e a lama estão frias: com sol forte, vale fazer só pés e mãos. Levem toalha e roupa extra.",
      "notes": "Em dezembro a lama é fria: pés e mãos já valem. Toalha no carro.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.819,
      "lng": -0.78,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "17:15",
      "time_end": "18:00",
      "city": "San Pedro del Pinatar",
      "category": "tour",
      "status": "planned",
      "title": "Caminhada pela Playa de la Mota (pôr do sol)",
      "description": "Passarela de areia entre as salinas e o Mar Menor. O sol se põe por volta das 17h45 sobre o Mar Menor.",
      "location": "Playa de la Mota, Lo Pagán",
      "notes": "Pôr do sol por volta das 17h45.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.819,
      "lng": -0.78,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-13",
      "time_start": "18:00",
      "time_end": "18:45",
      "city": "San Pedro del Pinatar",
      "category": "tour",
      "status": "optional",
      "title": "Villananitos e La Puntica (se couber)",
      "description": "Praias e calçadão de Lo Pagán. Se o dia correu, deixem para segunda (14/12), que é dia flexível.",
      "notes": "Se não couber hoje, fica para segunda.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.819,
      "lng": -0.78,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-14",
      "time_start": "10:00",
      "time_end": "12:30",
      "city": "San Pedro del Pinatar",
      "category": "tour",
      "status": "planned",
      "title": "Dia flexível: salinas e praias do Mar Menor",
      "description": "Completar o que ficou de domingo (Villananitos, La Puntica, lama), principalmente se o domingo estiver corrido ou ventoso.",
      "notes": "Completar o que ficou de domingo.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.819,
      "lng": -0.78,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-14",
      "time_start": "13:00",
      "time_end": "15:30",
      "city": "Cabo de Palos",
      "category": "restaurant",
      "status": "optional",
      "title": "Cabo de Palos: farol e arroz caldero",
      "description": "Vila de pescadores na ponta do Mar Menor (~30 min). O arroz caldero, feito com caldo de peixe de rocha e alioli, é o prato típico da região.",
      "location": "Puerto de Cabo de Palos",
      "notes": "Peçam o arroz caldero, prato típico do Mar Menor.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.6326,
      "lng": -0.6909,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-15",
      "time_start": "10:00",
      "time_end": "18:00",
      "city": "San Pedro del Pinatar",
      "category": "rest",
      "status": "planned",
      "title": "Dia livre na região do Mar Menor",
      "notes": "Dia livre: escolham uma das opções abaixo ou nenhuma.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.835,
      "lng": -0.791,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-15",
      "time_start": "10:30",
      "time_end": "14:00",
      "city": "Murcia",
      "category": "tour",
      "status": "optional",
      "title": "Opção: Murcia decorada para o Natal",
      "description": "Capital da região (~45 min). Catedral de Santa María, centro antigo e enfeites de Natal. Bom programa se amanhecer nublado.",
      "notes": "Boa opção se o dia amanhecer nublado.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.9839,
      "lng": -1.1285,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-15",
      "time_start": "15:30",
      "time_end": "17:00",
      "city": "Torrevieja",
      "category": "tour",
      "status": "optional",
      "title": "Opção: Laguna Rosa de Torrevieja",
      "description": "Salina de cor rosada (~30 min). A intensidade do rosa depende do sol — em dia nublado, fica mais pálida.",
      "notes": "O rosa depende do sol: vão num momento ensolarado.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 38.005,
      "lng": -0.665,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-16",
      "time_start": "10:00",
      "time_end": "18:00",
      "city": "San Pedro del Pinatar",
      "category": "rest",
      "status": "planned",
      "title": "Dia livre em família",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.835,
      "lng": -0.791,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-16",
      "time_start": "10:30",
      "time_end": "14:30",
      "city": "Alicante",
      "category": "tour",
      "status": "optional",
      "title": "Opção: Castillo de Santa Bárbara, em Alicante",
      "description": "Castelo no alto do Monte Benacantil (~50 min). Um elevador escavado na rocha sobe a partir da Playa del Postiguet. Depois, a Explanada de España, com o piso de ondas.",
      "location": "Monte Benacantil, Alicante",
      "notes": "Um castelo com o nome da Bárbara — subam pelo elevador da praia.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 38.349,
      "lng": -0.478,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-17",
      "time_start": "10:00",
      "time_end": "12:00",
      "city": "San Pedro del Pinatar",
      "category": "event",
      "status": "planned",
      "title": "Malas e check-in online da Ryanair",
      "description": "A Ryanair cobra taxa para emitir o cartão de embarque no aeroporto: façam o check-in pelo app e conferam medidas da bagagem de mão e a regra do carrinho da Gabi.",
      "notes": "Check-in no app da Ryanair: no balcão do aeroporto é cobrado.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.835,
      "lng": -0.791,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-17",
      "time_start": "17:15",
      "time_end": "18:00",
      "city": "San Pedro del Pinatar",
      "category": "tour",
      "status": "optional",
      "title": "Último pôr do sol no Mar Menor",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 37.819,
      "lng": -0.78,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-18",
      "time_start": "08:45",
      "time_end": "09:45",
      "city": "Alicante",
      "category": "transit",
      "status": "planned",
      "title": "Saída para o aeroporto de Alicante (~50 min)",
      "description": "Chegar 2h antes do voo das 12h. Se o carro for alugado, a devolução no aeroporto pede mais 20–30 min.",
      "notes": "Cartões de embarque no celular; devolução do carro, se houver.",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 37.835,
      "lng": -0.791,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-18",
      "time_start": "12:00",
      "time_end": "14:25",
      "city": "Alicante",
      "category": "flight",
      "status": "confirmed",
      "title": "Voo Ryanair Alicante → Roma",
      "description": "Chegada estimada; aeroporto de destino (Fiumicino ou Ciampino) e localizador a confirmar no cadastro do voo.",
      "notes": "Bagagem de mão dentro da medida da Ryanair.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 38.2822,
      "lng": -0.5582,
      "location": null,
      "plan_b": null,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-18",
      "time_start": "15:00",
      "time_end": "15:45",
      "city": "Roma",
      "category": "transit",
      "status": "planned",
      "title": "Táxi do aeroporto até Prati (malas + carrinho)",
      "description": "Peguem só o táxi branco oficial, no ponto do aeroporto. A tarifa fixa de Roma vale para destinos dentro das Muralhas Aurelianas — Prati fica logo fora, então confirmem o valor (ou o taxímetro) antes de sair.",
      "location": "Via Muzio Clementi, 48, Roma",
      "notes": "Só táxi branco oficial; combinem o valor antes (Prati fica fora da tarifa fixa).",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.907,
      "lng": 12.462,
      "plan_b": null,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-18",
      "time_start": "15:45",
      "time_end": "16:15",
      "city": "Roma",
      "category": "hotel",
      "status": "confirmed",
      "title": "Check-in no Muzio Private Suites (Prati)",
      "description": "Check-in a partir das 14h. Imposto municipal de R$ 392,54 pago no local. Avisem a recepção se forem chegar depois das 18h30.",
      "location": "Via Muzio Clementi, 48, Roma",
      "notes": "Taxa municipal de R$ 392,54 paga na recepção.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.907,
      "lng": 12.462,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-18",
      "time_start": "16:30",
      "time_end": "18:00",
      "city": "Roma",
      "category": "tour",
      "status": "planned",
      "title": "Passeio a pé por Prati até o Castel Sant'Angelo",
      "description": "O sol se põe por volta das 16h40 em Roma em dezembro: a caminhada pega o fim de tarde e a Ponte Sant'Angelo, com os anjos de Bernini, já iluminada. O castelo foi construído como mausoléu do imperador Adriano.",
      "location": "Lungotevere Castello, 50, Roma",
      "notes": "Pôr do sol às 16h40: a Ponte Sant'Angelo acesa é a foto da noite.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.9031,
      "lng": 12.4663,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-18",
      "time_start": "19:00",
      "time_end": "20:30",
      "city": "Roma",
      "category": "restaurant",
      "status": "planned",
      "title": "Jantar em Prati",
      "description": "Pizza al taglio e supplì (bolinho de arroz com mozzarella) agradam a Gabi; para os adultos, cacio e pepe ou carbonara.",
      "notes": "Supplì para a Gabi; cacio e pepe para os adultos.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.907,
      "lng": 12.462,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-19",
      "time_start": "09:00",
      "time_end": "09:25",
      "city": "Roma",
      "category": "event",
      "status": "confirmed",
      "title": "Chegada aos Museus Vaticanos — Corredor 2",
      "description": "Viale Vaticano. Usar o Corredor 2, à direita da entrada principal. Depois da segurança, apresentar o voucher no balcão Visite Guidate. Ombros e joelhos cobertos.",
      "location": "Viale Vaticano, Roma",
      "notes": "Corredor 2 → balcão Visite Guidate. Voucher + ISIC/libretto da Valentina.",
      "child_friendly": true,
      "reminder_minutes_before": 45,
      "lat": 41.9065,
      "lng": 12.4536,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-19",
      "time_start": "09:30",
      "time_end": "12:30",
      "city": "Roma",
      "category": "tour",
      "status": "confirmed",
      "title": "Visita guiada aos Jardins e Museus Vaticanos (reservado)",
      "description": "Visita em italiano. Voucher de €80 em nome de Bárbara e Valentina. A entrada da Gabi (4 anos) e a passagem pela Capela Sistina precisam ser confirmadas com tours.musei@scv.va. Ykila espera na cafeteria ao lado; o reencontro é para o almoço. Na Sistina: silêncio e nada de fotos.",
      "location": "Musei Vaticani, Viale Vaticano, Roma",
      "notes": "Ykila espera na cafeteria ao lado. Na Sistina: silêncio e sem fotos.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "pessoas": [
        "barbara",
        "valentina",
        "gabriela"
      ],
      "lat": 41.9065,
      "lng": 12.4536,
      "plan_b": null,
      "counts_toward_completion": true
    },
    {
      "date": "2026-12-19",
      "time_start": "12:45",
      "time_end": "13:45",
      "city": "Roma",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço em família perto do Vaticano",
      "notes": "Reencontro com a Ykila.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.9065,
      "lng": 12.4536,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-19",
      "time_start": "14:15",
      "time_end": "14:50",
      "city": "Roma",
      "category": "tour",
      "status": "planned",
      "title": "Fontana di Trevi",
      "description": "Tradição: jogar a moeda com a mão direita por cima do ombro esquerdo garante a volta a Roma. Se quiserem encurtar a caminhada, táxi até a Trevi e o circuito começa dali. Confiram se a área junto à fonte está com acesso controlado/pago (a prefeitura passou a cobrar em 2026).",
      "location": "Piazza di Trevi, Roma",
      "notes": "Moeda com a mão direita por cima do ombro esquerdo.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.9009,
      "lng": 12.4833,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-19",
      "time_start": "15:05",
      "time_end": "15:50",
      "city": "Roma",
      "category": "tour",
      "status": "planned",
      "title": "Panteão (Piazza della Rotonda)",
      "description": "Templo romano de quase 1.900 anos, com a maior cúpula de concreto não armado do mundo e o óculo aberto no topo. Ingresso pago para adultos; menores não pagam.",
      "location": "Piazza della Rotonda, Roma",
      "notes": "Olhem para cima: o buraco da cúpula nunca teve vidro.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.8986,
      "lng": 12.4769,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-19",
      "time_start": "16:00",
      "time_end": "17:15",
      "city": "Roma",
      "category": "tour",
      "status": "planned",
      "title": "Piazza Navona e o mercado de Natal",
      "description": "A praça tem a forma do antigo estádio de Domiciano. Em dezembro recebe o tradicional mercadinho de Natal, com doces e a Befana, a \"bruxa boa\" que traz presentes às crianças italianas.",
      "location": "Piazza Navona, Roma",
      "notes": "Mercadinho de Natal: procurem a Befana com a Gabi.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.8992,
      "lng": 12.4731,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-19",
      "time_start": "17:30",
      "time_end": "18:00",
      "city": "Roma",
      "category": "transit",
      "status": "planned",
      "title": "Volta a Prati (táxi ou ~25 min a pé)",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.8992,
      "lng": 12.4731,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-20",
      "time_start": "09:00",
      "time_end": "09:30",
      "city": "Roma",
      "category": "transit",
      "status": "planned",
      "title": "Táxi de Prati até o Fórum Romano",
      "notes": "Ingressos nominais e documentos de todos na bolsa.",
      "child_friendly": true,
      "reminder_minutes_before": 20,
      "lat": 41.907,
      "lng": 12.462,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-20",
      "time_start": "09:30",
      "time_end": "11:45",
      "city": "Roma",
      "category": "tour",
      "status": "confirmed",
      "title": "Fórum Romano e Palatino",
      "description": "Fórum e Palatino compartilham uma única entrada, e a manhã do dia 20 está dentro da janela do ingresso. O Palatino era o bairro dos imperadores — a palavra \"palácio\" vem daí. Com a Gabi, percurso curto se o piso ou a subida complicarem o carrinho.",
      "location": "Via della Salara Vecchia, 5/6, Roma",
      "notes": "Uma entrada só para os dois. Piso irregular: percurso curto com o carrinho.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.8925,
      "lng": 12.4853,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-20",
      "time_start": "11:45",
      "time_end": "12:45",
      "city": "Roma",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço e descanso perto do Coliseu",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.8902,
      "lng": 12.4922,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-20",
      "time_start": "13:15",
      "time_end": "13:30",
      "city": "Roma",
      "category": "event",
      "status": "planned",
      "title": "Chegar à entrada do Coliseu",
      "description": "Ingressos nominais: levem os documentos de identificação de todos.",
      "location": "Piazza del Colosseo, Roma",
      "notes": "Ingressos nominais + documentos. Entrada às 13h45.",
      "child_friendly": true,
      "reminder_minutes_before": 20,
      "lat": 41.8902,
      "lng": 12.4922,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-20",
      "time_start": "13:45",
      "time_end": "15:00",
      "city": "Roma",
      "category": "tour",
      "status": "confirmed",
      "title": "Coliseu (entrada reservada)",
      "description": "Ingressos emitidos somam €20: Bárbara €18, Valentina €2 (tarifa reduzida — confirmar o documento de elegibilidade) e Gabi gratuito. Inaugurado no ano 80, recebia cerca de 50 mil espectadores.",
      "location": "Piazza del Colosseo, Roma",
      "notes": "Valentina: documento da tarifa reduzida à mão.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "pessoas": [
        "barbara",
        "valentina",
        "gabriela"
      ],
      "lat": 41.8902,
      "lng": 12.4922,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true
    },
    {
      "date": "2026-12-20",
      "time_start": "15:15",
      "time_end": "16:45",
      "city": "Roma",
      "category": "tour",
      "status": "planned",
      "title": "Passeio a pé por Monti + lanche",
      "description": "Bairro de ruas estreitas e cafés logo atrás do Coliseu. Gelato obrigatório. Volta de táxi a Prati se a Gabi estiver cansada.",
      "notes": "Gelato obrigatório. Táxi de volta se a Gabi cansar.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.8955,
      "lng": 12.493,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-21",
      "time_start": "07:30",
      "time_end": "09:15",
      "city": "Roma",
      "category": "tour",
      "status": "planned",
      "title": "Praça e Basílica de São Pedro",
      "description": "A Basílica abre cedo (7h) e a fila da segurança é menor nesse horário. Em dezembro a praça recebe a árvore de Natal e o presépio do Vaticano. Ombros e joelhos cobertos. Ajustem a visita à fila para voltar a tempo do check-out.",
      "location": "Piazza San Pietro, Cidade do Vaticano",
      "notes": "Cedo a fila é menor. Ombros e joelhos cobertos.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.9022,
      "lng": 12.4539,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-21",
      "time_start": "09:45",
      "time_end": "10:30",
      "city": "Roma",
      "category": "hotel",
      "status": "confirmed",
      "title": "Check-out do Muzio (até 10h30)",
      "description": "Peçam para deixar as malas na recepção até a hora do táxi para o aeroporto.",
      "notes": "Deixem as malas guardadas na recepção até a hora do táxi.",
      "child_friendly": true,
      "reminder_minutes_before": 20,
      "lat": 41.907,
      "lng": 12.462,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-21",
      "time_start": "12:30",
      "time_end": "13:45",
      "city": "Roma",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço em Prati",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.907,
      "lng": 12.462,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-21",
      "time_start": "15:00",
      "time_end": "15:45",
      "city": "Roma",
      "category": "transit",
      "status": "planned",
      "title": "Táxi para o aeroporto com as malas",
      "description": "Aeroporto (Fiumicino ou Ciampino) a confirmar no cadastro do voo. Chegar 2h antes das 18h05.",
      "notes": "Confiram o aeroporto (FCO ou CIA) no cartão de embarque.",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 41.907,
      "lng": 12.462,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-21",
      "time_start": "18:05",
      "time_end": "20:15",
      "city": "Roma",
      "category": "flight",
      "status": "confirmed",
      "title": "Voo Roma → Alicante",
      "notes": "Pijama da Gabi na bagagem de mão: a viagem segue de carro à noite.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 41.9028,
      "lng": 12.4964,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-21",
      "time_start": "20:45",
      "city": "Alicante",
      "category": "transit",
      "status": "planned",
      "title": "Pai da Valentina busca no aeroporto → Hospital de Órbigo",
      "description": "Trajeto longo (Alicante a León, perto de 800 km), com chegada na madrugada de 22/12. Cadeirinha da Gabi no carro, paradas a cada 2h e revezamento ao volante se possível — o motorista vem de um dia inteiro.",
      "notes": "Viagem longa à noite: cadeirinha da Gabi e paradas a cada 2h.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 38.2822,
      "lng": -0.5582,
      "time_end": null,
      "location": null,
      "plan_b": null,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-22",
      "time_start": "11:00",
      "time_end": "18:00",
      "city": "Hospital de Órbigo",
      "category": "rest",
      "status": "planned",
      "title": "Dia livre para descanso e família",
      "description": "Chegada de madrugada. Hoje de manhã é o sorteio da Lotería de Navidad (\"El Gordo\"), transmitido na TV com as crianças do Colégio de San Ildefonso cantando os números — a Espanha inteira para para ver.",
      "notes": "Descanso. É o dia do sorteio do \"El Gordo\" — vale ver na TV.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.4627,
      "lng": -5.8817,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-22",
      "time_start": "16:30",
      "time_end": "17:30",
      "city": "Hospital de Órbigo",
      "category": "tour",
      "status": "optional",
      "title": "Ponte medieval de Hospital de Órbigo",
      "description": "Uma das pontes medievais mais longas da Espanha, no Caminho de Santiago. Em 1434, o cavaleiro Suero de Quiñones desafiou todos os cavaleiros que quisessem atravessá-la — o \"Passo Honroso\".",
      "notes": "A ponte do cavaleiro do Passo Honroso, de 1434.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.4627,
      "lng": -5.8817,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-23",
      "time_start": "08:30",
      "time_end": "10:00",
      "city": "Hospital de Órbigo",
      "category": "transit",
      "status": "optional",
      "title": "Saída para Valgrande-Pajares (~1h30)",
      "description": "Antes de sair: conferir se a estação abriu (boletim de neve) e as condições do Puerto de Pajares na DGT. Correntes podem ser exigidas no acesso.",
      "notes": "Confiram abertura da estação e estrada (DGT) antes de sair.",
      "plan_b": "Se não abrir ou a estrada estiver ruim, trocar para 26/12 (data de reserva).",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 42.4627,
      "lng": -5.8817,
      "location": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-23",
      "time_start": "10:00",
      "time_end": "15:00",
      "city": "Valgrande-Pajares",
      "category": "park",
      "status": "optional",
      "title": "Neve em Valgrande-Pajares",
      "description": "Estação de esqui das Astúrias. Para a Gabi, a área de trenó e boneco de neve rende mais que aula de esqui. Roupa impermeável, luvas, gorro, óculos de sol e protetor solar.",
      "notes": "Luvas, gorro, roupa impermeável e protetor solar (a neve reflete).",
      "plan_b": "Data de reserva: 26/12.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.99,
      "lng": -5.77,
      "location": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-23",
      "time_start": "15:30",
      "time_end": "17:00",
      "city": "Valgrande-Pajares",
      "category": "transit",
      "status": "optional",
      "title": "Volta para Hospital de Órbigo",
      "notes": "Voltem antes de escurecer (por volta das 18h).",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.99,
      "lng": -5.77,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-24",
      "time_start": "20:00",
      "city": "Hospital de Órbigo",
      "category": "event",
      "status": "planned",
      "title": "Véspera de Natal (Nochebuena) em família",
      "description": "No dia 24 o comércio fecha mais cedo — compras até o começo da tarde. Na mesa espanhola: turrón, polvorones e mazapán.",
      "notes": "Comércio fecha cedo hoje: compras até o começo da tarde.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.4627,
      "lng": -5.8817,
      "time_end": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-25",
      "time_start": "12:00",
      "city": "Hospital de Órbigo",
      "category": "event",
      "status": "planned",
      "title": "Natal em família",
      "notes": "Quase tudo fechado hoje: dia de casa e família.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.4627,
      "lng": -5.8817,
      "time_end": null,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-26",
      "time_start": "08:30",
      "time_end": "17:00",
      "city": "Valgrande-Pajares",
      "category": "park",
      "status": "optional",
      "title": "Data de reserva para a neve",
      "description": "Se já tiverem ido no dia 23, dia livre em família.",
      "notes": "Só se a neve não rolou no dia 23.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.99,
      "lng": -5.77,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-26",
      "time_start": "11:00",
      "time_end": "14:00",
      "city": "Astorga",
      "category": "tour",
      "status": "optional",
      "title": "Opção: Astorga — Palácio de Gaudí e Museu do Chocolate",
      "description": "A ~20 min de Hospital de Órbigo. Palácio Episcopal desenhado por Gaudí, catedral e o Museo del Chocolate (Astorga tem tradição chocolateira). Conferir horários de feriado.",
      "notes": "Gaudí + Museu do Chocolate a 20 min. Conferir horário de feriado.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.4588,
      "lng": -6.0563,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "09:00",
      "time_end": "11:00",
      "city": "Salamanca",
      "category": "transit",
      "status": "planned",
      "title": "Saída para Salamanca (~2h)",
      "notes": "Bate-volta: ~2h por trecho.",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 42.4627,
      "lng": -5.8817,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "11:00",
      "time_end": "11:30",
      "city": "Salamanca",
      "category": "tour",
      "status": "planned",
      "title": "Plaza Mayor de Salamanca",
      "description": "Uma das praças mais bonitas da Espanha, barroca, do século XVIII.",
      "location": "Plaza Mayor, Salamanca",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.965,
      "lng": -5.664,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "11:35",
      "time_end": "11:55",
      "city": "Salamanca",
      "category": "tour",
      "status": "planned",
      "title": "Casa de las Conchas",
      "description": "Palácio do fim do século XV com a fachada coberta por mais de 300 conchas, símbolo dos peregrinos de Santiago.",
      "location": "Calle Compañía, 2, Salamanca",
      "notes": "Desafio da Gabi: contar as conchas da parede.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.965,
      "lng": -5.664,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "12:00",
      "time_end": "12:25",
      "city": "Salamanca",
      "category": "tour",
      "status": "planned",
      "title": "Fachada da Universidade — achem a rã!",
      "description": "A Universidade de Salamanca (1218) é uma das mais antigas da Europa. Diz a tradição que o estudante que acha a pequena rã esculpida sobre uma caveira na fachada passa nos exames.",
      "location": "Patio de Escuelas, Salamanca",
      "notes": "Quem achar a rã sobre a caveira passa de ano!",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.9612,
      "lng": -5.667,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "12:30",
      "time_end": "13:50",
      "city": "Salamanca",
      "category": "tour",
      "status": "planned",
      "title": "Plaza de Anaya e Catedrais (Velha e Nova)",
      "description": "Se escolherem uma visita por dentro, priorizem as catedrais. Na Puerta de Ramos da Catedral Nova há um astronauta esculpido numa restauração de 1992 — mais uma caça ao tesouro.",
      "location": "Plaza de Anaya, Salamanca",
      "notes": "Procurem o astronauta esculpido na porta da Catedral Nova.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.9605,
      "lng": -5.6655,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "14:00",
      "time_end": "15:15",
      "city": "Salamanca",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço em Salamanca",
      "description": "Típico: hornazo (pão recheado de embutidos) e presunto de Guijuelo.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.965,
      "lng": -5.664,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "17:45",
      "time_end": "18:30",
      "city": "Salamanca",
      "category": "tour",
      "status": "optional",
      "title": "Plaza Mayor iluminada",
      "description": "Fiquem até o começo da noite (escurece perto das 18h) para ver a praça acesa, ou voltem depois do lanche.",
      "notes": "Escurece perto das 18h — vale esperar a praça acender.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.965,
      "lng": -5.664,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-27",
      "time_start": "18:30",
      "time_end": "20:30",
      "city": "Salamanca",
      "category": "transit",
      "status": "planned",
      "title": "Volta para Hospital de Órbigo (~2h)",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.965,
      "lng": -5.664,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-28",
      "time_start": "10:00",
      "time_end": "18:00",
      "city": "Hospital de Órbigo",
      "category": "rest",
      "status": "planned",
      "title": "Dia livre em família e malas prontas",
      "description": "Dia de los Santos Inocentes: as \"pegadinhas\" de 28/12 são o 1º de abril da Espanha — desconfiem das notícias de hoje.",
      "notes": "Malas prontas hoje: amanhã a saída é às 8h.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 42.4627,
      "lng": -5.8817,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "08:00",
      "time_end": "11:00",
      "city": "Segóvia",
      "category": "transit",
      "status": "planned",
      "title": "Saída de Hospital de Órbigo para Segóvia com as malas (~3h)",
      "notes": "Malas no carro; ~3h até Segóvia, fora as paradas.",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 42.4627,
      "lng": -5.8817,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "11:00",
      "time_end": "11:30",
      "city": "Segóvia",
      "category": "tour",
      "status": "planned",
      "title": "Aqueduto Romano (Plaza del Azoguejo)",
      "description": "Do século I/II, com quase 30 m de altura no ponto mais alto e pedras encaixadas sem argamassa. É o cartão-postal da cidade.",
      "location": "Plaza del Azoguejo, Segóvia",
      "notes": "Pedras encaixadas sem cimento há quase 2 mil anos.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.948,
      "lng": -4.118,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "11:30",
      "time_end": "12:50",
      "city": "Segóvia",
      "category": "tour",
      "status": "planned",
      "title": "Calle Real até a Plaza Mayor e a Catedral",
      "description": "Caminhada a pé pelo centro histórico, com pausa para a Gabi. A Catedral, gótica tardia, é chamada de \"Dama das Catedrais\".",
      "notes": "Pausa da Gabi no meio do caminho.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.9509,
      "lng": -4.125,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "13:00",
      "time_end": "14:15",
      "city": "Segóvia",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço: cochinillo asado segoviano",
      "description": "O leitão assado é o prato de Segóvia, tradicionalmente cortado com a borda de um prato para mostrar que está macio. O Mesón de Cándido, ao pé do Aqueduto, é o mais famoso (reservar). Sobremesa: ponche segoviano.",
      "notes": "Cochinillo e ponche segoviano. Reserva recomendada.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.948,
      "lng": -4.118,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "14:30",
      "time_end": "16:00",
      "city": "Segóvia",
      "category": "tour",
      "status": "planned",
      "title": "Alcázar de Segóvia (palácio e museu)",
      "description": "Conforme disponibilidade — reservar palácio e museu; a subida à Torre de Juan II (escada longa) fica opcional. O castelo é apontado como uma das inspirações dos castelos de contos de fada da Disney.",
      "location": "Plaza Reina Victoria Eugenia, Segóvia",
      "notes": "Palácio + museu; torre opcional (escadaria longa).",
      "plan_b": "Sem ingresso no horário, ver o Alcázar de fora a partir da Pradera de San Marcos.",
      "child_friendly": true,
      "reminder_minutes_before": 30,
      "lat": 40.9524,
      "lng": -4.1325,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "16:05",
      "time_end": "16:25",
      "city": "Segóvia",
      "category": "tour",
      "status": "optional",
      "title": "Mirador de la Pradera de San Marcos",
      "description": "Parada rápida de carro com a vista clássica do Alcázar como a proa de um navio. Só se ainda houver luz e disposição.",
      "notes": "A vista do Alcázar como proa de navio.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.956,
      "lng": -4.1365,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "16:30",
      "time_end": "18:00",
      "city": "Madri",
      "category": "hotel",
      "status": "planned",
      "title": "Segóvia → Madri (~1h15) e check-in",
      "description": "Hospedagem de 29 a 31/12 ainda não cadastrada no app (ver tarefa).",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4168,
      "lng": -3.7038,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "18:45",
      "time_end": "20:15",
      "city": "Madri",
      "category": "tour",
      "status": "optional",
      "title": "Luzes de Natal: Plaza Mayor → Puerta del Sol → Gran Vía",
      "description": "Mercado de Natal na Plaza Mayor e as luzes do centro. Para a Gabi: o Cortylandia, show de bonecos animados na fachada do El Corte Inglés da Calle Preciados, com sessões ao longo do dia.",
      "notes": "Cortylandia (Calle Preciados) é o show de Natal das crianças.",
      "plan_b": "Se a chegada apertar, fazer as luzes no fim da tarde do dia 30.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4169,
      "lng": -3.7035,
      "location": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-29",
      "time_start": "20:30",
      "time_end": "22:00",
      "city": "Madri",
      "category": "event",
      "status": "planned",
      "title": "Casino Gran Vía (Gran Vía, 24)",
      "description": "Única visita a cassino do roteiro. Só maiores de 18, com documento original. Um adulto fica com a Gabi ou vocês se revezam.",
      "location": "Gran Vía, 24, Madri",
      "notes": "Só maiores de 18 com passaporte original; revezem com a Gabi.",
      "child_friendly": false,
      "reminder_minutes_before": 0,
      "pessoas": [
        "barbara",
        "valentina",
        "ykila"
      ],
      "lat": 40.4196,
      "lng": -3.699,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true
    },
    {
      "date": "2026-12-30",
      "time_start": "09:15",
      "time_end": "09:50",
      "city": "Madri",
      "category": "transit",
      "status": "planned",
      "title": "Ida ao intu Xanadú (Arroyomolinos, ~35 min)",
      "child_friendly": true,
      "reminder_minutes_before": 20,
      "lat": 40.4168,
      "lng": -3.7038,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-30",
      "time_start": "10:00",
      "time_end": "12:30",
      "city": "Madri",
      "category": "tour",
      "status": "planned",
      "title": "Atlantis Aquarium (intu Xanadú)",
      "description": "O passeio principal da Gabi em Madri. Conferir abertura e comprar ingressos antes (ver tarefa). O mesmo shopping tem a Madrid SnowZone, pista de neve coberta — plano B perfeito se a neve das Astúrias não tiver rolado.",
      "location": "intu Xanadú, Arroyomolinos, Madri",
      "notes": "Neve não rolou? A pista de neve coberta fica no mesmo shopping.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.295,
      "lng": -3.932,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-30",
      "time_start": "12:30",
      "time_end": "13:45",
      "city": "Madri",
      "category": "restaurant",
      "status": "planned",
      "title": "Almoço no centro comercial",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.295,
      "lng": -3.932,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-30",
      "time_start": "15:00",
      "time_end": "18:00",
      "city": "Madri",
      "category": "rest",
      "status": "planned",
      "title": "Tarde livre: descanso e malas",
      "notes": "Malas do voo de volta prontas hoje.",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4168,
      "lng": -3.7038,
      "description": null,
      "location": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": false,
      "pessoas": null
    },
    {
      "date": "2026-12-30",
      "time_start": "18:00",
      "time_end": "19:30",
      "city": "Madri",
      "category": "tour",
      "status": "optional",
      "title": "Luzes de Natal (se não deu no dia 29)",
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4169,
      "lng": -3.7035,
      "description": null,
      "location": null,
      "notes": null,
      "plan_b": null,
      "time_is_estimated": false,
      "counts_toward_completion": true,
      "pessoas": null
    },
    {
      "date": "2026-12-31",
      "time_start": "09:00",
      "city": "Madri",
      "category": "transit",
      "status": "planned",
      "title": "Check-out e ida ao aeroporto de Madri-Barajas",
      "description": "Horário provisório: ajustar ao voo internacional (chegar 3h antes). Atualizar quando o voo for cadastrado.",
      "notes": "Chegar 3h antes do voo internacional.",
      "time_is_estimated": true,
      "child_friendly": true,
      "reminder_minutes_before": 0,
      "lat": 40.4983,
      "lng": -3.5676,
      "time_end": null,
      "location": null,
      "plan_b": null,
      "counts_toward_completion": false,
      "pessoas": null
    }
  ],
  "tarefas": [
    {
      "title": "Autorização de viagem internacional da Gabi",
      "description": "Criança brasileira que viaja ao exterior sem um dos pais precisa da autorização do que não viaja, com firma reconhecida em cartório (Resolução CNJ nº 131/2011), ou do passaporte com a autorização expressa. Confirmar se se aplica e levar o original.",
      "due_date": "2026-12-04",
      "priority": "high",
      "category": "documents",
      "responsavel": "barbara"
    },
    {
      "title": "Conferir as regras de entrada no Espaço Schengen (EES e ETIAS)",
      "description": "O EES (registro biométrico na fronteira) está em operação desde out/2025. O ETIAS, autorização eletrônica para quem não precisa de visto, tinha início previsto para o fim de 2026: conferir no site oficial (travel-europe.europa.eu) se já é exigido de brasileiros antes do embarque.",
      "due_date": "2026-12-04",
      "priority": "high",
      "category": "documents",
      "responsavel": "barbara"
    },
    {
      "title": "Cadastrar o voo internacional de ida (chegada 11/12) e de volta (31/12)",
      "description": "Sem o voo no app, o digest não avisa do embarque e os horários de 11/12 e 31/12 seguem provisórios.",
      "due_date": "2026-12-03",
      "priority": "high",
      "category": "logistics",
      "responsavel": "barbara"
    },
    {
      "title": "Cadastrar as hospedagens de Madri (11/12 e 29–31/12) e de San Pedro del Pinatar (12–18/12)",
      "description": "Só o Muzio (Roma) e a casa de Hospital de Órbigo estão no app.",
      "due_date": "2026-12-03",
      "priority": "high",
      "category": "logistics",
      "responsavel": "barbara"
    },
    {
      "title": "Vaticano: e-mail para tours.musei@scv.va sobre a Gabi e a Capela Sistina",
      "description": "Confirmar a entrada da Gabi (4 anos) na visita dos Jardins e como fica a passagem pela Capela Sistina.",
      "due_date": "2026-12-05",
      "priority": "high",
      "category": "tickets",
      "responsavel": "barbara"
    },
    {
      "title": "Carro de 12 a 18/12 com cadeirinha da Gabi",
      "description": "Na Espanha a cadeirinha é obrigatória até 135 cm. Vale também para o carro do pai da Valentina na noite de 21/12.",
      "due_date": "2026-12-05",
      "priority": "high",
      "category": "logistics",
      "responsavel": "barbara"
    },
    {
      "title": "Atualizar data de nascimento e passaporte da Valentina no app",
      "description": "A data de nascimento cadastrada é provisória (campo obrigatório). Corrigir na tela de Participantes.",
      "due_date": "2026-12-05",
      "priority": "medium",
      "category": "documents",
      "responsavel": "valentina"
    },
    {
      "title": "Seguro-viagem com cobertura na Europa",
      "description": "Não é visto, mas a imigração pode pedir comprovante. Cobertura mínima de referência: €30 mil.",
      "due_date": "2026-12-05",
      "priority": "medium",
      "category": "documents",
      "responsavel": "barbara"
    },
    {
      "title": "Separar o ISIC ou o libretto universitario da Valentina",
      "description": "Exigido pelo voucher do Vaticano (19/12) e para a tarifa reduzida do Coliseu (20/12).",
      "due_date": "2026-12-09",
      "priority": "medium",
      "category": "documents",
      "responsavel": "valentina"
    },
    {
      "title": "Coliseu: conferir o documento de elegibilidade da Valentina (ingresso de €2)",
      "description": "O ingresso de €2 é tarifa reduzida: confirmar qual documento comprova a elegibilidade e levá-lo no dia 20/12.",
      "due_date": "2026-12-10",
      "priority": "medium",
      "category": "tickets",
      "responsavel": "valentina"
    },
    {
      "title": "Voo Roma → Alicante de 21/12: localizador e aeroporto (FCO ou CIA)",
      "description": "Cadastrar o voo com o localizador real e conferir de qual aeroporto de Roma ele sai.",
      "due_date": "2026-12-10",
      "priority": "high",
      "category": "logistics",
      "responsavel": "barbara"
    },
    {
      "title": "Euros em espécie para táxis, gorjetas e a taxa do Muzio",
      "description": "Cartão é aceito quase sempre, mas táxi e mercadinho de Natal pedem dinheiro trocado.",
      "due_date": "2026-12-09",
      "priority": "low",
      "category": "finance",
      "responsavel": null
    },
    {
      "title": "Reservar o Alcázar de Segóvia — 29/12 por volta das 14h30",
      "description": "Palácio e museu; a torre fica opcional.",
      "due_date": "2026-12-15",
      "priority": "medium",
      "category": "tickets",
      "responsavel": "barbara"
    },
    {
      "title": "Ryanair: check-in online e regras de bagagem e carrinho (voo de 18/12)",
      "description": "Emitir o cartão de embarque no aeroporto é cobrado. Conferir medidas da bagagem de mão e a regra do carrinho para criança de 4 anos.",
      "due_date": "2026-12-16",
      "priority": "high",
      "category": "logistics",
      "responsavel": "barbara"
    },
    {
      "title": "Muzio: avisar a recepção se a chegada passar das 18h30",
      "description": "Check-in a partir das 14h; a taxa municipal (R$ 392,54) é paga no local.",
      "due_date": "2026-12-17",
      "priority": "medium",
      "category": "logistics",
      "responsavel": "barbara"
    },
    {
      "title": "Valgrande-Pajares: acompanhar a abertura da estação e separar roupa de neve",
      "description": "A abertura depende da neve. Roupa impermeável, luvas, gorro e óculos de sol para todos.",
      "due_date": "2026-12-20",
      "priority": "medium",
      "category": "general",
      "responsavel": null
    },
    {
      "title": "Atlantis Aquarium: conferir abertura e comprar ingressos para 30/12",
      "description": "Conferir também o horário do voo de 31/12 antes de fechar o dia 30.",
      "due_date": "2026-12-20",
      "priority": "medium",
      "category": "tickets",
      "responsavel": "barbara"
    },
    {
      "title": "Reservar o almoço de cochinillo em Segóvia (29/12)",
      "description": "O Mesón de Cándido, ao pé do Aqueduto, é o mais tradicional e lota no fim de ano.",
      "due_date": "2026-12-20",
      "priority": "low",
      "category": "general",
      "responsavel": null
    }
  ],
  "voos": [
    {
      "airline": "Ryanair",
      "flight_number": "A CONFIRMAR",
      "origin_airport": "ALC",
      "destination_airport": "ROM",
      "departure_time": "2026-12-18T12:00:00+01:00",
      "arrival_time": "2026-12-18T14:25:00+01:00",
      "booking_code": "A CONFIRMAR",
      "notes": "Número do voo, localizador, aeroporto de Roma (ROM = código da cidade) e chegada estimada a confirmar."
    },
    {
      "airline": "A confirmar",
      "flight_number": "A CONFIRMAR",
      "origin_airport": "ROM",
      "destination_airport": "ALC",
      "departure_time": "2026-12-21T18:05:00+01:00",
      "arrival_time": "2026-12-21T20:15:00+01:00",
      "booking_code": "A CONFIRMAR",
      "notes": "Horários do roteiro. Companhia, localizador e aeroporto de Roma (FCO ou CIA) a confirmar."
    }
  ],
  "hospedagens": [
    {
      "name": "Muzio Private Suites by Premium Suites Collection",
      "chain": "Premium Suites Collection",
      "address": "Via Muzio Clementi, 48 — Prati",
      "city": "Roma",
      "check_in": "2026-12-18",
      "check_out": "2026-12-21",
      "check_in_time": "14:00",
      "check_out_time": "10:30",
      "status": "confirmed",
      "is_breakfast_included": false,
      "notes": "Três noites confirmadas. Imposto municipal de R$ 392,54 pago no local. Avisar a recepção se a chegada passar das 18h30."
    },
    {
      "name": "Casa da família em Hospital de Órbigo",
      "address": "Hospital de Órbigo (León) — endereço a completar",
      "city": "Hospital de Órbigo",
      "check_in": "2026-12-22",
      "check_out": "2026-12-29",
      "status": "confirmed",
      "is_breakfast_included": false,
      "notes": "Chegada na madrugada de 22/12 (vindo de Alicante com o pai da Valentina); saída na manhã de 29/12.",
      "chain": null,
      "check_in_time": null,
      "check_out_time": null
    }
  ],
  "mensagens": [
    {
      "slug": "teaser-01-boas-vindas",
      "kind": "teaser",
      "send_at": "2026-12-01T19:30:00-03:00",
      "body": "✨ Oi, {nome}! Aqui é a assessora de viagem da *Nogária*.\n\nFaltam *10 dias* para *Espanha e Roma*: Madri, Toledo, o Mar Menor, Roma, Natal em Hospital de Órbigo, Salamanca e Segóvia. Até o embarque eu passo aqui uma vez por dia com uma curiosidade do roteiro e uma dica prática.\n\nMe responde com um *\"bora!\"* para eu saber que você está recebendo 😊",
      "pessoas": null
    },
    {
      "slug": "teaser-01b-convite-valentina",
      "kind": "special",
      "send_at": "2026-12-01T19:45:00-03:00",
      "pessoas": [
        "valentina"
      ],
      "body": "{nome}, você já está na viagem! 🎒\n\nO roteiro completo, as tarefas e os ingressos ficam no app da Nogária: *https://nogaria-travel.vercel.app*\n\nCrie sua conta com o e-mail em que você recebeu o convite — ele já está lá e você entra direto na viagem. Duas tarefas são suas: o ISIC (ou o libretto) e o documento da tarifa reduzida do Coliseu."
    },
    {
      "slug": "teaser-02-toledo",
      "kind": "teaser",
      "send_at": "2026-12-02T19:30:00-03:00",
      "body": "🏰 *Faltam 9 dias.* Primeira parada: *Toledo*, sábado, 12/12.\n\nToledo foi chamada de \"cidade das três culturas\": cristãos, judeus e muçulmanos viveram ali lado a lado durante séculos. A foto que todo mundo conhece sai do *Mirador del Valle*, do outro lado do rio Tejo — é a nossa primeira parada do dia.\n\n🍬 Dica: Toledo é a capital do *marzipã*, o doce de Natal da Espanha.\n\n{nome}, você é do time doce ou do time salgado?",
      "pessoas": null
    },
    {
      "slug": "teaser-03-mar-menor",
      "kind": "teaser",
      "send_at": "2026-12-03T19:30:00-03:00",
      "body": "🦩 *Faltam 8 dias.* De 12 a 18/12 a base é *San Pedro del Pinatar*, no *Mar Menor*.\n\nO Mar Menor é uma das maiores lagoas de água salgada da Europa. Nas salinas de Lo Pagán, no inverno, é comum ver *flamingos* — missão oficial da Gabi: contar quantos aparecem.\n\nE tem o famoso *banho de lama* de Lo Pagán. Em dezembro ela é fria, então pés e mãos já contam 😅\n\n{nome}, encara a lama?",
      "pessoas": null
    },
    {
      "slug": "teaser-04-roma",
      "kind": "teaser",
      "send_at": "2026-12-04T19:30:00-03:00",
      "body": "🏛️ *Faltam 7 dias.* De 18 a 21/12: *Roma*, hospedagem em Prati, a uma caminhada do Vaticano.\n\nO *Coliseu* foi inaugurado no ano 80 e recebia cerca de 50 mil pessoas. A entrada de vocês está marcada para domingo, 20/12, às *13h45*, com o Fórum Romano e o Palatino de manhã.\n\n🪙 Na Fontana di Trevi, a tradição é jogar a moeda com a mão direita por cima do ombro esquerdo — é o que garante a volta a Roma.\n\n{nome}, primeira vez em Roma?",
      "pessoas": null
    },
    {
      "slug": "teaser-05-vaticano",
      "kind": "teaser",
      "send_at": "2026-12-05T19:30:00-03:00",
      "body": "🎨 *Faltam 6 dias.* Sábado, 19/12: *Jardins e Museus Vaticanos*, visita guiada às 9h30.\n\nMichelangelo levou quatro anos (1508–1512) para pintar o teto da *Capela Sistina*. Lá dentro é silêncio e nada de fotos.\n\n📌 Pendência importante: confirmar com *tours.musei@scv.va* a entrada da Gabi nos Jardins e a passagem pela Sistina. Já está nas tarefas do app.\n\n{nome}, me conta: quem vai cuidar das fotos oficiais da viagem?",
      "pessoas": null
    },
    {
      "slug": "teaser-06-neve-natal",
      "kind": "teaser",
      "send_at": "2026-12-06T19:30:00-03:00",
      "body": "❄️ *Faltam 5 dias.* Depois de Roma vem o Natal em *Hospital de Órbigo*, com bate-volta à neve em *Valgrande-Pajares*, nas Astúrias, no dia 23 (reserva no dia 26).\n\nE no dia 22 a Espanha inteira para diante da TV: é o sorteio da *Lotería de Navidad*, o \"El Gordo\", com crianças cantando os números premiados.\n\n🧤 Já separaram luvas, gorro e roupa impermeável? Na neve, óculos de sol e protetor também — ela reflete muito.\n\n{nome}, já viu neve de pertinho?",
      "pessoas": null
    },
    {
      "slug": "teaser-07-salamanca",
      "kind": "teaser",
      "send_at": "2026-12-07T19:30:00-03:00",
      "body": "🐸 *Faltam 4 dias.* Domingo, 27/12: bate-volta a *Salamanca*.\n\nA Universidade de Salamanca é de 1218, uma das mais antigas da Europa. Na fachada há uma *rã* minúscula esculpida sobre uma caveira — diz a lenda que o estudante que a encontra passa nos exames. E na porta da Catedral Nova tem até um *astronauta*, esculpido numa restauração de 1992.\n\nCaça ao tesouro garantida para a Gabi. {nome}, aposta que acha a rã primeiro?",
      "pessoas": null
    },
    {
      "slug": "teaser-08-segovia",
      "kind": "teaser",
      "send_at": "2026-12-08T19:30:00-03:00",
      "body": "🏰 *Faltam 3 dias.* No caminho de volta, 29/12: *Segóvia*.\n\nO *Aqueduto* tem quase 2 mil anos e pedras encaixadas sem nenhuma argamassa. E o *Alcázar* é apontado como uma das inspirações dos castelos de conto de fadas da Disney — a Gabi vai reconhecer.\n\n🍽️ O prato da cidade é o *cochinillo* (leitão assado), cortado com a borda de um prato de tão macio. Vale reservar.\n\n{nome}, já tem foto escolhida para o fundo de tela?",
      "pessoas": null
    },
    {
      "slug": "teaser-09-checklist",
      "kind": "teaser",
      "send_at": "2026-12-09T19:30:00-03:00",
      "body": "🧳 *Faltam 2 dias — checklist da assessora:*\n\n• Passaportes de todos (e a autorização de viagem da Gabi, se for o caso)\n• Seguro-viagem e cartões avisados da viagem\n• ISIC ou libretto da Valentina (Vaticano e Coliseu)\n• Adaptador de tomada: Espanha e Itália usam os tipos C/F (Itália também o L)\n• Casacos: Madri e Roma ficam entre 3 °C e 13 °C; o Mar Menor é mais ameno; em León, perto de zero\n• Alguns euros em espécie para táxi e mercadinhos\n\n{nome}, me diz o que ainda falta que eu te ajudo a fechar.",
      "pessoas": null
    },
    {
      "slug": "teaser-10-vespera",
      "kind": "teaser",
      "send_at": "2026-12-10T19:30:00-03:00",
      "body": "✈️ *Amanhã é o dia, {nome}!*\n\nNa chegada a Madri, a imigração agora registra foto e digitais na primeira entrada na Europa (sistema EES) — contem com fila e passaportes à mão. Crianças menores de 12 anos não deixam digitais.\n\n😴 Contra o jet lag: dormir no avião, cochilo curto na chegada e sol à tarde. A partir de amanhã eu mando o roteiro de cada dia de manhã e uma prévia à noite.\n\nBoa viagem! Responde aqui quando pousarem 🛬",
      "pessoas": null
    },
    {
      "slug": "dia-11-madri",
      "kind": "daily",
      "send_at": "2026-12-11T15:00:00+01:00",
      "body": "🇪🇸 *¡Bienvenidos a Madrid, {nome}!*\n\nHoje o programa é descansar. Se der vontade de sair no fim da tarde: *chocolate com churros na San Ginés*, a dois passos da Puerta del Sol, servindo desde 1894.\n\nLembrete: espanhol janta às 21h. Hoje vale jantar cedo e dormir — amanhã a saída para Toledo é às *8h15*, já com as malas.",
      "pessoas": null
    },
    {
      "slug": "dia-12-toledo",
      "kind": "daily",
      "send_at": "2026-12-12T09:20:00+01:00",
      "body": "🏰 *Bom dia de Toledo, {nome}!*\n\nA ordem do dia: Mirador del Valle → *Catedral Primada* → Zocodover → Alcázar → almoço → estrada às *14h*.\n\nSe a manhã apertar, a Catedral é a prioridade. Procurem o *Transparente*, um altar barroco iluminado por uma abertura no teto, e os El Greco da Sacristia. Para subir ao centro, o Parking de Recaredo tem escadas rolantes.\n\nDepois: ~4h até San Pedro del Pinatar. Escurece às 17h50.",
      "pessoas": null
    },
    {
      "slug": "dia-13-cartagena",
      "kind": "daily",
      "send_at": "2026-12-13T08:30:00+01:00",
      "body": "⚓ *Hoje é Cartagena, {nome}!*\n\nA cidade tem 3 mil anos: os cartagineses a fundaram como *Qart Hadasht*, e o *Teatro Romano* ficou escondido debaixo de casas até 1988. Saída às *9h15*: domingo os museus fecham por volta das 14h.\n\n☕ Adultos: o *café asiático* (leite condensado, conhaque, Licor 43 e canela) foi inventado lá.\n\nÀ tarde, salinas de Lo Pagán, flamingos e pôr do sol na Playa de la Mota às 17h45.",
      "pessoas": null
    },
    {
      "slug": "dia-14-mar-menor",
      "kind": "daily",
      "send_at": "2026-12-14T10:00:00+01:00",
      "body": "🌊 *Dia flexível no Mar Menor, {nome}.*\n\nHoje é para completar o que ficou de domingo: Villananitos, La Puntica e, se o sol ajudar, a lama.\n\n🍚 Sugestão para o almoço: *Cabo de Palos* (~30 min), com o farol e o *arroz caldero*, o prato típico da região.\n\nO que a família decidiu? Me conta que eu atualizo o roteiro.",
      "pessoas": null
    },
    {
      "slug": "dia-15-livre",
      "kind": "daily",
      "send_at": "2026-12-15T10:00:00+01:00",
      "body": "☀️ *Dia livre, {nome}.* Duas ideias, sem compromisso:\n\n• *Murcia* (~45 min): catedral e centro decorado para o Natal — boa se o dia amanhecer nublado.\n• *Laguna Rosa de Torrevieja* (~30 min): a salina rosada fica mais bonita com sol.\n\nOu só praia e descanso — também vale. Me fala o que escolherem.",
      "pessoas": null
    },
    {
      "slug": "dia-16-santa-barbara",
      "kind": "daily",
      "send_at": "2026-12-16T10:00:00+01:00",
      "body": "🏰 *{nome}, curiosidade do dia:* em Alicante (~50 min) existe o *Castillo de Santa Bárbara*, no alto do Monte Benacantil. Um elevador escavado na rocha sobe direto da Playa del Postiguet.\n\nUma visita com o nome da Bárbara — se a família quiser passear hoje, fica a sugestão. Senão, dia livre em família.",
      "pessoas": null
    },
    {
      "slug": "dia-17-malas-roma",
      "kind": "daily",
      "send_at": "2026-12-17T18:00:00+01:00",
      "body": "🧳 *Amanhã é Roma, {nome}!*\n\nHoje à noite:\n• *Check-in online da Ryanair* — no balcão do aeroporto é cobrado\n• Bagagem de mão dentro da medida\n• Saída para o aeroporto de Alicante às *8h45* (voo às 12h)\n\nEm Roma, só táxi branco oficial do ponto do aeroporto. Responde \"ok\" quando os cartões de embarque estiverem no celular ✅",
      "pessoas": null
    },
    {
      "slug": "dia-18-roma",
      "kind": "daily",
      "send_at": "2026-12-18T16:00:00+01:00",
      "body": "🇮🇹 *Benvenuti a Roma, {nome}!*\n\nO sol se põe às *16h40* — hora perfeita para descer a pé por Prati até o *Castel Sant'Angelo*. Ele foi construído como mausoléu do imperador Adriano, e a ponte em frente tem os anjos de Bernini, iluminados à noite.\n\n🍕 No jantar: *supplì* (bolinho de arroz com mozzarella) para a Gabi e cacio e pepe para os adultos.\n\nAmanhã: Museus Vaticanos às *9h*, Corredor 2.",
      "pessoas": null
    },
    {
      "slug": "dia-19-vaticano",
      "kind": "daily",
      "send_at": "2026-12-19T08:00:00+01:00",
      "body": "🎨 *Dia do Vaticano, {nome}!*\n\n• *9h* — Viale Vaticano, *Corredor 2* (à direita da entrada principal) → balcão *Visite Guidate*\n• Voucher + *ISIC/libretto da Valentina*\n• Ombros e joelhos cobertos\n• Ykila espera na cafeteria ao lado e o reencontro é no almoço\n\nÀ tarde: Trevi → Panteão → *Piazza Navona*, que em dezembro tem o mercadinho de Natal e a *Befana*, a bruxa boa que traz presentes às crianças italianas.",
      "pessoas": null
    },
    {
      "slug": "dia-20-coliseu",
      "kind": "daily",
      "send_at": "2026-12-20T08:00:00+01:00",
      "body": "🏛️ *Hoje é Roma antiga, {nome}!*\n\n*9h30* Fórum Romano + Palatino (uma entrada só) → almoço → *13h45* Coliseu, com ingressos nominais e documentos.\n\nCuriosidade: o Palatino era o bairro dos imperadores, e é dele que vem a palavra \"palácio\".\n\nValentina: documento da tarifa reduzida à mão. Depois, gelato em Monti 🍨",
      "pessoas": null
    },
    {
      "slug": "dia-21-sao-pedro",
      "kind": "daily",
      "send_at": "2026-12-21T07:00:00+01:00",
      "body": "⛪ *Último dia em Roma, {nome}.* O dia é longo, então vai a ordem:\n\n• *Cedo* — Praça e Basílica de São Pedro (a árvore e o presépio de Natal estão na praça)\n• *Até 10h30* — check-out; malas guardadas na recepção\n• *15h* — táxi para o aeroporto · *18h05* voo para Alicante\n• À noite, o pai da Valentina busca vocês e segue para Hospital de Órbigo\n\n💤 Pijama da Gabi na bagagem de mão: ela dorme no carro. Paradas a cada 2h para o motorista.",
      "pessoas": null
    },
    {
      "slug": "dia-22-orbigo",
      "kind": "daily",
      "send_at": "2026-12-22T12:30:00+01:00",
      "body": "🌉 *Bem-vindos a Hospital de Órbigo, {nome}.* Hoje é só descanso.\n\nSe der vontade de sair no fim da tarde: a *ponte medieval* da cidade, no Caminho de Santiago. Em 1434, o cavaleiro Suero de Quiñones desafiou a duelo todo cavaleiro que quisesse atravessá-la — o famoso \"Passo Honroso\".\n\n🎟️ E hoje saiu o *El Gordo*! Alguém da família comprou décimo?",
      "pessoas": null
    },
    {
      "slug": "dia-23-neve",
      "kind": "daily",
      "send_at": "2026-12-23T08:00:00+01:00",
      "body": "❄️ *Dia de neve, {nome}?*\n\nAntes de sair (8h30):\n• Boletim da estação: Valgrande-Pajares abriu?\n• Estrada do Puerto de Pajares na DGT (podem pedir correntes)\n• Luvas, gorro, roupa impermeável, óculos e protetor\n\nPara a Gabi, trenó e boneco de neve rendem mais que aula de esqui. Se não der hoje, a reserva é dia 26. Me conta como ficou!",
      "pessoas": null
    },
    {
      "slug": "dia-24-nochebuena",
      "kind": "special",
      "send_at": "2026-12-24T17:00:00+01:00",
      "body": "🎄 *Feliz Nochebuena, {nome}!*\n\nNa Espanha a grande ceia é hoje à noite. Na mesa: turrón, polvorones e mazapán — aquele de Toledo, lembra?\n\nHoje não tem roteiro, só família. Que seja uma noite linda 💛",
      "pessoas": null
    },
    {
      "slug": "dia-25-natal",
      "kind": "special",
      "send_at": "2026-12-25T11:00:00+01:00",
      "body": "🎁 *Feliz Natal, {nome}!*\n\nQuase tudo fecha hoje na Espanha: dia de casa, família e sobremesa. Amanhã tem a data de reserva da neve ou, se ela já rolou, *Astorga* (~20 min): palácio de Gaudí e Museu do Chocolate.\n\nManda uma foto do Natal de vocês? 📸",
      "pessoas": null
    },
    {
      "slug": "dia-26-reserva",
      "kind": "daily",
      "send_at": "2026-12-26T09:00:00+01:00",
      "body": "⛷️ *{nome}, hoje é a data de reserva da neve.*\n\nSe a neve já rolou no dia 23, uma ideia leve: *Astorga*, a 20 min — Palácio Episcopal desenhado por Gaudí, catedral e o *Museo del Chocolate*, porque Astorga tem tradição chocolateira. Conferir horários de feriado.\n\nAmanhã: Salamanca, saída às *9h*.",
      "pessoas": null
    },
    {
      "slug": "dia-27-salamanca",
      "kind": "daily",
      "send_at": "2026-12-27T08:15:00+01:00",
      "body": "🐸 *Hoje é Salamanca, {nome}!* Saída às *9h* (~2h).\n\nRoteiro a pé: Plaza Mayor → Casa de las Conchas (mais de 300 conchas) → *fachada da Universidade* → Plaza de Anaya e Catedrais.\n\n🔎 Caça ao tesouro da Gabi: a *rã* sobre a caveira na fachada da Universidade e o *astronauta* na Puerta de Ramos da Catedral Nova.\n\nSe puderem, fiquem até escurecer (~18h) para ver a Plaza Mayor iluminada.",
      "pessoas": null
    },
    {
      "slug": "dia-28-inocentes",
      "kind": "daily",
      "send_at": "2026-12-28T10:00:00+01:00",
      "body": "🤡 *Cuidado hoje, {nome}:* 28/12 é o *Día de los Santos Inocentes*, o 1º de abril da Espanha. Desconfiem das notícias e das pegadinhas da família 😄\n\nDia livre e de *malas prontas*: amanhã a saída para Segóvia é às *8h*, com bagagem.",
      "pessoas": null
    },
    {
      "slug": "dia-29-segovia",
      "kind": "daily",
      "send_at": "2026-12-29T07:30:00+01:00",
      "body": "🏰 *Dia de Segóvia e Madri, {nome}!*\n\n• *8h* — saída com as malas (~3h)\n• *11h* — Aqueduto → Calle Real → Plaza Mayor\n• *13h* — almoço: *cochinillo* e ponche segoviano\n• *14h30* — Alcázar (palácio e museu; torre opcional)\n• Fim da tarde — Madri, luzes de Natal e *Cortylandia* para a Gabi\n• *20h30* — Casino Gran Vía, só adultos, com passaporte original",
      "pessoas": null
    },
    {
      "slug": "dia-30-aquario",
      "kind": "daily",
      "send_at": "2026-12-30T08:15:00+01:00",
      "body": "🐠 *Último dia inteiro, {nome}!*\n\nManhã no *Atlantis Aquarium*, no intu Xanadú — o passeio da Gabi. Se a neve não tiver rolado, no mesmo shopping fica a *Madrid SnowZone*, pista de neve coberta ⛄\n\nTarde de descanso e malas. Se ontem não deu, as luzes de Natal ficam para o fim da tarde de hoje.",
      "pessoas": null
    },
    {
      "slug": "dia-31-despedida",
      "kind": "special",
      "send_at": "2026-12-31T08:00:00+01:00",
      "body": "🍇 *Hora de voltar, {nome}.*\n\nForam 21 dias, dois países, um Natal em família e uma rã encontrada (ou não? 😄). Cheguem ao aeroporto *3h antes* do voo internacional.\n\nTradição espanhola para a virada: *12 uvas* nas 12 badaladas da meia-noite, uma por badalada. Se estiverem no ar, vale pela hora da Espanha.\n\nObrigada por viajar com a Nogária. Feliz Ano-Novo! ✨",
      "pessoas": null
    }
  ]
}
$dados$::jsonb;
  v_tenant    uuid;
  v_tenants   integer;
  v_barbara   uuid;
  v_gabriela  uuid;
  v_valentina uuid;
  v_ykila     uuid;
  v_map       jsonb;
  v_todos     uuid[];
  v_n         integer;
  -- Contatos chegam pela sessão, nunca pelo arquivo (ver cabeçalho).
  v_val_email text := nullif(lower(trim(coalesce(current_setting('nogaria.valentina_email', true), ''))), '');
  v_val_phone text := nullif(regexp_replace(coalesce(current_setting('nogaria.valentina_phone', true), ''), '\D', '', 'g'), '');
begin
  -- 1. Tenant e viagem --------------------------------------------------------
  select t.tenant_id into v_tenant from public.trips t where t.id = c_trip;

  if v_tenant is null then
    select count(distinct t.tenant_id), min(t.tenant_id::text)::uuid
      into v_tenants, v_tenant
      from public.trips t
     where exists (select 1 from public.participants p where p.trip_id = t.id and (lower(p.full_name) ~ '^b[aá]rbara' or lower(coalesce(p.nickname, '')) ~ '^b[aá]rbara$'))
       and exists (select 1 from public.participants p where p.trip_id = t.id and (lower(p.full_name) ~ '^gabriela' or lower(coalesce(p.nickname, '')) in ('gabi', 'gabriela')));

    if v_tenants = 0 then
      raise exception 'Nenhum tenant tem Bárbara e Gabriela numa viagem — não há de onde importar.';
    elsif v_tenants > 1 then
      raise exception 'Mais de um tenant tem Bárbara e Gabriela (%). Fixe o tenant antes de rodar.', v_tenants;
    end if;
  end if;

  insert into public.trips (id, tenant_id, title, destination_main, start_date, end_date, currency_base, status)
  values (c_trip, v_tenant, d->'viagem'->>'title', d->'viagem'->>'destination_main',
          (d->'viagem'->>'start_date')::date, (d->'viagem'->>'end_date')::date,
          coalesce(nullif(d->'viagem'->>'currency_base', ''), 'EUR'), d->'viagem'->>'status')
  on conflict (id) do update
     set title = excluded.title,
         destination_main = excluded.destination_main,
         start_date = excluded.start_date,
         end_date = excluded.end_date,
         currency_base = excluded.currency_base,
         updated_at = now();

  -- 2. Participantes ----------------------------------------------------------

  select p.id into v_barbara
    from public.participants p
   where p.trip_id = c_trip and (lower(p.full_name) ~ '^b[aá]rbara' or lower(coalesce(p.nickname, '')) ~ '^b[aá]rbara$')
   limit 1;

  if v_barbara is null then
    insert into public.participants (trip_id, full_name, nickname, birth_date, is_minor, relationship, passport_number, passport_expiry, visa_status, dietary_restrictions, height_cm, notes, budget_limit_usd, avatar_color, avatar_preset_id, avatar_emoji, whatsapp_phone, guardian_consent_at, guardian_consent_by, guardian_consent_version, can_manage_itinerary, can_manage_budget)
    select c_trip, p.full_name, p.nickname, p.birth_date, p.is_minor, p.relationship, p.passport_number, p.passport_expiry, p.visa_status, p.dietary_restrictions, p.height_cm, p.notes, p.budget_limit_usd, p.avatar_color, p.avatar_preset_id, p.avatar_emoji, p.whatsapp_phone, p.guardian_consent_at, p.guardian_consent_by, p.guardian_consent_version, p.can_manage_itinerary, p.can_manage_budget
      from public.participants p
      join public.trips t on t.id = p.trip_id
     where t.tenant_id = v_tenant
       and t.id <> c_trip
       and (lower(p.full_name) ~ '^b[aá]rbara' or lower(coalesce(p.nickname, '')) ~ '^b[aá]rbara$')
     order by t.start_date desc, p.created_at desc
     limit 1
    returning id into v_barbara;
  end if;
  if v_barbara is null then
    raise exception 'Bárbara não encontrada em nenhuma viagem do tenant %.', v_tenant;
  end if;
  -- Organizadora da viagem: recebe os alertas de clima/replanejamento do bot.
  update public.participants set can_manage_itinerary = true where id = v_barbara;

  select p.id into v_gabriela
    from public.participants p
   where p.trip_id = c_trip and (lower(p.full_name) ~ '^gabriela' or lower(coalesce(p.nickname, '')) in ('gabi', 'gabriela'))
   limit 1;

  if v_gabriela is null then
    insert into public.participants (trip_id, full_name, nickname, birth_date, is_minor, relationship, passport_number, passport_expiry, visa_status, dietary_restrictions, height_cm, notes, budget_limit_usd, avatar_color, avatar_preset_id, avatar_emoji, whatsapp_phone, guardian_consent_at, guardian_consent_by, guardian_consent_version, can_manage_itinerary, can_manage_budget)
    select c_trip, p.full_name, p.nickname, p.birth_date, p.is_minor, p.relationship, p.passport_number, p.passport_expiry, p.visa_status, p.dietary_restrictions, p.height_cm, p.notes, p.budget_limit_usd, p.avatar_color, p.avatar_preset_id, p.avatar_emoji, p.whatsapp_phone, p.guardian_consent_at, p.guardian_consent_by, p.guardian_consent_version, p.can_manage_itinerary, p.can_manage_budget
      from public.participants p
      join public.trips t on t.id = p.trip_id
     where t.tenant_id = v_tenant
       and t.id <> c_trip
       and (lower(p.full_name) ~ '^gabriela' or lower(coalesce(p.nickname, '')) in ('gabi', 'gabriela'))
     order by t.start_date desc, p.created_at desc
     limit 1
    returning id into v_gabriela;
  end if;
  if v_gabriela is null then
    raise exception 'Gabriela não encontrada em nenhuma viagem do tenant %.', v_tenant;
  end if;
  update public.participants
     set responsible_participant_id = v_barbara
   where id = v_gabriela and responsible_participant_id is distinct from v_barbara;

  select p.id into v_ykila
    from public.participants p
   where p.trip_id = c_trip and (lower(p.full_name) ~ '^ykila' or lower(coalesce(p.nickname, '')) = 'ykila')
   limit 1;

  if v_ykila is null then
    insert into public.participants (trip_id, full_name, nickname, birth_date, is_minor, relationship, passport_number, passport_expiry, visa_status, dietary_restrictions, height_cm, notes, budget_limit_usd, avatar_color, avatar_preset_id, avatar_emoji, whatsapp_phone, guardian_consent_at, guardian_consent_by, guardian_consent_version, can_manage_itinerary, can_manage_budget)
    select c_trip, p.full_name, p.nickname, p.birth_date, p.is_minor, p.relationship, p.passport_number, p.passport_expiry, p.visa_status, p.dietary_restrictions, p.height_cm, p.notes, p.budget_limit_usd, p.avatar_color, p.avatar_preset_id, p.avatar_emoji, p.whatsapp_phone, p.guardian_consent_at, p.guardian_consent_by, p.guardian_consent_version, p.can_manage_itinerary, p.can_manage_budget
      from public.participants p
      join public.trips t on t.id = p.trip_id
     where t.tenant_id = v_tenant
       and t.id <> c_trip
       and (lower(p.full_name) ~ '^ykila' or lower(coalesce(p.nickname, '')) = 'ykila')
     order by t.start_date desc, p.created_at desc
     limit 1
    returning id into v_ykila;
  end if;
  if v_ykila is null then
    raise notice 'Ykila não está cadastrada no tenant — cadastre pelo app para ela entrar no roteiro.';
  end if;

  select p.id into v_valentina
    from public.participants p
   where p.trip_id = c_trip and (lower(p.full_name) ~ '^valentina' or lower(coalesce(p.nickname, '')) = 'valentina')
   limit 1;

  if v_valentina is null then
    insert into public.participants (trip_id, full_name, nickname, birth_date, is_minor, relationship, passport_number, passport_expiry, visa_status, dietary_restrictions, height_cm, notes, budget_limit_usd, avatar_color, avatar_preset_id, avatar_emoji, whatsapp_phone, guardian_consent_at, guardian_consent_by, guardian_consent_version, can_manage_itinerary, can_manage_budget)
    select c_trip, p.full_name, p.nickname, p.birth_date, p.is_minor, p.relationship, p.passport_number, p.passport_expiry, p.visa_status, p.dietary_restrictions, p.height_cm, p.notes, p.budget_limit_usd, p.avatar_color, p.avatar_preset_id, p.avatar_emoji, p.whatsapp_phone, p.guardian_consent_at, p.guardian_consent_by, p.guardian_consent_version, p.can_manage_itinerary, p.can_manage_budget
      from public.participants p
      join public.trips t on t.id = p.trip_id
     where t.tenant_id = v_tenant
       and t.id <> c_trip
       and (lower(p.full_name) ~ '^valentina' or lower(coalesce(p.nickname, '')) = 'valentina')
     order by t.start_date desc, p.created_at desc
     limit 1
    returning id into v_valentina;
  end if;
  if v_valentina is null then
    insert into public.participants (trip_id, full_name, nickname, birth_date, is_minor, relationship, whatsapp_phone, notes)
    values (c_trip, d->'valentina'->>'full_name', d->'valentina'->>'nickname',
            (d->'valentina'->>'birth_date_provisoria')::date, false, d->'valentina'->>'relationship',
            v_val_phone, 'Data de nascimento provisória (campo obrigatório) — corrigir.')
    returning id into v_valentina;
  elsif v_val_phone is not null then
    update public.participants set whatsapp_phone = v_val_phone where id = v_valentina;
  end if;
  if v_val_phone is null then
    raise notice 'WhatsApp da Valentina não informado na sessão — preencher em Participantes.';
  end if;

  v_map := jsonb_strip_nulls(jsonb_build_object(
    'barbara', v_barbara, 'gabriela', v_gabriela, 'valentina', v_valentina, 'ykila', v_ykila));
  select coalesce(array_agg(p.id order by p.created_at), '{}') into v_todos
    from public.participants p where p.trip_id = c_trip;

  -- 3. Convite da Valentina para o app ----------------------------------------
  if v_val_email is null then
    raise notice 'E-mail da Valentina não informado na sessão — convidar em Conta → Equipe.';
  else
    insert into public.tenant_invites (tenant_id, email, role)
    select v_tenant, v_val_email, 'participant'
     where not exists (
             select 1 from public.tenant_invites i
              where i.tenant_id = v_tenant and lower(i.email) = v_val_email)
       and not exists (
             select 1 from public.memberships m join public.profiles pr on pr.id = m.user_id
              where m.tenant_id = v_tenant and lower(pr.email) = v_val_email);
  end if;

  -- 4. Roteiro ----------------------------------------------------------------
  delete from public.itinerary_items where trip_id = c_trip;

  insert into public.itinerary_items (
    trip_id, date, time_start, time_end, city, title, category, description, location, notes, plan_b,
    status, child_friendly, time_is_estimated, reminder_minutes_before, counts_toward_completion,
    lat, lng, participant_ids)
  select c_trip, x.date, x.time_start, x.time_end, x.city, x.title, x.category, x.description, x.location,
         x.notes, x.plan_b, x.status, x.child_friendly, x.time_is_estimated, x.reminder_minutes_before,
         x.counts_toward_completion, x.lat, x.lng,
         case when x.pessoas is null then v_todos else array(select (v_map ->> k)::uuid from jsonb_array_elements_text(x.pessoas) k where v_map ? k) end
    from jsonb_to_recordset(d->'itens') as x(
           date date, time_start time, time_end time, city text, title text, category text,
           description text, location text, notes text, plan_b text, status text, child_friendly boolean,
           time_is_estimated boolean, reminder_minutes_before integer, counts_toward_completion boolean,
           lat numeric, lng numeric, pessoas jsonb);
  get diagnostics v_n = row_count;
  raise notice 'Roteiro: % itens.', v_n;

  -- 5. Tarefas, voos e hospedagens (só o que ainda não existe) -----------------
  insert into public.tasks (trip_id, title, description, due_date, priority, category, status, assigned_to_id)
  select c_trip, x.title, x.description, x.due_date, x.priority, x.category, 'pending', (v_map ->> x.responsavel)::uuid
    from jsonb_to_recordset(d->'tarefas') as x(
           title text, description text, due_date date, priority text, category text, responsavel text)
   where not exists (select 1 from public.tasks t where t.trip_id = c_trip and t.title = x.title);
  get diagnostics v_n = row_count;
  raise notice 'Tarefas novas: %.', v_n;

  insert into public.flights (trip_id, airline, flight_number, origin_airport, destination_airport,
                              departure_time, arrival_time, booking_code, passenger_ids, status, notes)
  select c_trip, x.airline, x.flight_number, x.origin_airport, x.destination_airport,
         x.departure_time, x.arrival_time, x.booking_code, v_todos, 'booked', x.notes
    from jsonb_to_recordset(d->'voos') as x(
           airline text, flight_number text, origin_airport text, destination_airport text,
           departure_time timestamptz, arrival_time timestamptz, booking_code text, notes text)
   where not exists (
           select 1 from public.flights f
            where f.trip_id = c_trip and f.origin_airport = x.origin_airport
              and f.destination_airport = x.destination_airport and f.departure_time = x.departure_time);

  insert into public.accommodations (trip_id, name, chain, address, city, check_in, check_out,
                                     check_in_time, check_out_time, guest_ids, currency, status, is_breakfast_included, notes)
  select c_trip, x.name, x.chain, x.address, x.city, x.check_in, x.check_out,
         x.check_in_time, x.check_out_time, v_todos, coalesce(nullif(x.currency, ''), 'EUR'), x.status, x.is_breakfast_included, x.notes
    from jsonb_to_recordset(d->'hospedagens') as x(
           name text, chain text, address text, city text, check_in date, check_out date,
           check_in_time time, check_out_time time, currency text, status text, is_breakfast_included boolean, notes text)
   where not exists (select 1 from public.accommodations a where a.trip_id = c_trip and a.name = x.name);

  -- 6. Mensagens do assessor ---------------------------------------------------
  -- Mensagem dirigida a alguém que não foi resolvido fica DESLIGADA: lista de
  -- destino vazia significa "todos", e um recado pessoal não pode virar geral.
  insert into public.trip_broadcasts (tenant_id, trip_id, slug, kind, send_at, body, participant_ids, enabled)
  select v_tenant, c_trip, x.slug, x.kind, x.send_at, x.body,
         case when x.pessoas is null then '{}'::uuid[] else array(select (v_map ->> k)::uuid from jsonb_array_elements_text(x.pessoas) k where v_map ? k) end,
         x.pessoas is null or cardinality(array(select (v_map ->> k)::uuid from jsonb_array_elements_text(x.pessoas) k where v_map ? k)) > 0
    from jsonb_to_recordset(d->'mensagens') as x(slug text, kind text, send_at timestamptz, body text, pessoas jsonb)
  on conflict (trip_id, slug) do update
     set kind = excluded.kind,
         send_at = excluded.send_at,
         body = excluded.body,
         participant_ids = excluded.participant_ids,
         enabled = excluded.enabled;
  get diagnostics v_n = row_count;
  raise notice 'Mensagens programadas: %.', v_n;

  -- 7. Bot ligado, no fuso da viagem -------------------------------------------
  update public.whatsapp_configs
     set enabled = true,
         reminders_enabled = true,
         checkins_enabled = true,
         timezone = d->'viagem'->>'bot_timezone'
   where tenant_id = v_tenant;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise warning 'O tenant % não tem whatsapp_configs — configure o bot em Conta → Bot do WhatsApp.', v_tenant;
  end if;

  raise notice 'Viagem % pronta no tenant % (% participantes).', c_trip, v_tenant, cardinality(v_todos);
end
$seed$;
