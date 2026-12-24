// Доступ к рабочему серверу (docs/operations/deploy.md) по SSH: release.ts и
// session-prepare.ts. Адрес входа — только в `.env` (VPS_SSH), вход — по ключу.
// Секреты сервера не печатаются и не попадают в командную строку.
import { spawn, spawnSync } from 'node:child_process'
import { connect } from 'node:net'
import { childEnv, run, sleep, type RunResult } from './local-env.ts'

/** Публичный адрес Supabase на сервере; он же в сборке сайта. */
export const API_ORIGIN = 'https://api.pwmurr.ru'
export const API_PROBE = `${API_ORIGIN}/functions/v1/api/catalog/classes`
/** Папка Supabase в домашней папке пользователя сервера. */
export const SERVER_DIR = 'supabase-project'

const TUNNEL_PORT = 55432
const SSH_OPTIONS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15']

/** `пользователь@адрес` или имя из ~/.ssh/config; иначе undefined. */
export function serverHost(value = childEnv.VPS_SSH ?? ''): string | undefined {
  return /^[A-Za-z0-9_][A-Za-z0-9_.@-]*$/.test(value) ? value : undefined
}

function requireHost(): string {
  const host = serverHost()
  if (!host) {
    throw new Error('VPS_SSH в .env пуст или записан неверно.')
  }
  return host
}

/** Команда на сервере; `input` уходит в её стандартный ввод. */
export function ssh(command: string, input?: string | Buffer): RunResult {
  const result = spawnSync('ssh', [...SSH_OPTIONS, requireHost(), command], {
    input: input ?? '',
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  })
  return {
    ok: result.status === 0,
    out: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  }
}

/** Одно значение из `.env` сервера. Не печатать. */
function serverEnv(name: string): string {
  const result = ssh(`sed -n 's/^${name}=//p' ${SERVER_DIR}/.env`)
  const value = result.out.trim()
  if (!result.ok || !value || /\s/.test(value)) {
    throw new Error(`Не удалось прочитать ${name} на сервере.`)
  }
  return value
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/**
 * `supabase db push` в базу сервера через временный SSH-туннель: порт базы
 * наружу закрыт. Пароль передаётся через PGPASSWORD, а не в адресе.
 */
export async function pushMigrations(dryRun: boolean): Promise<RunResult> {
  if (await portOpen(TUNNEL_PORT)) {
    throw new Error(`Порт ${TUNNEL_PORT} занят: закрыть прежний туннель.`)
  }
  const password = serverEnv('POSTGRES_PASSWORD')
  const tenant = serverEnv('POOLER_TENANT_ID')
  const tunnel = spawn(
    'ssh',
    [
      ...SSH_OPTIONS,
      '-o',
      'ExitOnForwardFailure=yes',
      '-N',
      '-L',
      `${TUNNEL_PORT}:127.0.0.1:5432`,
      requireHost(),
    ],
    { stdio: 'ignore', windowsHide: true },
  )
  try {
    for (let attempt = 0; !(await portOpen(TUNNEL_PORT)); attempt += 1) {
      if (attempt >= 30 || tunnel.exitCode !== null) {
        throw new Error('SSH-туннель к базе не открылся.')
      }
      await sleep(500)
    }
    const url = `postgresql://postgres.${tenant}@127.0.0.1:${TUNNEL_PORT}/postgres?sslmode=disable`
    return run(
      `npx supabase db push "--remote=${url}" ${dryRun ? '--dry-run' : '--yes'}`,
      { env: { PGPASSWORD: password } },
    )
  } finally {
    tunnel.kill()
  }
}

/** Файлы коммита — на сервер, во временную папку `volumes/.release-new`. */
export function uploadCommit(sha: string): RunResult {
  const archive = spawnSync(
    'git',
    [
      'archive',
      '--format=tar',
      sha,
      'supabase/functions/api',
      'supabase/functions/_shared',
      'supabase/templates',
      'shared',
    ],
    { maxBuffer: 256 * 1024 * 1024, windowsHide: true },
  )
  if (archive.status !== 0) {
    return { ok: false, out: archive.stderr.toString('utf8') }
  }
  const target = `${SERVER_DIR}/volumes/.release-new`
  return ssh(
    `rm -rf ${target} && mkdir -p ${target} && tar -x -C ${target}`,
    archive.stdout,
  )
}

/**
 * Заменяет код функции загруженным и перезапускает её. Если функция не
 * ответила за минуту, возвращает прежний код (`volumes/.release-previous`).
 */
export function apiScript(dir = SERVER_DIR, probe = API_PROBE): string {
  return `set -euo pipefail
apply() {
  rsync -a --checksum --delete "$1/supabase/functions/api/" volumes/functions/api/
  rsync -a --checksum --delete "$1/supabase/functions/_shared/" volumes/functions/_shared/
  rsync -a --checksum --delete "$1/shared/" volumes/shared/
  install -m 644 "$1/supabase/functions/api/deno.json" volumes/functions/deno.jsonc
}
healthy() {
  for _ in $(seq 1 20); do
    if curl -sf -m 10 -o /dev/null -X POST '${probe}'; then return 0; fi
    sleep 3
  done
  return 1
}
main() {
  cd '${dir}'
  new=volumes/.release-new
  old=volumes/.release-previous
  test -f "$new/supabase/functions/api/index.ts"
  test -f "$new/supabase/functions/api/deno.json"
  test -d "$new/shared"
  chown -R "$(id -u):$(id -g)" "$new"
  chmod -R a+rX "$new"
  rm -rf "$old"
  mkdir -p "$old/supabase/functions"
  cp -a volumes/functions/api volumes/functions/_shared "$old/supabase/functions/"
  cp -a volumes/shared "$old/shared"
  if apply "$new" && sh run.sh restart functions && healthy; then
    echo 'Функция работает.'
    return 0
  fi
  echo 'Новая функция не отвечает, возвращаю прежнюю.'
  apply "$old"
  sh run.sh restart functions
  if healthy; then echo 'Прежняя функция работает.'; else echo 'ПРЕЖНЯЯ ФУНКЦИЯ НЕ ОТВЕЧАЕТ.'; fi
  return 1
}
main </dev/null
`
}

/** Шаблоны писем: Auth читает их при отправке, перезапуск сбрасывает кеш. */
export function templatesScript(dir = SERVER_DIR): string {
  return `set -euo pipefail
main() {
  cd '${dir}'
  chmod -R a+rX volumes/.release-new
  test -f volumes/.release-new/supabase/templates/confirmation.html
  rsync -a --checksum --delete volumes/.release-new/supabase/templates/ volumes/templates/
  sh run.sh restart auth
}
main </dev/null
`
}
