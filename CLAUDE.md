# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# HR Portal

Attendance (2 shifts/day), logwork, reports and monthly timesheets for Tenomad. The product was formerly called HR Bot; packages are now `@hr-portal/*`, and only the local checkout folder may still be named `hr-bot`. pnpm monorepo, Node >=24:
`apps/api` (Hono service, also serves the web build), `apps/web` (Vite + React SPA), `packages/contract` (DTO types shared by both). README.md has the full env var table and ops scripts.

## Commands

Run from the repo root:

- `pnpm dev`: fake-data API (`apps/api/scripts/dev-fake.ts`, in-memory, clock frozen at Mon 07/12/2026 08:05 VN until `/dev-clock?at=HH:MM` moves it and lets it run) + Vite on `http://localhost:5173`. Log in via `http://localhost:5173/dev-login?as=member` (`member|head|admin|ceo|owner|unknown`). Vite must stay on port 5173: POSTs are Origin-checked against `SITE_BASE_URL`.
- `pnpm dev:api`: real API with `apps/api/.env` and Postgres at `DATABASE_URL`.
- `pnpm lint && pnpm typecheck && pnpm test`: what CI runs (plus `pnpm build`). Run all three before opening a PR, after merging `origin/main`.
- Single test file: `pnpm --filter @hr-portal/api test src/domain/grace.test.ts` (or `-t "<name>"`). Same pattern for `@hr-portal/web`.

API tests run with `TZ=UTC` against PGlite (in-memory Postgres, set up by `src/data/testing/pglite-setup.ts`), so no DB is needed. CI also fails any tracked text file missing a final newline.

## Architecture

Data flow: Postgres repos → `jobs` cache (employees, leaves, holidays) → `domain` → `reports` / `export` / `notify`. `apps/api/src/service.ts` wires every module behind the ports in `src/shared/ports/`; `main.ts` builds it with real Postgres and Power Automate flows, tests build it with PGlite and fake flows.

- `src/domain/`: pure attendance rules (`evaluate-day`, grace/make-up, deduction, daily codes). No I/O.
- `src/bot/`: action handlers (punch, late reason, approvals, proxy punch, logwork). `router.ts` dispatches a verb + data; the site API calls it. Despite the name, there is no Teams bot SDK anymore.
- `src/api/` + `src/site/`: JSON `/api/*`, magic-link login (`/dang-nhap`, `/auth/*`), session cookie, and serving `apps/web/dist`. `server.ts` assembles them.
- `src/jobs/`: in-process scheduler for time-slot jobs (absent shifts, Ro shifts, missing logwork, 18:00 reports, month close, catch-up after restart).
- `src/notify/`: outbox + dispatcher that POSTs notifications to Power Automate HTTP-trigger flows, which post to Teams. Empty `NOTIFY_FLOW_URLS` in dev = log only.
- `import:hr` (README ops scripts) writes employees and Nghỉ phép from its own process, outside the service: the service sees them only at its next cache refresh.
- `src/data/postgres/`: repos, migrations (schema auto-created on an empty DB), outbox, login store. `src/data/testing/` holds the PGlite fixture and a shared repo contract test.

Time: store UTC, compute business logic in `Asia/Ho_Chi_Minh`, and take `now` from an injected `Clock` (never `new Date()` in logic) so tests can fake time.

## Domain sources and precedence

The current spec is `docs/adr/` and `GLOSSARY.md` (decisions and terms) plus the tests (behavior). Domain tests carry rule IDs such as `R8` or `R14` in their names; the test name itself states the rule. `docs/requirements/` is the original spec, written for SharePoint + Microsoft Graph + a Teams bot: read it for background, and where it differs, ADR, glossary and tests win. Issues hold the reason for each change. The build-out design specs and plans were removed; read them with `git show 475a687:docs/superpowers/<path>` only for history. Old names (`HR_Employees`, `HR_Adjustment_Logs`, "bot", "card") survive in code and docs.

Code identifiers use the English term from `GLOSSARY.md`; docs, comments and log messages are in Vietnamese.

When the user describes a domain concept loosely, name the matching `GLOSSARY.md` term in one line (or propose a new entry if none fits), and point out any related rule or edge case they did not ask about but should decide.

## Merge and deploy

PRs are merged by hand; nothing merges automatically when CI is green. Every push to `main` deploys to Dokploy (`.github/workflows/deploy.yml`), so merging a PR ships it.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues of `trisjr/hr-portal`, managed via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
