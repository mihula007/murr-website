import {
  createApp,
  type MaxEnv,
  type TelegramEnv,
  type VkEnv,
} from '../_shared/app.ts'
import { freshConnectionFetch } from '../_shared/http/fresh-connection.ts'
import type { VapidSettings } from '../_shared/push/client.ts'

function requireEnv(name: string) {
  const value = Deno.env.get(name)
  if (!value) {
    throw new Error(`Не задана переменная окружения ${name}`)
  }
  return value
}

/** Telegram включается, только когда заданы токен, имя бота и секрет вебхука. */
function telegramEnv(): TelegramEnv | null {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const botUsername = Deno.env.get('TELEGRAM_BOT_USERNAME')
  const webhookSecret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET')
  if (!token || !botUsername || !webhookSecret) {
    return null
  }
  const apiBase = Deno.env.get('TELEGRAM_API_BASE') || null
  return {
    token,
    botUsername,
    webhookSecret,
    siteUrl: Deno.env.get('SITE_URL') || null,
    apiBase,
    // Через ретранслятор соединения не переиспользуются: они замирают.
    ...(apiBase
      ? {
          fetch: freshConnectionFetch(() =>
            Deno.createHttpClient({ poolMaxIdlePerHost: 0 }),
          ),
        }
      : {}),
  }
}

/** MAX включается, только когда заданы токен, имя бота и секрет вебхука. */
function maxEnv(): MaxEnv | null {
  const token = Deno.env.get('MAX_BOT_TOKEN')
  const botUsername = Deno.env.get('MAX_BOT_USERNAME')
  const webhookSecret = Deno.env.get('MAX_WEBHOOK_SECRET')
  if (!token || !botUsername || !webhookSecret) {
    return null
  }
  return {
    token,
    botUsername,
    webhookSecret,
    siteUrl: Deno.env.get('SITE_URL') || null,
    apiBase: Deno.env.get('MAX_API_BASE') || null,
  }
}

/** ВКонтакте включается, когда заданы ключ, ID сообщества и секрет Callback API. */
function vkEnv(): VkEnv | null {
  const token = Deno.env.get('VK_BOT_TOKEN')
  const groupId = Number(Deno.env.get('VK_GROUP_ID'))
  const callbackSecret = Deno.env.get('VK_CALLBACK_SECRET')
  if (!token || !Number.isInteger(groupId) || groupId <= 0 || !callbackSecret) {
    return null
  }
  return {
    token,
    groupId,
    groupName: Deno.env.get('VK_GROUP_NAME') || null,
    callbackSecret,
    siteUrl: Deno.env.get('SITE_URL') || null,
    apiBase: Deno.env.get('VK_API_BASE') || null,
  }
}

/** VAPID private material is read only inside the existing Edge Function. */
function pushSettings(): VapidSettings | null {
  const publicKey = Deno.env.get('PUSH_VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('PUSH_VAPID_PRIVATE_KEY')
  const subject = Deno.env.get('PUSH_VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) {
    return null
  }
  return { publicKey, privateKey, subject }
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void }

// Переменные предоставляет платформа Supabase; секреты не хранятся в коде.
const { handler } = createApp(
  {
    dbUrl: requireEnv('SUPABASE_DB_URL'),
    supabaseUrl: requireEnv('SUPABASE_URL'),
    apiKey: requireEnv('SUPABASE_ANON_KEY'),
    serviceKey: requireEnv('SUPABASE_SERVICE_ROLE_KEY'),
    // Необязательный секрет расписания (EVENTS_CRON_SECRET); без него выпуск
    // постоянных событий доступен только кнопкой офицера.
    cronSecret: Deno.env.get('EVENTS_CRON_SECRET') ?? null,
    pushSettings: pushSettings(),
    telegram: telegramEnv(),
    max: maxEnv(),
    vk: vkEnv(),
  },
  {
    // Задача доделывается после ответа (локально нужен policy = per_worker).
    background: (task) => {
      EdgeRuntime.waitUntil(
        task().catch((error: unknown) => {
          console.error('Фоновая задача не выполнена', error)
        }),
      )
      return Promise.resolve()
    },
  },
)

Deno.serve(handler)
