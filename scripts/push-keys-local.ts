import { createECDH } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const envPath = new URL('../.env', import.meta.url)
let content = ''
try {
  content = await readFile(envPath, 'utf8')
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
    throw error
  }
}

const values = new Map(
  content
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter((match): match is RegExpMatchArray => Boolean(match))
    .map((match) => [match[1]!, match[2]!]),
)
if (
  values.get('PUSH_VAPID_PUBLIC_KEY') &&
  values.get('PUSH_VAPID_PRIVATE_KEY')
) {
  console.log('Локальные ключи push уже заданы; файл не менялся.')
  process.exit(0)
}

const ecdh = createECDH('prime256v1')
ecdh.generateKeys()
const publicKey = ecdh.getPublicKey().toString('base64url')
const privateKey = ecdh.getPrivateKey().toString('base64url')
values.set('PUSH_VAPID_PUBLIC_KEY', publicKey)
values.set('PUSH_VAPID_PRIVATE_KEY', privateKey)
values.set(
  'PUSH_VAPID_SUBJECT',
  values.get('PUSH_VAPID_SUBJECT') || 'mailto:admin@pwmurr.ru',
)

const keys = [
  'PUSH_VAPID_PUBLIC_KEY',
  'PUSH_VAPID_PRIVATE_KEY',
  'PUSH_VAPID_SUBJECT',
]
const lines = content.split(/\r?\n/).filter((line) => {
  const key = line.match(/^([A-Z0-9_]+)=/)?.[1]
  return !key || !keys.includes(key)
})
lines.push(...keys.map((key) => `${key}=${values.get(key) ?? ''}`))
await writeFile(envPath, `${lines.join('\n').replace(/\n*$/, '')}\n`, 'utf8')
console.log(
  'Созданы локальные VAPID-ключи в игнорируемом .env; значения скрыты.',
)
