# Nogaria Travel Platform

Plataforma multitenant de planejamento e operação de viagens em grupo/família (roteiro diário e de parques, logística de voos/hospedagens/transportes, compras EUA × Brasil, gift cards, DRE financeiro, auditoria de viagem, copiloto IA e bot de WhatsApp).

## Stack

- **Frontend:** React 19, TypeScript 6 (`verbatimModuleSyntax`, `erasableSyntaxOnly`), Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, Zod v4
- **Backend & Dados:** Supabase (Auth, PostgreSQL 17 com RLS por `tenant_id` / `trip_id`, Edge Functions em Deno 2)
- **IA & Integrações:** Google Gemini + Anthropic Claude (`_shared/aiProvider.ts`), Meta Cloud API (WhatsApp), Google Places / Routes API, Vercel Cron (`api/cron/*`)
- **Qualidade:** Oxlint (`oxlint`), Vitest (`vitest`), `tsc -b`

## Arquitetura

O projeto segue o padrão **Core Puro + Adaptadores na Borda** (detalhado em [`AGENTS.md`](./AGENTS.md)):

- **Navegação por abas (`src/App.tsx` + `src/components/Navigation.tsx`):** SPA sem router; o estado `useState<NavTab>` controla a tela ativa e cada módulo reside em `src/features/<domínio>/`.
- **Camada de dados (`src/context/TripContext.tsx`):** centraliza estado e CRUD de todas as entidades via hooks em `src/data/use<Entidade>Data.ts` e mappers em `src/data/mappers/`, com escrita otimista no Supabase e fila de retry (`useWriteFailures`).
- **Domínio puro (`src/services/`):** regras determinísticas sem I/O direto — auditoria (`auditEngine.ts`), elegibilidade por altura/idade (`eligibility.ts`), cobertura (`coverageEngine.ts`), cálculo de gift cards (`giftCardCalculator.ts`), câmbio PTAX/mercado (`exchangeRateService.ts`) e motor de decisão de compras (`purchase/purchaseDecisionEngine.ts`).
- **Modais compartilhados (`src/components/modals/`):** envolvem `BaseModal.tsx` com contratos tipados contra `src/types/database.types.ts` e validação de borda.
- **Valores monetários:** armazenados em **USD**; conversão e formatação para exibição usam `formatAmount` / `convertAmount` no cliente (exceto `Expense`, que congela `amount`, `amount_usd`, `amount_brl` e `exchange_rate` na criação).

## Setup Local e Variáveis de Ambiente

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie [`env.example`](./env.example) para `.env` e preencha as chaves necessárias:
   - **Cliente Vite (`VITE_`):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
   - **Supabase CLI / testes de isolamento:** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`
   - **Integrações & Edge Functions (`supabase secrets set`):** `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` (opcional — fallback para Gemini), `META_WA_TOKEN`, `META_WA_VERIFY_TOKEN`, `META_WA_APP_SECRET`, `META_WA_PHONE_NUMBER_ID`, `CRON_SECRET`, `GOOGLE_MAPS_API_KEY`, `GOOGLE_PLACES_API_KEY`, `RAPIDAPI_KEY`, `RAPIDAPI_TRIPADVISOR_HOST`
3. Comandos principais:
   ```bash
   npm run dev             # Servidor Vite com HMR (http://localhost:5173)
   npm run build           # Typecheck (tsc -b) + bundle de produção (vite build)
   npm run lint            # Oxlint
   npm test                # Suíte completa no Vitest
   npm run test:isolation  # Testes de isolamento multi-tenant (requer Supabase remoto)
   ```

## Gate Local de Validação

Antes de subir alterações para `main` ou acionar deploy:

```bash
npm run verify:local:fast  # Lint + Vitest + Build (sem Docker; também roda no hook pre-push)
npm run verify:local       # Gate completo: lint + Vitest + build + supabase start/db reset (Docker)
npm run verify:local:down  # Encerra a stack local do Supabase preservando o volume
```

## Edge Functions (`supabase/functions/`)

Todas as Edge Functions estão declaradas em [`supabase/config.toml`](./supabase/config.toml):

| Function | `verify_jwt` | Gatilho / Autenticação | Finalidade |
| --- | --- | --- | --- |
| `copilot-chat` | `true` | JWT do usuário + RLS | Copiloto IA da interface web (`AiCopilotView`) |
| `price-research` | `true` | JWT do usuário + RLS | Pesquisa de preços EUA × Brasil com IA e governança de cota |
| `itinerary-planner` | `true` | JWT do usuário + RLS | Geração guiada de roteiro e extração de PDF com *grilling* |
| `whatsapp-webhook` | `false` | `hub.verify_token` (GET) + `X-Hub-Signature-256` (POST) | Webhook público da Meta Cloud API com tool-calling IA |
| `daily-digest` | `false` | Vercel Cron (`api/cron/daily-digest.ts`) + `x-cron-secret` | Envio do resumo diário do roteiro e lembretes via WhatsApp |
| `activity-reminders` | `false` | Vercel Cron (`api/cron/activity-reminders.ts`) + `x-cron-secret` | Avisos por horário com cooldown e janela de silêncio |
| `activity-checkins` | `false` | Vercel Cron (`api/cron/activity-checkins.ts`) + `x-cron-secret` | Check-in em lote ("isso rolou?") de itens vencidos do roteiro |
| `trip-broadcasts` | `false` | Vercel Cron (`api/cron/trip-broadcasts.ts`) + `x-cron-secret` | Mensagens programadas da viagem por participante |
| `trip-report` | `false` | Disparo sob demanda + `x-cron-secret` | Envio avulso de relatório detalhado de replanejamento |
| `exchange-rate-sync` | `false` | `pg_cron` + `x-cron-secret` | Sincronização da cotação PTAX (BCB Olinda) em `exchange_rates` |

## CI e Deploy

Os workflows em [`.github/workflows/`](./.github/workflows/) rodam **apenas sob demanda** (`workflow_dispatch`) para evitar deploys automáticos em push e economizar créditos, e [`vercel.json`](./vercel.json) mantém `git.deploymentEnabled: false` intencionalmente:

- **[`ci.yml`](./.github/workflows/ci.yml):** executa `lint`, `build`, `test` e a suíte `test:isolation` contra o Supabase configurado nos *Secrets*.
- **[`deploy.yml`](./.github/workflows/deploy.yml):** roda o gate (`lint` + `build` + `test`) e publica na Vercel via `vercel pull --environment=production` → `vercel build --prod` → `vercel deploy --prebuilt --prod` → `vercel inspect`.
- **[`supabase.yml`](./.github/workflows/supabase.yml):** aplica migrations (`supabase db push`), publica Edge Functions alteradas e executa seeds manuais ou disparos forçados de digest.

Fallback manual via CLI (a partir de um checkout limpo):

```bash
vercel deploy --prod --yes
supabase db push --linked
supabase functions deploy <nome-da-funcao>
```

## Documentação Complementar

- [`AGENTS.md`](./AGENTS.md) — Diretrizes universais de Clean Code, tipagem, validação Zod, segurança e arquitetura **Core Puro + Adaptadores na Borda**.
- [`CLAUDE.md`](./CLAUDE.md) — Detalhes operacionais do projeto, regras de Supabase/RLS, cron jobs, seeds, histórico de decisões e armadilhas conhecidas.
