import { describe, expect, it } from 'vitest';
import { analyzeSourceViolations, collectSrcFiles } from './check-layer-boundaries.mjs';

describe('check-layer-boundaries', () => {
  it('flags types importing features or Supabase', () => {
    const violations = analyzeSourceViolations([
      {
        relPath: 'src/types/bad.ts',
        content: `import { Foo } from '../features/itinerary/Foo';\nimport type { SupabaseClient } from '@supabase/supabase-js';`,
      },
    ]);
    expect(violations).toHaveLength(2);
    expect(violations.every(v => v.rule === 'types-pure')).toBe(true);
  });

  it('flags pure domain service importing React, features, or supabaseClient', () => {
    const violations = analyzeSourceViolations([
      {
        relPath: 'src/services/pureDomain.ts',
        content: `import React from 'react';\nimport { supabase } from './supabaseClient';`,
      },
    ]);
    expect(violations.map(v => v.rule)).toContain('domain-services-pure');
    expect(violations.map(v => v.rule)).toContain('supabase-client-ratchet');
  });

  it('flags cross-feature imports outside frozen ratchet', () => {
    const violations = analyzeSourceViolations([
      {
        relPath: 'src/features/itinerary/ItineraryView.tsx',
        content: `import { Something } from '../financial/DREView';`,
      },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].rule).toBe('no-cross-feature-imports');
  });

  it('flags vendor observability SDK imports outside observability.ts', () => {
    const violations = analyzeSourceViolations([
      {
        relPath: 'src/features/auth/AuthScreen.tsx',
        content: `import * as Sentry from '@sentry/react';`,
      },
      {
        relPath: 'src/services/observability.ts',
        content: `import * as Sentry from '@sentry/react';`,
      },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].file).toBe('src/features/auth/AuthScreen.tsx');
    expect(violations[0].rule).toBe('no-vendor-error-sdk');
  });

  it('passes across the entire real src/ tree with 0 violations', () => {
    const files = collectSrcFiles(process.cwd());
    expect(files.length).toBeGreaterThan(50);
    expect(analyzeSourceViolations(files)).toEqual([]);
  });
});
