import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const IMPORT_SPECIFIER_RE =
  /(?:import\s+(?:type\s+)?(?:[^'"`]+?\s+from\s+)?|export\s+(?:type\s+)?(?:[^'"`]+?\s+from\s+)?|import\s*\(\s*)['"]([^'"]+)['"]/g;

const ALLOWED_IO_SERVICES = new Set([
  'src/services/supabaseClient.ts',
  'src/services/storageService.ts',
  'src/services/observability.ts',
]);

// Legacy cross-feature ratchet: frozen existing edge(s) that predate this rule.
// Adding any new cross-feature import fails CI immediately.
const CROSS_FEATURE_RATCHET = new Set([
  'src/features/onboarding/TripWizard.tsx -> src/features/legal/legalTexts.ts',
  'src/features/auth/ConsentScreen.tsx -> src/features/legal/legalTexts.ts',
]);

// Legacy supabaseClient ratchet: frozen UI/context importers predating data-hook extraction.
const SUPABASE_CLIENT_RATCHET = new Set([
  'src/context/AuthContext.tsx',
  'src/context/TripContext.tsx',
  'src/context/useTripCurrency.ts',
  'src/components/modals/TeamModal.tsx',
  'src/components/modals/WhatsAppConfigModal.tsx',
  'src/components/modals/DataPrivacyModal.tsx',
]);

function isClientAdapterService(relPath) {
  return relPath.startsWith('src/services/') && /Client\.ts$/.test(relPath);
}

function isSupabaseAdapterAllowed(relPath) {
  return (
    relPath.startsWith('src/data/') ||
    ALLOWED_IO_SERVICES.has(relPath) ||
    isClientAdapterService(relPath) ||
    SUPABASE_CLIENT_RATCHET.has(relPath)
  );
}

function resolveRelativeTarget(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  return resolved;
}

function extractSpecifiers(content) {
  const results = [];
  const lines = content.split(/\r?\n/);
  lines.forEach((lineText, idx) => {
    IMPORT_SPECIFIER_RE.lastIndex = 0;
    let match;
    while ((match = IMPORT_SPECIFIER_RE.exec(lineText)) !== null) {
      results.push({ specifier: match[1], line: idx + 1 });
    }
  });
  return results;
}

function featureNameOf(relPath) {
  const match = /^src\/features\/([^/]+)\//.exec(relPath);
  return match ? match[1] : null;
}

function checkResolvedTarget(relPath, target, line, rawSpecifier) {
  const violations = [];

  if (relPath.startsWith('src/types/')) {
    if (
      /^src\/(services|data|features|components|context)\//.test(target) ||
      target === 'src/App' ||
      target === 'src/App.tsx'
    ) {
      violations.push({
        file: relPath,
        line,
        rule: 'types-pure',
        message: `Types module "${relPath}" must not import "${rawSpecifier}"`,
      });
    }
  }

  const isDomainService =
    relPath.startsWith('src/services/') &&
    !ALLOWED_IO_SERVICES.has(relPath) &&
    !isClientAdapterService(relPath);

  if (isDomainService) {
    if (/^src\/(data|features|components|context)\//.test(target) || /^src\/services\/supabaseClient(\.ts)?$/.test(target)) {
      violations.push({
        file: relPath,
        line,
        rule: 'domain-services-pure',
        message: `Pure domain service "${relPath}" must not import "${rawSpecifier}"`,
      });
    }
  }

  const fromFeature = featureNameOf(relPath);
  const toFeature = featureNameOf(target);
  if (fromFeature && toFeature && fromFeature !== toFeature) {
    const normalizedTarget = target.endsWith('.ts') || target.endsWith('.tsx') ? target : `${target}.ts`;
    const edgeKey = `${relPath} -> ${normalizedTarget}`;
    if (!CROSS_FEATURE_RATCHET.has(edgeKey)) {
      violations.push({
        file: relPath,
        line,
        rule: 'no-cross-feature-imports',
        message: `Cross-feature import blocked (${fromFeature} -> ${toFeature}): "${rawSpecifier}"`,
      });
    }
  }

  if (/^src\/services\/supabaseClient(\.ts)?$/.test(target) && !isSupabaseAdapterAllowed(relPath)) {
    violations.push({
      file: relPath,
      line,
      rule: 'supabase-client-ratchet',
      message: `"${relPath}" imports supabaseClient outside src/data/ or approved client adapters`,
    });
  }

  return violations;
}

function checkExternalPackage(relPath, specifier, line) {
  const violations = [];
  if (
    relPath !== 'src/services/observability.ts' &&
    (/^@sentry\//.test(specifier) || /^@datadog\//.test(specifier) || /^bugsnag/.test(specifier))
  ) {
    violations.push({
      file: relPath,
      line,
      rule: 'no-vendor-error-sdk',
      message: `Vendor observability SDK "${specifier}" may only be imported inside src/services/observability.ts`,
    });
  }

  if (relPath.startsWith('src/types/') && (specifier === 'react' || specifier.startsWith('@supabase/'))) {
    violations.push({
      file: relPath,
      line,
      rule: 'types-pure',
      message: `Types module "${relPath}" must not import "${specifier}"`,
    });
  }

  const isDomainService =
    relPath.startsWith('src/services/') &&
    !ALLOWED_IO_SERVICES.has(relPath) &&
    !isClientAdapterService(relPath);

  if (isDomainService && (specifier === 'react' || specifier === '@supabase/supabase-js')) {
    violations.push({
      file: relPath,
      line,
      rule: 'domain-services-pure',
      message: `Pure domain service "${relPath}" must not import "${specifier}"`,
    });
  }

  return violations;
}

export function analyzeSourceViolations(files) {
  const violations = [];
  for (const file of files) {
    const relPath = file.relPath.replace(/\\/g, '/');
    if (/\.(test|spec)\.(ts|tsx|js|mjs)$/.test(relPath)) continue;

    for (const { specifier, line } of extractSpecifiers(file.content)) {
      const target = resolveRelativeTarget(relPath, specifier);
      if (target) {
        violations.push(...checkResolvedTarget(relPath, target, line, specifier));
      } else {
        violations.push(...checkExternalPackage(relPath, specifier, line));
      }
    }
  }
  return violations;
}

export function collectSrcFiles(rootDir) {
  const out = [];
  const srcRoot = path.join(rootDir, 'src');
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        out.push({
          relPath: path.relative(rootDir, abs).replace(/\\/g, '/'),
          content: fs.readFileSync(abs, 'utf8'),
        });
      }
    }
  }
  if (fs.existsSync(srcRoot)) walk(srcRoot);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const rootDir = process.cwd();
  const files = collectSrcFiles(rootDir);
  const violations = analyzeSourceViolations(files);
  if (violations.length > 0) {
    for (const v of violations) {
      console.error(`[${v.rule}] ${v.file}:${v.line} — ${v.message}`);
    }
    process.exit(1);
  }
  console.log(`Layer boundary check passed (${files.length} files inspected, 0 violations).`);
}
