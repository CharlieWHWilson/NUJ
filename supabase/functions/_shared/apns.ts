import { SignJWT, importPKCS8 } from 'npm:jose@5'

// Shared APNs sender for edge functions. Expects the same secrets as send-nuj-push:
// APNS_TEAM_ID, APNS_KEY_ID, APNS_PRIVATE_KEY (.p8 contents), APNS_TOPIC, APNS_ENV.

export interface ApnsAlert {
  title: string
  body: string
}

export interface ApnsMessage {
  alert: ApnsAlert
  badge?: number
  category?: string
  interruptionLevel?: 'passive' | 'active' | 'time-sensitive'
  data?: Record<string, unknown>
}

export interface ApnsSendResult {
  ok: boolean
  reason?: string
  usedFallbackHost?: boolean
}

export interface ApnsClient {
  send(deviceToken: string, message: ApnsMessage): Promise<ApnsSendResult>
}

const APNS_AUDIENCE = 'https://api.push.apple.com'

function buildApnsPrivateKey(p8: string) {
  const normalized = p8
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
    .replace(/^"|"$/g, '')
  if (normalized.includes('BEGIN PRIVATE KEY')) return normalized
  return `-----BEGIN PRIVATE KEY-----\n${normalized}\n-----END PRIVATE KEY-----\n`
}

// APNs reports these only when the specific device token is stale; provider/config errors are kept.
export function apnsReasonMeansTokenInvalid(reason: string | undefined) {
  if (!reason) return false
  return ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(reason)
}

const shouldRetryOnFallbackHost = (reason: string | undefined) =>
  !!reason && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(reason)

export function readApnsConfig(env: (name: string) => string | undefined) {
  const teamId = env('APNS_TEAM_ID')
  const keyId = env('APNS_KEY_ID')
  const privateKey = env('APNS_PRIVATE_KEY')
  const topic = env('APNS_TOPIC')
  const environment = env('APNS_ENV')
  if (!teamId || !keyId || !privateKey || !topic || !environment) {
    return null
  }
  return { teamId, keyId, privateKey, topic, environment }
}

export function createApnsClient(
  config: NonNullable<ReturnType<typeof readApnsConfig>>,
  options?: { timeoutMs?: number },
): ApnsClient {
  const primaryHost = config.environment === 'production' ? 'api.push.apple.com' : 'api.sandbox.push.apple.com'
  const fallbackHost = primaryHost === 'api.push.apple.com' ? 'api.sandbox.push.apple.com' : 'api.push.apple.com'
  let cachedJwt: { token: string; expiresAt: number } | null = null

  const getJwt = async () => {
    const nowSeconds = Math.floor(Date.now() / 1000)
    if (cachedJwt && cachedJwt.expiresAt - nowSeconds > 60) return cachedJwt.token

    const signingKey = await importPKCS8(buildApnsPrivateKey(config.privateKey), 'ES256')
    const expiresAt = nowSeconds + 25 * 60
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: config.keyId })
      .setIssuedAt(nowSeconds)
      .setExpirationTime(expiresAt)
      .setAudience(APNS_AUDIENCE)
      .setIssuer(config.teamId)
      .sign(signingKey)
    cachedJwt = { token, expiresAt }
    return token
  }

  const buildBody = (message: ApnsMessage) => ({
    aps: {
      alert: message.alert,
      sound: 'default',
      ...(message.badge !== undefined ? { badge: message.badge } : {}),
      ...(message.category ? { category: message.category } : {}),
      ...(message.interruptionLevel ? { 'interruption-level': message.interruptionLevel } : {}),
    },
    ...(message.data ? { data: message.data } : {}),
  })

  const readReason = async (response: Response) => {
    try {
      const json = await response.json()
      return typeof json?.reason === 'string' ? json.reason as string : undefined
    } catch {
      return undefined
    }
  }

  return {
    async send(deviceToken, message) {
      const jwt = await getJwt()
      const body = JSON.stringify(buildBody(message))
      const post = (host: string) => fetch(`https://${host}/3/device/${deviceToken}`, {
        method: 'POST',
        ...(options?.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
        headers: {
          Authorization: `Bearer ${jwt}`,
          'apns-topic': config.topic,
          'apns-push-type': 'alert',
          'content-type': 'application/json',
        },
        body,
      })

      const response = await post(primaryHost)
      if (response.ok) return { ok: true }

      let reason = await readReason(response)
      if (shouldRetryOnFallbackHost(reason)) {
        const fallback = await post(fallbackHost)
        if (fallback.ok) return { ok: true, usedFallbackHost: true }
        reason = await readReason(fallback)
      }
      return { ok: false, reason }
    },
  }
}
