import type { GeminiToolDeclaration } from '../gemini.ts';
import { EXPENSE_CATEGORIES } from './types.ts';
import { ITINERARY_CATEGORIES, PURCHASE_STATUSES } from './financeAndPlacesTools.ts';

const CONFIRM_DESCRIPTION =
  'true só depois que a família confirmar explicitamente, numa mensagem seguinte, o resumo que você mostrou na resposta anterior. Nunca marque true na mesma mensagem que ainda não foi confirmada.';

export const TOOL_DECLARATIONS: GeminiToolDeclaration[] = [
  {
    name: 'get_itinerary',
    description: 'Lista as atividades do roteiro de uma data (AAAA-MM-DD). Se a data for omitida, usa a data de hoje.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Data no formato AAAA-MM-DD (opcional).' },
      },
    },
  },
  {
    name: 'get_tasks',
    description: 'Lista as tarefas da viagem, opcionalmente filtradas por status.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['pending', 'in_progress', 'completed'], description: 'Status da tarefa (opcional).' },
      },
    },
  },
  {
    name: 'get_balances',
    description:
      'Acerto de contas da viagem (estilo Splitwise): quanto cada participante pagou, quanto consumiu e as transferências mínimas para zerar as dívidas, na moeda base da viagem e em R$ (valor congelado no dia de cada despesa). Use para "quem deve pra quem", "quanto eu devo", "fecha as contas".',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_flight_info',
    description:
      'Retorna os voos da viagem com horários locais (saída no fuso da origem e chegada no fuso do destino, já convertidos — não converta novamente), trechos, terminais, passageiros e localizadores. Por padrão retorna apenas voos próximos/futuros.',
    parameters: {
      type: 'object',
      properties: {
        include_past: {
          type: 'boolean',
          description: 'Por padrão retorna voos próximos/futuros; passe true apenas se pedirem voos passados.',
        },
      },
    },
  },
  {
    name: 'get_accommodation_info',
    description:
      'Lista as hospedagens/hotéis da viagem (nome, cidade, endereço, check-in/out, código de reserva e hóspedes). Opcionalmente filtre por data (AAAA-MM-DD) ou cidade.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Data no formato AAAA-MM-DD para filtrar hospedagem ativa nesse dia (opcional).' },
        city: { type: 'string', description: 'Cidade para filtrar hospedagens (opcional).' },
      },
    },
  },
  {
    name: 'get_directions',
    description:
      'Calcula a rota até uma atividade do roteiro ou um lugar livre (farmácia, restaurante, etc). Devolve link do Google Maps e, quando possível, tempo estimado e o horário-limite para sair. Repasse só o link e o tempo em 1-2 frases — nunca descreva o trajeto passo a passo.',
    parameters: {
      type: 'object',
      properties: {
        destination_title: { type: 'string', description: 'Nome do lugar ou título (exato/aproximado) da atividade do roteiro.' },
        date: { type: 'string', description: 'Data AAAA-MM-DD da atividade, só para desambiguar (opcional, default hoje).' },
        from: { type: 'string', description: 'Ponto de partida, se a família mencionar um (ex: "do hotel", "do Epcot"). Opcional — se omitido, a tool resolve sozinha.' },
        travel_mode: { type: 'string', enum: ['driving', 'walking', 'transit', 'bicycling'], description: 'Modo de transporte (opcional, default driving).' },
      },
      required: ['destination_title'],
    },
  },
  {
    name: 'mark_itinerary_item_done',
    description: 'Marca uma atração/atividade do roteiro como concluída para um participante (ou todos, se omitido).',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título (exato ou aproximado) da atividade.' },
        date: { type: 'string', description: 'Data AAAA-MM-DD (opcional, default hoje).' },
        participant: { type: 'string', description: 'Nome ou apelido do participante (opcional).' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Marca uma tarefa da viagem como concluída.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título (exato ou aproximado) da tarefa.' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['title'],
    },
  },
  {
    name: 'reschedule_itinerary_item',
    description:
      'Move uma atividade do roteiro para outra data/horário, ou atrasa/adianta em X minutos. SEMPRE chame primeiro sem confirm — a tool devolve um resumo da mudança (e avisa de conflito de horário, se houver) para você mostrar à família antes de aplicar. Só chame de novo com confirm=true depois que a família confirmar explicitamente numa mensagem seguinte.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título (exato ou aproximado) da atividade.' },
        date: { type: 'string', description: 'Data ATUAL do item, AAAA-MM-DD (opcional, default hoje) — usada para achar o item, não o novo horário.' },
        new_date: { type: 'string', description: 'Nova data AAAA-MM-DD (opcional, se omitido mantém a data atual).' },
        new_time_start: { type: 'string', description: 'Novo horário HH:MM (opcional, se omitido mantém o horário atual).' },
        shift_minutes: { type: 'integer', description: 'Desloca o horário atual em minutos (-720 a 720). Use para "atrasamos 40 minutos" em vez de calcular você mesmo o novo horário. Não combine com new_date/new_time_start.' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['title'],
    },
  },
  {
    name: 'set_activity_reminder',
    description:
      'Define de quantos minutos de antecedência a família quer ser avisada de uma atividade do roteiro. ' +
      'Use quando pedirem algo como "me avisa 30 minutos antes do jantar" ou "avisa com 2 horas de antecedência do Magic Kingdom". ' +
      'Use minutes_before = 0 para desligar o aviso daquela atividade.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título (exato ou aproximado) da atividade.' },
        minutes_before: { type: 'integer', description: 'Antecedência do aviso, em minutos (0 a 720).' },
        date: { type: 'string', description: 'Data AAAA-MM-DD (opcional, default hoje).' },
      },
      required: ['title', 'minutes_before'],
    },
  },
  {
    name: 'confirm_itinerary_outcome',
    description:
      'Registra se uma atividade do roteiro realmente aconteceu ou não. Use ao responder um check-in do bot ("essas atividades já passaram do horário — rolou?") ou quando a família mencionar espontaneamente que algo não rolou. outcome="done" marca como concluída (equivale a mark_itinerary_item_done); outcome="skipped" guarda no banco de atividades não realizadas, pra reencaixar depois com reschedule_itinerary_item ou tirar de vez com cancel_itinerary_item. Não precisa de confirmação em duas etapas — a família já está respondendo a uma pergunta direta.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título (exato ou aproximado) da atividade.' },
        date: { type: 'string', description: 'Data AAAA-MM-DD (opcional, default hoje).' },
        outcome: { type: 'string', enum: ['done', 'skipped'], description: 'O que de fato aconteceu com a atividade.' },
        note: { type: 'string', description: 'Motivo ou observação, se a família contar (ex: "fila enorme", "atração fechada"). Opcional.' },
      },
      required: ['title', 'outcome'],
    },
  },
  {
    name: 'list_unfulfilled_activities',
    description:
      'Lista as atividades do roteiro que a família confirmou que não rolaram (banco de atividades não realizadas), aguardando reencaixe ou cancelamento. Use quando perguntarem "o que ficou pendente" ou pra sugerir o que reencaixar num horário livre.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'cancel_itinerary_item',
    description:
      'Cancela definitivamente uma atividade do roteiro — a família decidiu não fazer, não vai reencaixar. Diferente de reschedule_itinerary_item: a atividade sai do banco de pendências pra sempre, não fica esperando um novo horário. SEMPRE chame primeiro sem confirm — a tool devolve um resumo pra você mostrar à família antes de aplicar. Só chame de novo com confirm=true depois que a família confirmar explicitamente numa mensagem seguinte.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título (exato ou aproximado) da atividade.' },
        date: { type: 'string', description: 'Data AAAA-MM-DD (opcional, default hoje).' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['title'],
    },
  },
  {
    name: 'create_flight_from_document',
    description:
      'Grava no roteiro o voo que o bot extraiu de uma foto/PDF de confirmação enviada pela família. O bot já mostrou o resumo do voo na mensagem anterior; chame com confirm=true SOMENTE quando a família confirmar explicitamente esse resumo ("sim", "pode gravar", "isso"). Se pedirem correção, não chame — peça pra mandar o documento de novo ou ajustar no app. Sem documento prévio não há o que gravar.',
    parameters: {
      type: 'object',
      properties: { confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION } },
      required: ['confirm'],
    },
  },
  {
    name: 'create_accommodation_from_document',
    description:
      'Grava a hospedagem que o bot extraiu de uma foto/PDF de voucher enviada pela família. Mesma regra do voo: só com confirm=true depois da família confirmar explicitamente o resumo mostrado na mensagem anterior.',
    parameters: {
      type: 'object',
      properties: { confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION } },
      required: ['confirm'],
    },
  },
  {
    name: 'save_trip_idea',
    description:
      'Salva uma ideia de negócio ou de viagem que o participante compartilhou, para a sessão de brainstorming da família. ' +
      'Use sempre que alguém mandar uma ideia, insight ou sugestão espontânea (ex: "ideia de negócio: ...", "e se a gente...", "seria legal fazer...").',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'O texto da ideia, resumido de forma clara.' },
        category: { type: 'string', enum: ['negocio', 'viagem', 'outro'], description: 'Categoria da ideia (opcional).' },
      },
      required: ['content'],
    },
  },
  {
    name: 'list_trip_ideas',
    description: 'Lista as últimas ideias já registradas na sessão de brainstorming da viagem.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['negocio', 'viagem', 'outro'], description: 'Filtrar por categoria (opcional).' },
      },
    },
  },
  {
    name: 'web_search',
    description:
      'Busca informação atual na internet (clima, eventos, horário de funcionamento, notícias, preços de referência). ' +
      'Use só quando a pergunta não puder ser respondida com os dados da viagem no banco. Responda com um resumo curto, nunca cole a busca inteira.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'O que buscar, em linguagem natural.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_day_conditions',
    description:
      'Consulta clima, horário de funcionamento do parque predominante do dia e atrações do roteiro sinaladas como fechadas/em manutenção, para embasar uma decisão de replanejamento. ' +
      'Use ANTES de sugerir empurrar, trocar ou mover um dia.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Data no formato AAAA-MM-DD (opcional, default hoje).' },
      },
    },
  },
  {
    name: 'add_expense',
    description:
      'Registra um gasto da viagem assim que ele acontece — pagamento no restaurante, ingresso, transporte, compra, etc. ' +
      'Ação de organizador: só participantes autorizados a controlar o orçamento podem usar. ' +
      'SEMPRE chame primeiro sem confirm — a tool devolve um resumo (valor, categoria, quem pagou) para você mostrar à família antes de gravar. ' +
      'Só chame de novo com confirm=true depois que a família confirmar explicitamente numa mensagem seguinte.',
    parameters: {
      type: 'object',
      properties: {
        description: { type: 'string', description: 'O que foi o gasto (ex: "Jantar no Be Our Guest").' },
        amount: { type: 'number', description: 'Valor do gasto, sempre positivo, na moeda de `currency`.' },
        currency: {
          type: 'string',
          enum: ['USD', 'EUR', 'BRL'],
          description: 'Moeda do valor informado (opcional; o padrão é a moeda base da viagem — USD, EUR ou BRL).',
        },
        category: {
          type: 'string',
          enum: [...EXPENSE_CATEGORIES],
          description: 'Categoria do gasto (opcional, default other).',
        },
        date: { type: 'string', description: 'Data AAAA-MM-DD do gasto (opcional, default hoje).' },
        paid_by: { type: 'string', description: 'Nome ou apelido de quem pagou (opcional — default quem está mandando a mensagem).' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['description', 'amount'],
    },
  },
  {
    name: 'replan_day',
    description:
      'Replaneja um DIA INTEIRO do roteiro (não um item — para mover só uma atividade use reschedule_itinerary_item). ' +
      'operation=shift: empurra/adianta todas as atividades do dia em X minutos (shift_minutes). ' +
      'operation=swap: troca a data entre dois dias, mantendo o horário de cada atividade (other_date). ' +
      'operation=move: move todas as atividades de um dia para outra data, mantendo o horário (new_date). ' +
      'Ação de organizador: só participantes autorizados a gerenciar o roteiro podem usar. ' +
      'SEMPRE chame primeiro sem confirm — a tool devolve um resumo com o número de mudanças e avisos (conflito, item com reserva confirmada, parque fechado). ' +
      'Só chame de novo com confirm=true depois que a família confirmar explicitamente numa mensagem seguinte.',
    parameters: {
      type: 'object',
      properties: {
        operation: { type: 'string', enum: ['shift', 'swap', 'move'], description: 'Tipo de replanejamento.' },
        date: { type: 'string', description: 'Data do dia de origem, AAAA-MM-DD (opcional, default hoje).' },
        shift_minutes: { type: 'integer', description: 'Só para operation=shift: desloca o dia em minutos (-720 a 720).' },
        from_time: { type: 'string', description: 'Só para operation=shift: HH:MM a partir do qual empurrar (opcional — omitido empurra o dia todo).' },
        other_date: { type: 'string', description: 'Só para operation=swap: a outra data envolvida na troca, AAAA-MM-DD.' },
        new_date: { type: 'string', description: 'Só para operation=move: data de destino, AAAA-MM-DD.' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['operation'],
    },
  },
  {
    name: 'get_purchase_status',
    description:
      'Consulta a lista de compras da viagem (purchase_items) e o saldo atual dos gift cards das lojas (gift_cards). ' +
      'Use quando perguntarem sobre itens para comprar, status de encomendas ou saldo de gift card.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Termo de busca opcional (produto, marca ou loja).' },
        status: {
          type: 'string',
          enum: [...PURCHASE_STATUSES],
          description: 'Filtrar pelo status do item de compra (opcional).',
        },
      },
    },
  },
  {
    name: 'get_budget_summary',
    description:
      'Resume o orçamento da viagem: meta total dos participantes (budget_limit_usd), total pago em USD e BRL, total pendente em USD, saldo restante e quebra por categoria.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: [...EXPENSE_CATEGORIES],
          description: 'Filtrar resumo por uma categoria específica de gasto (opcional).',
        },
      },
    },
  },
  {
    name: 'suggest_gap_activities',
    description:
      'Encontra janelas livres (>= 90 minutos) no roteiro de um dia e sugere 2–3 lugares próximos via Google Places com tempo de deslocamento (ou busca na web se o Places não estiver disponível).',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Data no formato AAAA-MM-DD (opcional, default hoje).' },
        after_time: { type: 'string', description: 'Horário mínimo HH:MM para a janela livre (opcional).' },
        before_time: { type: 'string', description: 'Horário máximo HH:MM para a janela livre (opcional).' },
        category_hint: {
          type: 'string',
          description: 'Tipo de sugestão desejada, ex.: restaurant, shopping, park, tour (opcional).',
        },
      },
    },
  },
  {
    name: 'add_itinerary_item',
    description:
      'Adiciona uma nova atividade ao roteiro da viagem. ' +
      'Ação de organizador: só participantes autorizados a gerenciar o roteiro podem usar. ' +
      'SEMPRE chame primeiro sem confirm — a tool valida a data, verifica conflitos de horário e devolve um resumo em "preview" para a família confirmar antes de gravar. ' +
      'Só chame de novo com confirm=true depois que a família confirmar explicitamente numa mensagem seguinte.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Data da atividade no formato AAAA-MM-DD.' },
        time_start: { type: 'string', description: 'Horário de início no formato HH:MM.' },
        title: { type: 'string', description: 'Nome/título da atividade.' },
        time_end: { type: 'string', description: 'Horário de término no formato HH:MM (opcional).' },
        category: {
          type: 'string',
          enum: [...ITINERARY_CATEGORIES],
          description: 'Categoria da atividade (opcional, default tour).',
        },
        location: { type: 'string', description: 'Endereço ou nome do local (opcional).' },
        city: { type: 'string', description: 'Cidade da atividade (opcional).' },
        notes: { type: 'string', description: 'Observações úteis (opcional).' },
        confirm: { type: 'boolean', description: CONFIRM_DESCRIPTION },
      },
      required: ['date', 'time_start', 'title'],
    },
  },
];
