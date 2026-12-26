// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { freshConnectionFetch } from '../supabase/functions/_shared/http/fresh-connection.ts'

function clients() {
  const created: { close: ReturnType<typeof vi.fn<() => void>> }[] = []
  const create = () => {
    const client = { close: vi.fn<() => void>() }
    created.push(client)
    return client
  }
  return { created, create }
}

describe('freshConnectionFetch', () => {
  it('uses a new client for every request and closes it', async () => {
    const { created, create } = clients()
    const used: unknown[] = []
    const request = freshConnectionFetch(create, async (_url, init) => {
      used.push((init as { client?: unknown }).client)
      return new Response('{"ok":true}', { status: 201 })
    })

    const first = await request('http://fake.test', { method: 'POST' })
    await request('http://fake.test')

    expect(first.status).toBe(201)
    expect(await first.json()).toEqual({ ok: true })
    expect(used).toEqual(created)
    expect(created).toHaveLength(2)
    expect(created[0]).not.toBe(created[1])
    for (const client of created) {
      expect(client.close).toHaveBeenCalledOnce()
    }
  })

  it('reads the whole body before closing the connection', async () => {
    const { created, create } = clients()
    let closedWhileReading: boolean | undefined
    const request = freshConnectionFetch(create, async () => {
      const response = new Response('body')
      const text = response.text.bind(response)
      response.text = async () => {
        await Promise.resolve()
        closedWhileReading = created[0]!.close.mock.calls.length > 0
        return text()
      }
      return response
    })
    expect(await (await request('http://fake.test')).text()).toBe('body')
    expect(closedWhileReading).toBe(false)
  })

  it('closes the client and rethrows when the request fails', async () => {
    const { created, create } = clients()
    const failure = new DOMException('timeout', 'TimeoutError')
    const request = freshConnectionFetch(create, async () => {
      throw failure
    })
    await expect(request('http://fake.test')).rejects.toBe(failure)
    expect(created[0]!.close).toHaveBeenCalledOnce()
  })
})
