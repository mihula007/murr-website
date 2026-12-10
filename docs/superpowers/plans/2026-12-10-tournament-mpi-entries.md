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

- [x] Write unit tests for baseline score 1000, missing PZ score 750, no usable baseline returning null, and medians.
- [x] Run `npx vitest run tests/pvp/mpi.test.ts`; expected: failures expose current weight redistribution/version behavior.
- [x] Implement v2 config persistence with seeded existing-class median baselines, add database types and local seed reset, and preserve v1 reading.
- [x] Add server coverage that new tournament freezes use global v2 config (organizer-supplied weights are not accepted) and old snapshots remain as stored.
- [x] Run `npx vitest run tests/pvp/mpi.test.ts tests/server/pvp.test.ts`; expected: pass.
- [x] Run `npm run supabase:test`; expected: schema and policies pass.
- [x] Save implementation with `feat(arena): show participant stats and MPI`.

### Task 2: Initialize a missing class baseline on admin stats save

**Files:**

- Modify: `supabase/functions/_shared/accounts/service.ts`
- Modify: `supabase/functions/_shared/pvp/repository.ts` or a focused MPI configuration repository module
- Modify: `tests/server/character-stats.test.ts`

**Interfaces:**

- Consumes the versioned MPI configuration from Task 1.
- Produces a same-transaction initialization operation: when an admin saves stats for an internal member whose class lacks a baseline, compute per-stat medians from available internal member stats of that class and persist only if still absent. Subsequent stats saves do not replace it.

- [x] Add server tests for class baseline initialization, one-time immutability, non-internal targets, and audit details.
- [x] Verify the baseline test fails when initialization is disabled and passes when restored.
- [x] Implement the initialization within the existing stats transaction, using row locking and existing audit rules.
- [x] Run `npx vitest run tests/server/character-stats.test.ts`; expected: pass.
- [x] Save with the cohesive feature commit above because shared repository changes cross task boundaries.

### Task 3: Live and frozen participant data in entries API

**Files:**

- Modify: `supabase/functions/_shared/pvp/repository.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: `tests/server/pvp.test.ts`
- Modify: `src/features/arena/api.ts`

**Interfaces:**

- Produces typed cursor-page items with stable registration order, participant profile stats/class, and MPI result.
- Before freeze, return current profile stats and v2 MPI; after freeze, return saved per-registration snapshot stats and MPI. Existing `mpi-v1` freezes continue using saved data.

- [x] Add API tests for live stats and MPI, frozen stats precedence, and preserved frozen values.
- [x] Implement joins and v2 calculation while retaining authorization and page limits; type the frontend response.
- [x] Run `npm run test:server`; expected: pass.
- [x] Save with the cohesive feature commit above because shared repository changes cross task boundaries.

### Task 4: Numbered, responsive application lists

**Files:**

- Modify: `src/features/arena/arena-page.tsx`
- Modify: `src/features/arena/api.ts`
- Modify: `tests/arena-page.test.tsx`
- Modify: `e2e/pvp-arena.spec.ts`

**Interfaces:**

- Consumes typed entry pages from Task 3.
- Both the expanded tournament-card participants area and tournament-details Applications area render the same entry-list component, ordered as number, class icon, nickname, PA, PZ, BU, HP, BD, MPI. Column headings remain sticky while the internal list scrolls; each participant fits on one compact line.

- [x] Add component tests for column order, numbering, missing values, and MPI last.
- [x] Run focused arena component tests; expected: pass.
- [x] Implement shared virtual list with 15 visible rows, cursor auto-loading, and responsive compact rows without horizontal overflow.
- [x] Add E2E coverage for desktop and narrow viewport; per repository instructions E2E runs in CI after acceptance, not locally.
- [x] Run `npm run check:quick`; expected: pass.
- [x] Save with the cohesive feature commit above because shared repository changes cross task boundaries.

### Task 5: Integration verification and review preparation

**Files:**

- Verify all files above; update plan checkboxes and SDD ledger.

- [x] Run `npm run check:quick`, `npm run test:server`, and `npm run supabase:test`; all pass.
- [ ] Run final review of the diff against the spec and Review Focus.
- [ ] Commit any required fixes and leave `main` clean for manual review.
- [x] Do not push or publish until the user chooses “Принять и выложить на сайт”.
