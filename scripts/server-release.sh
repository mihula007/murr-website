#!/bin/bash
# Обновление backend на рабочем сервере (docs/operations/deploy.md).
# Установлен на сервере как /usr/local/sbin/murr-release и запускается только
# по ключу релиза из GitHub Actions: параметров не принимает, архив коммита
# (git archive) читает из стандартного ввода. Изменение этого файла в Git само
# сервер не меняет: установить заново по deploy.md.
# Вывод попадает в публичный журнал GitHub: ни данных, ни секретов в нём нет.
set -euo pipefail
umask 022

# Переопределяются только в проверке; sudo эти переменные не пропускает.
DIR="${MURR_DIR:-/root/supabase-project}"
PROBE="${MURR_PROBE:-https://api.pwmurr.ru/functions/v1/api/catalog/classes}"
DB_CONTAINER="${MURR_DB_CONTAINER:-supabase-db}"
DB_NAME="${MURR_DB_NAME:-postgres}"
ATTEMPTS="${MURR_ATTEMPTS:-20}"
MAX_BYTES=$((50 * 1024 * 1024))
MAX_MIGRATION_BYTES=100000

fail() {
  echo "ОШИБКА: $*"
  exit 1
}

# VERBOSITY=terse: без строки DETAIL, в которой бывают значения из таблиц.
db() {
  docker exec "$DB_CONTAINER" psql -U postgres -d "$DB_NAME" -X -qAt \
    -v ON_ERROR_STOP=1 -v VERBOSITY=terse "$@" </dev/null 2>&1
}

healthy() {
  local attempt
  for ((attempt = 0; attempt < ATTEMPTS; attempt += 1)); do
    if curl -sf -m 10 -o /dev/null -X POST "$PROBE"; then
      return 0
    fi
    sleep 3
  done
  return 1
}

restart() {
  sh run.sh restart "$1" </dev/null >/dev/null 2>&1
}

unpack() {
  # Зависшая передача не должна держать блокировку.
  timeout 300 head -c "$MAX_BYTES" |
    tar -x -C "$new" --no-same-owner --no-same-permissions ||
    fail 'архив не распакован.'
  if [ -n "$(find "$new" ! -type f ! -type d -print -quit)" ]; then
    fail 'в архиве есть ссылки или особые файлы.'
  fi
  local path
  for path in supabase/functions/api/index.ts supabase/functions/api/deno.json \
    supabase/functions/_shared supabase/migrations shared \
    supabase/templates/confirmation.html supabase/templates/recovery.html; do
    [ -e "$new/$path" ] || fail "в архиве нет $path."
  done
}

migrate() {
  local applied last file name version sql count=0
  applied="$(db -c 'select version from supabase_migrations.schema_migrations order by 1')" ||
    fail 'список миграций не прочитан.'
  last="$(tail -n 1 <<<"$applied")"
  # Сначала проверяются все новые миграции, потом применяются.
  local pending=()
  for file in "$new"/supabase/migrations/*.sql; do
    name="$(basename "$file")"
    [[ "$name" =~ ^[0-9]{14}_[a-z0-9_]+\.sql$ ]] ||
      fail "неверное имя миграции $name."
    version="${name%%_*}"
    if grep -qx "$version" <<<"$applied"; then
      continue
    fi
    [[ "$version" > "$last" ]] ||
      fail "миграция $name старше уже применённых: дать ей новое время."
    [ "$(wc -c <"$file")" -le "$MAX_MIGRATION_BYTES" ] ||
      fail "миграция $name слишком большая."
    pending+=("$file")
  done
  for file in ${pending[@]+"${pending[@]}"}; do
    name="$(basename "$file" .sql)"
    # Через -c psql не выполняет свои команды (\!, \copy); одна транзакция.
    sql="-- $name"$'\n'"$(cat "$file")"
    db -1 -c "$sql" -c "insert into supabase_migrations.schema_migrations (version, name, statements) values ('${name%%_*}', '${name#*_}', '{}')" ||
      fail "миграция $name не применена, база осталась прежней."
    echo "Миграция применена: $name"
    count=$((count + 1))
  done
  [ "$count" -gt 0 ] || echo 'Миграции: новых нет.'
}

same_api() {
  diff -rq "$1/supabase/functions/api" volumes/functions/api &&
    diff -rq "$1/supabase/functions/_shared" volumes/functions/_shared &&
    diff -rq "$1/shared" volumes/shared &&
    cmp "$1/supabase/functions/api/deno.json" volumes/functions/deno.jsonc
}

copy_api() {
  rsync -a --checksum --delete "$1/supabase/functions/api/" volumes/functions/api/ &&
    rsync -a --checksum --delete "$1/supabase/functions/_shared/" volumes/functions/_shared/ &&
    rsync -a --checksum --delete "$1/shared/" volumes/shared/ &&
    install -m 644 "$1/supabase/functions/api/deno.json" volumes/functions/deno.jsonc
}

update_api() {
  if same_api "$new" >/dev/null 2>&1; then
    echo 'Функция api: без изменений.'
    return 0
  fi
  local old=volumes/.release-previous
  rm -rf "$old"
  mkdir -p "$old/supabase/functions"
  cp -a volumes/functions/api volumes/functions/_shared "$old/supabase/functions/"
  cp -a volumes/shared "$old/shared"
  if copy_api "$new" && restart functions && healthy; then
    echo 'Функция api: обновлена.'
    return 0
  fi
  echo 'Новая функция не отвечает, возвращаю прежнюю.'
  copy_api "$old"
  restart functions || true
  healthy || fail 'ПРЕЖНЯЯ ФУНКЦИЯ ТОЖЕ НЕ ОТВЕЧАЕТ, нужен вход на сервер.'
  fail 'функция api не обновлена, работает прежняя.'
}

update_templates() {
  if diff -rq "$new/supabase/templates" volumes/templates >/dev/null 2>&1; then
    echo 'Шаблоны писем: без изменений.'
    return 0
  fi
  rsync -a --checksum --delete "$new/supabase/templates/" volumes/templates/
  restart auth || fail 'служба Auth не перезапустилась.'
  echo 'Шаблоны писем: обновлены.'
}

main() {
  [ "$#" -eq 0 ] || fail 'параметры не поддерживаются.'
  exec 9>/run/lock/murr-release.lock
  flock -w 300 9 || fail 'идёт другая выкладка.'
  cd "$DIR"
  new="$(mktemp -d /var/tmp/murr-release.XXXXXX)"
  trap 'rm -rf "$new"' EXIT
  unpack
  chmod -R a+rX "$new"
  migrate
  update_api
  update_templates
  healthy || fail 'функция api не отвечает.'
  echo 'Сервер обновлён.'
}

main "$@"
