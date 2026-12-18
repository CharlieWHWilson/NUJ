import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const alex = "11111111-1111-4111-8111-111111111111";
const sam = "22222222-2222-4222-8222-222222222222";
const jo = "33333333-3333-4333-8333-333333333333";
const unverified = "44444444-4444-4444-8444-444444444444";
let database: PGlite;
// A fixed-offset zone whose local clock is comfortably away from midnight when the test runs,
// so "reminder time was ten minutes ago" never wraps to the previous day.
let timezone: string;

async function asUser(id: string | null) {
  await database.exec(id
    ? `reset role; set request.jwt.claim.sub = '${id}'; set role authenticated;`
    : `reset role; set request.jwt.claim.sub = ''; set role anon;`);
}

async function asServer() {
  await database.exec("reset role;");
}

async function scalar<Value>(sql: string): Promise<Value> {
  return (await database.query<{ value: Value }>(sql)).rows[0].value;
}

async function setReminder(userId: string, minutesAgo: number, intervalDays = 1) {
  await database.exec(`insert into public.reminder_preferences(user_id, enabled, reminder_time, interval_days, timezone)
    values ('${userId}', true, ((now() at time zone '${timezone}')::time - interval '${minutesAgo} minutes'), ${intervalDays}, '${timezone}')
    on conflict (user_id) do update set reminder_time = excluded.reminder_time, interval_days = excluded.interval_days, enabled = true;`);
}

async function checkIn(userId: string, daysAgo: number) {
  await database.exec(`insert into public.checkins(user_id, checked_in_at, checked_in_date)
    values ('${userId}', now() - interval '${daysAgo} days', (now() - interval '${daysAgo} days')::date)
    on conflict (user_id) do update set checked_in_at = excluded.checked_in_at, checked_in_date = excluded.checked_in_date;`);
}

type Delivery = {
  delivery_id: string; lease_id: string; user_id: string; token_id: string; token: string;
  days_since_checkin: number | null; mates_around: string[]; badge_count: number;
};

async function claim(grace = 60) {
  await asServer();
  return (await database.query<Delivery>(
    "select * from public.claim_checkin_reminder_deliveries($1, 50)", [grace],
  )).rows;
}

async function finish(delivery: Delivery, outcome: "sent" | "retry" | "invalid") {
  return (await database.query<{ value: boolean }>(
    "select public.finish_checkin_reminder_delivery($1, $2, $3, $4) as value",
    [delivery.delivery_id, delivery.lease_id, outcome, delivery.token],
  )).rows[0].value;
}

