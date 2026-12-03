import { describe, expect, it } from 'vitest';
import { extractTripDocumentObjectPath, isSafeExternalDocumentUrl } from './storageService';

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
