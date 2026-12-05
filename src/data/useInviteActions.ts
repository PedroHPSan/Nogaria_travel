import { z } from 'zod';
import { supabase } from '../services/supabaseClient';

const UserRoleSchema = z.enum(['admin', 'organizer', 'participant', 'viewer', 'developer']);
const UuidSchema = z.string().uuid();

export const TeamMemberSchema = z.object({
  user_id: z.string(),
  role: UserRoleSchema,
  profiles: z
    .object({
      full_name: z.string().nullable().optional(),
      email: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type TeamMember = z.infer<typeof TeamMemberSchema>;

export const PendingTenantInviteSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: UserRoleSchema,
  created_at: z.string(),
  invite_token: z.string(),
  expires_at: z.string().nullable().optional(),
});
export type PendingTenantInvite = z.infer<typeof PendingTenantInviteSchema>;

export const MyPendingInviteSchema = z.object({
  id: z.string().optional(),
  tenant_id: z.string().optional(),
  tenant_name: z.string(),
  email: z.string().optional(),
  role: UserRoleSchema,
  invite_token: z.string(),
  expires_at: z.string().nullable().optional(),
  created_at: z.string().optional(),
});
export type MyPendingInvite = z.infer<typeof MyPendingInviteSchema>;

const AcceptInviteObjectSchema = z.object({
  tenant_id: z.string(),
  role: UserRoleSchema.optional(),
  tenant_name: z.string().optional(),
  ok: z.boolean().optional(),
});

const AcceptInviteResponseSchema = z.union([
  UuidSchema,
  AcceptInviteObjectSchema,
  z.array(AcceptInviteObjectSchema).min(1),
  z.null(),
  z.undefined(),
]);

const VerificationCodeObjectSchema = z.union([
  z.object({ code: z.string().min(1) }),
  z.object({ verification_code: z.string().min(1) }),
]);

const VerificationCodeResponseSchema = z.union([
  z.string().min(1),
  VerificationCodeObjectSchema,
  z.array(VerificationCodeObjectSchema).min(1),
]);

const PENDING_INVITE_KEY = 'ANTIGRAVITY_PENDING_INVITE_TOKEN';

/** Lê e persiste em sessionStorage o token `?invite=<uuid>` da URL atual, se válido. */
export function captureInviteFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const fromUrl = extractInviteToken(window.location.search);
  if (fromUrl) {
    try {
      window.sessionStorage.setItem(PENDING_INVITE_KEY, fromUrl);
    } catch {
      // sessionStorage indisponível (ex.: modo privado restrito).
    }
    return fromUrl;
  }
  try {
    const stored = window.sessionStorage.getItem(PENDING_INVITE_KEY);
    return stored ? extractInviteToken(stored) : null;
  } catch {
    return null;
  }
}

/** Limpa o token de convite da URL (`?invite=`) e do `sessionStorage`. */
export function clearPendingInviteToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Ignora falha de storage.
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('invite')) {
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }
}

/** Extrai o UUID de um link `?invite=<uuid>` ou de um token colado diretamente. */
export function extractInviteToken(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const direct = UuidSchema.safeParse(trimmed);
  if (direct.success) return direct.data;

  try {
    const parsedUrl = new URL(trimmed, 'https://placeholder.local');
    const param = parsedUrl.searchParams.get('invite')?.trim();
    const validParam = param ? UuidSchema.safeParse(param) : null;
    if (validParam?.success) return validParam.data;
  } catch {
    // Segue para fallback regex caso não seja URL válida.
  }

  const match = /[?&]invite=([0-9a-f-]{36})/i.exec(trimmed);
  if (!match) return null;
  const validated = UuidSchema.safeParse(match[1]);
  return validated.success ? validated.data : null;
}

export async function fetchTenantMembers(
  tenantId: string,
): Promise<{ data: TeamMember[]; error: string | null }> {
  const { data, error } = await supabase
    .from('memberships')
    .select('user_id, role, profiles(full_name, email)')
    .eq('tenant_id', tenantId);

  if (error) return { data: [], error: 'Não foi possível carregar os membros da equipe.' };
  const parsed = z.array(TeamMemberSchema).safeParse(data ?? []);
  if (!parsed.success) return { data: [], error: 'Formato inesperado ao carregar membros.' };
  return { data: parsed.data, error: null };
}

