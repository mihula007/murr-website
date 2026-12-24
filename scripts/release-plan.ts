// Что выкладывать по списку изменённых файлов (release.ts). Отдельно от
// release.ts, чтобы правила проверялись тестом без сервера и GitHub.
export type ReleasePlan = {
  migrations: boolean
  /** Функция `api`: её код и общий каталог `shared/`, который она импортирует. */
  api: boolean
  templates: boolean
  /** Меняются вручную на сервере: релиз требует подтверждения. */
  manual: string[]
}

const MANUAL_FILES = ['.env.example', 'supabase/config.toml']

export function releasePlan(files: string[]): ReleasePlan {
  const touches = (prefix: string) =>
    files.some((file) => file.startsWith(prefix))
  return {
    migrations: touches('supabase/migrations/'),
    api: touches('supabase/functions/') || touches('shared/'),
    templates: touches('supabase/templates/'),
    manual: MANUAL_FILES.filter((file) => files.includes(file)),
  }
}
