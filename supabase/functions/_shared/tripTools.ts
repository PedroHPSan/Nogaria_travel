// Facade de tools (function calling) do bot WhatsApp e do Copiloto web.
// Args chegam do modelo — fronteira de dados externa — então cada handler
// valida os argumentos antes de consultar ou gravar no banco.

import { READ_TOOL_HANDLERS } from './tools/readTools.ts';
import { ITINERARY_WRITE_HANDLERS } from './tools/itineraryWriteTools.ts';
import { DOCUMENT_AND_FINANCE_HANDLERS } from './tools/documentAndFinanceTools.ts';
import { FINANCE_AND_PLACES_HANDLERS } from './tools/financeAndPlacesTools.ts';
import type { ToolContext, ToolHandler } from './tools/types.ts';

export { TOOL_DECLARATIONS } from './tools/declarations.ts';
export { resolveMatch } from './tools/entityResolution.ts';
export { assertCanManageItinerary, resolveRescheduleTarget } from './tools/itineraryWriteTools.ts';
export type { ItineraryItemRow, ToolContext } from './tools/types.ts';

const TOOL_HANDLERS: Record<string, ToolHandler> = {
  ...READ_TOOL_HANDLERS,
  ...ITINERARY_WRITE_HANDLERS,
  ...DOCUMENT_AND_FINANCE_HANDLERS,
  ...FINANCE_AND_PLACES_HANDLERS,
};

export function createToolExecutor(ctx: ToolContext): (name: string, args: Record<string, unknown>) => Promise<unknown> {
  return async (name, args) => {
    const handler = TOOL_HANDLERS[name];
    if (!handler) throw new Error(`Ferramenta desconhecida: ${name}`);
    return handler(ctx, args);
  };
}
