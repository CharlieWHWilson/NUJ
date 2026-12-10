import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let database: PGlite;

describe("auth signup profile creation", () => {
  beforeAll(async () => {
    database = new PGlite();
    await database.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users (
        id uuid primary key, email text, raw_user_meta_data jsonb,
        email_confirmed_at timestamptz, confirmed_at timestamptz
      );
      create table public.profiles (
        id uuid primary key references auth.users on delete cascade,
        username text not null, name text not null, email text not null,
        last_checkin_at timestamptz
      );
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
      create table public.checkins (user_id uuid primary key references auth.users on delete cascade, checked_in_at timestamptz);
      create table public.nujs (
        id uuid primary key default gen_random_uuid(), sender_user_id uuid references auth.users on delete cascade,
        recipient_user_id uuid references auth.users on delete cascade, acknowledged_at timestamptz,
        read_at timestamptz, created_at timestamptz not null default now()
      );
      alter table public.profiles enable row level security;
      alter table public.checkins enable row level security;
      alter table public.nujs enable row level security;
      create policy profiles_read on public.profiles for select using (true);
      create policy checkins_read on public.checkins for select using (true);
      create policy nujs_read on public.nujs for select using (true);
      create policy nujs_send on public.nujs for insert with check (auth.uid() = sender_user_id);
      grant select on public.profiles, public.checkins, public.nujs to authenticated;
      grant insert on public.nujs to authenticated;
    `);
    for (const migration of [
      "001_create_mates_and_groups.sql",
      "017_add_profiles_user_code.sql",
      "026_harden_profile_signup_trigger.sql",
      "027_remove_phone_storage.sql",
      "049_fix_auth_profile_name_fallback.sql",
    ]) {
      await database.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
    }
    await database.exec(`
      alter table public.mates add column mate_user_id uuid references auth.users on delete cascade;
      alter table public.mates add constraint mates_user_mate_unique unique(user_id, mate_user_id);
    `);
    for (const migration of ["034_shared_groups.sql", "035_short_shared_group_invites.sql", "036_mate_requests.sql"]) {
      await database.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
    }
  }, 30000);

  beforeEach(async () => { await database.exec("reset role; truncate auth.users cascade"); });
  afterAll(async () => { await database.close(); });

  it("creates an Apple profile without name metadata and keeps the email private as a display name", async () => {
    await database.exec(`
      insert into auth.users (id, email, raw_user_meta_data)
      values ('11111111-1111-4111-8111-111111111111', 'relay@example.test', '{}'::jsonb);
    `);
    const { rows } = await database.query<{ username: string; name: string; email: string; user_code: string }>(
      "select username, name, email, user_code from public.profiles",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ username: "NUJ user", name: "NUJ user", email: "relay@example.test" });
    expect(rows[0].user_code).toMatch(/^[A-Z0-9]{7}$/);
  });

  it("handles absent email and whitespace-only metadata", async () => {
    await database.exec(`
      insert into auth.users (id, email, raw_user_meta_data)
      values ('11111111-1111-4111-8111-111111111111', null, '{"username":"   ","full_name":" "}'::jsonb);
    `);
    const { rows } = await database.query("select username, name, email from public.profiles");
    expect(rows).toEqual([{ username: "NUJ user", name: "NUJ user", email: "" }]);
  });

  it("preserves ordinary email registration names", async () => {
    await database.exec(`
      insert into auth.users (id, email, raw_user_meta_data)
      values ('11111111-1111-4111-8111-111111111111', 'alex@example.test', '{"username":" Alex Jones "}'::jsonb);
    `);
    const { rows } = await database.query("select username, name, email from public.profiles");
    expect(rows).toEqual([{ username: "Alex Jones", name: "Alex Jones", email: "alex@example.test" }]);
  });

  it("creates distinct fallback usernames even when a legacy unique index exists", async () => {
    await database.exec("create unique index test_profiles_username_unique on public.profiles(username)");
    try {
      await database.exec(`
        insert into auth.users (id, email, raw_user_meta_data)
        values ('11111111-1111-4111-8111-111111111111', 'one@example.test', '{}'::jsonb),
          ('11111111-1111-4111-8111-222222222222', 'two@example.test', '{}'::jsonb),
          ('11111111-1111-4111-8111-333333333333', 'three@example.test', '{}'::jsonb);
      `);
      const { rows } = await database.query<{ username: string }>("select username from public.profiles");
      expect(new Set(rows.map((row) => row.username)).size).toBe(3);
    } finally {
      await database.exec("drop index test_profiles_username_unique");
    }
  });

  it("allows a verified Apple-style account to connect with mates and join groups", async () => {
    const appleUser = "11111111-1111-4111-8111-111111111111";
    const mate = "22222222-2222-4222-8222-222222222222";
    await database.exec(`
      insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
      values ('${appleUser}', 'relay@example.test', '{}'::jsonb, now()),
        ('${mate}', 'mate@example.test', '{"name":"Mate"}'::jsonb, now());
      update public.profiles set username = 'Alex', name = 'Alex' where id = '${appleUser}';
      set request.jwt.claim.sub = '${appleUser}'; set role authenticated;
    `);
    const request = await database.query<{ value: { requestId: string } }>(
      `select public.send_mate_request('${mate}') as value`,
    );
    const requestId = request.rows[0].value.requestId;
    await database.exec(`set request.jwt.claim.sub = '${mate}'`);
    await database.query(`select public.respond_to_mate_request('${requestId}', 'accept')`);
    const connections = await database.query<{ value: boolean }>(
      `select public.are_mutual_mates('${appleUser}', '${mate}') as value`,
    );
    expect(connections.rows[0].value).toBe(true);

    await database.exec(`set request.jwt.claim.sub = '${appleUser}'`);
    await database.query("select public.create_shared_group('Test group', 7)");
    const groups = await database.query<{ value: Array<{ inviteCode: string }> }>(
      "select public.list_shared_groups() as value",
    );
    await database.exec(`set request.jwt.claim.sub = '${mate}'`);
    await database.query(`select public.join_shared_group('${groups.rows[0].value[0].inviteCode}')`);
    const joined = await database.query<{ value: Array<{ members: Array<{ id: string }> }> }>(
      "select public.list_shared_groups() as value",
    );
    expect(joined.rows[0].value[0].members.map((member) => member.id)).toContain(appleUser);
    expect(joined.rows[0].value[0].members.map((member) => member.id)).toContain(mate);
  });
});
