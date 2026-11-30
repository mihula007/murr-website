# Сайт игрового клана Murr

Техническая основа: React 19, Vite, TypeScript strict, TanStack Router, Query
и Form, zod, shadcn/ui (Radix), Tailwind CSS 4. Backend — Supabase Free (одна
Edge Function `api`, Kysely и postgres.js), frontend — GitHub Pages с
собственным доменом. Отдельный сервер приложения не требуется. Полный
обязательный перечень инструментов — раздел «Обязательный стек» в
[AGENTS.md](AGENTS.md): одна задача решается одним способом.

Сайт включает регистрацию и вход, кабинет, заявки, состав клана с чтецами,
роли и права, голосования, события и группы, публикации, рынок, обсуждения,
уведомления и ботов. Прототип находится в `prototype/` и не переносился в
новое приложение.

## Запуск

Нужны Node.js 24 LTS с npm 11 или 12 и Git. Использованная при инициализации
версия npm указана в `packageManager`; CI использует именно её.

```sh
npm run clean-install
npm run dev
```

`npm run clean-install` выполняет `npm clean-install`: удаляет `node_modules` и
устанавливает зависимости строго по lockfile. Перед запуском остановите
серверы разработки и другие процессы проекта.

Адрес: `http://127.0.0.1:5173/#/`. Для старта не требуется `.env`, аккаунт
Supabase или Docker. Оформление — по прототипу ([дизайн-система](docs/design-system.md)).

Сайт можно установить как приложение **Murr** на Android, iPhone/iPad и
совместимом компьютере. Установка, офлайн-экран и push-настройки описаны в
[руководстве PWA](docs/operations/pwa.md).

Если системного npm нет, в текущем локальном рабочем каталоге подготовлена
игнорируемая копия `.tools/bin/npm.cmd`. Она доступна только на этой машине,
не входит в репозиторий и предполагает доступный `node` в PATH.
При обычном клонировании следует установить Node.js вместе с npm.

## Окружение и секреты

Создать локальный `.env` из шаблона:

```powershell
Copy-Item .env.example .env
```

Требуемое владельцем имя шаблона — `.env.example`. Это текстовый список
переменных, не зашифрованный файл. В нём разрешены только пустые значения.

Для подключения frontend к Supabase заполнить **обе** публичные переменные:

- `VITE_SUPABASE_URL` — HTTPS origin проекта.
- `VITE_SUPABASE_PUBLISHABLE_KEY` — ключ вида `sb_publishable_…`.

Для локального Supabase разрешён HTTP на loopback-адресе. Legacy JWT-ключи
в качестве браузерной конфигурации не поддерживаются: использовать новый
publishable key. Без обеих настроек ленивый клиент возвращает `null`.

Все значения `VITE_*` публичны и попадают в браузер. Добавление неизвестного
имени с этим префиксом останавливает запуск и сборку до обновления явного
списка разрешений в `src/lib/supabase/config.ts` и шаблона окружения.

Токены Telegram, MAX и ВКонтакте нужны только для работы ботов.
Локально хранить их в `.env`; для опубликованных функций — в Supabase Secrets.

### Первый администратор

Первый аккаунт создателя назначается администратором закрытой командой (Q-32):

1. Зарегистрироваться на сайте и подтвердить email кодом; на экране
   «Завершите регистрацию» остановиться (профиль не создаётся).
2. Выполнить команду (классы — `slug` из справочника, например `mage`):

```sh
npm run admin:bootstrap -- --email you@example.com --nickname Ник --name Имя --class mage
```

Без `ADMIN_DATABASE_URL` команда работает с локальным Supabase; для облачного
проекта строка подключения задаётся только в локальном `.env`. Повторный
запуск отклоняется, если администратор уже есть; назначение пишется в аудит.

### Постоянные события по расписанию