export async function fetchPendingTenantInvites(
  tenantId: string,
): Promise<{ data: PendingTenantInvite[]; error: string | null }> {
  const { data, error } = await supabase
    .from('tenant_invites')
    .select('id, email, role, created_at, invite_token, expires_at')
    .eq('tenant_id', tenantId)
    .is('accepted_at', null)
    .order('created_at', { ascending: false });

  if (error) return { data: [], error: 'Não foi possível carregar os convites pendentes.' };
  const parsed = z.array(PendingTenantInviteSchema).safeParse(data ?? []);
  if (!parsed.success) return { data: [], error: 'Formato inesperado nos convites pendentes.' };
  return { data: parsed.data, error: null };
}

export async function createTenantInvite(
  tenantId: string,
  email: string,
  role: z.infer<typeof UserRoleSchema>,
): Promise<{ error: string | null }> {
  const normalizedEmail = email.trim().toLowerCase();
  const { error } = await supabase.from('tenant_invites').insert({
    tenant_id: tenantId,
    email: normalizedEmail,
    role,
  });

  if (!error) return { error: null };
  if (error.code === '23505') {
    return { error: 'Essa pessoa já faz parte da equipe ou já foi convidada.' };
  }
  return { error: error.message };
}

export async function deleteTenantInvite(inviteId: string): Promise<{ error: string | null }> {
  const { error } = await supabase.from('tenant_invites').delete().eq('id', inviteId);
  return { error: error ? error.message : null };
}

export async function fetchMyPendingInvites(): Promise<{
  data: MyPendingInvite[];
  error: string | null;
}> {
  const { data, error } = await supabase.rpc('list_my_pending_invites');
  if (error) return { data: [], error: error.message };

  const parsed = z.array(MyPendingInviteSchema).safeParse(data ?? []);
  if (!parsed.success) return { data: [], error: 'Formato inesperado ao buscar convites.' };
  return { data: parsed.data, error: null };
}

export async function acceptTenantInvite(rawTokenOrUrl: string): Promise<{
  ok: boolean;
  tenantId: string | null;
  error: string | null;
}> {
  const token = extractInviteToken(rawTokenOrUrl);
  if (!token) {
    return { ok: false, tenantId: null, error: 'Código ou link de convite inválido.' };
  }

  const { data, error } = await supabase.rpc('accept_tenant_invite', { p_token: token });
  if (error) return { ok: false, tenantId: null, error: error.message };

  const parsed = AcceptInviteResponseSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, tenantId: null, error: 'Resposta inválida ao aceitar o convite.' };
  }

  const val = parsed.data;
  if (typeof val === 'string') return { ok: true, tenantId: val, error: null };
  if (Array.isArray(val)) return { ok: true, tenantId: val[0]?.tenant_id ?? null, error: null };
  if (val && typeof val === 'object') return { ok: true, tenantId: val.tenant_id, error: null };
  return { ok: true, tenantId: null, error: null };
}

function extractVerificationCode(val: z.infer<typeof VerificationCodeResponseSchema>): string {
  if (typeof val === 'string') return val;
  const item = Array.isArray(val) ? val[0] : val;
  return 'code' in item ? item.code : item.verification_code;
}

export async function generateWhatsappVerificationCode(participantId: string): Promise<{
  code: string | null;
  error: string | null;
}> {
  const idCheck = UuidSchema.safeParse(participantId);
  if (!idCheck.success) {
    return { code: null, error: 'Participante inválido para ativação do WhatsApp.' };
  }

  const { data, error } = await supabase.rpc('generate_whatsapp_verification_code', {
    p_participant_id: idCheck.data,
  });
  if (error) return { code: null, error: error.message };

  const parsed = VerificationCodeResponseSchema.safeParse(data);
  if (!parsed.success) {
    return { code: null, error: 'Resposta inválida ao gerar código de ativação.' };
  }

  return { code: extractVerificationCode(parsed.data), error: null };
}
