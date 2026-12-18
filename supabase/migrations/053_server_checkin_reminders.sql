-- Server-side check-in reminders. The app mirrors each user's reminder settings here so a
-- scheduled edge function (send-checkin-reminders) can push "You good?" only to people who
-- haven't checked in yet, with the names of mates who are around today.

begin;

create table public.reminder_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  reminder_time time not null default '08:00',
  interval_days integer not null default 1 check (interval_days between 1 and 7),
  timezone text not null default 'UTC',
  last_sent_on date,
  updated_at timestamptz not null default now()
);

alter table public.reminder_preferences enable row level security;
revoke all on public.reminder_preferences from public, anon, authenticated;
-- last_sent_on is only ever written by claim_due_checkin_reminders.
grant select, delete on public.reminder_preferences to authenticated;
grant insert (user_id, enabled, reminder_time, interval_days, timezone) on public.reminder_preferences to authenticated;
grant update (enabled, reminder_time, interval_days, timezone) on public.reminder_preferences to authenticated;

create policy reminder_preferences_own on public.reminder_preferences
for all to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- Postgres has no check-constraint-friendly timezone validator, so reject unknown zones on write.
create function public.validate_reminder_preferences()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  begin
    perform now() at time zone new.timezone;
  exception when others then
    raise exception 'Unknown timezone: %', new.timezone;
  end;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_validate_reminder_preferences
before insert or update on public.reminder_preferences
for each row execute function public.validate_reminder_preferences();

-- Claims every reminder that is due right now (in each user's local time) and has not been
-- sent today. Claiming is atomic so overlapping scheduler runs never double-send.
-- A reminder is due when: enabled, the user has an iOS push token, local time is within the
-- grace window after reminder_time, and the chosen interval has elapsed since the last check-in
-- (which also means "hasn't checked in today").
create function public.claim_due_checkin_reminders(p_grace_minutes integer default 60)
returns table (
  user_id uuid,
  days_since_checkin integer,
  mates_around text[],
  badge_count integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed record;
begin
  for claimed in
    with candidate as (
      select
        p.user_id,
        p.timezone,
        p.interval_days,
        (now() at time zone p.timezone)::date as local_today,
        case
          when c.checked_in_at is null then null
          else (now() at time zone p.timezone)::date - (c.checked_in_at at time zone p.timezone)::date
        end as days_since
      from public.reminder_preferences p
      left join public.checkins c on c.user_id = p.user_id
      where p.enabled
        and p.last_sent_on is distinct from (now() at time zone p.timezone)::date
        and ((now() at time zone p.timezone)::time - p.reminder_time)
          between interval '0 minutes' and make_interval(mins => greatest(p_grace_minutes, 1))
        and exists (
          select 1 from public.push_tokens t where t.user_id = p.user_id and t.platform = 'ios'
        )
    ),
    due as (
      select * from candidate
      where days_since is null or days_since >= greatest(interval_days, 1)
    ),
    marked as (
      update public.reminder_preferences p
      set last_sent_on = due.local_today
      from due
      where p.user_id = due.user_id
      returning p.user_id, due.timezone, due.local_today, due.days_since
    )
    select * from marked
  loop
    update public.profiles set needs_check_in = true where id = claimed.user_id;

    user_id := claimed.user_id;
    days_since_checkin := claimed.days_since;
    select coalesce(array_agg(names.username order by names.checked_in_at desc), '{}'::text[])
    into mates_around
    from (
      select nullif(btrim(pr.username), '') as username, mc.checked_in_at
      from public.mates m
      join public.checkins mc on mc.user_id = m.mate_user_id
      join public.profiles pr on pr.id = m.mate_user_id
      where m.user_id = claimed.user_id
        and m.connection_accepted
        and (mc.checked_in_at at time zone claimed.timezone)::date = claimed.local_today
        and nullif(btrim(pr.username), '') is not null
      limit 5
    ) names;
    badge_count := public.get_user_badge_count(claimed.user_id);
    return next;
  end loop;
end;
$$;

revoke all on function public.claim_due_checkin_reminders(integer) from public, anon, authenticated;
grant execute on function public.claim_due_checkin_reminders(integer) to service_role;

notify pgrst, 'reload schema';
commit;
