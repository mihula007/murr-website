export function buildInviteUrl(
  sessionId: string,
  token: string,
  currentUrl = window.location.href,
) {
  const url = new URL(currentUrl)
  url.hash = `/clan/board/${encodeURIComponent(sessionId)}?invite=${encodeURIComponent(token)}`
  return url.toString()
}

function hashRoute(urlText: string) {
  const url = new URL(urlText)
  return { url, route: url.hash.startsWith('#') ? url.hash.slice(1) : url.hash }
}

export function inviteFromHash(urlText: string) {
  const { route } = hashRoute(urlText)
  return new URLSearchParams(route.split('?')[1] ?? '').get('invite')
}

export function removeInviteFromHash(urlText: string) {
  const { url, route } = hashRoute(urlText)
  const path = route.split('?')[0] ?? ''
  url.hash = path
  return url.toString()
}

/** Return paths accepted after login are limited to this board's invite route. */
export function safeBoardReturn(value: string) {
  if (value.length > 700 || !value.startsWith('/clan/board/')) {
    return null
  }
  if (value.startsWith('//') || value.includes('..') || value.includes('\\')) {
    return null
  }
  const [path, query] = value.split('?')
  if (!path || !/^\/clan\/board\/[0-9a-f-]{36}$/i.test(path)) {
    return null
  }
  const invite = new URLSearchParams(query ?? '').get('invite')
  if (!invite || invite.length < 32 || invite.length > 128) {
    return null
  }
  return value
}