Четыре еженедельных события создаёт задание Supabase Cron
`events-ensure-weekly` каждый понедельник в 00:00 МСК (Q-42). Задание вызывает
функцию `api` (`events/ensure-weekly`) с заголовком `x-cron-secret`. Адрес и
секрет берутся из Supabase Vault, в миграции их нет; без них задание ничего
не делает, а офицер создаёт выпуски кнопкой «Создать постоянные события
недели». Для облачного проекта (этап 12), одно и то же случайное значение:

1. `EVENTS_CRON_SECRET` — в Supabase Secrets функции (`supabase secrets set`).
2. В SQL-редакторе облачного проекта:
   `select vault.create_secret('<секрет>', 'events_cron_secret');` и
   `select vault.create_secret('https://<ref>.supabase.co', 'events_cron_api_url');`.

Секрет даёт только право запустить выпуск постоянных событий; служебный
ключ Supabase для расписания не используется. Локально задание по
расписанию не нужно: тесты вызывают операцию напрямую.

### Telegram-бот

Привязка аккаунта и анонсы в Telegram (этап 13,
[требования](docs/requirements/19-telegram.md)). Без переменных бота сайт
работает, а кабинет и «Рассылка» показывают, что Telegram не подключён.

Локально используется **отдельный тестовый бот** (Q-95): у бота один вебхук,
и туннель переключил бы на себя рабочего бота.

