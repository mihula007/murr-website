# Murr Arena Implementation Plan

> **Follow-up:** User-approved decision AR-40 and `2026-12-08-arena-builder-follow-up.md` replace this plan's earlier mentions of substitutes, the waitlist, and participant Check-in. Teams contain only the selected 3 or 6 starters; unmatched participants stay free.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Work only in `main` as required by `AGENTS.md`; do not create a branch or worktree. Each task is test-first and ends with a checked commit.

**Goal:** Build the complete internal Murr Arena system for 3×3 and 6×6 tournaments, from registration through teams, matches, results, prizes, and history.

**Architecture:** Add one `pvp` domain to the existing Edge Function `api`, with normalized Postgres tables, shared Zod contracts, transaction-backed services, and focused repositories. Add three internal routes, `/arena/3x3`, `/arena/6x6`, and `/arena/hall`, backed by the existing TanStack and virtual-list patterns. The hall route uses a server-side format filter including a combined view. Reuse the current profile, permissions, notifications, and messenger gateways; never create an ordinary event automatically.

**Tech Stack:** TypeScript strict, React 19, TanStack Router/Query/Form/Table, Zod, Tailwind 4 theme tokens, Supabase Postgres and the single Edge Function `api`, Vitest, pgTAP, and Playwright. No new dependencies.

**Spec:** [Murr Arena requirements](../../requirements/28-arena.md) and [approved design](../specs/2026-12-08-murr-arena-design.md).

## Global Constraints

- Use Node.js 24 and the existing exact dependency versions; install with `npm clean-install` only when the lockfile or Node version changes.
- All application reads and writes go through the existing `api` Edge Function; client writes use TanStack Query `useMutation` and `callApi`.
- Never trust client authorization or calculations for state transitions, team validity, draft order, results, standings, or awards.
- Use only Supabase Free. Keep Arena below its additional resource targets: egress 100 MB/month, logs 20 MB/month, 10,000 function calls/month, 40,000 Realtime messages/month, and about 10 MB database growth in its first year; report measurements as estimates unless measured in cloud.
- Do not add a continuous client poll or permanent scheduled Arena check. Active match/draft updates use one subscription per open tournament. Auto-pick Cron exists only while a timed draft with auto-pick is active and is removed when none remain.
- Keep user-facing text and documentation in Russian; use Murr design tokens and components, not new UI packages or raw HTML injection.
- Keep tournament and match history relational. JSONB is for versioned settings and snapshots, not unbounded history.
- Lists with more than 50 records use cursor pagination, server filters, `useInfiniteQuery`, and the existing virtual list. Lists capped at 50 return all rows with a server-side cap.
- A tournament does not create an event in the existing events module. The organizer may create one manually when needed.
- E2E tests are written here and run only at deployment step 6; server tests and pgTAP run before manual review.

## Review Focus

- An officer without `pvp.manage`, a candidate, a reader, or a guest attempts every protected route and API operation; the operation must be rejected even when called directly. Pin in `tests/server/pvp.test.ts` and `tests/pvp/navigation.test.ts`.
- Two captains select the same last available player at once, or a request is replayed; exactly one valid draft pick is recorded. Pin in `tests/server/pvp.test.ts` and the draft constraints in pgTAP.
- An MPI input has missing stats, a zero class median, or only one valid component; no fake zeros or divide-by-zero result is produced. Pin in `tests/pvp/mpi.test.ts`.
- Registration closes while a player is cancelling or a captain is changing a team; only the allowed pre-close action commits, and locked rosters remain organizer-only. Pin in `tests/server/pvp.test.ts`.
- A judge submits the same score twice, a captain disputes after judge approval, or a result correction would affect a started match; duplicates are idempotent and dependent results do not silently change. Pin in `tests/server/pvp.test.ts`.

---

## File Map

