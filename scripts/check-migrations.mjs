import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const LEGACY_BASELINE = '20260725_initial_schema.sql';
const MIGRATION_NAME_RE = /^(\d{14})_[a-z0-9_]+\.sql$/;

export function validateMigrationFiles(files) {
  const errors = [];
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
  let previousTimestamp = '';

  for (let i = 0; i < sorted.length; i++) {
    const file = sorted[i];
    if (!file.content || !file.content.trim()) {
      errors.push(`${file.name}: migration SQL cannot be empty.`);
      continue;
    }

    if (file.name === LEGACY_BASELINE) {
      if (i !== 0) {
        errors.push(`${file.name}: grandfathered baseline must be chronologically first.`);
      }
      previousTimestamp = '20260725000000';
      continue;
    }

    const match = MIGRATION_NAME_RE.exec(file.name);
    if (!match) {
      errors.push(
        `${file.name}: invalid filename (expected 14-digit YYYYMMDDHHMMSS_snake_case.sql).`,
      );
      continue;
    }

    const timestamp = match[1];
    if (previousTimestamp && timestamp <= previousTimestamp) {
      errors.push(`${file.name}: timestamp ${timestamp} is not strictly after ${previousTimestamp}.`);
    }
    previousTimestamp = timestamp;
  }

  return errors;
}

export function loadMigrationsFromDir(migrationsDir) {
  if (!fs.existsSync(migrationsDir)) return [];
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.sql'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(e => ({
      name: e.name,
      content: fs.readFileSync(path.join(migrationsDir, e.name), 'utf8'),
    }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const migrationsDir = path.join(process.cwd(), 'supabase', 'migrations');
  const files = loadMigrationsFromDir(migrationsDir);
  const errors = validateMigrationFiles(files);
  if (errors.length > 0) {
    for (const err of errors) console.error(`[migrations:check] ${err}`);
    process.exit(1);
  }
  console.log(`Migration ledger check passed (${files.length} SQL migrations verified).`);
}
