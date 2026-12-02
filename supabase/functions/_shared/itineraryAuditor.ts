// Auditor determinístico puro para itinerários extraídos de PDF ou gerados por IA.
// Identifica lacunas, conflitos com itens confirmados, elegibilidade de menores
// e dias sem atividades, gerando GrillingFindings que exigem autorização explícita.

import {
  normalizeDraftCurrency,
  sanitizeUrlList,
  type GrillingDecision,
  type GrillingFinding,
  type ItineraryDraftItem,
  type PdfExtractedItem,
  type PdfExtractedItinerary,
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

export interface GrillingDecisionInput {
  finding_id: string;
  decision: GrillingDecision;
  user_note?: string;
}

export interface ApplyGrillingDecisionsInput {
  findings: readonly GrillingFinding[];
  draftItems: readonly ItineraryDraftItem[];
  decisions: readonly GrillingDecisionInput[];
  rawExtraction?: PdfExtractedItinerary | null;
  trip: AuditTripInput;
  participantIds?: readonly string[];
  existingItemDates?: readonly string[];
  completedBlocks?: readonly string[];
}

export interface ApplyGrillingDecisionsResult {
  findings: GrillingFinding[];
  draftItems: ItineraryDraftItem[];
  pendingEmptyDates: string[];
}

const ISO_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;
const BR_DATE_RE = /\b(\d{2})\/(\d{2})\/(\d{4})\b/;
const HHMM_RE = /\b([01]?\d|2[0-3]):([0-5]\d)\b/g;

function extractDateFromNote(note?: string): string | null {
  if (!note) return null;
  const isoMatch = ISO_DATE_RE.exec(note);
  if (isoMatch) return isoMatch[1];
  const brMatch = BR_DATE_RE.exec(note);
  if (!brMatch) return null;
  const [, dd, mm, yyyy] = brMatch;
  const dt = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (dt.getUTCFullYear() !== Number(yyyy) || dt.getUTCMonth() !== Number(mm) - 1 || dt.getUTCDate() !== Number(dd)) {
    return null;
  }
  return `${yyyy}-${mm}-${dd}`;
}

function extractTimesFromNote(note?: string): { timeStart: string | null; timeEnd?: string } {
  if (!note) return { timeStart: null };
  const matches = [...note.matchAll(HHMM_RE)].map(m => `${m[1].padStart(2, '0')}:${m[2]}`);
  return { timeStart: matches[0] ?? null, timeEnd: matches[1] };
}

function upsertDraftItem(drafts: ItineraryDraftItem[], item: ItineraryDraftItem): void {
  const idx = drafts.findIndex(d => d.draft_id === item.draft_id);
  if (idx >= 0) drafts[idx] = item;
  else drafts.push(item);
}

function applyPatchToDraft(existing: ItineraryDraftItem, patch: Partial<ItineraryDraftItem>): ItineraryDraftItem {
  const merged = { ...existing, ...patch, draft_id: existing.draft_id };
  const { currency, notes } = normalizeDraftCurrency(merged.currency, merged.notes);
  return {
    ...merged,
    currency,
    notes,
    status: patch.status === 'optional' ? 'optional' : existing.status === 'optional' && !patch.status ? 'optional' : 'planned',
    source_urls: patch.source_urls ? sanitizeUrlList(patch.source_urls, 5) : existing.source_urls,
  };
}

function buildPromotedMissingItem(
  finding: GrillingFinding,
  note: string | undefined,
  existing: ItineraryDraftItem | undefined,
  rawItem: PdfExtractedItem | undefined,
  trip: AuditTripInput,
  participantIds: readonly string[],
): ItineraryDraftItem | null {
  const noteDate = extractDateFromNote(note);
  const { timeStart: noteStart, timeEnd: noteEnd } = extractTimesFromNote(note);
  const patch = finding.proposed_patch;
  const date = noteDate ?? existing?.date ?? patch?.date ?? rawItem?.date ?? null;
  const timeStart = noteStart ?? existing?.time_start ?? patch?.time_start ?? rawItem?.time_start ?? null;
  if (!date || !timeStart) return null;

  const { currency, notes } = normalizeDraftCurrency(
    patch?.currency ?? existing?.currency,
    patch?.notes ?? existing?.notes ?? rawItem?.notes ?? undefined,
  );
  return {
    draft_id: existing?.draft_id ?? rawItem?.ref_id ?? finding.affected_item_ref ?? finding.finding_id,
    date,
    time_start: timeStart.slice(0, 5),
    time_end: noteEnd ?? existing?.time_end ?? patch?.time_end ?? rawItem?.time_end ?? undefined,
    city: existing?.city ?? patch?.city ?? rawItem?.city ?? trip.destination_main,
    title: existing?.title ?? patch?.title ?? rawItem?.title ?? 'Atividade',
    category: existing?.category ?? patch?.category ?? rawItem?.category ?? 'tour',
    location: existing?.location ?? patch?.location ?? rawItem?.location ?? undefined,
    participant_ids: existing?.participant_ids ?? [...participantIds],
    estimated_cost: patch?.estimated_cost ?? existing?.estimated_cost,
    currency,
    status: patch?.status === 'optional' ? 'optional' : (existing?.status ?? 'planned'),
    min_height_cm: existing?.min_height_cm ?? patch?.min_height_cm ?? rawItem?.min_height_cm ?? undefined,
    child_friendly: existing?.child_friendly ?? patch?.child_friendly ?? true,
    notes,
    time_is_estimated: false,
    provenance: noteDate || noteStart ? 'user_input' : (existing?.provenance ?? 'pdf'),
    source_urls: existing?.source_urls ?? [],
  };
}

function resolveSingleFinding(
  finding: GrillingFinding,
  match: GrillingDecisionInput | undefined,
  drafts: ItineraryDraftItem[],
  rawByRef: Map<string, PdfExtractedItem>,
  trip: AuditTripInput,
  participantIds: readonly string[],
): GrillingFinding {
  if (!match) return finding;
  const dec = match.decision;
  const note = match.user_note ?? finding.user_note;
  const ref = finding.affected_item_ref;

  if (finding.kind === 'missing_data' && (dec === 'approved' || dec === 'custom') && ref) {
    const existing = drafts.find(d => d.draft_id === ref);
    const promoted = buildPromotedMissingItem(finding, note, existing, rawByRef.get(ref), trip, participantIds);
    if (promoted) {
      upsertDraftItem(drafts, promoted);
      return { ...finding, user_decision: dec, user_note: note };
    }
    if (finding.severity === 'critical') return { ...finding, user_decision: 'pending', user_note: note };
  }

  if (finding.proposed_action === 'remove' && dec === 'approved' && ref) {
    const filtered = drafts.filter(d => d.draft_id !== ref);
    drafts.splice(0, drafts.length, ...filtered);
  } else if (finding.proposed_action === 'modify' && dec === 'approved' && ref && finding.proposed_patch) {
    const existing = drafts.find(d => d.draft_id === ref);
    if (existing) upsertDraftItem(drafts, applyPatchToDraft(existing, finding.proposed_patch));
  } else if (finding.proposed_action === 'modify' && dec === 'custom' && ref) {
    const existing = drafts.find(d => d.draft_id === ref);
    const noteDate = extractDateFromNote(note);
    const { timeStart, timeEnd } = extractTimesFromNote(note);
    if (existing && (noteDate || timeStart)) {
      upsertDraftItem(drafts, applyPatchToDraft(existing, { ...(noteDate ? { date: noteDate } : {}), ...(timeStart ? { time_start: timeStart } : {}), ...(timeEnd ? { time_end: timeEnd } : {}) }));
    }
  }

  return { ...finding, user_decision: dec, user_note: note };
}

/** Aplica decisões do Grilling sobre achados e rascunho de forma pura e determinística. */
export function applyGrillingDecisions(input: ApplyGrillingDecisionsInput): ApplyGrillingDecisionsResult {
  const nextDrafts = input.draftItems.map(d => ({ ...d }));
  const decisionMap = new Map(input.decisions.map(d => [d.finding_id, d]));
  const rawByRef = new Map((input.rawExtraction?.items ?? []).map(i => [i.ref_id, i]));
  const participantIds = input.participantIds ?? [];

  const nextFindings = input.findings.map(f =>
    resolveSingleFinding(f, decisionMap.get(f.finding_id), nextDrafts, rawByRef, input.trip, participantIds),
  );

  const emptyGap = nextFindings.find(f => f.finding_id === 'empty-days-gap');
  const covered = new Set([
    ...(input.existingItemDates ?? []),
    ...nextDrafts.map(d => d.date),
    ...(input.completedBlocks ?? []),
  ]);
  const pendingEmptyDates =
    emptyGap?.user_decision === 'approved'
      ? enumerateTripDates(input.trip.start_date, input.trip.end_date).filter(d => !covered.has(d))
      : [];

  return { findings: nextFindings, draftItems: nextDrafts, pendingEmptyDates };
}