- Create `supabase/migrations/20261208120000_murr_arena.sql` for Arena tables, constraints, indexes, RLS/service-only grants, `pvp.manage` persistence, and conditional draft-expiry scheduling.
- Modify `supabase/functions/_shared/contracts/officer-permissions.ts`, `supabase/functions/_shared/officer-permissions/service.ts`, and `src/features/officer-permissions/permissions-page.tsx` to expose and enforce `pvp.manage`.
- Create `supabase/functions/_shared/contracts/pvp.ts`, `supabase/functions/_shared/pvp/service.ts`, `repository.ts`, `algorithms/mpi.ts`, `algorithms/balance.ts`, `algorithms/draft.ts`, `algorithms/schedule.ts`, `algorithms/standings.ts`, and `notifications.ts`.
- Modify `supabase/functions/_shared/app.ts`, `db/schema.ts`, and generated `db/database.types.ts` to register the domain and generated table types.
- Modify `src/app/navigation.ts`, `src/app/router.ts`, and `src/app/shell/app-shell.tsx`; create `src/routes/arena.tsx` and `src/features/arena/` components.
- Create `src/features/arena/api.ts`, `query-keys.ts`, format overview, tournament list/detail/editor, registration, teams, balancing, draft, bracket, match/judge, dispute, rewards, and hall-of-fame views. All forms use TanStack Form + Zod and `useUnsavedChangesGuard`.
- Create `tests/pvp/mpi.test.ts`, `balance.test.ts`, `draft.test.ts`, `schedule.test.ts`, `navigation.test.ts`, and `arena-page.test.tsx`; create `tests/server/pvp.test.ts` and `supabase/tests/database/pvp_arena.test.sql`.
- Modify `scripts/seed-dev.ts` for local 3×3 and 6×6 scenarios and create `e2e/pvp-arena.spec.ts` for step 6.

## Task 1: Organizer Permission and Navigation

**Files:** `contracts/officer-permissions.ts`, `supabase/migrations/20261208120000_murr_arena.sql`, `src/app/navigation.ts`, `src/app/router.ts`, `src/routes/arena.tsx`, `src/features/officer-permissions/permissions-page.tsx`, `src/app/shell/app-shell.tsx`; tests `tests/pvp/navigation.test.ts`, `tests/navigation.test.ts`, `tests/server/officer-permissions.test.ts`.

**Interfaces:** Add the fixed permission code `pvp.manage` with the label «Управлять PvP-турнирами». Add category `arena` and two `INTERNAL_ROLES` sections (`3×3`, `6×6`). `RouteGate` protects both routes for internal roles; its management controls are enabled only for master/admin or an officer with this permission. Master/admin can grant or revoke the officer permission in «Мастерка».

- [x] Write failing tests for the category and its two paths, route access for every role, hidden controls without `pvp.manage`, and save/read of the new permission.
- [x] Run `npx vitest run tests/pvp/navigation.test.ts tests/navigation.test.ts` and `npm run test:server -- tests/server/officer-permissions.test.ts`; confirm failures specifically name the missing permission/category.
- [x] Implement the permission catalog, `Masterka` switch, navigation sections, route gate, and shell’s full-width `/arena/*` layout; extend the permission constraint in the new migration.
- [x] Re-run the targeted tests and confirm member/officer/master/admin visibility and server permission behavior.
- [x] Commit `feat(arena): add protected 3x3 and 6x6 entry points`.

## Task 2: Relational Model and Shared Contracts

**Files:** `supabase/migrations/20261208120000_murr_arena.sql`, `supabase/functions/_shared/db/schema.ts`, generated `database.types.ts`, `contracts/pvp.ts`, `tests/server/pvp.test.ts`, `supabase/tests/database/pvp_arena.test.sql`.

**Interfaces:** Define zod request/response contracts and table types for tournaments, registrations, teams, team membership/requests, draft picks, matches, round scores, match lineups, disputes, rewards, and audit entries. All rows link to existing profile IDs; each tournament stores a format (`3x3` or `6x6`), state, versioned settings, and MPI snapshot configuration.

- [x] Write pgTAP tests for FK behavior, valid formats/states, uniqueness of one registration per user and one team membership per tournament, <=50 team members/requests/disputes, service-only access, cursor indexes, and audit insert-only rules.
- [x] Run `npm run supabase:test`; confirm the new Arena assertions fail before migration.
- [x] Add normalized tables, unique/check constraints, justified indexes, RLS and service-role grants. Store only bounded configuration/snapshots in JSONB; keep audit and match history in rows.
- [x] Run `npm run supabase:types` and update `db/schema.ts`; rerun pgTAP and confirm the constraints and access rules pass.
- [x] Commit `feat(arena): add tournament storage and contracts`.

