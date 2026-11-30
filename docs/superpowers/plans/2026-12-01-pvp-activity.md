# PvP-Only Activity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Limit every activity view and count to completed PvP events while preserving all event archive data.

**Architecture:** Add the PvP condition to the shared activity repository queries so summaries, history, member views, event selection, ratings, exports, and month top share one server-side rule. Add a forward-only data migration to clear attendance correction deltas once, preserving leadership and guild-day corrections.

**Tech Stack:** TypeScript strict, Supabase Edge Function, Kysely, Vitest, PostgreSQL migration, React/Vite, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-pvp-activity-design.md`; requirements `docs/requirements/11-activity.md` (ACT-24).

## Global Constraints

- Backend — only Supabase Free; one Edge Function.
- Tests use the existing Vitest, Supabase pgTAP, and Playwright setup; add no dependencies.
- Preserve event archive records, groups, and close snapshots for all event types.
- Attendance correction fields are `visited_delta`, `missed_delta`, and `unmarked_delta`; preserve `leader_count_delta`, `days_in_guild_delta`, and `days_in_guild_set_on`.

## Review Focus

- PvE and clan event records are excluded consistently from all aggregate, list, selected-event, and member-stat queries — cover with server tests.
- PvP event records continue to count in current and historical periods — cover with server tests.
- Attendance corrections made after release use a PvP-only baseline — cover `correctionBase` through the service.
- The one-time migration preserves leadership and guild-day corrections — inspect migration effects and verify in the local database.
- Existing Excel and month-top paths use the same filtered repository methods — cover the server responses and end-to-end export.

---

### Task 1: Enforce PvP-only activity queries

**Files:**

- Modify: `supabase/functions/_shared/activity/repository.ts`
- Test: `tests/server/activity.test.ts`

**Interfaces:**

- `closedEvents(db, period)` supplies closed-event lists and event counts.
- `periodRecords(db, period)` supplies snapshots for all record-based activity queries.
- `activityRepository.correctionBase(db, userId)` computes the attendance baseline for manual corrections.

- [ ] **Step 1: Add failing server coverage**

Extend the closed-event fixture to accept `pvp`, `pve`, and `clan`; create one completed event of each type with participant records. Assert that summary counts, event count, history, selected-event options, selected-event detail, member history and stats, attendance rating, and month top contain only PvP. Assert a non-PvP event ID is unavailable from activity detail. Add a correction case proving excluded records do not affect the correction baseline.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `npx vitest run --config vitest.server.config.ts tests/server/activity.test.ts`

Expected: new assertions fail because PvE and clan events are currently included.

- [ ] **Step 3: Filter shared repository inputs**

Add `e.event_type = 'pvp'` in both `periodRecords` and `closedEvents`. This covers aggregation, event counts, paged history, event options, event details, member stats, correction baselines, ratings, and month top while leaving event storage and groups unchanged.

- [ ] **Step 4: Run focused server tests**

Run: `npx vitest run --config vitest.server.config.ts tests/server/activity.test.ts`

Expected: PASS for PvP-only and existing activity behavior.

### Task 2: Clear existing attendance correction deltas

**Files:**

- Create: `supabase/migrations/20261201120000_pvp_only_activity.sql`

**Interfaces:**

- The migration updates existing rows in `app.activity_stat_adjustments`.
- Existing correction APIs continue to store deltas against the filtered PvP baseline from Task 1.

- [ ] **Step 1: Write the one-time update**

Set only `visited_delta`, `missed_delta`, and `unmarked_delta` to zero for existing rows. Do not change leadership/day columns or event snapshots.

- [ ] **Step 2: Apply the migration locally and inspect affected values**

Run: `npx supabase migration up --local`

Expected: the migration succeeds; its update preserves `leader_count_delta`, `days_in_guild_delta`, and `days_in_guild_set_on`.

### Task 3: Verify the user-visible activity flow

**Files:**

- Create: `e2e/activity-pvp-only.spec.ts`
- Modify: `docs/requirements/11-activity.md`

**Interfaces:**

- The browser uses the existing `activity` page, rating page, and Excel export.
- E2E creates and closes three event types through the existing test API helpers.

- [ ] **Step 1: Add a failing Playwright scenario**

Create and close one event of each type with unique titles and a shared test participant. Sign in as an officer; assert only the PvP title appears in activity history and event selection, the rating reflects only PvP records, and the downloaded workbook contains no PvE or clan titles. Confirm the three events still exist in the event archive.

- [ ] **Step 2: Add ACT-24 implementation status and align acceptance notes**

Mark ACT-24 implemented and record the coverage in the existing requirements status table after the behavior is verified.

- [ ] **Step 3: Run the quick checks**

Run: `npm run check:quick`

Expected: secret, style, architecture, formatting, lint, type, and changed-file Vitest checks pass.

- [ ] **Step 4: Run backend checks**

Run: `npm run test:server`

Expected: all server tests pass.

- [ ] **Step 5: Save implementation in Conventional Commits**

Commit the implementation, tests, migration, and verified requirement status with a `fix(activity): ...` message. Do not push; publishing happens only after the manual review and explicit acceptance.
