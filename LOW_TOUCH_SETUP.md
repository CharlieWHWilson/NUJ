# Low-touch NUJ setup

NUJ should take as little tapping as possible. This document covers the pieces that let people
check in (and acknowledge NUJs) without opening the app, and what each one needs at deploy time.

**Release blocked:** The reliable reminder migration and updated function must be deployed and
verified before enabling the schedule. Server reminders are disabled by default in the app; local
reminders remain active. Concurrent claims still need testing against a multi-session PostgreSQL
instance, and native/web token refresh and notification actions need verification on a physical iPhone.

| Feature | Where it lives | Needs |
| --- | --- | --- |
| Lock-screen actions ("👍 I'm good", "👋 Got it") | `src/lib/notificationActions.ts`, `ios/App/App/NujNotificationDelegate.swift` | App Store build |
| Siri / Shortcuts / Action Button ("Check in on NUJ") | `ios/App/App/NujIntents.swift` | App Store build (iOS 16+) |
| Home-screen quick actions (long-press icon) | `ios/App/App/NujQuickActions.swift`, `Info.plist` | App Store build |
| Opt-in "opening NUJ counts as a check-in" | `src/lib/autoCheckin.ts`, Profile page | Web deploy |
| Server-side smart reminders | `supabase/functions/send-checkin-reminders`, migrations 052–054 | Migrations + edge function + schedule + app build flag |

## 1. Database

Apply the migrations in order:

- `052_record_checkin_rpc.sql` — `record_my_checkin()` lets native code check in with one call.
- `053_server_checkin_reminders.sql` — `reminder_preferences` table and `claim_due_checkin_reminders()`.
- `054_reliable_checkin_reminders.sql` — replaces the original claim function with per-device
  delivery tracking, expiring leases, and retries.

## 2. Edge function and schedule

Deploy the function (the APNS_* secrets are shared with `send-nuj-push`):

```sh
supabase functions deploy send-checkin-reminders --no-verify-jwt
```

Before scheduling, securely configure the same randomly generated `CHECKIN_REMINDER_CRON_SECRET`
for the edge function and scheduler. The illustrative SQL below embeds the secret in the cron job;
use a protected secret store instead and limit access to the scheduled job. Schedule it every 15
minutes with `pg_cron` + `pg_net` (Dashboard → SQL editor):

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'send-checkin-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/send-checkin-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-nuj-cron-secret', '<CHECKIN_REMINDER_CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);
```

How it behaves:

- A reminder is due when the user's local time is within an hour after their chosen time, the chosen
  interval has elapsed since their last check-in (so never on a day they've already checked in), and
  the device has an iOS push token. Failed or expired claims can be retried within that window,
  separately for each device. A checked-in user or disabled preference is excluded on the next claim.
- APNs acceptance is not proof of device delivery. If a worker crashes after APNs accepts a push
  but before its outcome is saved, a retry can duplicate it. An outage lasting beyond the reminder
  window can still cause a missed reminder; monitor scheduler and function failures.
- The push requests **time-sensitive** delivery, carries the "👍 I'm good" action, and names
  mates who have already checked in today ("Sam and Jo are around today…").
- `VITE_SERVER_CHECKIN_REMINDERS_ENABLED` defaults to off. Only set it to `true` in the app build
  after deploying and verifying the migration, function, schedule, and real-device delivery.
  When enabled, the app cancels local reminders after syncing preferences and finding a push token.
  It cannot automatically restore local reminders while the app is closed during a server outage.
  Web and devices without push keep using local notifications.

## 3. iOS build

Nothing to configure by hand — but note what changed, as it needs a new App Store build:

- **Time Sensitive Notifications** entitlement was added to `App.entitlements`. Enable the capability
  on the App ID in the Apple Developer portal if the archive complains.
- `UIApplicationShortcutItems` in `Info.plist` adds "Check in" and "See who's around" to the icon's
  long-press menu. "Check in" performs the check-in natively *and* opens the confirmation screen.
- `NujIntents.swift` exposes `CheckInIntent` as an App Shortcut. Siri phrases: "Check in on NUJ",
  "I'm good on NUJ", "Tell NUJ I'm here". It also appears in Shortcuts (for automations such as
  *when my alarm stops → run Check in*, NFC tags, the Action Button), and Spotlight.
- `NujSessionPlugin.swift` mirrors the Supabase session into the Keychain so these native entry
  points can call the API with the WebView closed. If the access token has expired, native code
  refreshes it and the web layer adopts the rotated tokens on its next read
  (`src/lib/nativeSession.ts`). Concurrent refresh behavior needs verification.
- `NujNotificationDelegate.swift` wraps Capacitor's notification router: NUJ actions are performed
  natively inside a background task and *then* forwarded to the web layer, which re-runs the same
  write if it happens to boot. Duplicate writes and their side effects need verification.

After `npm run cap:sync`, archive as usual (see README).

## 4. Verifying on a device

1. Sign in once (this seeds the Keychain session).
2. Settings → "Count opening NUJ as a check-in" toggles the implicit check-in.
3. Long-press the app icon → *Check in* should land on "You're here today".
4. Say "Hey Siri, check in on NUJ" with the app closed → spoken confirmation, no app launch.
5. Enable the reminder, wait for the server push → long-press it → *👍 I'm good* checks you in from
   the lock screen; the badge clears.
