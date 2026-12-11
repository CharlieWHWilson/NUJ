-- Existing tokens were not checked against the signed-in Apple identity.
alter table public.apple_refresh_tokens
  add column if not exists verified_subject text;
