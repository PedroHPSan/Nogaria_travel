// Espelho client-side de SUPPORTED_GEMINI_MODELS/SUPPORTED_CLAUDE_MODELS
// (supabase/functions/_shared/gemini.ts e claude.ts) — não dá para importar
// direto porque as Edge Functions rodam em Deno e este arquivo em Vite/browser.
// Mudar um modelo suportado exige editar os dois lados.
export interface SupportedModelOption {
  provider: 'gemini' | 'anthropic';
  model: string;
  label: string;
}

export const SUPPORTED_MODELS: SupportedModelOption[] = [
  { provider: 'gemini', model: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (padrão — rápido e mais barato)' },
  { provider: 'anthropic', model: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (recomendado — mais confiável em ações; Gemini fica de reserva)' },
];

export function findSupportedModel(provider: string, modelName: string): SupportedModelOption | undefined {
  return SUPPORTED_MODELS.find(m => m.provider === provider && m.model === modelName);
}
