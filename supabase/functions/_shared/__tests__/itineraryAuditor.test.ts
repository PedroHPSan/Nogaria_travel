import { describe, expect, it } from 'vitest';
import { evaluateTenantAiBudget } from '../aiProvider.ts';
import { auditPdfItinerary } from '../itineraryAuditor.ts';
import { parsePdfExtractedItinerary } from '../itineraryPlannerSchemas.ts';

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
});
