import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractTripDocumentObjectPath,
  isSafeExternalDocumentUrl,
  purgeTenantStorageObjects,
} from './storageService';

// Storage falso com estado: remover encolhe as listagens seguintes, como no
// real — páginas fixas esconderiam o bug de apagar enquanto pagina por offset.
const fakeStorage = vi.hoisted(() => {
  const buckets: Record<string, Set<string>> = {};
  const removeCalls: Array<{ bucket: string; paths: string[] }> = [];
  let failRemoveFor: string | null = null;

  function list(bucket: string, prefix: string, offset: number, limit: number) {
    const entries = new Map<string, string | null>();
    for (const path of [...(buckets[bucket] ?? [])].sort()) {
      if (!path.startsWith(`${prefix}/`)) continue;
      const [head, ...rest] = path.slice(prefix.length + 1).split('/');
      entries.set(head, rest.length > 0 ? null : `id-${path}`);
    }
    return [...entries.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(offset, offset + limit)
      .map(([name, id]) => ({ name, id }));
  }

  const client = {
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, opts: { limit: number; offset?: number }) => ({
          data: list(bucket, prefix, opts.offset ?? 0, opts.limit),
          error: null,
        }),
        remove: async (paths: string[]) => {
          removeCalls.push({ bucket, paths });
          if (failRemoveFor === bucket) return { data: null, error: { message: 'storage indisponível' } };
          for (const path of paths) buckets[bucket]?.delete(path);
          return { data: paths.map(name => ({ name })), error: null };
        },
      }),
    },
    from: () => ({
      select: () => ({
        eq: async () => ({ data: [{ id: 'trip-1' }], error: null }),
      }),
    }),
  };

  return {
    client,
    buckets,
    removeCalls,
    setFailRemoveFor(bucket: string | null) {
      failRemoveFor = bucket;
    },
  };
});

vi.mock('./supabaseClient', () => ({ supabase: fakeStorage.client }));

describe('extractTripDocumentObjectPath', () => {
  it('extrai caminho de URI storage://trip-documents/', () => {
    expect(
      extractTripDocumentObjectPath('storage://trip-documents/trip-123/1700000_voucher.pdf'),
    ).toBe('trip-123/1700000_voucher.pdf');
  });

  it('retorna null quando URI storage:// não possui caminho do objeto', () => {
    expect(extractTripDocumentObjectPath('storage://trip-documents/')).toBeNull();
  });

  it('extrai e decodifica caminho de URL pública legada do Supabase Storage', () => {
    expect(
      extractTripDocumentObjectPath(
        'https://abc.supabase.co/storage/v1/object/public/trip-documents/trip-1/meu%20voucher.pdf?download=1',
      ),
    ).toBe('trip-1/meu voucher.pdf');
  });

  it('extrai caminho de URL assinada do Supabase Storage ignorando query string', () => {
    expect(
      extractTripDocumentObjectPath(
        'https://abc.supabase.co/storage/v1/object/sign/trip-documents/trip-1/doc.png?token=xyz',
      ),
    ).toBe('trip-1/doc.png');
  });

  it('retorna null para URLs externas comuns ou buckets diferentes', () => {
    expect(extractTripDocumentObjectPath('https://example.com/voucher.pdf')).toBeNull();
    expect(
      extractTripDocumentObjectPath(
        'https://abc.supabase.co/storage/v1/object/public/other-bucket/file.pdf',
      ),
    ).toBeNull();
    expect(extractTripDocumentObjectPath('')).toBeNull();
  });
});

describe('isSafeExternalDocumentUrl', () => {
  it('aceita URLs HTTPS válidas', () => {
    expect(isSafeExternalDocumentUrl('https://airline.example.com/booking?id=123')).toBe(true);
  });

  it('aceita HTTP apenas em localhost e 127.0.0.1', () => {
    expect(isSafeExternalDocumentUrl('http://localhost:3000/doc.pdf')).toBe(true);
    expect(isSafeExternalDocumentUrl('http://127.0.0.1:54321/storage/doc.pdf')).toBe(true);
    expect(isSafeExternalDocumentUrl('http://example.com/doc.pdf')).toBe(false);
  });

  it('rejeita esquemas perigosos e URLs malformadas', () => {
    expect(isSafeExternalDocumentUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalDocumentUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeExternalDocumentUrl('not-a-url')).toBe(false);
  });
});

describe('purgeTenantStorageObjects', () => {
  beforeEach(() => {
    for (const key of Object.keys(fakeStorage.buckets)) delete fakeStorage.buckets[key];
    fakeStorage.removeCalls.length = 0;
    fakeStorage.setFailRemoveFor(null);
  });

  it('remove todos os objetos de um prefixo com mais de 100 arquivos, inclusive em subpastas', async () => {
    const tripDocs = Array.from({ length: 250 }, (_, i) => `trip-1/${String(i).padStart(3, '0')}_voucher.pdf`);
    fakeStorage.buckets['trip-documents'] = new Set([...tripDocs, 'trip-1/sub/a.pdf', 'trip-2/outro.pdf']);
    fakeStorage.buckets['trip-documents-temp'] = new Set(
      Array.from({ length: 130 }, (_, i) => `tenant-1/${i}.pdf`),
    );

    await purgeTenantStorageObjects('tenant-1');

    expect([...fakeStorage.buckets['trip-documents']]).toEqual(['trip-2/outro.pdf']);
    expect(fakeStorage.buckets['trip-documents-temp'].size).toBe(0);
    expect(fakeStorage.removeCalls.every(call => call.paths.length <= 100)).toBe(true);
  });

  it('falha num bucket não impede a limpeza do outro', async () => {
    fakeStorage.buckets['trip-documents'] = new Set(['trip-1/a.pdf']);
    fakeStorage.buckets['trip-documents-temp'] = new Set(['tenant-1/b.pdf']);
    fakeStorage.setFailRemoveFor('trip-documents-temp');

    await expect(purgeTenantStorageObjects('tenant-1')).resolves.toBeUndefined();

    expect(fakeStorage.buckets['trip-documents'].size).toBe(0);
    expect(fakeStorage.buckets['trip-documents-temp'].size).toBe(1);
  });
});
