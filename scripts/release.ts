// Шаг 6 процесса сопровождающего (AGENTS.md): «Обычный выпуск» из
// docs/operations/deploy.md одной командой. Backend — свой сервер с Supabase
// (доступ по SSH, scripts/vps.ts), сайт — GitHub Pages. Выкладывает только то,
// что изменилось между origin/public и main:
//   supabase/migrations/           → db push через SSH-туннель (сначала --dry-run);
//   supabase/functions/, shared/   → код функции api и её перезапуск; если она
//                                    не ответила, возвращается прежний код;
//   supabase/templates/            → шаблоны писем и перезапуск Auth;
//   всё                            → git push origin main:public и «Deploy GitHub Pages».
// Перед выкладкой: main чистая и отправлена, CI для её коммита зелёный
// (ждёт, если идёт). После: проверка https://pwmurr.ru и функции api.
// Настройки и секреты сервера скрипт не меняет: если изменился .env.example
// или supabase/config.toml, нужен флаг --settings-checked (deploy.md,
// «Настройки и секреты сервера»).
// Запуск:
//   npm run release              — только план и готовность, ничего не меняет;
//   npm run release -- --yes     — выкладка (только после «Принять» на шаге 6).
// Секреты передаются командам через окружение и не печатаются.
import { report, run, sleep, tail, type RunResult } from './local-env.ts'
import { releasePlan } from './release-plan.ts'
import {
  API_PROBE,
  SERVER_DIR,
  apiScript,
  pushMigrations,
  serverHost,
  ssh,
  templatesScript,
  uploadCommit,
} from './vps.ts'

const apply = process.argv.includes('--yes')
const settingsChecked = process.argv.includes('--settings-checked')
const SITE = 'https://pwmurr.ru/'
const done: string[] = []

function stop(message: string): never {
  report.fail(message)
  if (done.length > 0) {
    console.log(`\nУже выложено: ${done.join('; ')}.`)
  }
  console.log('\nВЫКЛАДКА ОСТАНОВЛЕНА.')
  process.exit(1)
}

function must(command: string, what: string): string {
  const result = run(command)
  if (!result.ok) {
    stop(`${what} — ошибка:\n${tail(result.out)}`)
  }
  return result.out
}

/** Миграции; ошибка туннеля или пароля — тоже остановка с отчётом. */
async function migrate(dryRun: boolean): Promise<RunResult> {
  try {
    return await pushMigrations(dryRun)
  } catch (error) {
    return {
      ok: false,
      out: error instanceof Error ? error.message : String(error),
    }
  }
}

type Run = { databaseId: number; status: string; conclusion: string }

/** Последний прогон workflow для коммита; ждёт его появления до 2 минут. */
async function findRun(
  workflow: string,
  sha: string,
): Promise<Run | undefined> {
  for (let waited = 0; waited <= 120_000; waited += 10_000) {
    const runs = JSON.parse(
      must(
        `gh run list --workflow ${workflow} --commit ${sha} --limit 1 --json databaseId,status,conclusion`,
        `Список прогонов ${workflow}`,
      ),
    ) as Run[]
    if (runs[0]) {
      return runs[0]
    }
    await sleep(10_000)
  }
  return undefined
}

/** Ждёт завершения прогона; true — зелёный. */
function watchRun(id: number): boolean {
  return run(`gh run watch ${id} --exit-status --compact --interval 30`).ok
}

// 1. Ветка.
report.step('Ветка main')
if (run('git branch --show-current').out.trim() !== 'main') {
  stop('Открыта не main.')
}
if (run('git status --porcelain').out.trim()) {
  stop('Есть несохранённые изменения: сначала сохранить их коммитом.')
}
must('git fetch origin main public', 'git fetch')
const sha = must('git rev-parse HEAD', 'git rev-parse').trim()
if (sha !== must('git rev-parse origin/main', 'git rev-parse').trim()) {
  stop('main не совпадает с origin/main: сначала git push origin main.')
}
if (!run(`git merge-base --is-ancestor origin/public ${sha}`).ok) {
  stop(
    'origin/public не является предком main: fast-forward невозможен, нужен разработчик.',
  )
}
report.ok(`main ${sha.slice(0, 7)} отправлена`)

// 2. Что изменилось.
report.step('Что выкладывается')
const files = must(`git diff --name-only origin/public ${sha}`, 'git diff')
  .split(/\r?\n/)
  .filter(Boolean)
