// Шаг 6 процесса сопровождающего (AGENTS.md): «Обычный выпуск» из
// docs/operations/deploy.md одной командой. Сам релиз выполняет GitHub
// (.github/workflows/pages.yml) после push в `public`: ждёт зелёного CI,
// собирает сайт, обновляет сервер и публикует сайт. Этому компьютеру нужен
// только доступ к GitHub; после запуска его можно выключить.
// Скрипт проверяет готовность, перематывает `public` и ждёт результата.
// Настройки и секреты сервера релиз не меняет: если изменился .env.example
// или supabase/config.toml, нужен флаг --settings-checked (deploy.md,
// «Настройки и секреты сервера»).
// Запуск:
//   npm run release              — только план и готовность, ничего не меняет;
//   npm run release -- --yes     — выкладка (только после «Принять» на шаге 6).
import { report, run, sleep, tail } from './local-env.ts'
import { releasePlan } from './release-plan.ts'

const apply = process.argv.includes('--yes')
const settingsChecked = process.argv.includes('--settings-checked')
const SITE = 'https://pwmurr.ru/'
const API_PROBE = 'https://api.pwmurr.ru/functions/v1/api/catalog/classes'

function stop(message: string): never {
  report.fail(message)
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

type Run = { databaseId: number; status: string; conclusion: string }

/** Последний прогон workflow для коммита; ждёт его появления до 2 минут. */
async function findRun(
  workflow: string,
  branch: string,
  sha: string,
): Promise<Run | undefined> {
  for (let waited = 0; waited <= 120_000; waited += 10_000) {
    const runs = JSON.parse(
      must(
        `gh run list --workflow ${workflow} --branch ${branch} --commit ${sha} --limit 1 --json databaseId,status,conclusion`,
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
const ci = await findRun('ci.yml', 'main', sha)
if (!ci) {
  stop('Прогон CI для этого коммита не найден.')
}
if (ci.status === 'completed' && ci.conclusion !== 'success') {
  stop(
    `CI красный (${ci.conclusion}): gh run view ${ci.databaseId} --log-failed`,
  )
}
report.ok(
  `CI: ${ci.status === 'completed' ? 'зелёный' : 'ещё идёт, релиз дождётся его'} (прогон ${ci.databaseId})`,
)
if (!apply) {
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

// 4. Выкладка: дальше всё делает GitHub.
report.step('Выкладка')
must(`git push origin ${sha}:refs/heads/public`, 'git push в public')
const release = await findRun('pages.yml', 'public', sha)
if (!release) {
  stop('Прогон «Release» не найден: проверить вкладку Actions на GitHub.')
}
report.ok(
  `Релиз запущен на GitHub (прогон ${release.databaseId}), жду. Компьютер можно выключить: релиз продолжится.`,
)
if (!watchRun(release.databaseId)) {
  stop(
    `Релиз не прошёл: gh run view ${release.databaseId} --log-failed. По журналу видно, обновлён ли сервер.`,
  )
}
report.ok('Сервер обновлён, сайт опубликован')

// 5. Проверка.
report.step('Проверка')
const site = await fetch(SITE)
const api = await fetch(API_PROBE, { method: 'POST' })
if (!site.ok || !api.ok) {
  stop(`Проверка не прошла: сайт ${site.status}, функция api ${api.status}.`)
}
report.ok(`${SITE} — ${site.status}, функция api — ${api.status}`)
console.log('\nВЫЛОЖЕНО.')
