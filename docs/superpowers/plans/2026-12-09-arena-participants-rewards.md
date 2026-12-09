# Murr Arena: участники и награды Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Combine tournament capacity and reward settings in step 2 and save the selected reward plan atomically with new and updated drafts.

**Architecture:** Add an optional reward plan to the existing shared create/update contracts. The existing `api` function will merge it into `settings.rewards` inside the same transaction as the tournament write. The wizard will keep reward values in TanStack Form state and preserve the separate post-creation reward editor.

**Tech Stack:** React 19, TypeScript strict, TanStack Form, Zod, Tailwind CSS 4 theme tokens, Supabase Edge Function `api`, Postgres JSON settings, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-arena-participants-rewards-design.md`; requirements `docs/requirements/28-arena.md` AR-41 and AR-45.

## Global Constraints

- Use Node.js 24 LTS and existing exact dependencies.
- Keep one Edge Function, `api`; client writes use `useMutation` through `callApi`.
- Use `settings.rewards`; do not add a database migration or table.
- Keep the new `rewards` request field optional for compatibility with existing clients.
- Follow AR-41 and AR-45 for defaults, validation, formatting, and existing-data behavior.
- Do not push until the owner accepts the local review.

## Review Focus

- With rewards enabled, all three cards empty fails; one complete card plus two empty cards succeeds.
- Any partially filled card fails and returns the user to step 2.
- Turning rewards off stores an empty plan; editing an old draft without a `rewards` field preserves its previous settings.
- Reopening a draft hydrates its stored plan; missing places use the approved defaults.
- Full amounts remain full in cards; only the total is compacted.

---

### Task 1: Persist optional plans in the existing tournament actions

**Files:**

- Modify: `supabase/functions/_shared/contracts/pvp.ts`
- Modify: `supabase/functions/_shared/pvp/service.ts`
- Test: `tests/server/pvp.test.ts`

**Interfaces:**

- Add an optional `rewards` array to create and draft-update schemas. Each item has `place` (1–3), `description`, `kind`, positive `quantity`, and `distribution` (`team` or `per_player`). Existing reward-configuration action retains its current schema and behavior.
- When `rewards` is present, create saves it inside `settings.rewards`; draft update merges the array into settings. `[]` clears the plan. When omitted, update preserves the existing plan.

- [x] **Step 1: Write failing server tests** proving create stores the supplied plan, draft update replaces and clears it, and an update from an older client with no `rewards` preserves the old plan.
- [x] **Step 2: Run the focused server tests** and confirm they fail because create/update currently ignore rewards.
- [x] **Step 3: Add the optional request fields and save them in the existing transaction** without changing authorization, date checks, or reward issuance.
- [x] **Step 4: Run the focused server tests** and confirm all persistence and compatibility cases pass.

### Task 2: Combine the second wizard step and reward cards

**Files:**

- Modify: `src/features/arena/tournament-create-form.tsx`
- Modify: `src/features/arena/arena-page.tsx`
- Create: `src/features/arena/reward-amount-input.tsx`
- Test: `tests/arena-page.test.tsx`

**Interfaces:**

- Step 2 is titled «Участники и награды»; capacity remains above the three reward cards. Numeric capacity fields hide browser spinner arrows; the adjacent plus/minus buttons change values.
- Step 3 summarizes all tournament fields, team formation, the responsible organizer, each configured reward, and the full cash prize fund. The right-side preview also shows registration close, capacity, team formation, organizer, and prize fund.
- Reward state defaults to enabled, `currency` for all three types, `team` distribution, and empty amounts/descriptions. Descriptions are optional; a positive amount or quantity is enough to configure a card. Stored draft values hydrate the same fields.
- Submit sends complete configured cards, `[]` when rewards are disabled, and rejects partial cards or an enabled plan with no complete card. Full amounts use the existing grouping and decimal formatting; the total remains compact.
- The post-creation editor remains available, and new empty places there default to `currency`.

- [x] **Step 1: Write failing component tests** for the step label, enabled/default currency state, empty amounts, full-currency input, minimum complete card, partial-card rejection, disable behavior, and create/update payloads.
- [x] **Step 2: Run `npx vitest run tests/arena-page.test.tsx`** and confirm the new assertions fail on the current wizard.
- [x] **Step 3: Extract the grouped amount input and add reward fields to the wizard**; hydrate from existing settings and update the prize-fund preview.
- [x] **Step 4: Change reward-editor defaults to currency** without replacing saved values.
- [x] **Step 5: Run `npx vitest run tests/arena-page.test.tsx`** and confirm all wizard and existing reward-editor assertions pass.

### Task 3: Cover the complete saved flow and run required checks

**Files:**

- Modify: `e2e/pvp-arena.spec.ts`
- Update: this plan's checkboxes after each completed task.

- [x] **Step 1: Extend the Arena E2E flow** to create a tournament with a reward, confirm the second-step layout, and verify the plan remains present after reopening; include the no-reward path.
- [x] **Step 2: Run `npm run check:quick`** and resolve affected test, lint, type, and style failures.
- [x] **Step 3: Run `npm run test:server`** for the backend contract changes. No pgTAP run is needed because no database schema changes.
- [x] **Step 4: Run `npm run security:check` and `git diff --check`; inspect staged changes and confirm `supabase/config.toml` is excluded.**
- [x] **Step 5: Commit the implementation** with a Conventional Commit message; do not push before manual acceptance.

The E2E suite is written in step 3 but runs in CI only after the owner accepts and the change is pushed in the deployment step.