## Task 3: MPI and Team-Formation Algorithms

**Files:** `supabase/functions/_shared/pvp/algorithms/mpi.ts`, `balance.ts`, `draft.ts`; tests `tests/pvp/mpi.test.ts`, `balance.test.ts`, `draft.test.ts`.

**Interfaces:** `computeClassBaselines(roster)` returns per-class medians; `calculateMpi(stats, baselines, weights)` returns a versioned score plus missing/invalid-field metadata; `balanceEntries(entries, constraints, seed)` returns a reproducible preview; `snakePickOrder(captainCount, round)` returns the turn sequence.

- [x] Write failing tests for the 25/25/10/30/10 weighted normalized formula, medians for odd/even data, missing values, invalid/zero baselines, absent class data, normalized valid weights, repeated classes, role coverage, locked players, imperfect balances, and deterministic seeds.
- [x] Run `npx vitest run tests/pvp/mpi.test.ts tests/pvp/balance.test.ts tests/pvp/draft.test.ts`; confirm failures are about missing calculations.
- [x] Implement pure deterministic functions. Do not write to the database during previews; return explicit warnings for incomplete stats or unsatisfied constraints.
- [x] Run the targeted tests and verify identical inputs/seed yield identical output.
- [ ] Commit `feat(arena): calculate MPI and balance previews`.

## Task 4: Tournament Lifecycle and Registration

**Files:** `pvp/service.ts`, `pvp/repository.ts`, `contracts/pvp.ts`, route wiring in `_shared/app.ts`; tests `tests/server/pvp.test.ts` and `supabase/tests/database/pvp_arena.test.sql`.

**Interfaces:** Implement list/detail/create/update/publish/cancel/transition operations; registration and cancellation; organizer roster corrections; and a single server-side lifecycle transition function. Registration closes at the configured deadline and transitions directly to team formation. Players may cancel or leave until registration closes; after closure only the organizer changes entries. Every write is transactional and checks actor, current state, Moscow-time deadline, tournament format, role, and idempotency.

- [x] Write failing server tests for guest/applicant/reader denial, member registration, one registration per user, draft validation, start/end timestamps, cancellation before/after close, direct registration close, organizer-only post-close corrections, repeated requests, and audited transitions.
- [x] Run `npm run test:server -- tests/server/pvp.test.ts`; confirm the access and state assertions fail before service implementation.
- [x] Implement repositories and services with row locks on tournament/entry state, server-controlled transitions, transaction-scoped audit writes, and no client-controlled status assignment.
- [x] Run the server tests and relevant pgTAP file; confirm concurrent close/cancel operations cannot violate state.
- [ ] Commit `feat(arena): manage tournament lifecycle and registration`.

## Task 5: Premade Teams and Roster Lock

**Files:** `_shared/pvp/service.ts`, `repository.ts`, `contracts/pvp.ts`; tests `tests/server/pvp.test.ts` and pgTAP.

**Interfaces:** Create/rename team, invite member, apply to team, accept/decline request, leave/kick, transfer captain, ready/unready, lock roster, organizer replacement. The selected format determines the complete roster size (3 or 6); there are no substitute positions.

- [x] Write failing tests for captain ownership, self-service cutoff at registration close, unique membership, invitation/application conflicts, one captain, format-size validation, rejection of reserve requests, ready status, lock rules, and audited organizer changes after lock.
- [x] Run the server test and pgTAP assertions; confirm constraints fail on a duplicate member/captain.
- [x] Implement transactional team operations and compact comparison summaries; reject every member/captain write after registration close unless organizer-authorized.
- [x] Run targeted server and pgTAP tests; verify invalid or replayed actions leave team data unchanged.
- [x] Commit `feat(arena): add premade teams and roster controls`.

## Task 6: Balanced Team Formation and MPI Snapshots

**Files:** `_shared/pvp/service.ts`, `repository.ts`, `algorithms/mpi.ts`, `algorithms/balance.ts`; tests `tests/pvp/balance.test.ts`, `tests/server/pvp.test.ts`.

**Interfaces:** Add operations to freeze class baselines and entrant stats, preview/reseed balance, fix a player to a team, move/swap players, validate constraints, and commit a final arrangement. Persist one tournament-level MPI configuration/baseline and one immutable entry snapshot; organizer may re-freeze only before competition starts.

