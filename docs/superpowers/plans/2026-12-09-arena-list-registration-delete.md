# Murr Arena: list, registration, and delete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Simplify 3×3 and 6×6 tournament pages, prevent repeat registration in the interface, restore saved reward plans, and allow organizers to delete tournaments before a match starts.

**Architecture:** Keep tournament behavior in the existing `pvp` service and `api` Edge Function. Include the current participant's registration and whether any match has started in the tournament detail response. Delete related pre-start data transactionally while preserving the append-only audit log; hydrate the reward form from tournament settings.

**Tech Stack:** React 19, TypeScript, TanStack Query/Form, Zod, Tailwind CSS 4 theme tokens, Supabase Postgres and the single Edge Function `api`, Vitest, pgTAP, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-arena-list-registration-delete-design.md`

## Global Constraints

- Use only Node.js 24 LTS and existing exact dependencies.
- All browser writes use TanStack Query `useMutation` through `callApi`.
- Every server mutation checks role and state; deletion is transactional and serializes against match start.
- Preserve append-only audit records; only database-driven detachment of the deleted tournament reference is allowed.
- Use one Supabase Edge Function, only Supabase Free, and forward-only migrations.
- No deletion notifications are sent; existing registration cancellation remains available only before registration closes.
- Do not push until the owner accepts the local review.

## Review Focus

- A tournament cancelled after a match started remains undeletable; cover by server test using `pvp_matches.started_at`.
- A tournament in a pre-start state with scheduled matches can be deleted without leaving dependent rows; cover by server test and pgTAP foreign-key assertions.
- The deleted tournament's audit rows and new deletion record survive while other audit edits remain rejected; cover by server test and pgTAP trigger/constraint checks.
- Registration status does not depend on which cursor page contains the player; compute it for the authenticated actor in the tournament detail operation and cover in a server test.
- A saved partial reward plan keeps its entered values and supplies defaults only for missing places; cover in the component test.

---

### Task 1: Server tournament details and safe deletion

**Files:**

- Modify: `tests/server/pvp.test.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: `supabase/functions/_shared/pvp/repository.ts`
- Modify: `supabase/functions/_shared/app.ts`
- Modify: `supabase/functions/_shared/db/database.types.ts`
- Create: `supabase/migrations/20261209100000_pvp_tournament_delete_audit.sql`
- Modify: `supabase/tests/database/pvp_arena.test.sql`

**Interfaces:**

- `getPvpTournament` returns the tournament row plus `current_user_registered: boolean` and `has_started_match: boolean` for the authenticated internal participant.
- Add `deletePvpTournament(deps, actor, body)` and dispatch it as `pvp/tournament-delete`; only `requireOrganizer` can call it.
- `pvp_audit.tournament_id` becomes nullable with `ON DELETE SET NULL`; its immutability trigger permits only this FK-driven detachment and rejects other updates/deletes.
- `pvpRepository.hasStartedMatch(tx, tournamentId)` checks for any `pvp_matches.started_at IS NOT NULL`.
- `pvpRepository.deleteTournament(tx, tournamentId)` removes matches and teams before the parent to respect existing cross-table foreign keys, then removes the tournament; resynchronize the conditional draft cron in the same transaction.

- [ ] **Step 1: Write failing server tests** for detail registration state, deleting a pre-start tournament with registrations/teams/matches, preserving prior audit plus a deletion audit row, no new notifications, rejecting deletion after `started_at` even when state is `cancelled`, and rejecting an actor without organizer rights.
- [ ] **Step 2: Run `npm run test:server`** and confirm the new cases fail because the detail fields and delete operation are missing.
- [ ] **Step 3: Add migration and pgTAP assertions** for nullable audit reference, `ON DELETE SET NULL`, and the narrowly allowed FK detachment. Keep all other audit mutation rejected.
- [ ] **Step 4: Implement repository/service/API changes**. Lock the tournament first, recheck `started_at` under that lock, write `deleted` audit details (title, format, previous state), delete child rows in dependency order, and resynchronize draft cron.
- [ ] **Step 5: Apply local migrations with `npx supabase migration up`, then run `npm run test:server` and `npm run supabase:test`**; confirm deletion cascades safely and started tournaments remain protected.
- [ ] **Step 6: Commit** as `feat(arena): безопасно удалять турниры до начала`.

