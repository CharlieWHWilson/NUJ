import { createClient } from 'npm:@supabase/supabase-js@2'
import { apnsReasonMeansTokenInvalid, createApnsClient, readApnsConfig } from '../_shared/apns.ts'

// Scheduled check-in reminders. Run every 15 minutes (see LOW_TOUCH_SETUP.md); each run claims the
// devices whose reminder time has just passed in their own timezone and whose users haven't checked
// in yet, then pushes an actionable "You good?" naming the mates who are already around today.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEYS), the APNS_* set used by
// send-nuj-push, and CHECKIN_REMINDER_CRON_SECRET (shared with the scheduler).

const CHECKIN_REMINDER_CATEGORY = 'NUJ_CHECKIN_REMINDER'
const GRACE_MINUTES = 60
const BATCH_SIZE = 50
const RUN_BUDGET_MS = 85_000

interface DueReminder {
  delivery_id: string
  lease_id: string
  user_id: string
  token_id: string
  token: string
  days_since_checkin: number | null
  mates_around: string[] | null
  badge_count: number | null
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function getSupabaseAdminKey() {
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (serviceRoleKey) return serviceRoleKey
  const secretKeysRaw = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (!secretKeysRaw) return null
  try {
    return (JSON.parse(secretKeysRaw) as Record<string, string>)['default'] ?? null
  } catch {
    return null
  }
}

const timingSafeEqual = (left: string, right: string) => {
  if (left.length !== right.length) return false
  let mismatch = 0
  for (let index = 0; index < left.length; index++) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return mismatch === 0
}

function isAuthorizedScheduler(request: Request, adminKey: string) {
  const cronSecret = Deno.env.get('CHECKIN_REMINDER_CRON_SECRET')
  const providedSecret = request.headers.get('x-nuj-cron-secret')
  if (cronSecret && providedSecret && timingSafeEqual(providedSecret, cronSecret)) return true

  const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  return !!bearer && timingSafeEqual(bearer, adminKey)
}

const joinNames = (names: string[]) => {
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  const others = names.length - 2
  return `${names.slice(0, 2).join(', ')} and ${others} other${others === 1 ? '' : 's'}`
}

// Social content gets a far better response than a generic nudge, so lead with who's around.
function buildReminderMessage(reminder: Pick<DueReminder, 'days_since_checkin' | 'mates_around'>) {
  const names = (reminder.mates_around ?? []).filter((name) => typeof name === 'string' && name.trim().length > 0)
  const quietForOverAWeek = reminder.days_since_checkin !== null && reminder.days_since_checkin > 7

  if (names.length > 0) {
    return {
      title: 'You good?',
      body: `${joinNames(names)} ${names.length === 1 ? 'is' : 'are'} around today. Tap to let them know you're there.`,
    }
  }
  if (quietForOverAWeek) {
    return {
      title: 'You good?',
      body: "You haven't checked in for over a week. Tap to let your mates know you're there.",
    }
  }
  return {
    title: 'You good?',
    body: "A quick tap so your mates know you're there today.",
  }
}

Deno.serve(async (request) => {
  try {
    if (request.method !== 'POST') {
      return jsonResponse({ success: false, error: 'MethodNotAllowed' }, 405)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const adminKey = getSupabaseAdminKey()
    if (!supabaseUrl || !adminKey) {
      return jsonResponse({ success: false, error: 'ConfigError', details: 'Missing SUPABASE_URL or admin key.' }, 500)
    }
    if (!isAuthorizedScheduler(request, adminKey)) {
      return jsonResponse({ success: false, error: 'Unauthorized' }, 401)
    }

    const apnsConfig = readApnsConfig((name) => Deno.env.get(name))
    if (!apnsConfig) {
      return jsonResponse({ success: false, error: 'ConfigError', details: 'Missing APNS_* secrets.' }, 500)
    }

    const supabaseAdmin = createClient(supabaseUrl, adminKey)
    const apns = createApnsClient(apnsConfig, { timeoutMs: 8_000 })
    const startedAt = Date.now()
    let claimed = 0
    let sent = 0
    let failed = 0
    let removedInvalidTokens = 0
    let retryableFailures = 0
    let completionErrors = 0
    const failuresByReason: Record<string, number> = {}

    while (Date.now() - startedAt < RUN_BUDGET_MS) {
      const { data: dueRows, error: claimError } = await supabaseAdmin.rpc('claim_checkin_reminder_deliveries', {
        p_grace_minutes: GRACE_MINUTES,
        p_limit: BATCH_SIZE,
      })
      if (claimError) {
        console.error('Failed to claim reminder deliveries', claimError.message)
        return jsonResponse({ success: false, error: 'ClaimError', details: claimError.message }, 500)
      }

      const due = (dueRows ?? []) as DueReminder[]
      if (due.length === 0) break
      claimed += due.length

      await Promise.all(due.map(async (reminder) => {
        let outcome: 'sent' | 'retry' | 'invalid' = 'retry'
        try {
          const result = await apns.send(reminder.token, {
            alert: buildReminderMessage(reminder),
            badge: Math.max(0, reminder.badge_count ?? 0),
            category: CHECKIN_REMINDER_CATEGORY,
            interruptionLevel: 'time-sensitive',
            data: { type: 'checkin_reminder' },
          })
          if (result.ok) {
            outcome = 'sent'
          } else {
            const reason = result.reason ?? 'Unknown'
            failuresByReason[reason] = (failuresByReason[reason] ?? 0) + 1
            if (apnsReasonMeansTokenInvalid(result.reason)) outcome = 'invalid'
          }
        } catch (error) {
          console.error('APNs reminder delivery failed', error instanceof Error ? error.name : 'Unknown error')
          failuresByReason.NetworkError = (failuresByReason.NetworkError ?? 0) + 1
        }

        if (outcome === 'sent') sent += 1
        else failed += 1
        if (outcome === 'retry') retryableFailures += 1

        try {
          const { data: finished, error: finishError } = await supabaseAdmin.rpc('finish_checkin_reminder_delivery', {
            p_delivery_id: reminder.delivery_id,
            p_lease_id: reminder.lease_id,
            p_outcome: outcome,
            p_token: reminder.token,
          })
          if (finishError || !finished) {
            completionErrors += 1
            console.error('Failed to record reminder delivery outcome', finishError?.message ?? 'Claim is no longer current')
          } else if (outcome === 'invalid') {
            removedInvalidTokens += 1
          }
        } catch (error) {
          completionErrors += 1
          console.error('Failed to record reminder delivery outcome', error instanceof Error ? error.message : 'Unknown error')
        }
      }))
    }

    return jsonResponse({
      success: retryableFailures === 0 && completionErrors === 0,
      claimed,
      sent,
      failed,
      invalidTokens: removedInvalidTokens,
      retryableFailures,
      completionErrors,
      apnsFailuresByReason: failuresByReason,
    }, retryableFailures || completionErrors ? 503 : 200)
  } catch (error) {
    const details = error instanceof Error ? error.message : 'Unhandled send-checkin-reminders error'
    console.error('Unhandled send-checkin-reminders error', details)
    return jsonResponse({ success: false, error: 'InternalError', details }, 500)
  }
})