if (files.length === 0) {
  report.ok('Нечего выкладывать: сайт уже на этом коммите.')
  process.exit(0)
}
const plan = releasePlan(files)
const backend = plan.migrations || plan.api || plan.templates
const yesNo = (value: boolean) => (value ? 'да' : 'нет')
console.log(`Файлов изменено: ${files.length}
  миграции базы:        ${yesNo(plan.migrations)}
  функция api:          ${yesNo(plan.api)}
  шаблоны писем:        ${yesNo(plan.templates)}
  сайт (ветка public):  да`)
if (plan.manual.length > 0) {
  report.note(
    `Изменились ${plan.manual.join(', ')}: проверить, нужны ли новые настройки или секреты на сервере (deploy.md, «Настройки и секреты сервера»), затем запуск с --settings-checked.`,
  )
}

// 3. Готовность к выкладке.
report.step('Готовность')
if (backend) {
  if (!serverHost()) {
    stop('В .env нет VPS_SSH (или значение неверно): нужен доступ к серверу.')
  }
  const server = ssh(`test -f ${SERVER_DIR}/run.sh`)
  if (!server.ok) {
    stop(`Нет доступа к серверу по SSH:\n${tail(server.out)}`)
  }
  report.ok('Сервер доступен по SSH')
}
if (plan.migrations) {
  const dryRun = await migrate(true)
  if (!dryRun.ok) {
    stop(`Проверка миграций (--dry-run) не прошла:\n${tail(dryRun.out)}`)
  }
  report.ok(`Проверка миграций (--dry-run):\n${tail(dryRun.out)}`)
}
const ci = await findRun('ci.yml', sha)
if (!ci) {
  stop('Прогон CI для этого коммита не найден.')
}
if (ci.status === 'completed' && ci.conclusion !== 'success') {
  stop(
    `CI красный (${ci.conclusion}): gh run view ${ci.databaseId} --log-failed`,
  )
}
if (!apply) {
  report.ok(
    `CI: ${ci.status === 'completed' ? 'зелёный' : 'ещё идёт'} (прогон ${ci.databaseId})`,
  )
  console.log(
    '\nПЛАН ГОТОВ. Ничего не изменено; выкладка — npm run release -- --yes.',
  )
  process.exit(0)
}
if (plan.manual.length > 0 && !settingsChecked) {
  stop(
    `Изменились ${plan.manual.join(', ')}: проверить настройки сервера и запустить с --settings-checked.`,
  )
}
if (ci.status !== 'completed') {
  report.note(`CI ещё идёт, жду (прогон ${ci.databaseId})…`)
}
if (!watchRun(ci.databaseId)) {
  stop(`CI красный: gh run view ${ci.databaseId} --log-failed`)
}
report.ok('CI зелёный')

// 4. Выкладка: сначала backend, затем клиент.
if (plan.migrations) {
  report.step('Миграции базы')
  const result = await migrate(false)
  if (!result.ok) {
    stop(`Миграции не применились:\n${tail(result.out)}`)
  }
  report.ok(tail(result.out))
  done.push('миграции базы')
}
if (plan.api || plan.templates) {
  const upload = uploadCommit(sha)
  if (!upload.ok) {
    stop(`Файлы не загружены на сервер:\n${tail(upload.out)}`)
  }
}
if (plan.api) {
  report.step('Функция api')
  const result = ssh('bash -s', apiScript())
  if (!result.ok) {
    stop(`Функция api не выложена:\n${tail(result.out)}`)
  }
  report.ok('Новый код работает')
  done.push('функция api')
}
if (plan.templates) {
  report.step('Шаблоны писем')
  const result = ssh('bash -s', templatesScript())
  if (!result.ok) {
    stop(`Шаблоны писем не выложены:\n${tail(result.out)}`)
  }
  done.push('шаблоны писем')
}

report.step('Сайт')
must('git push origin main:public', 'git push origin main:public')
const pages = await findRun('pages.yml', sha)
if (!pages) {
  stop('Прогон «Deploy GitHub Pages» не найден.')
}
if (!watchRun(pages.databaseId)) {
  stop(
    `«Deploy GitHub Pages» красный: gh run view ${pages.databaseId} --log-failed`,
  )
}
done.push('сайт')
report.ok('Deploy GitHub Pages зелёный')

// 5. Проверка.
report.step('Проверка')
const site = await fetch(SITE)
const api = await fetch(API_PROBE, { method: 'POST' })
if (!site.ok || !api.ok) {
  stop(`Проверка не прошла: сайт ${site.status}, функция api ${api.status}.`)
}
report.ok(`${SITE} — ${site.status}, функция api — ${api.status}`)
console.log(`\nВЫЛОЖЕНО: ${done.join('; ')}.`)
