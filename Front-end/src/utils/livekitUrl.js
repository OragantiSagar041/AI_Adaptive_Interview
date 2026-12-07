/**
 * Resolve and validate LiveKit connection URL and token from the token API
 * response, falling back safely to VITE_LIVEKIT_URL when provided.
 */
export function resolveLiveKitConnection(payload, fallbackEnvUrl) {
  const token = String(
    payload?.token || payload?.accessToken || payload?.access_token || ''
  ).trim()

  const envUrl =
    fallbackEnvUrl !== undefined
      ? fallbackEnvUrl
      : (typeof import.meta !== 'undefined' && import.meta.env?.VITE_LIVEKIT_URL) || ''

  const rawCandidate =
    payload?.url ||
    payload?.wsUrl ||
    payload?.ws_url ||
    payload?.livekitUrl ||
    payload?.livekit_url ||
    payload?.serverUrl ||
    envUrl ||
    ''

  let normalized = String(rawCandidate)
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim()

  if (!normalized || normalized === 'undefined' || normalized === 'null') {
    throw new Error('LiveKit server URL missing from token response and VITE_LIVEKIT_URL')
  }

  if (normalized.startsWith('https://')) {
    normalized = `wss://${normalized.slice('https://'.length)}`
  } else if (normalized.startsWith('http://')) {
    normalized = `ws://${normalized.slice('http://'.length)}`
  } else if (!normalized.includes('://')) {
    normalized = `wss://${normalized}`
  }

  let parsed
  try {
    parsed = new URL(normalized)
  } catch (err) {
    throw new Error(`Invalid LiveKit server URL: "${normalized}"`, { cause: err })
  }

  if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
    throw new Error(`Unsupported LiveKit URL protocol: "${parsed.protocol}"`)
  }

  if (!token || token === 'undefined' || token === 'null') {
    throw new Error('LiveKit access token missing from token response')
  }

  return {
    token,
    url: parsed.toString().replace(/\/+$/, ''),
  }
}
