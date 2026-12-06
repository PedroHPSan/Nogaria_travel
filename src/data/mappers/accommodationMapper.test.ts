import { describe, expect, it } from 'vitest';
import { accommodationFromRow, accommodationToInsert, type AccommodationRow } from './accommodationMapper';
import type { Accommodation } from '../../types/database.types';

describe('accommodationMapper', () => {
  const mockRow: AccommodationRow = {
    id: 'acc-1',
    trip_id: 'trip-1',
    name: 'Universal Endless Summer Resort',
    chain: 'Universal',
    address: '7000 Universal Blvd',
    city: 'Orlando',
    check_in: '2026-09-06',
    check_out: '2026-09-15',
    check_in_time: '16:00',
    check_out_time: '11:00',
    confirmation_code: 'UNI123',
    guest_ids: ['p-1', 'p-2'],
    room_type: '2 Bedroom Suite',
    price_total: '1850.00',
    resort_fee_per_night: '0.00',
    parking_fee_per_night: '18.00',
    is_breakfast_included: false,
    currency: 'USD',
    status: 'confirmed',
    replacement_reason: null,
    linked_decision_id: null,
    file_url: 'https://example.com/voucher.pdf',
    distance_to_airport_km: '24.5',
    notes: 'Quarto com vista para piscina',
  };

  it('converte AccommodationRow para Accommodation', () => {
    const acc = accommodationFromRow(mockRow);
    expect(acc.id).toBe('acc-1');
    expect(acc.name).toBe('Universal Endless Summer Resort');
    expect(acc.price_total).toBe(1850);
    expect(acc.parking_fee_per_night).toBe(18);
    expect(acc.distance_to_airport_km).toBe(24.5);
    expect(acc.guest_ids).toEqual(['p-1', 'p-2']);
  });

  it('serializa Accommodation para AccommodationRow sem perda', () => {
    const acc: Accommodation = {
      id: 'acc-1',
      trip_id: 'trip-1',
      name: 'Universal Endless Summer Resort',
      address: '7000 Universal Blvd',
      city: 'Orlando',
      check_in: '2026-09-06',
      check_out: '2026-09-15',
      guest_ids: ['p-1'],
      price_total: 1850,
      is_breakfast_included: false,
      currency: 'USD',
      status: 'confirmed',
    };

    const row = accommodationToInsert(acc);
    expect(row.id).toBe('acc-1');
    expect(row.chain).toBeNull();
    expect(row.resort_fee_per_night).toBeNull();
    expect(row.purchase_date).toBeNull();
    expect(row.fx_rate_used).toBeNull();
    expect(row.amount_brl).toBeNull();
  });

  it('preserva campos de Euro e câmbio histórico da compra na ida e volta', () => {
    const euroRow: AccommodationRow = {
      ...mockRow,
      id: 'acc-eur',
      city: 'Madrid',
      price_total: '950.00',
      currency: 'EUR',
      purchase_date: '2026-08-14',
      fx_rate_used: '6.142000',
      amount_brl: '5834.90',
    };
    const domain = accommodationFromRow(euroRow);
    expect(domain.currency).toBe('EUR');
    expect(domain.purchase_date).toBe('2026-08-14');
    expect(domain.fx_rate_used).toBe(6.142);
    expect(domain.amount_brl).toBe(5834.9);

    const serialized = accommodationToInsert(domain);
    expect(serialized.currency).toBe('EUR');
    expect(serialized.purchase_date).toBe('2026-08-14');
    expect(serialized.fx_rate_used).toBe(6.142);
    expect(serialized.amount_brl).toBe(5834.9);
  });

  it('preserva a forma de pagamento e descarta valor desconhecido vindo do banco', () => {
    const domain = accommodationFromRow({ ...mockRow, payment_method: 'international_card' });
    expect(domain.payment_method).toBe('international_card');
    expect(accommodationToInsert(domain).payment_method).toBe('international_card');

    expect(accommodationFromRow({ ...mockRow, payment_method: 'boleto' }).payment_method).toBeUndefined();
    expect(accommodationToInsert(accommodationFromRow({ ...mockRow, payment_method: null })).payment_method).toBeNull();
  });
});