- [x] Write failing tests for snapshot stability after profile changes, same-seed reproducibility, locked players, team size, class/role restrictions, unsupported perfect balance, and odd participant counts that leave unmatched players free.
- [x] Run targeted pure and server tests; confirm snapshots and final validation are missing.
- [x] Implement snapshot, preview and server commit paths; never persist intermediate previews.
- [x] Run tests and verify the server rejects client-tampered MPI or an invalid final composition.
- [x] Commit `feat(arena): freeze MPI and commit balanced teams`.

## Task 7: Captain Draft, Realtime, and Conditional Timeout

**Files:** `_shared/pvp/service.ts`, `repository.ts`, `algorithms/draft.ts`, `app.ts`, migration scheduling function; tests `tests/server/pvp.test.ts`, `tests/pvp/draft.test.ts`, `supabase/tests/database/pvp_arena.test.sql`.

**Interfaces:** Implement captain assignment/order, draft start/pause/resume, pick/organizer override/correction, next-turn calculation, state read, and a cron-secret-protected due-turn operation. A pick is atomic and keyed by tournament/turn; one active tournament uses one Realtime topic.

- [x] Write failing tests for snake order, captain authorization, same-player concurrent pick, pause/resume, organizer correction, cron-secret protection, and repeated auto-pick calls.
- [x] Run targeted unit, server and pgTAP tests; verify the tournament lock serializes picks.
- [x] Implement the persisted captain order, turn timer, pause/resume, override/correction, auto-pick and recovery state. Enable a one-minute Cron only while an active timed auto-pick draft exists; remove it after the last such draft ends. Recheck each due turn by `deps.now()`; do not call the function every minute when no such draft exists.
- [x] Run targeted tests; prove picks do not duplicate and the scheduled route rejects calls without its secret.
- [x] Commit `feat(arena): implement transactional captain draft`.

## Task 8: Tournament Generators and Standings

**Files:** `_shared/pvp/algorithms/schedule.ts`, `standings.ts`, repository/service calls; tests `tests/pvp/schedule.test.ts`, `tests/server/pvp.test.ts`.

**Interfaces:** Generate Round Robin (including odd teams/byes), Single Elimination (including BYE), and configurable group stage/playoffs. Store a stable generation seed and stage/round/match links. `computeStandings(matches, tiebreakRules)` returns a preview; server transition computes official places and only advances after an approved result.

- [x] Write failing tests for unique round-robin pairings and odd rests, bracket sizes and BYEs, group distribution, approved-result filtering, points, head-to-head, round difference, rounds won and additional-match ties.
- [x] Run targeted algorithm tests; confirm the generators and standings rules fail before implementation.
- [x] Implement deterministic round-robin, single-elimination and groups/playoff placeholders; validate locked rosters server-side, persist the seed and schedule settings, and keep preview free of database writes.
- [x] Run pure and server tests; verify the preview writes nothing and a schedule can be committed only once. Result advancement and organizer-selected qualifiers follow with match approval in Task 9.
- [ ] Commit `feat(arena): generate schedules and standings`.

## Task 9: Matches, Judge Panel, Disputes, and Corrections

**Files:** `_shared/pvp/service.ts`, `repository.ts`, `contracts/pvp.ts`; tests `tests/server/pvp.test.ts`, pgTAP.

**Interfaces:** Implement match detail/list, readiness, start, round score/draw/replay/warning/comment, BO1/BO3/BO5 final approval, captain dispute before judge approval, organizer resolution, technical result, result correction with reason, and guarded dependent progression. Preserve actual lineup per match.

- [x] Write failing tests for judge assignment and participant exclusion, team readiness, BO3 round counts, repeated score posts, captain dispute before/after approval, organizer resolution/correction, audit details, and started dependent-match protection.
- [x] Run focused server tests against the isolated local stack; confirm the judge, readiness, result and dispute paths were missing.
- [x] Implement match lineups, judge assignment, readiness/start, BO1/BO3/BO5 scoring, replay/warning/technical results, idempotent round entries, dispute resolution, audited correction and guarded knockout advancement.
- [x] Run server and pgTAP checks; verify 12 server scenarios and 42 database assertions. The shared `check:quick` checks pass through typecheck; its broad UI phase still hits the existing RootLayout render failures.
- [x] Commit `feat(arena): add judging and dispute workflow`.

