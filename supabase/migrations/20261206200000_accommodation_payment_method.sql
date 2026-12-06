-- Forma de pagamento da hospedagem: define se incide IOF sobre o custo real em R$.
--
-- Regra (Decreto 12.499/2025, que alterou o Regulamento do IOF — Decreto 6.306/2007):
-- 3,5% sobre o valor convertido em reais em compras internacionais com cartão de
-- crédito, débito ou pré-pago — inclusive em site estrangeiro que cobra em R$ —
-- e na compra de moeda em espécie. Pagamento em R$ a empresa no Brasil não tem IOF.
--
-- A alíquota não é gravada: vive no código (src/services/iof.ts) e é aplicada na
-- leitura. `fx_rate_used` continua sendo a cotação pura (sem IOF); `amount_brl`,
-- quando travado, já inclui o IOF da forma de pagamento escolhida.
-- Nulo = registro anterior a esta coluna, tratado como sem IOF.

alter table public.accommodations
  add column if not exists payment_method text;

alter table public.accommodations
  drop constraint if exists accommodations_payment_method_check,
  add constraint accommodations_payment_method_check
    check (payment_method is null or payment_method in ('international_card', 'debit_prepaid', 'cash', 'domestic_brl'));