1. Создайте бота в [@BotFather](https://t.me/BotFather) и заполните в `.env`
   `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (без @) и
   `TELEGRAM_WEBHOOK_SECRET` (32+ символа `A-Z a-z 0-9 _ -`). Необязательно —
   `SITE_URL` для ссылки в ответах бота.
2. `npm run supabase:functions` — функции читают `.env`. После правки кода
   функции перезапустите команду: при `policy = "per_worker"` горячей
   перезагрузки нет, зато фоновое обновление сообщений доделывается.
3. В соседнем терминале — `npm run telegram:dev`. Скрипт при первом запуске
   скачивает закреплённую версию `cloudflared` в `node_modules/.cache`,
   открывает быстрый туннель Cloudflare без аккаунта и ставит вебхук
   тестового бота на него. Ctrl+C снимает вебхук и закрывает туннель.

Новый адрес `*.trycloudflare.com` локальный DNS macOS первые минуты может
не находить; Telegram это не мешает.

Для облачного проекта (этап 12) токен, имя бота, секрет вебхука и `SITE_URL`
задаются в Supabase Secrets, затем вебхук рабочего бота регистрируется один
раз: `npm run telegram:webhook -- --functions https://<ref>.supabase.co/functions/v1`
(`--delete` — снять). Значения берутся из `.env` и не печатаются.

### Бот MAX

Привязка аккаунта и анонсы в MAX (этап 15,
[требования](docs/requirements/20-max.md),
[проект](docs/architecture/max-integration.md)) — по тем же правилам, что
Telegram. Без переменных бота сайт работает, а кабинет и «Рассылка»
показывают, что MAX не подключён.

1. Создайте бота на платформе MAX для партнёров и заполните в `.env`
   `MAX_BOT_TOKEN`, `MAX_BOT_USERNAME` (имя из ссылки `max.ru/<имя>`) и
   `MAX_WEBHOOK_SECRET` (32+ символа `A-Z a-z 0-9 _ -`).
2. MAX принимает вебхук только по HTTPS на порту 443 с доверенным
   сертификатом, поэтому локального туннеля для MAX нет: локально интеграция
   проверяется тестами с фальшивым API (`npm run test:server`, E2E-10).
3. Для облака значения задаются в Supabase Secrets, затем вебхук
   регистрируется: `npm run max:webhook -- --functions https://<ref>.supabase.co/functions/v1`
   (`--delete --functions …` — снять, `--list` — показать подписки).

### Бот сообщества ВКонтакте

Привязка и анонсы во ВКонтакте (этап 16,
[требования](docs/requirements/21-vk.md),
[проект](docs/architecture/vk-integration.md)) — по тем же правилам, что
Telegram и MAX; сообщения — простым текстом.

1. В управлении сообществом включите сообщения сообщества и возможности
   бота, создайте ключ доступа с правом «сообщения сообщества». Заполните в
   `.env` `VK_BOT_TOKEN`, `VK_GROUP_ID`, при желании `VK_GROUP_NAME`
   (короткий адрес для ссылки `vk.me`) и `VK_CALLBACK_SECRET` (до 50
   символов).
2. Callback API требует публичный адрес, поэтому локально интеграция
   проверяется тестами с фальшивым API (`npm run test:server`, E2E-11).
3. Для облака задайте значения в Supabase Secrets, выложите функцию и
   зарегистрируйте сервер Callback API:
   `npm run vk:webhook -- --functions https://<ref>.supabase.co/functions/v1`
   (`--list` — показать серверы, `--delete <id>` — удалить). Функция сама
   отвечает на подтверждение адреса.

### Письма Auth

Адрес при регистрации и сброс пароля подтверждаются шестизначным кодом из
письма. Локально письма не отправляются, а попадают в Mailpit:
`http://127.0.0.1:54324`. Шаблоны — `supabase/templates/`.

Для писем выбран Resend. Переменные `AUTH_SMTP_HOST`, `AUTH_SMTP_USER`,
`AUTH_SMTP_PASS` (API-ключ Resend — секрет), `AUTH_SMTP_ADMIN_EMAIL`
(подтверждённый адрес отправителя) и `AUTH_SMTP_SENDER_NAME` описаны в
`.env.example`; `supabase/config.toml` читает их через `env(...)`, но SMTP
локально выключен (`enabled = false`). Для разовой локальной проверки Resend
заполните `.env` и временно включите SMTP, не коммитя это изменение.
Подключение домена и настройка облачного проекта — этап 12.
Не передавать серверные ключи в Vite, GitHub Pages или публичные Variables.
GitHub Actions Secrets использовать для будущих защищённых CI-операций.

`npm run security:check` проверяет исключение env-файлов из Git, пустые
значения шаблона и известные форматы секретов в рабочих файлах, индексе Git
и `dist/`. Сканер не
заменяет просмотр diff и не гарантирует обнаружение произвольных токенов.

## Команды

| Команда                      | Назначение                                            |
| ---------------------------- | ----------------------------------------------------- |
| `npm run dev`                | Vite dev server                                       |
| `npm run build`              | Проверка типов, production build и проверка секретов  |
| `npm run preview`            | Просмотр собранного сайта                             |
| `npm run check`              | Все проверки, кроме браузерных                        |
| `npm run check:styles`       | Правила единой системы стилей Tailwind                |
| `npm run check:architecture` | SQL в репозиториях, истории компонентов, одна функция |
| `npm run build-storybook`    | Статическая сборка Storybook (входит в `check`)       |
| `npm test`                   | Vitest однократно                                     |
| `npm run test:watch`         | Vitest в режиме наблюдения                            |
| `npm run typecheck`          | Проверка TypeScript                                   |
| `npm run lint`               | Oxlint без допустимых предупреждений                  |
| `npm run format`             | Форматирование Prettier                               |
| `npm run format:check`       | Проверка форматирования                               |
| `npm run security:check`     | Проверки секретов и `.env`                            |
| `npm run supabase:test`      | pgTAP-тесты схемы на локальном Supabase               |
| `npm run test:server`        | Тесты сервисов и функции `api` на локальном Supabase  |
| `npm run supabase:env`       | Публичная конфигурация локального стека для `dev`     |
| `npm run build:e2e`          | Сборка для Playwright с локальным Supabase            |
| `npm run admin:bootstrap`    | Назначение первого администратора                     |
| `npm run e2e:functions`      | Функции для Playwright с фальшивыми ботами            |
| `npm run telegram:dev`       | Туннель и вебхук тестового бота Telegram              |
| `npm run telegram:webhook`   | Вебхук рабочего бота на облачную функцию              |
| `npm run max:webhook`        | Вебхук бота MAX на облачную функцию                   |
| `npm run vk:webhook`         | Сервер Callback API ВКонтакте на облачную функцию     |

Браузерные тесты работают по сборке, подключённой к локальному Supabase, на
desktop и mobile; коды из писем берутся из Mailpit:

```sh
npm run supabase:start
npx playwright install chromium
npm run build:e2e
npm run e2e:functions
npm run test:e2e
```

`npm run e2e:functions` держать запущенным в отдельном терминале: это
`supabase functions serve` с выдуманным ботом Telegram, чьи вызовы Bot API
идут в фальшивый сервер `e2e/fake-telegram.ts` (его поднимает Playwright).
Настоящий бот из `.env` в сценариях не участвует.
Сценарии заявок и членства (`e2e/applications.spec.ts`,
`e2e/membership.spec.ts`) создают кандидата через Auth API и Mailpit без
интерфейса, а офицера и администратора — прямой записью в локальную БД.
Для ручной проверки входа в `npm run dev` сначала выполнить
`npm run supabase:env`.

На Linux для первоначальной установки браузерных системных зависимостей
может потребоваться `npx playwright install --with-deps chromium`.
Артефакты и трассы не коммитятся. Проверки нового приложения не запускают
тесты из `prototype/`.

## Структура

```text
src/
  app/                  # Провайдеры, router, оболочка, заставка, роли
  routes/               # Только объявления маршрутов
  features/<домен>/     # Страницы и логика: auth, registration, account,
                        # applications, roster, admin, catalog, home,
                        # not-found, sections, dev
  components/ui/        # Компоненты shadcn/ui (добавляются CLI shadcn)
  components/states/    # Состояния страниц
  components/form/      # Общие элементы форм TanStack Form
  assets/class-icons/   # Иконки классов (WebP 104 px, имя — slug класса)
  lib/supabase/         # Конфигурация, клиент, callApi, загрузки, toAppError
  lib/errors.ts         # AppError и единый каталог сообщений
  lib/storage.ts        # Единственный доступ к localStorage/sessionStorage
  lib/format-date.ts    # Единственное форматирование дат
  lib/utils.ts          # Объединение CSS-классов (cn)
  styles.css            # Токены, тема Tailwind 4 и базовые стили
stories/                # Storybook: история для каждого компонента ui/states
tests/                  # Vitest: клиент, проверки scripts/, tests/server/
e2e/                    # Проверки production build в Playwright
supabase/               # Конфигурация, миграции, функция api и общий код
scripts/                # TypeScript-скрипты проверок и сервисных команд
.github/workflows/      # CI и публикация Pages из ветки public
```

Доменные модули добавляются в `src/features/` вместе с задачами. Клиент
импортирует из серверного кода только контракты (`@contracts/*`). Функция
`api` работает в Deno-совместимом runtime и не входит в Vite-сборку; её
сервисы и HTTP-обработчик проверяет `npm run test:server`.

Границы модулей проверяются автоматически: supabase-js и клиент Supabase —
только в `src/lib/supabase/*.ts` и `src/features/auth/*.ts`, Kysely — только
в репозиториях и `_shared/db/`, браузерные хранилища — только через
`src/lib/storage.ts` (Oxlint, `.oxlintrc.json`); SQL вне репозиториев,
истории компонентов и единственность функции `api` —
`npm run check:architecture`.

Подробности backend: [supabase/README.md](supabase/README.md).
Правила разработки и принятые решения: [AGENTS.md](AGENTS.md).

## GitHub Pages и собственный домен

Облачная выкладка целиком (Supabase, секреты, выпуск, откат) —
[docs/operations/deploy.md](docs/operations/deploy.md); резервные копии —
[backup.md](docs/operations/backup.md); квоты Free —
[supabase-free-limits.md](docs/operations/supabase-free-limits.md).

Разработка ведётся в `main` (default branch), опубликованный сайт — ветка
`public`. Выпуск — перемотка `public` на проверенный коммит `main`:

```sh
git push origin main:public
```

В `public` напрямую не коммитить: только fast-forward из `main`. Откат —
перемотка `public` на прежний коммит (принудительный push, только по решению
владельца). Сначала в облачный Supabase выкладываются миграции и функции
выпускаемого коммита, затем перематывается `public` (правило совместимости).

Push в `public` запускает **Deploy GitHub Pages** (можно и вручную на этой
ветке). Workflow повторяет `npm run check` с публичной конфигурацией
облака и загружает `dist/`. Браузерные и серверные тесты в нём не
выполняются: им нужен локальный Supabase, а сборка смотрит в рабочую БД —
они проходят в CI на `main` до выпуска.

Настройка репозитория:

1. Settings → Pages → Source: **GitHub Actions** (не «Deploy from a branch»:
   тот режим отдаёт исходники, а не сборку). Домен — `pwmurr.ru`,
   после выпуска сертификата включить **Enforce HTTPS**.
2. Settings → Environments → `github-pages`: Deployment branches — только
   `public`.
3. Repository **Variables**: `PAGES_CUSTOM_DOMAIN=pwmurr.ru` (workflow
   добавит `CNAME` в артефакт, файл `CNAME` в Git не нужен), а с облачным
   Supabase — `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`
   (публичные значения). Без них публикуется статический каркас.
4. DNS домена и HTTPS — по документации GitHub Pages.

CI на push и pull request проверяет код, но не публикует сайт. В задаче
сборки только `contents: read`; права `pages: write` и `id-token: write`
получает отдельная задача публикации.

Маршрутизация использует `/#/…`: Pages всегда запрашивает существующий
HTML-файл, а маршрут обрабатывает браузер. `base: './'` позволяет работать
также по адресу `owner.github.io/repository/`. Чистые URL без `#` требуют
отдельного решения и сейчас не включены.

Для backend используем возможности Supabase Free. Лимиты и условия могут
меняться; перед реализацией новых функций проверять их соответствие тарифу.
Подключение платных возможностей и отдельного VPS не предусмотрено.

## Функциональные требования по прототипу

[Документы требований](docs/requirements/README.md) описывают роли,
страницы и отдельные функциональные блоки локального прототипа, а также
сценарии приёмки для будущей реализации. Это проект для согласования;
наблюдаемое поведение, правила из кода, ошибки и открытые решения
разделены. [Журнал исследования](docs/requirements/18-research.md)
указывает фактическое покрытие проверок во встроенном браузере.

## Авторские права

© 2026 [имя правообладателя]. Все права защищены. Публикация репозитория на GitHub разрешает его просмотр и форк в рамках функциональности GitHub. Иное использование, копирование, изменение и распространение кода требуют предварительного письменного разрешения правообладателя.

## Дизайн-система и Storybook

Визуальная основа повторяет основной прототип: угольные поверхности, золотые акценты, светлый текст и изображение на фоне. Токены темы и общие стили находятся в `src/styles.css`, компоненты — в `src/components/ui/`. Storybook обязателен: у каждого компонента `src/components/ui/` и `src/components/states/` есть история (`npm run storybook`); статическая сборка `npm run build-storybook` входит в `npm run check`. Примеры не подключены к данным и не реализуют продуктовые действия.

Текстовые поля используют нативные элементы, а список выбора — доступный компонент Radix; подпись передавайте через `Field`, а для таблиц сохраняйте заголовки и контейнер с горизонтальной прокруткой. Тему и компоненты расширяйте вместе с утверждёнными экранами; новый компонент shadcn/ui добавляется CLI shadcn и переоформляется токенами.