## Task 10: Rewards, Results, Personal History, and Hall of Fame

**Files:** `_shared/pvp/service.ts`, `repository.ts`, `contracts/pvp.ts`; tests `tests/server/pvp.test.ts`.

**Interfaces:** Persist configurable currency/items/resources and custom rewards by place, distributed to a team or each player; track issue status and optional personal receipt without transferring game assets. Select group-playoff qualifiers after all group matches are approved. Add large-list API operations for tournament archive, all tournament matches, personal matches, judge matches, hall of fame, teams, entries and draft pool. Use the approved cursor order plus `id`; small team roster, requests and dispute lists are capped at 50.

- [x] Write server tests for team/player award allocation, issue and receipt status, completed-only hall of fame, format filters, cursor continuity, malformed cursor and response-limit validation.
- [x] Implement group qualifier selection, final places, prize issue/receipt tracking, and paged tournament archive, matches, entries, teams, draft pool, judge/personal history and hall of fame APIs.
- [x] Run all 557 server tests and 51 Arena database assertions; focused Arena tests pass after reward changes. The shared `check:quick` reaches lint/typecheck but its existing UI phase still has 261 RootLayout render failures.
- [x] Inspect cursor query plans: player-history and judge-history cursors use their indexes; hall-of-fame ordered result scan uses its cursor index. The joined format/completion filter still adds a sort on an empty local database.
- [x] Commit `feat(arena): add tournament history and prize records`.

## Task 11: Audit and Notifications

**Files:** `_shared/pvp/notifications.ts`, `_shared/pvp/service.ts`, existing Telegram/MAX/VK gateways and repositories, `_shared/notifications/service.ts` only if a shared extension is needed; tests `tests/server/pvp.test.ts`, messenger server tests.

**Interfaces:** Use `notify(tx, …)` for the bell and existing push queue. After the Arena transaction commits, send a concise private message to every active linked Telegram/MAX/VK account. Notification sources include invitation/acceptance, registration opening, draft turn, schedule/match changes, advancement, tournament completion, and award. One failed channel does not cancel the Arena action or erase the site notification.

- [x] Write fake-gateway tests covering self-notification exclusion, duplicate source, Telegram/MAX/VK linked delivery, blocked links, failure isolation, and safe logs.
- [x] Run focused Arena notification and lifecycle tests: 16 passed.
- [x] Implement post-commit delivery through existing gateways, preserving bell/push rows and catching failures per channel; connect registration opening, team invitations/acceptance, draft turn, schedule publication, match approval, tournament completion, and award issuance.
- [x] Run all 558 server tests, including the Telegram, MAX and VK gateways. The two legacy database count assertions in `stage3_account.test.sql` were updated to verify named profile functions and triggers after later schema additions; all 19 assertions in that file pass on the isolated stack.
- [x] Commit `feat(arena): notify players through linked channels` (`fa0e06a`).

## Task 12: Member and Organizer Data Hooks and Overview

**Files:** `src/features/arena/api.ts`, `query-keys.ts`, overview/list/tournament detail components, route component; tests `tests/pvp/arena-page.test.tsx`.

**Interfaces:** Use typed `callApi` operations only. Large lists use `useInfiniteQuery`; small lists use `useQuery`. Every write uses `useMutation` and updates only the affected Arena cache keys in `onSuccess`. Format route is the source of the 3×3/6×6 filter.

- [ ] Write failing component/API tests for each format route, role-specific actions, loading/error/empty states, tournament filters, page continuation, and mutation cache updates.
- [ ] Run the targeted Vitest tests; confirm expected routes and components are missing.
- [ ] Implement the member overview, tournament list/detail, teams, my-matches and hall-of-fame interfaces using existing page states and virtual lists.
- [ ] Run targeted component tests and check desktop and 320 px layouts in the local browser after the full module is ready.
- [x] Сохранить доступную часть интерфейса коммитом `feat(arena): add tournament screens and review seed`. Полный перечень сценариев для фильтров, пагинации и обновления кеша остаётся непроверенным.

