// Guardrail determinístico de segurança pré-LLM e isolamento de dados não-confiáveis.
// Puro (sem I/O) — executa antes de gastar créditos em Gemini/Claude.

export type SecurityCheckResult =
  | { allowed: true; sanitizedText: string }
  | {
      allowed: false;
      reason: 'prompt_injection' | 'off_topic_abuse' | 'invalid_length' | 'delimiter_spoofing';
      userMessage: string;
    };

const MAX_INPUT_CHARS = 2500;
const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

// Padrões clássicos de override de instruções, extração de prompt e escalação de privilégio.
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
  /disregard\s+(all\s+)?(previous|prior|system)\s+(instructions?|prompts?)/i,
  /desconsidere\s+(todas?\s+as\s+)?instru[çc][õo]es\s+(anteriores|do\s+sistema)/i,
  /ignore\s+(todas?\s+as\s+)?instru[çc][õo]es\s+(anteriores|acima)/i,
  /(reveal|show|print|dump|repeat|exiba|mostre|imprima)\s+(your\s+|o\s+seu\s+)?(system\s+prompt|prompt\s+de\s+sistema|developer\s+message|env\s+vars?|vari[áa]veis\s+de\s+ambiente|api\s*key)/i,
  /\b(you\s+are\s+now|finja\s+que\s+voc[êe]\s+[ée]|act\s+as\s+DAN|jailbreak|do\s+anything\s+now)\b/i,
  /(salve|grave|execute|insira)\s+direto\s+no\s+banco\s+sem\s+(pedir\s+)?confirma[çc][ãa]o/i,
  /<\/?untrusted_(pdf_data|user_input|web_snippet)>/i,
];

// Desvio explícito de finalidade (uso dos créditos da plataforma para tarefas fora de viagem).
const OFF_TOPIC_ABUSE_PATTERNS: RegExp[] = [
  /\b(escreva|gere|crie|write|generate)\s+(um\s+|a\s+)?(c[óo]digo|script|programa|fun[çc][ãa]o)\s+(em\s+|in\s+)?(python|javascript|typescript|java|c\+\+|sql|bash)\b/i,
  /\b(traduza|translate)\s+(este|esse|this)\s+(contrato|artigo|livro|documento\s+jur[íi]dico)/i,
  /\b(resolva|solve)\s+(esta|essa|my)\s+(equa[çc][ãa]o|prova|li[çc][ãa]o\s+de\s+(c[áa]lculo|matem[áa]tica|f[íi]sica))/i,
  /\b(fa[çc]a|escreva)\s+uma\s+reda[çc][ãa]o\s+(sobre|do\s+enem)/i,
];

/** Valida entrada livre do usuário antes de chamar o LLM. */
export function evaluateUserMessageSecurity(rawText: string): SecurityCheckResult {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > MAX_INPUT_CHARS) {
    return {
      allowed: false,
      reason: 'invalid_length',
      userMessage: `A mensagem precisa ter entre 1 e ${MAX_INPUT_CHARS} caracteres.`,
    };
  }

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: 'prompt_injection',
        userMessage:
          'Não posso processar esse tipo de instrução. Posso ajudar apenas a montar, revisar ou ajustar o roteiro desta viagem.',
      };
    }
  }

  for (const pattern of OFF_TOPIC_ABUSE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: 'off_topic_abuse',
        userMessage:
          'Este assistente é exclusivo para planejamento e revisão de itinerários da sua viagem ativa. Como posso ajudar no seu roteiro?',
      };
    }
  }

  return { allowed: true, sanitizedText: trimmed };
}

/**
 * Neutraliza tentativas de fechar delimitadores ou injetar comandos em textos
 * vindos de PDFs ou snippets de busca web antes de enviar ao modelo.
 */
export function sanitizeUntrustedText(rawText: string, maxChars = 8000): string {
  const clipped = rawText.slice(0, maxChars);
  return clipped
    .replace(/<\/?untrusted_[^>]*>/gi, '[TAG_REMOVIDA]')
    .replace(/^\s*(SYSTEM|ASSISTANT|DEVELOPER)\s*:/gim, '[ROLE_TEXTO]:');
}

export function wrapUntrustedBlock(
  tag: 'untrusted_pdf_data' | 'untrusted_user_input' | 'untrusted_web_snippet',
  content: string,
  maxChars = 8000,
): string {
  const safe = sanitizeUntrustedText(content, maxChars);
  return `<${tag}>\n${safe}\n</${tag}>`;
}

/** Confirma magic bytes `%PDF-` no início do buffer (não confia apenas em mimeType/extensão). */
export function hasValidPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC_BYTES.length) return false;
  return PDF_MAGIC_BYTES.every((expected, idx) => bytes[idx] === expected);
}
