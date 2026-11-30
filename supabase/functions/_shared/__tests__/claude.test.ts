import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSystemBlocks, chatWithTools, ClaudeApiError, extractText, resolveClaudeModel } from '../claude.ts';
import { backupProvider, chatWithConfiguredProvider } from '../aiProvider.ts';

const okResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const errorResponse = (status: number, message = 'erro') =>
  new Response(JSON.stringify({ error: { message } }), { status, headers: { 'content-type': 'application/json' } });

const baseInput = {
  apiKey: 'k',
  model: 'claude-sonnet-5-5',
  temperature: 0.4,
  systemPrompt: 'REGRAS FIXAS\n--- CONTEXTO DE HOJE ---\nRoteiro de hoje',
  history: [],
  userText: 'o que a gente faz hoje?',
  tools: [{ name: 'get_tasks', description: 'tarefas', parameters: { type: 'object', properties: {} } }],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('claude — modelo e prompt', () => {
  it('nome desconhecido ou antigo cai no Sonnet 5.5', () => {
    expect(resolveClaudeModel('claude-haiku-4-5-20251001')).toBe('claude-sonnet-5-5');
    expect(resolveClaudeModel(null)).toBe('claude-sonnet-5-5');
    expect(resolveClaudeModel('claude-sonnet-5-5')).toBe('claude-sonnet-5-5');
  });

  it('separa o prefixo fixo (com cache) do contexto do dia', () => {
    const blocks = buildSystemBlocks(baseInput.systemPrompt);
    expect(blocks).toEqual([
      { type: 'text', text: 'REGRAS FIXAS', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: '--- CONTEXTO DE HOJE ---\nRoteiro de hoje' },
    ]);
    expect(buildSystemBlocks('sem marcador')).toHaveLength(1);
  });

  it('lê só blocos text, por tipo (thinking vazio no começo não vira resposta)', () => {
    expect(extractText([{ type: 'thinking', thinking: '' }, { type: 'text', text: ' Olá! ' }])).toBe('Olá!');
  });
});

describe('claude — chatWithTools', () => {
  it('não manda temperature e usa effort low + cache + fallback de recusa', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ content: [{ type: 'text', text: 'Hoje é Toledo!' }], stop_reason: 'end_turn' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await chatWithTools({ ...baseInput, executeTool: vi.fn() });

    expect(result.text).toBe('Hoje é Toledo!');
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body).not.toHaveProperty('temperature');
    expect(body.output_config).toEqual({ effort: 'low' });
    expect(body.cache_control).toEqual({ type: 'ephemeral' });
    expect(body.fallbacks).toBe('default');
    expect(init.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
  });

  it('devolve o turno do assistente inteiro (thinking incluso) e todos os tool_result numa mensagem', async () => {
    const assistantBlocks = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 't1', name: 'get_tasks', input: {} },
      { type: 'tool_use', id: 't2', name: 'get_tasks', input: { x: 1 } },
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse({ content: assistantBlocks, stop_reason: 'tool_use' }))
      .mockResolvedValueOnce(okResponse({ content: [{ type: 'text', text: 'Pronto.' }], stop_reason: 'end_turn' }));
    vi.stubGlobal('fetch', fetchMock);
    const executeTool = vi.fn().mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error('sem permissão'));

    const result = await chatWithTools({ ...baseInput, executeTool });

    expect(result.text).toBe('Pronto.');
    expect(result.usage.toolRounds).toBe(1);
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body);
    const [, assistant, toolResults] = secondBody.messages;
    expect(assistant).toEqual({ role: 'assistant', content: assistantBlocks });
    expect(toolResults.content).toEqual([
      { type: 'tool_result', tool_use_id: 't1', content: '{"ok":true}' },
      { type: 'tool_result', tool_use_id: 't2', is_error: true, content: 'sem permissão' },
    ]);
  });

  it('recusa (HTTP 200) vira resposta educada, sem ler o conteúdo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse({ content: [], stop_reason: 'refusal' })));
    const result = await chatWithTools({ ...baseInput, executeTool: vi.fn() });
    expect(result.text).toMatch(/não consigo ajudar/);
  });

  it('repete em 529 (sobrecarga) e desiste na hora em 400 (configuração)', async () => {
    vi.useFakeTimers();
    const overloaded = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(529))
      .mockResolvedValueOnce(okResponse({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }));
    vi.stubGlobal('fetch', overloaded);
    const pending = chatWithTools({ ...baseInput, executeTool: vi.fn() });
    await vi.runAllTimersAsync();
    expect((await pending).text).toBe('ok');
    expect(overloaded).toHaveBeenCalledTimes(2);

    const badRequest = vi.fn().mockResolvedValue(errorResponse(400, 'temperature não suportado'));
    vi.stubGlobal('fetch', badRequest);
    await expect(chatWithTools({ ...baseInput, executeTool: vi.fn() })).rejects.toBeInstanceOf(ClaudeApiError);
    expect(badRequest).toHaveBeenCalledTimes(1);
  });
});

describe('aiProvider — reserva entre provedores', () => {
  const keys = { geminiApiKey: 'g', claudeApiKey: 'c' };
  const input = {
    config: { provider: 'anthropic', model_name: 'claude-sonnet-5-5', temperature: 0.4 },
    keys,
    systemPrompt: 'x',
    history: [],
    userText: 'oi',
    tools: [],
  };

  it('reserva é o outro provedor, só se houver chave', () => {
    expect(backupProvider('anthropic', keys)?.provider).toBe('gemini');
    expect(backupProvider('gemini', keys)?.provider).toBe('anthropic');
    expect(backupProvider('anthropic', { geminiApiKey: null, claudeApiKey: 'c' })).toBeNull();
  });

  it('Claude fora do ar antes de qualquer tool: o Gemini responde e o desvio fica registrado', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('anthropic')
        ? errorResponse(401, 'chave inválida')
        : okResponse({ candidates: [{ content: { parts: [{ text: 'Resposta do Gemini' }] } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chatWithConfiguredProvider({ ...input, executeTool: vi.fn() });

    expect(result.provider).toBe('gemini');
    expect(result.text).toBe('Resposta do Gemini');
    expect(result.fallbackFrom).toMatchObject({ provider: 'anthropic' });
  });

  it('não troca de provedor depois de uma tool ter rodado (repetiria a escrita)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse({ content: [{ type: 'tool_use', id: 't1', name: 'mark', input: {} }], stop_reason: 'tool_use' }))
      .mockResolvedValue(errorResponse(400, 'quebrou depois da escrita'));
    vi.stubGlobal('fetch', fetchMock);
    const executeTool = vi.fn().mockResolvedValue({ ok: true });

    await expect(chatWithConfiguredProvider({ ...input, executeTool })).rejects.toThrow(/quebrou depois da escrita/);
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes('anthropic'))).toBe(true);
  });
});

describe('toWhatsappMarkdown', () => {
  it('troca o Markdown do modelo pela formatação do WhatsApp', async () => {
    const { toWhatsappMarkdown } = await import('../formatter.ts');
    expect(toWhatsappMarkdown('- **10:00:** visita à **Catedral**')).toBe('- *10:00:* visita à *Catedral*');
    expect(toWhatsappMarkdown('## Roteiro de hoje\n__devagar__')).toBe('*Roteiro de hoje*\n_devagar_');
    expect(toWhatsappMarkdown('*já no formato* e _itálico_')).toBe('*já no formato* e _itálico_');
  });
});