## Task 13: Tournament Builder and Registration UI

**Files:** `src/features/arena/tournament-create-form.tsx`, registration UI in `arena-page.tsx`, shared form components; tests `tests/arena-page.test.tsx`.

**Interfaces:** Build the approved three-step responsive tournament form with live preview, participant character/role selection, consent, cancellation before close, and registration opened/closed by organizer action. There are no admission-condition, reserve, waitlist, or check-in settings. Use TanStack Form/Zod and `useUnsavedChangesGuard`.

- [ ] Write failing tests for the three creation steps, preview, required fields, 3×3/6×6 defaults, invalid create, unsaved navigation warning, character selection, one user/one entry, self-cancel cutoff, and direct registration-to-team-formation transition.
- [ ] Run targeted tests and confirm the form behavior fails as expected.
- [ ] Implement the tournament builder and player registration views; keep all server decisions authoritative and omit participant check-in.
- [ ] Run tests and inspect validation/errors, keyboard operation and safe-area mobile layout.
- [ ] Commit `feat(arena): build tournament and registration forms`.

## Task 14: Team, Balance, and Draft UI

**Files:** `src/features/arena/team-panel.tsx`, `balance-panel.tsx`, `draft-panel.tsx`, team cards and player list; tests `tests/pvp/arena-page.test.tsx`.

- [ ] Write failing tests for premade application/invitation, captain-only actions, balance preview and locked players, warning display, confirm-final-roster flow, draft queue/history/timer, organizer override, and keyboard/mobile one-handed controls.
- [ ] Run targeted tests and confirm the new controls are absent.
- [ ] Implement responsive team comparison cards, available-player virtual list, captain queue, live team MPI, history and mobile tabbed views; no critical control is hover-only.
- [ ] Run tests and verify losing Realtime connection shows stale state and resynchronizes from server on reconnect.
- [ ] Commit `feat(arena): add team formation and draft controls`.

## Task 15: Bracket, Match, Judge, Dispute, and Reward UI

**Files:** `src/features/arena/bracket.tsx`, `match-card.tsx`, `judge-panel.tsx`, `dispute-panel.tsx`, `reward-panel.tsx`; tests `tests/pvp/arena-page.test.tsx`.

- [ ] Write failing tests for desktop rounds/columns, mobile round cards, current/next match, BO1/3/5 buttons, readiness, score idempotency state, challenge-before-approval, organizer resolution, correction reason, and award recording.
- [ ] Run targeted tests and confirm the new panels/controls are absent.
- [ ] Implement full-width bracket and mobile stage-by-stage presentation; implement large, clear judge controls and states without per-second requests.
- [ ] Run tests and confirm no horizontal page overflow at 320 px and no results are shown as approved before server confirmation.
- [ ] Commit `feat(arena): add bracket, judging, and rewards views`.

## Task 16: Seed Data and End-to-End Acceptance

**Files:** `scripts/seed-dev.ts`, `e2e/pvp-arena.spec.ts`, any final API/client fixes; `tests/pvp/*`, `tests/server/pvp.test.ts`, `supabase/tests/database/pvp_arena.test.sql`.

- [x] Add local-only sample tournaments for both formats, registrations, teams, a completed match, award status, and officers with/without `pvp.manage`. Do not add or copy data to production.
- [ ] Add active-match and judge-assignment samples; expand end-to-end coverage before publication.
- [x] Write Playwright cases for both formats, member access, officer permission, create/publish/register consent, no auto-created ordinary event, and 320 px layout. Per the project rule, do not run E2E locally.
- [ ] Add Playwright cases for Premade, Balanced, Draft, full-roster lock, bracket, judge score, dispute, completion, notifications, and archive; exercise fake bot endpoints for Telegram/MAX/VK.
- [ ] Run unit/component tests, `npm run test:server`, `npm run supabase:test`, `npm run check:quick`, and `npm run security:check`. Do not run E2E locally; CI runs it after the owner accepts and the site is pushed at step 6.
- [ ] Review all AR-01–AR-39/OFP-15–16 criteria against code and tests; verify resource estimates without claiming cloud measurements.
- [ ] Commit `feat(arena): complete PvP tournament module` with clean `git status`.

## Task 17: Standalone Hall of Fame

