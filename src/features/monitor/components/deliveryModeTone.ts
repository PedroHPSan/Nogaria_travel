/** Cor do selo de modo de envio: modelo é o caminho garantido, fora da janela e retido pedem atenção. */
export function deliveryModeTone(mode: string | null): string {
  switch (mode) {
    case 'template':
      return 'border-success-500/40 text-success-400';
    case 'text_outside_window':
      return 'border-warning-500/40 text-warning-400';
    case 'held_only':
      return 'border-danger-500/40 text-danger-400';
    default:
      return 'border-ink-700 text-ink-400';
  }
}