### Task 2: Registration state and cancellation controls

**Files:**

- Modify: `src/features/arena/api.ts`
- Modify: `src/features/arena/arena-page.tsx`
- Modify: `tests/arena-page.test.tsx`
- Modify: `tests/server/pvp.test.ts` if a close-time cancellation boundary case is not already covered.

**Interfaces:**

- `useArenaTournament` consumes the detail response from Task 1.
- `RegistrationPanel` receives `currentUserRegistered` and the registration close time.
- The repeat-registration action is disabled with the label `Вы зарегистрированы`; `pvp/cancel-registration` remains a separate action before close time.

- [ ] **Step 1: Write failing component tests** for an unregistered member seeing the registration form; a registered member seeing no active registration action and an available cancel action; and the cancellation request using the existing endpoint.
- [ ] **Step 2: Run `npx vitest run tests/arena-page.test.tsx`** and confirm the new cases fail against the current panel.
- [ ] **Step 3: Pass the server-provided registration state to the panel** and render the registered/cancel states. Keep the existing server time/state checks authoritative.
- [ ] **Step 4: Run `npx vitest run tests/arena-page.test.tsx` and `npm run test:server`**; confirm repeat registration is not offered and cancellation still follows the existing rule.
- [ ] **Step 5: Commit** as `fix(arena): показывать состояние регистрации игрока`.

### Task 3: Simplify format pages and reload saved rewards

**Files:**

- Modify: `src/features/arena/arena-page.tsx`
- Modify: `src/features/arena/api.ts` and `src/features/arena/query-keys.ts` to remove unused personal-match page state if no other client consumer exists.
- Modify: `tests/arena-page.test.tsx`

**Interfaces:**

- The format page requests all tournament states and renders no status filter or «Мои матчи» block.
- `RewardConfigPanel` consumes the saved `settings.rewards` array and maps place/type/quantity/distribution/description into the three form cards; absent places use existing defaults.
- The delete control is visible only to organizers when `has_started_match` is false and uses the existing alert-confirmation pattern before `pvp/tournament-delete`.

- [ ] **Step 1: Write failing component tests** for both formats lacking the filter and «Мои матчи» block, saved reward values populating all matching fields, an organizer confirming a pre-start delete, cancellation of the dialog, and a started tournament showing no delete action.
- [ ] **Step 2: Run `npx vitest run tests/arena-page.test.tsx`** and confirm each new behavior fails against the current page.
- [ ] **Step 3: Remove the obsolete page controls, hydrate reward cards from saved settings, and add an accessible delete confirmation** that closes the detail view after success.
- [ ] **Step 4: Run `npx vitest run tests/arena-page.test.tsx`** and verify mobile-width layout has no horizontal overflow in the existing page test coverage.
- [ ] **Step 5: Commit** as `feat(arena): упростить страницы турниров`.

### Task 4: End-to-end scenario and step 3 checks

**Files:**

- Modify: `e2e/pvp-arena.spec.ts`
- Update only the plan checkboxes and wording in this plan if implementation reveals a mismatch.

- [ ] **Step 1: Extend the Arena E2E scenario** for repeat-registration state, reward-plan persistence after reopening, deletion confirmation before the first match, deletion audit preservation/no notifications, protection after a match starts, and the removed page controls.
- [ ] **Step 2: Run `npm run check:quick`** and resolve all failures.
- [ ] **Step 3: Apply local migrations with `npx supabase migration up`, then run `npm run test:server` and `npm run supabase:test`** after the last backend/schema change.
- [ ] **Step 4: Run `npm run security:check` and inspect `git diff --check` plus `git status --short`** before the implementation commit.
- [ ] **Step 5: Commit** as `test(arena): проверить удаление и повторную регистрацию`.

The E2E suite is written in step 3 but runs in CI only after the owner accepts and the change is pushed in step 6.
