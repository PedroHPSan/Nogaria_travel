import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMigrationsFromDir, validateMigrationFiles } from './check-migrations.mjs';

describe('check-migrations', () => {
  it('accepts grandfathered baseline followed by strictly increasing 14-digit SQL migrations', () => {
    const errors = validateMigrationFiles([
      { name: '20260725_initial_schema.sql', content: 'create table t();' },
      { name: '20260726131559_fix.sql', content: 'alter table t add column c text;' },
    ]);
    expect(errors).toEqual([]);
  });

  it('rejects malformed names, empty SQL, and duplicate/non-increasing timestamps', () => {
    const errors = validateMigrationFiles([
      { name: '20260725_initial_schema.sql', content: 'create table t();' },
      { name: '20260801_bad_8_digits.sql', content: 'select 1;' },
      { name: '20260901120000_empty.sql', content: '   ' },
      { name: '20260901120000_dup_a.sql', content: 'select 1;' },
      { name: '20260901120000_dup_b.sql', content: 'select 1;' },
    ]);
    expect(errors.length).toBe(3);
  });

  it('validates the real supabase/migrations directory cleanly', () => {
    const files = loadMigrationsFromDir(path.join(process.cwd(), 'supabase', 'migrations'));
    expect(files.length).toBeGreaterThanOrEqual(30);
    expect(validateMigrationFiles(files)).toEqual([]);
  });
});