describe("low-touch check-in RPCs", () => {
  beforeAll(async () => {
    database = new PGlite();
    await database.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
      grant usage on schema public to anon, authenticated, service_role;
      create table public.profiles(id uuid primary key references auth.users on delete cascade,
        username text, last_checkin_at timestamptz, needs_check_in boolean not null default false);
      create table public.checkins(user_id uuid primary key references auth.users on delete cascade,
        checked_in_at timestamptz not null, checked_in_date date not null,
        created_at timestamptz not null default now(), updated_at timestamptz not null default now());
      create table public.nujs(id uuid primary key default gen_random_uuid(), sender_user_id uuid, recipient_user_id uuid,
        acknowledged_at timestamptz, read_at timestamptz, created_at timestamptz not null default now());
      create table public.mates(id uuid primary key default gen_random_uuid(), user_id uuid, mate_user_id uuid, name text, initials text,
        connection_accepted boolean not null default false);
      create table public.push_tokens(id uuid primary key default gen_random_uuid(), user_id uuid, token text, platform text);
      alter table public.profiles enable row level security;
      alter table public.checkins enable row level security;
      create policy "own profile" on public.profiles for all using (id = auth.uid());
      create policy "own checkins" on public.checkins for all using (user_id = auth.uid());
      grant select, update on public.profiles to authenticated;
      grant select, insert, update on public.checkins to authenticated;
    `);
    await database.exec(readFileSync("supabase/migrations/029_add_attention_badge_support.sql", "utf8"));
    await database.exec(readFileSync("supabase/migrations/052_record_checkin_rpc.sql", "utf8"));
    await database.exec(readFileSync("supabase/migrations/053_server_checkin_reminders.sql", "utf8"));
    await database.exec(readFileSync("supabase/migrations/054_reliable_checkin_reminders.sql", "utf8"));
    const utcHour = await scalar<number>("select extract(hour from now() at time zone 'UTC')::int as value");
    timezone = utcHour === 0 || utcHour === 23 ? "Etc/GMT-3" : "UTC";
  }, 30000);

  beforeEach(async () => {
    await database.exec(`reset role; truncate auth.users cascade; truncate public.mates, public.push_tokens, public.nujs cascade;
      insert into auth.users values ('${alex}', now()), ('${sam}', now()), ('${jo}', now()), ('${unverified}', null);
      insert into public.profiles(id, username) values ('${alex}', 'Alex'), ('${sam}', 'Sam'), ('${jo}', 'Jo'), ('${unverified}', 'Nobody');
      insert into public.push_tokens(user_id, token, platform) values ('${alex}', 'alex-device', 'ios'), ('${jo}', 'jo-device', 'ios');
      insert into public.mates(user_id, mate_user_id, name, initials, connection_accepted) values
        ('${alex}', '${sam}', 'Sam', 'S', true), ('${sam}', '${alex}', 'Alex', 'A', true),
        ('${alex}', '${jo}', 'Jo', 'J', false);`);
  });
  afterAll(async () => { await database?.close(); });

  describe("record_my_checkin", () => {
    it("records today's check-in and syncs the profile for a verified user", async () => {
      await asUser(alex);
      const checkedAt = await scalar<string>("select public.record_my_checkin() as value");
      expect(checkedAt).toBeTruthy();
      await asServer();
      expect(await scalar<number>(`select count(*)::int as value from public.checkins where user_id = '${alex}'`)).toBe(1);
      expect(await scalar<string | null>(`select last_checkin_at::text as value from public.profiles where id = '${alex}'`)).toBeTruthy();

      await asUser(alex);
      await database.query("select public.record_my_checkin()");
      await asServer();
      expect(await scalar<number>(`select count(*)::int as value from public.checkins where user_id = '${alex}'`)).toBe(1);
    });

    it("rejects anonymous and unverified callers", async () => {
      await asUser(null);
      await expect(database.query("select public.record_my_checkin()")).rejects.toThrow();
      await asUser(unverified);
      await expect(database.query("select public.record_my_checkin()")).rejects.toThrow(/verified/i);
    });
  });

  describe("check-in reminder delivery", () => {
    it("claims only users who are due and records delivery only after success", async () => {
      await asServer();
      await setReminder(alex, 10);
      await checkIn(sam, 0);
      await setReminder(sam, 10);
      await setReminder(jo, 10);
      await checkIn(jo, 0);

      const claimed = await claim();
      expect(claimed.map((row) => row.user_id)).toEqual([alex]);
      expect(claimed[0].days_since_checkin).toBeNull();
      expect(claimed[0].mates_around).toEqual(["Sam"]);
      expect(claimed[0].badge_count).toBe(1);
      expect(await scalar<boolean>(`select needs_check_in as value from public.profiles where id = '${alex}'`)).toBe(false);
      expect(await claim()).toEqual([]);
      expect(await finish(claimed[0], "sent")).toBe(true);
      expect(await scalar<boolean>(`select needs_check_in as value from public.profiles where id = '${alex}'`)).toBe(true);
      expect(await claim()).toEqual([]);
    });

    it("respects the reminder window, push tokens and multi-day intervals", async () => {
      await asServer();
      await setReminder(alex, 90);
      expect(await claim()).toEqual([]);

      await setReminder(sam, 10);
      expect(await claim()).toEqual([]);

      await setReminder(jo, 10, 3);
      await checkIn(jo, 2);
      expect(await claim()).toEqual([]);
      await checkIn(jo, 3);
      const claimed = await claim();
      expect(claimed.map((row) => row.user_id)).toEqual([jo]);
      expect(claimed[0].days_since_checkin).toBe(3);
      expect(claimed[0].mates_around).toEqual([]);
    });

    it("retries failed and expired claims without resending to successful devices", async () => {
      await setReminder(alex, 10);
      await database.exec(`insert into public.push_tokens(user_id, token, platform) values ('${alex}', 'second-device', 'ios')`);
      const deliveries = await claim();
      expect(deliveries).toHaveLength(2);
      const first = deliveries.find((delivery) => delivery.token === "alex-device")!;
      const second = deliveries.find((delivery) => delivery.token === "second-device")!;
      expect(await finish(first, "sent")).toBe(true);
      expect(await finish(second, "retry")).toBe(true);
      expect(await claim()).toEqual([]);
      await database.exec(`update public.checkin_reminder_deliveries set lease_expires_at = now() - interval '1 minute'
        where id = '${second.delivery_id}'`);
      const retry = await claim();
      expect(retry).toHaveLength(1);
      expect(retry[0].token).toBe("second-device");
      expect(await finish(second, "sent")).toBe(false);
      await database.exec(`update public.checkin_reminder_deliveries set lease_expires_at = now() - interval '1 minute'
        where id = '${second.delivery_id}'`);
      const recovered = await claim();
      expect(recovered).toHaveLength(1);
      expect(recovered[0].lease_id).not.toBe(retry[0].lease_id);
      expect(await finish(recovered[0], "sent")).toBe(true);
      expect(await claim()).toEqual([]);
    });

    it("does not retry after the user checks in or disables reminders", async () => {
      await setReminder(alex, 10);
      const [delivery] = await claim();
      await finish(delivery, "retry");
      await database.exec(`update public.checkin_reminder_deliveries set lease_expires_at = now() - interval '1 minute'`);
      await checkIn(alex, 0);
      expect(await claim()).toEqual([]);
      await database.exec(`delete from public.checkins where user_id = '${alex}';
        update public.reminder_preferences set enabled = false where user_id = '${alex}'`);
      expect(await claim()).toEqual([]);
    });

    it("does not mark a user as needing check-in if they checked in while delivery was in flight", async () => {
      await setReminder(alex, 10);
      const [delivery] = await claim();
      await checkIn(alex, 0);
      expect(await finish(delivery, "sent")).toBe(true);
      expect(await scalar<boolean>(`select needs_check_in as value from public.profiles where id = '${alex}'`)).toBe(false);
    });

    it("covers the reminder window across local midnight", async () => {
      const midnightZone = await scalar<string>(`select name as value from pg_timezone_names
        where extract(hour from now() at time zone name) = 0 limit 1`);
      await database.exec(`insert into public.reminder_preferences(user_id, enabled, reminder_time, timezone)
        values ('${alex}', true, '23:59', '${midnightZone}')`);
      expect(await claim(120)).toHaveLength(1);
    });

    it("does not delete a token that was replaced after claiming", async () => {
      await setReminder(alex, 10);
      const [delivery] = await claim();
      await database.exec(`update public.push_tokens set token = 'replacement' where id = '${delivery.token_id}'`);
      expect(await finish(delivery, "invalid")).toBe(true);
      expect(await scalar<string>(`select token as value from public.push_tokens where id = '${delivery.token_id}'`)).toBe("replacement");
    });

    it("removes a confirmed invalid token without affecting another device", async () => {
      await setReminder(alex, 10);
      await database.exec(`insert into public.push_tokens(user_id, token, platform) values ('${alex}', 'second-device', 'ios')`);
      const deliveries = await claim();
      const invalid = deliveries.find((delivery) => delivery.token === "alex-device")!;
      expect(await finish(invalid, "invalid")).toBe(true);
      expect(await scalar<number>(`select count(*)::int as value from public.push_tokens where user_id = '${alex}'`)).toBe(1);
      expect(await scalar<number>(`select count(*)::int as value from public.checkin_reminder_deliveries where id = '${invalid.delivery_id}'`)).toBe(0);
    });

    it("lets users manage their own preferences but not the delivery marker or unknown zones", async () => {
      await asUser(alex);
      await database.exec(`insert into public.reminder_preferences(user_id, enabled, reminder_time, interval_days, timezone)
        values ('${alex}', true, '08:00', 2, 'Europe/London')
        on conflict (user_id) do update set enabled = excluded.enabled, reminder_time = excluded.reminder_time,
          interval_days = excluded.interval_days, timezone = excluded.timezone;`);
      await expect(database.exec(`update public.reminder_preferences set last_sent_on = current_date where user_id = '${alex}'`))
        .rejects.toThrow(/permission denied/i);
      await expect(database.exec(`update public.reminder_preferences set timezone = 'Mars/Olympus' where user_id = '${alex}'`))
        .rejects.toThrow(/Unknown timezone/);
      await expect(database.exec(`insert into public.reminder_preferences(user_id, enabled) values ('${sam}', true)`))
        .rejects.toThrow();
      await expect(database.query("select * from public.claim_checkin_reminder_deliveries(60, 50)")).rejects.toThrow(/permission denied/i);
      await expect(database.query("select * from public.checkin_reminder_deliveries")).rejects.toThrow(/permission denied/i);
    });
  });
});
