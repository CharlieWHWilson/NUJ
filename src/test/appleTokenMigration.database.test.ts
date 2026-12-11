import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("keeps existing Apple tokens unverified when upgrading the schema", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
    `);
    await db.exec(readFileSync("supabase/migrations/050_apple_refresh_tokens.sql", "utf8"));
    await db.exec(`
      insert into auth.users values ('11111111-1111-4111-8111-111111111111');
      insert into public.apple_refresh_tokens (user_id, refresh_token)
        values ('11111111-1111-4111-8111-111111111111', 'existing');
    `);
    await db.exec(readFileSync("supabase/migrations/051_verify_apple_refresh_token_identity.sql", "utf8"));
    const result = await db.query("select refresh_token, verified_subject from public.apple_refresh_tokens");
    expect(result.rows).toEqual([{ refresh_token: "existing", verified_subject: null }]);
  } finally {
    await db.close();
  }
}, 30000);
