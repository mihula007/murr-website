# Murr Arena Team Formation Implementation Plan

> **For agentic workers:** Follow the repository's main-branch workflow. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add saved MPI/manual formation settings, an eligible responsible-manager selector, and a working manual team assignment flow.

**Architecture:** Keep tournament configuration in the existing JSON settings and expose a small manager-only API list for eligible responsible profiles. Reuse the current registration paging, team creation transaction, and audit facilities; the selected method determines which formation panel managers use.

**Tech Stack:** React 19, TypeScript, TanStack Query/Form, Zod, Supabase Edge Function `api`, Postgres, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-arena-team-formation-design.md`; requirement AR-46 in `docs/requirements/28-arena.md`.

## Global Constraints

- All work stays on `main`; no worktree or branch.
- Only existing React, TanStack, Zod, Supabase, and lucide tools; no dependencies.
- API changes remain compatible: new creation fields are optional to older clients and default to MPI/current actor.
- Eligible managers are admin, master, and officers with `pvp.manage`; there are at most 50.
- Tournament registrations can exceed 50 and use cursor paging plus `VirtualList`.
- All writes use TanStack Query mutations and update caches on success.
- Server checks manager eligibility, team membership, exact team size, captain count, and team numbering transactionally.
- Manual assignment is audited and sends no participant notices.
- Do not locally run the E2E suite; CI runs it after the owner accepts publication.

## Review Focus

- Disabled or unprivileged officers never appear in the responsible list; admin and master always do.
- A tampered responsible profile ID is rejected and cannot be saved.
- Existing create/update requests without new fields retain MPI/current creator defaults.
- Invalid, duplicate, non-registered, undersized, or non-sequential manual assignments leave no partial teams.
- A tournament with more than 50 registrations can be assigned through cursor loading and virtualized rows without horizontal overflow.

---

### Task 1: Eligible managers and saved tournament settings

**Files:**

- Modify: `supabase/functions/_shared/contracts/pvp.ts`
- Modify: `supabase/functions/_shared/pvp/repository.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: `supabase/functions/_shared/app.ts`
- Test: `tests/server/pvp.test.ts`

**Interfaces:**

- Produce `listPvpResponsibleManagers(deps, actor): Promise<{ items: Array<{ id: string; nickname: string; role: string }>; currentProfileId: string }>` for the authenticated manager.
- Persist `teamFormation: 'mpi' | 'manual'` and `responsibleProfileId` in tournament settings.
- Preserve optional-field compatibility and use the actor as responsible when older callers omit the ID.

- [ ] Write server tests for manager filtering, default MPI/current creator, saving both options, draft update preservation, and rejecting a non-manager ID.
- [ ] Run `npx vitest run --config vitest.server.config.ts tests/server/pvp.test.ts` and confirm the new cases fail for missing behavior.
- [ ] Implement the manager-list operation and compatible settings validation/persistence.
- [ ] Rerun the same server tests and confirm they pass.

### Task 2: First-step controls and review display

**Files:**

- Modify: `src/features/arena/api.ts`
- Modify: `src/features/arena/tournament-create-form.tsx`
- Test: `tests/arena-page.test.tsx`

**Interfaces:**

- Load the manager list with TanStack Query and select `currentProfileId` by default for a new tournament.
- Add form values `teamFormation` and `responsibleProfileId`; include them in create/update requests.
- Show the labels and selected responsible in the step 3 review and side preview.

- [ ] Add component tests for the two formation choices, eligible responsible choices, creator default, persistence through step changes, and review/preview text.
- [ ] Run `npx vitest run tests/arena-page.test.tsx` and confirm the new cases fail.
- [ ] Implement the selectors, form defaults, query, mutation fields, and review/preview values.
- [ ] Rerun the component tests and confirm they pass.

### Task 3: Manual team assignment

**Files:**

- Modify: `src/features/arena/arena-page.tsx`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: `src/features/arena/api.ts` if a distinct mutation operation is needed
- Test: `tests/server/pvp.test.ts`
- Test: `tests/arena-page.test.tsx`

**Interfaces:**

- In manual mode, managers choose a team number and player/captain role per registered player; MPI mode retains the existing balance panel.
- The existing cursor-paged registration hook supplies rows; render rows with `VirtualList` and show team capacity/captain validation before save.
- Reuse the transaction that creates teams and members; manual mode does not require an MPI snapshot.
- Record action `manual_teams_committed`; do not call notification delivery.

- [ ] Add server tests for valid manual commits, exact team-size/captain validation, free unassigned players, duplicate/non-registered IDs, audit, and zero notifications.
- [ ] Run the focused server tests and confirm new cases fail.
- [ ] Add component coverage for assignment controls, validation, unsaved-change warning, and result after save.
- [ ] Run the focused component tests and confirm new cases fail.
- [ ] Implement the manual assignment panel and mode-specific server validation/audit.
- [ ] Rerun the focused server and component tests and confirm they pass.

### Task 4: Browser acceptance coverage and final checks

**Files:**

- Modify: `e2e/pvp-arena.spec.ts`
- Modify: `tests/arena-page.test.tsx` or `tests/server/pvp.test.ts` only if a gap is found.

- [ ] Add an E2E scenario for creating a manual-mode tournament, reopening its draft, assigning full teams, and verifying the saved teams.
- [ ] Run focused server and component tests.
- [ ] Run `npm run check:quick` for the changed files.
- [ ] Leave E2E execution to CI after the owner accepts publication.
- [ ] Commit implementation with a Conventional Commit; do not push before publication is accepted.
