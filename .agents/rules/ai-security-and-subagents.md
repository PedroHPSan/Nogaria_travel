---
trigger: always_on
description: Security invariants for multi-tenant AI endpoints, RLS, storage, and parallel subagent execution in travel-platform.
---

## Multi-Tenant AI Security & Resilience Invariants

- **AI Ledger & Config RLS:** Keep `public.ai_usage_logs` append-only for `authenticated` (`SELECT` + non-negative `INSERT`; no `UPDATE` or `DELETE` policies). Require `is_tenant_admin(tenant_id)` (`role === 'admin'`) for `public.ai_provider_configs` writes and `provider_override` flags.
- **Fail-Closed Guardrails & Webhooks:** Public endpoints (`verify_jwt = false`) must fail closed when secrets (`META_WA_APP_SECRET`, `META_WA_VERIFY_TOKEN`, `CRON_SECRET`) are missing, verify HMAC signatures via `crypto.subtle.verify`, and drop unregistered senders before loading trip PII or invoking LLMs. Any error querying `ai_usage_logs` must fail closed (`503`), never default to zero spend, and always account grounded `web_search` tool tokens via `onExtraUsage`.
- **RBAC, Two-Phase Writes & Private Storage:** Exclude `role = 'viewer'` from write RLS policies (`can_write_trip`) and mutating AI tools/actions. Scope `pending_writes` by `(tenant_id, trip_id, sender_phone)` (`web:<uid>` for web callers). Never store user/AI documents in `public = true` buckets — save `storage://<bucket>/<trip_id>/...` references and resolve short-lived signed URLs.
- **LLM & Grounding Resilience:** Keep intra-Gemini model fallbacks (`_shared/aiProvider.ts`) separate from `SUPPORTED_GEMINI_MODELS` config validation, wrap optional `groundedSearch` calls in `try/catch` degrading provenance to `'estimated'` (`source_urls: []`), and map upstream/unexpected failures through `mapSafeAiErrorToResponse` + `buildCorsHeaders`.

## Parallel Subagent Execution Discipline

- **Disjoint File Ownership:** Assign every parallel subagent an explicit, non-overlapping file list; finish `_shared/*` contract updates before spawning endpoint callers.
- **Keep `BypassSandbox: true` in the Parent Coordinator:** Never ask background subagents to run unsandboxed commands (`git`, `gh`, `supabase`, `vercel`, Docker); run those in the parent coordinator so subagents never stall in `waiting_for_input`.
