-- Single-call check-in used by native entry points (notification actions, Siri / Shortcuts,
-- home-screen quick actions). Mirrors the web client's upsert + profile sync in one atomic step.

begin;

create or replace function public.record_my_checkin()
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  checked_at timestamptz := now();
begin
  if current_user_id is null or not exists (
    select 1 from auth.users where id = current_user_id and email_confirmed_at is not null
  ) then
    raise exception 'Sign in with a verified email to check in.';
  end if;

  insert into public.checkins (user_id, checked_in_at, checked_in_date, updated_at)
  values (current_user_id, checked_at, (checked_at at time zone 'utc')::date, checked_at)
  on conflict (user_id) do update
    set checked_in_at = excluded.checked_in_at,
        checked_in_date = excluded.checked_in_date,
        updated_at = excluded.updated_at;

  update public.profiles
  set last_checkin_at = checked_at
  where id = current_user_id;

  return checked_at;
end;
$$;

revoke all on function public.record_my_checkin() from public, anon;
grant execute on function public.record_my_checkin() to authenticated;

notify pgrst, 'reload schema';
commit;
