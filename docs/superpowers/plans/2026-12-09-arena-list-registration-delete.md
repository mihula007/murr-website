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

- [x] **Step 1: Write failing server tests** for detail registration state, deleting a pre-start tournament with registrations/teams/matches, preserving prior audit plus a deletion audit row, no new notifications, rejecting deletion after `started_at` even when state is `cancelled`, and rejecting an actor without organizer rights.
- [x] **Step 2: Run `npm run test:server`** and confirm the new cases fail because the detail fields and delete operation are missing.
- [x] **Step 3: Add migration and pgTAP assertions** for nullable audit reference, `ON DELETE SET NULL`, and the narrowly allowed FK detachment. Keep all other audit mutation rejected.
- [x] **Step 4: Implement repository/service/API changes**. Lock the tournament first, recheck `started_at` under that lock, write `deleted` audit details (title, format, previous state), delete child rows in dependency order, and resynchronize draft cron.
- [x] **Step 5: Apply local migrations and run `npm run test:server` (565 tests) and `npm run supabase:test` (333 assertions)**; deletion and started-match protection pass.
- [x] **Step 6: Commit** as `feat(arena): безопасно удалять турниры до начала` (`7dec5ee`).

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

- [x] **Step 1: Write component tests** for unregistered and registered states, cancellation availability, and the cancellation request.
- [x] **Step 2: Run the component tests against the previous page** and confirm the new cases fail.
- [x] **Step 3: Pass the server-provided registration state and cancellation eligibility to the panel**; the server remains authoritative.
- [x] **Step 4: Run `npx vitest run tests/arena-page.test.tsx` (19 passed) and `npm run test:server` (565 passed)**.
- [x] **Step 5: Save with the page changes** in `feat(arena): обновить страницы турниров` (`6254b48`).

### Task 3: Simplify format pages and reload saved rewards

**Files:**

- Modify: `src/features/arena/arena-page.tsx`
- Modify: `src/features/arena/api.ts` and `src/features/arena/query-keys.ts` to remove unused personal-match page state if no other client consumer exists.
- Modify: `tests/arena-page.test.tsx`

**Interfaces:**

- The format page requests all tournament states and renders no status filter or «Мои матчи» block.
- `RewardConfigPanel` consumes the saved `settings.rewards` array and maps place/type/quantity/distribution/description into the three form cards; absent places use existing defaults.
- The delete control is visible only to organizers when `has_started_match` is false and uses the existing alert-confirmation pattern before `pvp/tournament-delete`.

- [x] **Step 1: Write component tests** for both formats lacking the filter and «Мои матчи» block, reward hydration, delete confirmation/cancellation, and hiding delete after a match starts.
- [x] **Step 2: Run the component tests against the previous page** and confirm the new behaviors fail.
- [x] **Step 3: Remove the page controls, restore saved reward values, and add organizer-only deletion confirmation** that closes the detail view after success.
- [x] **Step 4: Run `npx vitest run tests/arena-page.test.tsx` (19 passed)**; the existing narrow viewport assertion remains green.
- [x] **Step 5: Save with the registration page changes** in `feat(arena): обновить страницы турниров` (`6254b48`).

### Task 4: End-to-end scenario and step 3 checks

**Files:**

- Modify: `e2e/pvp-arena.spec.ts`
- Update only the plan checkboxes and wording in this plan if implementation reveals a mismatch.

- [x] **Step 1: Extend the Arena E2E scenario** for repeat-registration state, reward-plan persistence after reopening, deletion confirmation/audit preservation, and the removed page controls. Started-match protection and no-notification behavior are covered by server/component tests.
- [x] **Step 2: Run `npm run check:quick`** and resolve all failures (333 affected tests passed).
- [x] **Step 3: Apply local migrations, then run `npm run test:server` (565 passed) and `npm run supabase:test` (333 passed)** after the last backend/schema change.
- [x] **Step 4: Run `npm run security:check` and inspect `git diff --check` plus `git status --short`** before the implementation commit.
- [x] **Step 5: Commit** as `test(arena): проверить удаление и повторную регистрацию` (`1c9aa6e`).

**Проверка `npm run check:quick`.** Первый запуск показал сбой тестов маршрутов: `SplashGate` оборачивал `AppShell` вокруг `<Outlet />`, и в сочетании с реальными маршрутными страницами React получал неопределённый элемент. Устранено перестановкой оболочки и заставки; видимость заставки передаётся оболочке, чтобы шапка, ссылка перехода к содержимому и подвал оставались `inert` до закрытия заставки. Повторный запуск `npm run check:quick` проходит.

The E2E suite is written in step 3 but runs in CI only after the owner accepts and the change is pushed in step 6.

### Замечания ручной проверки: визуальный референс

- [x] Изучить `Murr_Arena_Step_10_Hall_Header_Fixed.html` как образец общего заголовка, слогана, вкладок разделов и размещения действия создания рядом с заголовком списка.
- [x] Подключить единый заголовок и вкладки для 3×3, 6×6 и Зала славы; оставить существующий конструктор, API и сохранение данных.
- [x] Показывать для игровых классов только иконки из каталога, без видимых названий; демонстрационные переключение ролей и временное хранение из образца не переносить.
- [x] Убрать декоративную пустую полосу на страницах Arena и уменьшить верхний отступ содержимого.
- [x] Заменить системный ввод даты и времени на календарь Arena с выбором дня, месяца и времени по МСК.

Объединение участников и наград в шаге конструктора и сохранение плана вместе с черновиком описаны в отдельном плане: `docs/superpowers/plans/2026-12-09-arena-participants-rewards.md`.
