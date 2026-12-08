function tryNormalizeLiveKitUrl(rawValue) {
  if (rawValue === undefined || rawValue === null) return null
  let normalized = String(rawValue)
    .trim()
    .replace(/^['"`]+|['"`,;\s]+$/g, '')
    .replace(/^(?:VITE_LIVEKIT_URL|LIVEKIT_URL|wsUrl|livekitUrl|url)\s*=\s*/i, '')
    .trim()
    .replace(/^['"`]+|['"`,;\s]+$/g, '')

  if (!normalized || normalized === 'undefined' || normalized === 'null') {
    return null
  }

  if (normalized.startsWith('https://')) {
    normalized = `wss://${normalized.slice('https://'.length)}`
  } else if (normalized.startsWith('http://')) {
    normalized = `ws://${normalized.slice('http://'.length)}`
  } else if (!normalized.includes('://')) {
    normalized = `wss://${normalized}`
  }

  try {
    const parsed = new URL(normalized)
    if ((parsed.protocol === 'wss:' || parsed.protocol === 'ws:') && parsed.hostname) {
      return parsed.toString().replace(/\/+$/, '')
    }
  } catch (_) {
    return null
  }
  return null
}

/**
 * Resolve and validate LiveKit connection URL and token from the token API
 * response, falling back safely to VITE_LIVEKIT_URL if a response field is
 * missing or malformed.
 */
export function resolveLiveKitConnection(payload, fallbackEnvUrl) {
  const token = String(
    payload?.token || payload?.accessToken || payload?.access_token || ''
  ).trim()

  const envUrl =
    fallbackEnvUrl !== undefined
      ? fallbackEnvUrl
      : (typeof import.meta !== 'undefined' && import.meta.env?.VITE_LIVEKIT_URL) || ''

  const candidates = [
    payload?.url,
    payload?.wsUrl,
    payload?.ws_url,
    payload?.livekitUrl,
    payload?.livekit_url,
    payload?.serverUrl,
    envUrl,
  ]

  let resolvedUrl = null
  for (const candidate of candidates) {
    resolvedUrl = tryNormalizeLiveKitUrl(candidate)
    if (resolvedUrl) break
  }

  if (!resolvedUrl) {
    const firstNonEmpty = candidates.find((c) => c !== undefined && c !== null && String(c).trim() !== '')
    if (!firstNonEmpty) {
      throw new Error('LiveKit server URL missing from token response and VITE_LIVEKIT_URL')
    }
    throw new Error(`Invalid LiveKit server URL: "${String(firstNonEmpty).trim()}"`)
  }

  if (!token || token === 'undefined' || token === 'null') {
    throw new Error('LiveKit access token missing from token response')
  }

  return {
    token,
    url: resolvedUrl,
  }
}
