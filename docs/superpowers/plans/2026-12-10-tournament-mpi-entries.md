# Tournament MPI Entries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show numbered tournament registrants with class icon, nickname, five stats, and MPI in both application lists, with a 15-row internal virtualized scroll area.

**Architecture:** Keep `mpi-v1` snapshots immutable. Add a versioned server-side `mpi-v2` configuration with fixed weights and class baselines; compute live values from profile stats until tournament freeze and use frozen values after freeze. Admin stats saves initialize a missing class baseline once, in the same transaction. Extend the existing cursor API and shared virtual list; use the existing class icon component.

**Tech Stack:** TypeScript strict, React 19, TanStack Query, Supabase Postgres and the single Edge Function, Kysely, Zod, Vitest, pgTAP, Playwright.

**Spec:** `docs/requirements/28-arena.md` AR-11 and AR-50; `docs/requirements/17-open-questions.md`; `docs/architecture/module-decisions.md` Murr Arena; `docs/architecture/lists.md` Registrations.

## Global Constraints

- Use Node.js 24 LTS and existing exact dependencies; do not add dependencies.
- All backend reads and writes go through the existing `api` Edge Function.
- Keep Supabase Free limits and pagination; all tournament entries remain cursor paginated, with internal virtual scroll.
- Preserve existing `mpi-v1` tournament and registration snapshots.
- Existing role and route access rules remain unchanged; entries are visible to all readers who already have access.
- Profile characteristics remain admin-managed; no new self-service entry or roster-card MPI.
- Follow `AGENTS.md`: work on `main`, commit requirements, plan, and implementation separately; do not push before manual acceptance.

## Review Focus

- A stat or baseline missing for a participant must not cause remaining MPI weights to be redistributed.
- Tournaments already frozen with `mpi-v1` must continue to show their saved values and stats.
- Existing class baselines must not change when new members register or update stats.
- The first stats save for a class without a baseline must create a stable baseline once and be auditable.
- Narrow screens must keep all columns readable without horizontal page scroll while retaining the internal list scroll.

---

### Task 1: MPI v2 formula and configuration

**Files:**
- Modify: `supabase/functions/_shared/pvp/algorithms/mpi.ts`
- Modify: `tests/pvp/mpi.test.ts`
- Create/modify: migration under `supabase/migrations/` for the versioned MPI config
- Modify: `supabase/functions/_shared/db/database.types.ts`
- Modify: `scripts/seed-dev.ts`
- Test: `tests/server/pvp.test.ts`

**Interfaces:**
- Produces `MPI_FORMULA_VERSION = 'mpi-v2'`, fixed weights `{pa:.25,pz:.25,bu:.10,bd:.30,hp:.10}`, stored versioned class baselines, and deterministic calculation where omitted components contribute zero without redistributing weights.
- Preserves the historical `mpi-v1` snapshot representation and leaves saved rows untouched.

- [ ] Write unit tests for baseline score 1000, missing PZ score 750, absent baseline returning null/zero contribution per agreed semantics, and medians.
- [ ] Run `npx vitest run tests/pvp/mpi.test.ts`; expected: failures expose current weight redistribution/version behavior.
- [ ] Implement v2 config persistence with seeded existing-class median baselines, add database types and local seed reset, and preserve v1 reading.
- [ ] Add server coverage that new tournament freezes use global v2 config (organizer-supplied weights are not accepted) and old snapshots remain as stored.
- [ ] Run `npx vitest run tests/pvp/mpi.test.ts tests/server/pvp.test.ts`; expected: pass.
- [ ] Run `npm run supabase:test`; expected: schema and policies pass.
- [ ] Commit as `feat(arena): add fixed MPI v2 configuration`.

### Task 2: Initialize a missing class baseline on admin stats save

**Files:**
- Modify: `supabase/functions/_shared/accounts/service.ts`
- Modify: `supabase/functions/_shared/pvp/repository.ts` or a focused MPI configuration repository module
- Modify: `tests/server/character-stats.test.ts`

**Interfaces:**
- Consumes the versioned MPI configuration from Task 1.
- Produces a same-transaction initialization operation: when an admin saves stats for an internal member whose class lacks a baseline, compute per-stat medians from available internal member stats of that class and persist only if still absent. Subsequent stats saves do not replace it.

- [ ] Add failing server tests for class baseline initialization, one-time immutability, non-internal targets, and audit details.
- [ ] Run focused character stats tests; expected: new cases fail before implementation.
- [ ] Implement the initialization within the existing stats transaction, using conflict-safe insert/update and existing audit rules.
- [ ] Run `npx vitest run tests/server/character-stats.test.ts`; expected: pass.
- [ ] Commit as `feat(accounts): initialize missing MPI class baselines`.

### Task 3: Live and frozen participant data in entries API

**Files:**
- Modify: `supabase/functions/_shared/pvp/repository.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: `tests/server/pvp.test.ts`
- Modify: `src/features/arena/api.ts`

**Interfaces:**
- Produces typed cursor-page items with stable registration order, participant profile stats/class, and MPI result.
- Before freeze, return current profile stats and v2 MPI; after freeze, return saved per-registration snapshot stats and MPI. Existing `mpi-v1` freezes continue using saved data.

- [ ] Add failing API tests for live stats and MPI, frozen stats precedence, missing stats, registration order, and cursor continuation.
- [ ] Run focused server tests; expected: new response contract assertions fail.
- [ ] Implement joins and v2 calculation while retaining authorization and page limits; type the frontend response.
- [ ] Run `npx vitest run tests/server/pvp.test.ts`; expected: pass.
- [ ] Commit as `feat(arena): return MPI and stats in tournament entries`.

### Task 4: Numbered, responsive application lists

**Files:**
- Modify: `src/features/arena/arena-page.tsx`
- Modify: `src/features/arena/api.ts`
- Modify: `tests/arena-page.test.tsx`
- Modify: `e2e/pvp-arena.spec.ts`

**Interfaces:**
- Consumes typed entry pages from Task 3.
- Both the expanded tournament-card participants area and tournament-details Applications area render the same entry-list component, ordered as number, class icon, nickname, PA, PZ, BU, HP, BD, MPI.

- [ ] Add component tests for column order, numbering, em dashes for missing values, and MPI last.
- [ ] Run focused arena component test; expected: new requirements fail before implementation.
- [ ] Implement shared virtual list with approximately 15 visible rows, cursor auto-loading, and responsive compact rows without horizontal overflow.
- [ ] Add E2E coverage for desktop and narrow viewport; per repository instructions E2E runs in CI after acceptance, not locally.
- [ ] Run `npx vitest run tests/arena-page.test.tsx`; expected: pass.
- [ ] Commit as `feat(arena): show numbered participant MPI lists`.

### Task 5: Integration verification and review preparation

**Files:**
- Verify all files above; update plan checkboxes and SDD ledger.

- [ ] Run `npm run check:quick` and `npm run test:server` and `npm run supabase:test`; expected: all pass.
- [ ] Run final review of the diff against the spec and Review Focus.
- [ ] Commit any required fixes and leave `main` clean for manual review.
- [ ] Do not push or publish until the user chooses “Принять и выложить на сайт”.
