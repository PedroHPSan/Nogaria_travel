// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ExpenseModal } from './ExpenseModal';
import type { Participant } from '../../types/database.types';

const PARTICIPANTS: Participant[] = [
  {
    id: 'p-1',
    trip_id: 'trip-eu-1',
    full_name: 'Pedro Nogueira',
    birth_date: '1990-01-01',
    age: 36,
    is_minor: false,
    relationship: 'Titular',
    budget_limit_usd: 3000,
    avatar_color: 'bg-blue-500',
  },
];

function baseProps(overrides: Partial<React.ComponentProps<typeof ExpenseModal>> = {}) {
  return {
    isOpen: true,
    onClose: vi.fn(),
    onSave: vi.fn(),
    participants: PARTICIPANTS,
    tripId: 'trip-eu-1',
    defaultExchangeRate: 5.6,
    eurExchangeRate: 6.18,
    defaultCurrency: 'EUR' as const,
    ...overrides,
  };
}

function rateInput(container: HTMLElement): HTMLInputElement {
  return container.querySelectorAll<HTMLInputElement>('input[type="number"]')[1];
}

function descriptionInput(): HTMLInputElement {
  return screen.getByPlaceholderText(/Jantar em grupo/i) as HTMLInputElement;
}

describe('ExpenseModal — cotação ao vivo depois de abrir (#126)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('atualiza a taxa quando a PTAX chega depois de abrir, sem apagar o que foi digitado', () => {
    const { container, rerender } = render(<ExpenseModal {...baseProps()} />);
    fireEvent.change(descriptionInput(), { target: { value: 'Jantar no Mercado San Miguel' } });

    rerender(<ExpenseModal {...baseProps({ eurExchangeRate: 6.35 })} />);

    expect(Number(rateInput(container).value)).toBe(6.35);
    expect(descriptionInput().value).toBe('Jantar no Mercado San Miguel');
  });

  it('mantém a taxa digitada pelo usuário quando a cotação ao vivo chega depois', () => {
    const { container, rerender } = render(<ExpenseModal {...baseProps()} />);
    fireEvent.change(rateInput(container), { target: { value: '6.5' } });

    rerender(<ExpenseModal {...baseProps({ eurExchangeRate: 6.35 })} />);

    expect(Number(rateInput(container).value)).toBe(6.5);
  });

  it('não reinicia o formulário quando a lista de participantes é recriada', () => {
    const { rerender } = render(<ExpenseModal {...baseProps()} />);
    fireEvent.change(descriptionInput(), { target: { value: 'Táxi Atocha' } });

    rerender(<ExpenseModal {...baseProps({ participants: [...PARTICIPANTS] })} />);

    expect(descriptionInput().value).toBe('Táxi Atocha');
  });

  it('na edição mantém a taxa gravada mesmo com cotação nova', () => {
    const expense = {
      id: 'e-1',
      trip_id: 'trip-eu-1',
      description: 'Museu do Prado',
      amount: 60,
      currency: 'EUR' as const,
      exchange_rate: 6.1,
      category: 'tickets' as const,
      paid_by_id: 'p-1',
      beneficiary_ids: ['p-1'],
      date: '2026-12-12',
      status: 'paid' as const,
    };
    const { container, rerender } = render(
      <ExpenseModal {...baseProps({ initialData: expense as never })} />,
    );

    rerender(<ExpenseModal {...baseProps({ initialData: expense as never, eurExchangeRate: 6.4 })} />);

    expect(Number(rateInput(container).value)).toBe(6.1);
    expect(descriptionInput().value).toBe('Museu do Prado');
  });
});
