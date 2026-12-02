import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { ParticipantRow } from '../tripContext.ts';
import {
  MAX_SEARCH_CANDIDATES,
  type ItineraryMatch,
  type Resolution,
  type ScoredRow,
  type TaskMatch,
} from './types.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const MAX_TITLE_LENGTH = 255;

// Limiares de entity resolution. `search_itinerary_items`/`search_tasks`
// devolvem candidatos com score de similaridade (0-1); a escrita só acontece
// quando o melhor candidato é bom o bastante E está claramente à frente do
// segundo. Empate técnico vira desambiguação, não um chute.
const MIN_DECISIVE_SCORE = 0.6;
const MIN_SCORE_MARGIN = 0.15;

/**
 * Decide entre agir e perguntar. Um único candidato fraco também vira pergunta:
 * "achei só isso, com 0.35 de similaridade" é um falso positivo esperando
 * acontecer numa tool de escrita.
 */
export function resolveMatch<T extends ScoredRow>(rows: T[]): Resolution<T> {
  if (rows.length === 0) return { kind: 'none' };
  const [best, runnerUp] = rows;
  const decisive =
    best.score >= MIN_DECISIVE_SCORE && (!runnerUp || best.score - runnerUp.score >= MIN_SCORE_MARGIN);
  return decisive ? { kind: 'one', row: best } : { kind: 'ambiguous', rows: rows.slice(0, MAX_SEARCH_CANDIDATES) };
}

export function requireString(args: Record<string, unknown>, field: string): string {
  const value = args[field];
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_TITLE_LENGTH) {
    throw new Error(`Argumento inválido: ${field} ausente ou inválido.`);
  }
  return value.trim();
}

export function optionalDate(args: Record<string, unknown>, field: string): string | null {
  const value = args[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new Error(`Argumento inválido: ${field} deve estar no formato AAAA-MM-DD.`);
  }
  return value;
}

export function optionalTime(args: Record<string, unknown>, field: string): string | null {
  const value = args[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !TIME_RE.test(value)) {
    throw new Error(`Argumento inválido: ${field} deve estar no formato HH:MM.`);
  }
  return value;
}

export function optionalString(args: Record<string, unknown>, field: string): string | null {
  const value = args[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > MAX_TITLE_LENGTH) {
    throw new Error(`Argumento inválido: ${field} inválido.`);
  }
  return value.trim();
}

export function optionalInt(args: Record<string, unknown>, field: string, min: number, max: number): number | null {
  const value = args[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Argumento inválido: ${field} deve ser um inteiro entre ${min} e ${max}.`);
  }
  return value;
}

export function requirePositiveNumber(args: Record<string, unknown>, field: string): number {
  const value = args[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Argumento inválido: ${field} deve ser um número positivo.`);
  }
  return value;
}

export function findParticipant(participants: ParticipantRow[], nameOrNick: string | null): ParticipantRow[] {
  if (!nameOrNick) return participants;
  const needle = nameOrNick.toLowerCase();
  const match = participants.filter(
    p => p.full_name.toLowerCase().includes(needle) || (p.nickname ?? '').toLowerCase().includes(needle),
  );
  if (match.length === 0) throw new Error(`Participante "${nameOrNick}" não encontrado na viagem.`);
  return match;
}

export function findParticipantByPhone(participants: ParticipantRow[], phone: string): ParticipantRow | null {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  return participants.find(p => (p.whatsapp_phone ?? '').replace(/\D/g, '') === digits) ?? null;
}

/**
 * Busca ranqueada no roteiro via RPC `search_itinerary_items`, que normaliza
 * acento e tolera erro de digitação (unaccent + trigrama). Substitui o
 * `ilike '%texto%'`, que não casava "montanha russa" com "Montanha-Russa".
 */
export async function searchItinerary(
  supabase: SupabaseClient,
  tripId: string,
  query: string,
  date: string | null,
): Promise<ItineraryMatch[]> {
  const { data, error } = await supabase.rpc('search_itinerary_items', {
    p_trip_id: tripId,
    p_query: query,
    p_date: date,
    p_limit: MAX_SEARCH_CANDIDATES,
  });
  if (error) throw new Error(`Erro ao consultar roteiro: ${error.message}`);
  return (data ?? []) as ItineraryMatch[];
}

/** Mesma busca ranqueada, sobre tarefas ainda abertas. */
export async function searchTasks(supabase: SupabaseClient, tripId: string, query: string): Promise<TaskMatch[]> {
  const { data, error } = await supabase.rpc('search_tasks', {
    p_trip_id: tripId,
    p_query: query,
    p_statuses: ['pending', 'in_progress'],
    p_limit: MAX_SEARCH_CANDIDATES,
  });
  if (error) throw new Error(`Erro ao consultar tarefas: ${error.message}`);
  return (data ?? []) as TaskMatch[];
}

export type ItineraryLookupResult =
  | { kind: 'found'; item: ItineraryMatch }
  | { kind: 'early'; response: unknown };

export async function resolveItineraryTarget(
  supabase: SupabaseClient,
  tripId: string,
  title: string,
  date: string,
): Promise<ItineraryLookupResult> {
  const items = await searchItinerary(supabase, tripId, title, date);
  const resolution = resolveMatch(items);
  if (resolution.kind === 'none') {
    return { kind: 'early', response: { found: false, message: `Nenhuma atividade encontrada com "${title}" em ${date}.` } };
  }
  if (resolution.kind === 'ambiguous') {
    return {
      kind: 'early',
      response: {
        found: true,
        ambiguous: true,
        matches: resolution.rows.map(i => ({ title: i.title, time: i.time_start, score: i.score })),
      },
    };
  }
  return { kind: 'found', item: resolution.row };
}

export type TaskLookupResult =
  | { kind: 'found'; task: TaskMatch }
  | { kind: 'early'; response: unknown };

export async function resolveTaskTarget(
  supabase: SupabaseClient,
  tripId: string,
  title: string,
): Promise<TaskLookupResult> {
  const tasks = await searchTasks(supabase, tripId, title);
  const resolution = resolveMatch(tasks);
  if (resolution.kind === 'none') {
    return { kind: 'early', response: { found: false, message: `Nenhuma tarefa pendente encontrada com "${title}".` } };
  }
  if (resolution.kind === 'ambiguous') {
    return {
      kind: 'early',
      response: {
        found: true,
        ambiguous: true,
        matches: resolution.rows.map(t => ({ title: t.title, due_date: t.due_date, score: t.score })),
      },
    };
  }
  return { kind: 'found', task: resolution.row };
}
