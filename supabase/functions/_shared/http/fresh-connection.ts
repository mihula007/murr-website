type HttpClient = { close(): void }

/**
 * `fetch`, где каждый запрос идёт по своему соединению. Нужен ретранслятору
 * Telegram: соединение из России к Cloudflare замирает примерно после 16 КБ,
 * и все следующие запросы процесса по нему ждут до таймаута. Ответ читается
 * целиком до закрытия соединения.
 */
export function freshConnectionFetch(
  createClient: () => HttpClient,
  doFetch: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const client = createClient()
    try {
      // `client` — расширение Deno, в стандартном RequestInit его нет.
      const options: RequestInit & { client: HttpClient } = { ...init, client }
      const response = await doFetch(input, options)
      return new Response(await response.text(), {
        status: response.status,
        headers: response.headers,
      })
    } finally {
      client.close()
    }
  }
}
