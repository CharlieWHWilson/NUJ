-- Apple refresh tokens are kept so they can be revoked when an account is deleted.
-- RLS is enabled with no policies: only the service role (edge functions) can read or write.
create table if not exists public.apple_refresh_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);

alter table public.apple_refresh_tokens enable row level security;
revoke all on public.apple_refresh_tokens from anon, authenticated;