**Files:** `src/app/navigation.ts`, `src/app/router.ts`, `src/routes/arena.tsx`, `src/features/arena/api.ts`, `query-keys.ts`, new `hall-of-fame-page.tsx`, `arena-page.tsx`; `_shared/contracts/pvp.ts`, `_shared/pvp/service.ts`, `repository.ts`; tests `tests/pvp/navigation.test.ts`, `tests/arena-hall.test.tsx`, `tests/server/pvp.test.ts`; `e2e/pvp-arena.spec.ts`.

**Interfaces:** Add the internal route `/arena/hall` as the third child of category `arena`, labeled «Зал славы». The page calls `pvp/hall-of-fame` with `format: 'all' | '3x3' | '6x6'`; the server applies the format and completed-tournament filters before cursor pagination. Include tournament format in hall rows so combined results remain identifiable. Keep the tournament archive on each format route, remove the embedded Hall of Fame panel from `ArenaPage`, and key the infinite query by selected filter.

- [x] Write failing tests for the three navigation paths and «Murr Arena» category label; protect `/arena/hall` from guest, applicant, and reader roles; render all-format, 3×3 and 6×6 filters and assert the selected server request; test the all-format server request and cursor continuation.
- [x] Run focused Vitest and server tests; the missing route failed in navigation, and the missing all-format schema failed with `validation_failed` before implementation.
- [x] Add a Hall of Fame format schema that accepts only `all`, `3x3`, or `6x6`; query completed tournament results with the selected format filter before applying the existing stable cursor; return each result's format.
- [x] Add the internal route and standalone responsive page with all-format default, explicit filter, empty/error/loading states, and cursor continuation; remove the embedded Hall panel and update format-specific navigation. Also exclude the new route from section placeholders to prevent a duplicate route ID.
- [x] Run focused component, navigation, and server tests; 27 focused UI tests and all 558 server tests pass. The route access test covers every role; changing filters starts from a null cursor.
- [x] Add an e2e case for a clan member opening `/arena/hall`, seeing «Все форматы», and switching to 6×6. Write only; the project runs e2e in CI after step 6, never locally.
- [x] Commit `feat(arena): add standalone hall of fame` (`37764dd`).

## Task 18: Admin-only staged access

**Files:** `src/features/arena/arena-page.tsx`, `hall-of-fame-page.tsx`, navigation/access tests, Arena requirements and module decisions.

**Interface:** Keep the category visible to internal roles. Members, officers and masters receive the standard section placeholder on all three pages; admins receive the existing working pages. Guests, applicants and readers continue to have no category or route access.

- [x] Write failing component tests for placeholder behavior on both format pages and Hall of Fame, and verify admins retain the working pages. RED: seven placeholder assertions failed because all roles rendered the working pages.
- [x] Implement the shared admin-only page gate and update requirements and plan.
- [x] Run focused component/navigation tests (36 passed), typecheck, lint, architecture, security and formatting checks. Write the updated Playwright access cases; do not run E2E locally.
- [ ] Commit `feat(arena): gate Murr Arena rollout to admins`.

## Manual Review Setup (Project Step 4)

Run `npm run review:prepare`; keep `npm run e2e:functions` and `npm run dev` in the background. In this session, the default local ports were occupied by another workspace, so the review stack was prepared on isolated ports 55431–55434 and the seed was written only there. Provide `http://127.0.0.1:5173`, the temporary seed logins and `TEST_PASSWORD`, and a check list for member, captain, judge, organizer, master and admin. Show both formats, standalone Hall of Fame with each filter, a full tournament cycle, an officer with/without `pvp.manage`, draft/judge/bracket at 320 px and on desktop, linked notifications through the local bot mocks, and confirm an ordinary event was not created automatically. The 320, 768, 1366, 1440, 1920, 2560, and 3440 px page widths were checked for horizontal overflow. Wait for «Принять и выложить на сайт» or «Есть замечания» before proceeding.

## Release (Project Step 6)

Only after explicit manual acceptance: run the project’s clean-status and security checks, push `main`, inspect the release plan and CI, use `npm run release -- --yes`, verify `https://pwmurr.ru`, then stop local site/functions/Supabase processes. Do not publish, push, or run cloud release commands before acceptance.
