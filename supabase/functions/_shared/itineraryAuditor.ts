// Auditor determinístico puro para itinerários extraídos de PDF ou gerados por IA.
// Identifica lacunas, conflitos com itens confirmados, elegibilidade de menores
// e dias sem atividades, gerando GrillingFindings que exigem autorização explícita.

import type {
  GrillingFinding,
  ItineraryDraftItem,
  PdfExtractedItem,
  PdfExtractedItinerary,
} from './itineraryPlannerSchemas.ts';

export interface AuditTripInput {
  start_date: string;
  end_date: string;
  destination_main: string;
}

export interface AuditParticipantInput {
  id: string;
  full_name: string;
  nickname?: string | null;
  is_minor: boolean;
  height_cm?: number | null;
}

export interface ExistingItineraryItemInput {
  id: string;
  date: string;
  time_start: string;
  time_end?: string | null;
  title: string;
  status: string;
}

export interface AuditResult {
  findings: GrillingFinding[];
  draftItems: ItineraryDraftItem[];
  emptyDates: string[];
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function enumerateTripDates(startIso: string, endIso: string): string[] {
  const dates: string[] = [];
  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return dates;

  for (let d = new Date(start); d <= end && dates.length < 45; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function checkItemMissingFields(item: PdfExtractedItem, index: number): GrillingFinding | null {
  if (item.missing_fields.length === 0) return null;
  const labels = item.missing_fields.join(', ');
  return {
    finding_id: `missing-${index}-${item.ref_id}`,
    kind: 'missing_data',
    severity: !item.date || !item.time_start ? 'critical' : 'warning',
    affected_item_ref: item.ref_id,
    question_to_user: `O item "${item.title}" veio no PDF sem: ${labels}. Qual data/horário ou cidade devemos considerar?`,
    proposed_action: 'modify',
    rationale: 'Evitamos inventar horários ou datas não informados no PDF para não gerar compromissos irreais.',
    evidence_urls: [],
    requires_authorization: true,
    user_decision: 'pending',
  };
}

function checkOutOfRangeDate(item: PdfExtractedItem, trip: AuditTripInput, index: number): GrillingFinding | null {
  if (!item.date) return null;
  if (item.date >= trip.start_date && item.date <= trip.end_date) return null;
  return {
    finding_id: `range-${index}-${item.ref_id}`,
    kind: 'schedule_conflict',
    severity: 'critical',
    affected_item_ref: item.ref_id,
    question_to_user: `"${item.title}" está marcado para ${item.date}, fora do período da viagem (${trip.start_date} a ${trip.end_date}). Deseja ajustar a data ou remover?`,
    proposed_action: 'remove',
    rationale: `O banco bloqueia itens fora de ${trip.start_date}..${trip.end_date}.`,
    evidence_urls: [],
    requires_authorization: true,
    user_decision: 'pending',
  };
}

function checkConfirmedConflict(
  item: PdfExtractedItem,
  existing: ExistingItineraryItemInput[],
  index: number,
): GrillingFinding | null {
  if (!item.date || !item.time_start) return null;
  const itemStart = toMinutes(item.time_start);
  const itemEnd = item.time_end ? toMinutes(item.time_end) : itemStart + 60;

  const conflict = existing.find(ex => {
    if (ex.date !== item.date || ex.status !== 'confirmed') return false;
    const exStart = toMinutes(ex.time_start);
    const exEnd = ex.time_end ? toMinutes(ex.time_end) : exStart + 60;
    return itemStart < exEnd && itemEnd > exStart;
  });

  if (!conflict) return null;
  return {
    finding_id: `conflict-${index}-${item.ref_id}`,
    kind: 'schedule_conflict',
    severity: 'critical',
    affected_item_ref: item.ref_id,
    question_to_user: `"${item.title}" (${item.date} às ${item.time_start}) conflita com o item já confirmado "${conflict.title}" (${conflict.time_start.slice(0, 5)}). Devemos reagendar ou manter opcional?`,
    proposed_action: 'modify',
    rationale: 'Itens confirmados existentes não são sobrescritos automaticamente.',
    evidence_urls: [],
    requires_authorization: true,
    user_decision: 'pending',
  };
}

function checkMinorHeightEligibility(
  item: PdfExtractedItem,
  participants: AuditParticipantInput[],
  index: number,
): GrillingFinding | null {
  if (!item.min_height_cm) return null;
  const restricted = participants.filter(
    p => p.is_minor && typeof p.height_cm === 'number' && p.height_cm < item.min_height_cm!,
  );
  if (restricted.length === 0) return null;

  const names = restricted.map(p => p.nickname || p.full_name).join(', ');
  return {
    finding_id: `height-${index}-${item.ref_id}`,
    kind: 'eligibility_risk',
    severity: 'warning',
    affected_item_ref: item.ref_id,
    question_to_user: `"${item.title}" exige altura mínima de ${item.min_height_cm} cm, acima da altura de ${names}. Deseja incluir mesmo assim (com Child Switch) ou substituir?`,
    proposed_action: 'modify',
    rationale: 'Restrição física para participantes menores cadastrados na viagem.',
    evidence_urls: [],
    requires_authorization: true,
    user_decision: 'pending',
  };
}

function toDraftFromPdfItem(
  item: PdfExtractedItem,
  trip: AuditTripInput,
  participantIds: string[],
): ItineraryDraftItem | null {
  if (!item.date || !item.time_start) return null;
  if (item.date < trip.start_date || item.date > trip.end_date) return null;

  return {
    draft_id: item.ref_id,
    date: item.date,
    time_start: item.time_start,
    time_end: item.time_end ?? undefined,
    city: item.city ?? trip.destination_main,
    title: item.title,
    category: item.category,
    location: item.location ?? undefined,
    participant_ids: participantIds,
    status: 'planned',
    min_height_cm: item.min_height_cm ?? undefined,
    child_friendly: true,
    notes: item.notes ?? undefined,
    time_is_estimated: false,
    provenance: 'pdf',
    source_urls: [],
  };
}

/**
 * Audita o JSON extraído de um PDF contra a viagem ativa, participantes e itens
 * confirmados existentes. Nunca inventa horários para itens incompletos.
 */
export function auditPdfItinerary(input: {
  trip: AuditTripInput;
  participants: AuditParticipantInput[];
  existingItems: ExistingItineraryItemInput[];
  extracted: PdfExtractedItinerary;
}): AuditResult {
  const { trip, participants, existingItems, extracted } = input;
  const findings: GrillingFinding[] = [];
  const draftItems: ItineraryDraftItem[] = [];
  const allParticipantIds = participants.map(p => p.id);

  extracted.items.forEach((item, idx) => {
    const missing = checkItemMissingFields(item, idx);
    if (missing) findings.push(missing);

    const outOfRange = checkOutOfRangeDate(item, trip, idx);
    if (outOfRange) findings.push(outOfRange);

    const conflict = checkConfirmedConflict(item, existingItems, idx);
    if (conflict) findings.push(conflict);

    const heightRisk = checkMinorHeightEligibility(item, participants, idx);
    if (heightRisk) findings.push(heightRisk);

    const draft = toDraftFromPdfItem(item, trip, allParticipantIds);
    if (draft) draftItems.push(draft);
  });

  const coveredDates = new Set([
    ...existingItems.map(i => i.date),
    ...draftItems.map(d => d.date),
  ]);
  const emptyDates = enumerateTripDates(trip.start_date, trip.end_date).filter(d => !coveredDates.has(d));

  if (emptyDates.length > 0) {
    findings.push({
      finding_id: 'empty-days-gap',
      kind: 'logistics_gap',
      severity: 'suggestion',
      affected_item_ref: null,
      question_to_user: `Os dias ${emptyDates.slice(0, 5).join(', ')}${emptyDates.length > 5 ? '...' : ''} estão sem atividades no PDF nem no roteiro atual. Deseja que o agente pesquise e sugira atividades para preencher esses dias?`,
      proposed_action: 'add',
      rationale: 'Preenchimento opcional apenas dos dias vazios, preservando o que já está no PDF e no roteiro.',
      evidence_urls: [],
      requires_authorization: true,
      user_decision: 'pending',
    });
  }

  return { findings, draftItems, emptyDates };
}

/** Verifica se ainda há achados pendentes que bloqueiam o commit final. */
export function hasPendingCriticalFindings(findings: GrillingFinding[]): boolean {
  return findings.some(f => f.requires_authorization && f.user_decision === 'pending');
}
