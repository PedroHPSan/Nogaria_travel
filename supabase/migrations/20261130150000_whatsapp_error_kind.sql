-- 'error': falha ao responder uma mensagem da família (o fallback de
-- "probleminha técnico"), com o erro em payload.error. Antes disso a falha só
-- existia no log da edge function — o bot passou de 17/09 a 30/11 sem uma
-- resposta de IA e nada no banco mostrava. Fora do histórico do modelo pelo
-- mesmo motivo de digest/reminder/alert: loadHistory filtra kind = 'chat'.
alter table public.whatsapp_messages drop constraint if exists whatsapp_messages_kind_check;
alter table public.whatsapp_messages
  add constraint whatsapp_messages_kind_check
  check (kind in ('chat', 'digest', 'reminder', 'checkin', 'alert', 'budget_checkin', 'broadcast', 'error'));
