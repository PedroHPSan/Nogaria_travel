import { describe, expect, it } from 'vitest';
import { deriveAgeYears, evaluateTenantAiBudget } from '../aiProvider.ts';
import { applyGrillingDecisions, auditPdfItinerary, hasPendingCriticalFindings } from '../itineraryAuditor.ts';
import { parsePdfExtractedItinerary, type GrillingFinding, type ItineraryDraftItem } from '../itineraryPlannerSchemas.ts';

describe('itineraryAuditor & Governança de Orçamento', () => {
  it('detecta conflito com item confirmado, risco de altura para menor e dias vazios', () => {
    const extracted = parsePdfExtractedItinerary({
      detected_date_range: { start: '2026-10-10', end: '2026-10-12' },
      cities: ['Orlando'],
      items: [
        {
          ref_id: 'pdf-1',
          date: '2026-10-10',
          time_start: '10:00',
          time_end: '12:00',
          city: 'Orlando',
          title: 'Velocicoaster',
          category: 'park',
          min_height_cm: 130,
          missing_fields: [],
        },
        {
          ref_id: 'pdf-2',
          date: '2026-10-15', // fora do período
          time_start: '14:00',
          city: 'Orlando',
          title: 'Outlet',
          category: 'shopping',
          missing_fields: [],
        },
      ],
    });

    const result = auditPdfItinerary({
      trip: { start_date: '2026-10-10', end_date: '2026-10-12', destination_main: 'Orlando' },
      participants: [
        { id: 'p1', full_name: 'Lucas', nickname: 'Luquinhas', is_minor: true, height_cm: 112 },
      ],
      existingItems: [
        {
          id: 'ex-1',
          date: '2026-10-10',
          time_start: '09:30:00',
          time_end: '11:00:00',
          title: 'Voo Chegada MCO',
          status: 'confirmed',
        },
      ],
      extracted: extracted!,
    });

    const kinds = result.findings.map(f => f.kind);
    expect(kinds).toContain('schedule_conflict');
    expect(kinds).toContain('eligibility_risk');
    expect(kinds).toContain('logistics_gap');
    expect(result.emptyDates).toEqual(['2026-10-11', '2026-10-12']);
    // Item fora do período não entra no draftItems
    expect(result.draftItems.map(d => d.title)).toEqual(['Velocicoaster']);
  });

  it('bloqueia execução quando daily_token_limit ou monthly_budget_usd são atingidos', () => {
    const dailyBlocked = evaluateTenantAiBudget({
      dailyTokenLimit: 100_000,
      monthlyBudgetUsd: 20,
      tokensUsedToday: 100_000,
      costUsdThisMonth: 1.2,
    });
    expect(dailyBlocked.allowed).toBe(false);

    const monthlyBlocked = evaluateTenantAiBudget({
      dailyTokenLimit: 100_000,
      monthlyBudgetUsd: 20,
      tokensUsedToday: 5_000,
      costUsdThisMonth: 20.01,
    });
    expect(monthlyBlocked.allowed).toBe(false);

    const ok = evaluateTenantAiBudget({
      dailyTokenLimit: 100_000,
      monthlyBudgetUsd: 20,
      tokensUsedToday: 10_000,
      costUsdThisMonth: 2.5,
    });
    expect(ok).toEqual({
      allowed: true,
      remainingBudgetUsd: 17.5,
      remainingDailyTokens: 90_000,
    });
  });

  it('applyGrillingDecisions remove, modifica, promove missing_data, mantém crítico sem data/hora pending e retorna pendingEmptyDates', () => {
    const trip = { start_date: '2026-10-10', end_date: '2026-10-12', destination_main: 'Orlando' };
    const rawExtraction = parsePdfExtractedItinerary({
      detected_date_range: { start: '2026-10-10', end: '2026-10-12' },
      cities: ['Orlando'],
      items: [
        {
          ref_id: 'pdf-missing-ok',
          date: null,
          time_start: null,
          city: null,
          title: 'Jantar Ohana',
          category: 'restaurant',
          missing_fields: ['date', 'time_start', 'city'],
        },
        {
          ref_id: 'pdf-missing-still-incomplete',
          date: '2026-10-11',
          time_start: null,
          city: 'Orlando',
          title: 'Passeio sem horário',
          category: 'tour',
          missing_fields: ['time_start'],
        },
      ],
    });

    const draftItems: ItineraryDraftItem[] = [
      {
        draft_id: 'pdf-remove',
        date: '2026-10-10',
        time_start: '09:00',
        city: 'Orlando',
        title: 'Item para remover',
        category: 'tour',
        participant_ids: ['p1'],
        status: 'planned',
        child_friendly: true,
        time_is_estimated: false,
        provenance: 'pdf',
        source_urls: [],
      },
      {
        draft_id: 'pdf-modify',
        date: '2026-10-10',
        time_start: '14:00',
        city: 'Orlando',
        title: 'Item para ajustar',
        category: 'park',
        participant_ids: ['p1'],
        status: 'planned',
        child_friendly: true,
        time_is_estimated: false,
        provenance: 'pdf',
        source_urls: [],
      },
    ];

    const findings: GrillingFinding[] = [
      {
        finding_id: 'f-remove',
        kind: 'schedule_conflict',
        severity: 'critical',
        affected_item_ref: 'pdf-remove',
        question_to_user: 'Remover?',
        proposed_action: 'remove',
        rationale: 'Conflito',
        evidence_urls: [],
        requires_authorization: true,
        user_decision: 'pending',
      },
      {
        finding_id: 'f-modify',
        kind: 'eligibility_risk',
        severity: 'warning',
        affected_item_ref: 'pdf-modify',
        question_to_user: 'Mudar horário e tornar opcional?',
        proposed_action: 'modify',
        proposed_patch: { time_start: '16:30', status: 'optional' },
        rationale: 'Altura',
        evidence_urls: [],
        requires_authorization: true,
        user_decision: 'pending',
      },
      {
        finding_id: 'f-missing-ok',
        kind: 'missing_data',
        severity: 'critical',
        affected_item_ref: 'pdf-missing-ok',
        question_to_user: 'Qual data e hora?',
        proposed_action: 'modify',
        rationale: 'Sem data/hora',
        evidence_urls: [],
        requires_authorization: true,
        user_decision: 'pending',
      },
      {
        finding_id: 'f-missing-incomplete',
        kind: 'missing_data',
        severity: 'critical',
        affected_item_ref: 'pdf-missing-still-incomplete',
        question_to_user: 'Qual horário?',
        proposed_action: 'modify',
        rationale: 'Sem hora',
        evidence_urls: [],
        requires_authorization: true,
        user_decision: 'pending',
      },
      {
        finding_id: 'empty-days-gap',
        kind: 'logistics_gap',
        severity: 'suggestion',
        affected_item_ref: null,
        question_to_user: 'Preencher dias vazios?',
        proposed_action: 'add',
        rationale: 'Gap',
        evidence_urls: [],
        requires_authorization: true,
        user_decision: 'pending',
      },
    ];

    const applied = applyGrillingDecisions({
      findings,
      draftItems,
      rawExtraction,
      trip,
      participantIds: ['p1'],
      decisions: [
        { finding_id: 'f-remove', decision: 'approved' },
        { finding_id: 'f-modify', decision: 'approved' },
        { finding_id: 'f-missing-ok', decision: 'custom', user_note: 'Reservar para 2026-10-11 às 19:30' },
        { finding_id: 'f-missing-incomplete', decision: 'approved', user_note: 'ainda não decidi o horário' },
        { finding_id: 'empty-days-gap', decision: 'approved' },
      ],
    });

    expect(applied.draftItems.map(d => d.draft_id)).toEqual(['pdf-modify', 'pdf-missing-ok']);
    expect(applied.draftItems[0].time_start).toBe('16:30');
    expect(applied.draftItems[0].status).toBe('optional');
    expect(applied.draftItems[1]).toMatchObject({
      draft_id: 'pdf-missing-ok',
      date: '2026-10-11',
      time_start: '19:30',
      city: 'Orlando',
      title: 'Jantar Ohana',
      provenance: 'user_input',
    });

    const stillPending = applied.findings.find(f => f.finding_id === 'f-missing-incomplete');
    expect(stillPending?.user_decision).toBe('pending');
    expect(hasPendingCriticalFindings(applied.findings)).toBe(true);
    expect(applied.pendingEmptyDates).toEqual(['2026-10-12']);
  });

  it('deriveAgeYears calcula idade exata considerando aniversário e ano bissexto', () => {
    expect(deriveAgeYears('2020-10-10', '2026-10-09')).toBe(5);
    expect(deriveAgeYears('2020-10-10', '2026-10-10')).toBe(6);
    expect(deriveAgeYears('2020-02-29', '2026-02-28')).toBe(5);
    expect(deriveAgeYears('2020-02-29', '2026-03-01')).toBe(6);
    expect(deriveAgeYears('2028-01-01', '2026-10-10')).toBeNull();
    expect(deriveAgeYears('2020-02-31', '2026-10-10')).toBeNull();
  });
});
