# Murr Arena Builder Follow-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the long Arena tournament form with a responsive three-step builder and remove individual check-in, reserve players, and the waitlist while preserving organizer-authorized substitutions.

**Architecture:** Keep the existing Arena domain and single `api` Edge Function. Make the browser form and server contracts agree on the reduced tournament setup; remove check-in and reserve actions from player flows and enforce a full-team-only roster on the server. Reuse the existing audited replacement path.

**Tech Stack:** React 19, TypeScript, TanStack Form/Query, Zod, Tailwind CSS 4 theme tokens, lucide-react, Supabase Edge Function `api`, Vitest, server tests.

**Spec:** `docs/superpowers/specs/2026-12-08-arena-builder-follow-up-design.md`

## Global Constraints

- Use only Node.js 24 LTS and existing exact dependencies.
- Route all writes through TanStack Query `useMutation` and `callApi`.
- Use TanStack Form with Zod; fields use `FormField`/`fieldError`, and invalid submit uses `focusFirstInvalid`.
- Use existing design tokens and lucide-react; do not add dependencies.
- Keep database compatibility fields unless removing them is proven necessary; the API must not create new check-in or reserve behavior.
- Do not push until the owner accepts the local review.

## Review Focus

- Switching between 3×3 and 6×6 preserves the selected format and its existing participant-limit default; cover in create-form tests.
- Invalid or empty required dates do not create a tournament; cover in create-form/API validation tests. Location remains an optional manual text field, as it is today.
- A player registering after all places are occupied gets a clear full-capacity response and no waitlist row; cover in server tests.
- Odd player totals do not create partial/reserve team memberships; cover in team formation server tests.
- A replacement cannot use an unregistered or already-rostered player, and only the organizer may replace after lock; cover in server tests.
- The trophy preview shows the full supplied image. While state is `draft`, the organizer can edit every creation field except the route-selected format; after publishing, editing is unavailable.
- The participant-limit step uses compact decrement/increment controls and a live capacity breakdown; footer actions stay compact and the preview column uses available desktop width.

---

### Task 1: Three-step tournament builder and preview

**Files:**

- Modify: `src/features/arena/tournament-create-form.tsx`
- Modify: `src/features/arena/arena-page.tsx`
- Modify: Arena form and page component tests under `tests/`
- Add: supplied image assets under `src/assets/arena/` after confirming the provided files are available

**Interfaces:**

- Consumes: `pvpTournamentCreateSchema`, `usePvpAction`, `PvpFormat`.
- Produces: the existing create operation payload, with no `conditions`, reserve, or check-in settings.

- [ ] Write failing component tests for the three named steps, forward/back navigation, live preview, required fields and format-specific team size.
- [ ] Run the focused Vitest file and confirm the missing wizard behavior fails.
- [ ] Implement the three-step layout: step navigation, only relevant fields per step, final review, inline errors, and a responsive preview panel. Add mobile stacking with no horizontal scrolling.
- [ ] Add both supplied images and use them for the Arena emblem and tournament preview trophy.
- [ ] Run the focused form/page tests and verify no check-in, admission-condition, reserve-slot, or reserve-toggle fields render or enter the request.

### Task 2: Remove individual check-in and waitlist behavior

**Files:**

- Modify: `supabase/functions/_shared/contracts/pvp.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: `supabase/functions/_shared/pvp/repository.ts` only as needed
- Modify: `src/features/arena/arena-page.tsx` and Arena panels
- Modify: `supabase/functions/_shared/contracts/notifications.ts` and related notification tests if `pvp_check_in` is no longer referenced
- Test: `tests/server/pvp.test.ts`, Arena component tests

**Interfaces:**

- Keep database columns and historical state values for compatibility if no schema change is necessary.
- Remove check-in from new create payloads, active status labels/transitions, API dispatch, UI buttons and notifications.
- Registration capacity is final; no waitlist entry or state is created.

- [ ] Write failing server and component tests proving check-in is unavailable and full registration creates no waitlist.
- [ ] Run focused tests and verify they fail for the existing behavior.
- [ ] Remove check-in operation exposure and transition from registration directly to team formation at registration close; remove check-in UI and notification.
- [ ] Run focused server and component tests.

### Task 3: Main-roster-only team membership

**Files:**

- Modify: `supabase/functions/_shared/contracts/pvp.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Modify: roster/team UI components in `src/features/arena/`
- Modify: `scripts/seed-dev.ts`
- Test: `tests/server/pvp.test.ts`, Arena component tests

**Interfaces:**

- A team's only positions are captain/player and the team size is exactly 3 or 6 for the chosen format.
- Free registered players remain outside teams until assigned to a complete team.
- Organizer replacement must use the existing audited replacement operation; no new replacement endpoint unless inspection proves the current contract insufficient.

- [ ] Write failing tests for rejecting reserve invite/assignment and partial team lock; assert unmatched players remain unassigned.
- [ ] Run focused server tests and confirm they fail against current reserve handling.
- [ ] Remove reserve assignment paths and enforce complete team formation while leaving free players in the tournament participant pool.
- [ ] Update seeds and view labels/counts so they describe only the primary roster.
- [ ] Add or adjust tests for successful organizer replacement and rejection of an ineligible substitute; preserve match lineup snapshots and audit.
- [ ] Run the focused server and component tests.

### Task 4: Documentation, checks, and review build

**Files:**

- Modify: `docs/superpowers/specs/2026-12-08-murr-arena-design.md` only where its earlier reserve/check-in statements remain active
- Modify: relevant Arena tests and seed data from prior tasks

**Interfaces:** All touched functionality agrees with `docs/requirements/28-arena.md` AR-40 and `docs/architecture/module-decisions.md`.

- [ ] Search Arena code, tests, seed data, and active project documents for user-visible check-in, reserves, and waitlist behavior; retain unrelated uses of the word “queue”.
- [ ] Run `npm run check:quick` and `npm run test:server`.
- [ ] Review the diff, run `git diff --check` and `npm run security:check`, then commit the implementation on `main` without pushing.
- [ ] Run `npm run review:prepare`; start/keep the local review processes per `AGENTS.md` and provide the preview for manual acceptance.

### Task 5: Reward plan cards

**Files:**

- Modify: `src/features/arena/arena-page.tsx`
- Modify: `tests/arena-page.test.tsx`
- Update: `docs/requirements/28-arena.md` (AR-41) and `docs/architecture/module-decisions.md`

**Interfaces:** Keep the existing `pvp/rewards-configure` payload and its supported reward types and recipients. The total prize fund sums only configured currency rewards; item/resource quantities are excluded.

- [ ] Add a focused organizer-page test for three place cards, separate type/amount/recipient/description fields, total fund and save action.
- [ ] Restyle the existing form into a responsive three-card layout with the supplied Arena trophy, rank-specific gold/silver/bronze accents, inline row labels/icons and a summary footer. Group thousands in amount fields while typing; keep the total compact and abbreviate only the summary.
- [ ] Keep the existing manual save operation; stack the cards on narrow screens.
