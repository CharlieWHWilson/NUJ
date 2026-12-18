begin;

-- The original function records delivery before contacting APNs; prevent its further use.
drop function public.claim_due_checkin_reminders(integer);

create table public.checkin_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_id uuid not null references public.push_tokens(id) on delete cascade,
  reminder_date date not null,
  sent_at timestamptz,
  lease_id uuid,
  lease_expires_at timestamptz,
  constraint checkin_reminder_delivery_token_date_unique unique (token_id, reminder_date)
);
create index checkin_reminder_deliveries_date_idx on public.checkin_reminder_deliveries (reminder_date);

alter table public.checkin_reminder_deliveries enable row level security;
revoke all on public.checkin_reminder_deliveries from public, anon, authenticated;

create function public.claim_checkin_reminder_deliveries(
  p_grace_minutes integer default 60,
  p_limit integer default 50
)
returns table (
  delivery_id uuid,
  lease_id uuid,
  user_id uuid,
  token_id uuid,
  token text,
  days_since_checkin integer,
  mates_around text[],
  badge_count integer
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if p_grace_minutes is null or p_grace_minutes < 1 or p_grace_minutes > 1440
    or p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid reminder claim parameters';
  end if;

  delete from public.checkin_reminder_deliveries d
  where d.reminder_date < (now() at time zone 'UTC')::date - 30;

  insert into public.checkin_reminder_deliveries (user_id, token_id, reminder_date)
  select p.user_id, t.id, slot.reminder_date
  from public.reminder_preferences p
  join public.push_tokens t on t.user_id = p.user_id and t.platform = 'ios'
  left join public.checkins c on c.user_id = p.user_id
  cross join lateral (select now() at time zone p.timezone as local_now) clock
  cross join lateral (
    select case when clock.local_now::time < p.reminder_time
      then clock.local_now::date - 1 else clock.local_now::date end as reminder_date
  ) slot
  where p.enabled and t.token <> ''
    and clock.local_now >= slot.reminder_date + p.reminder_time
    and clock.local_now < slot.reminder_date + p.reminder_time + make_interval(mins => p_grace_minutes)
    and (c.checked_in_at is null or
      slot.reminder_date - (c.checked_in_at at time zone p.timezone)::date >= p.interval_days)
  on conflict on constraint checkin_reminder_delivery_token_date_unique do nothing;

  return query
  with eligible as (
    select d.id
    from public.checkin_reminder_deliveries d
    join public.reminder_preferences p on p.user_id = d.user_id and p.enabled
    join public.push_tokens t on t.id = d.token_id and t.user_id = d.user_id and t.platform = 'ios'
    left join public.checkins c on c.user_id = d.user_id
    where d.sent_at is null
      and (d.lease_expires_at is null or d.lease_expires_at <= now())
      and (now() at time zone p.timezone) >= d.reminder_date + p.reminder_time
      and (now() at time zone p.timezone) < d.reminder_date + p.reminder_time + make_interval(mins => p_grace_minutes)
      and (c.checked_in_at is null or
        d.reminder_date - (c.checked_in_at at time zone p.timezone)::date >= p.interval_days)
    order by d.reminder_date, d.id
    limit p_limit
    for update of d skip locked
  ), claimed as (
    update public.checkin_reminder_deliveries d
    set lease_id = gen_random_uuid(), lease_expires_at = now() + interval '5 minutes'
    from eligible e where d.id = e.id
    returning d.*
  )
  select d.id, d.lease_id, d.user_id, d.token_id, t.token,
    case when c.checked_in_at is null then null
      else d.reminder_date - (c.checked_in_at at time zone p.timezone)::date end,
    coalesce((
      select array_agg(names.username order by names.checked_in_at desc)
      from (
        select nullif(btrim(pr.username), '') as username, mc.checked_in_at
        from public.mates m
        join public.checkins mc on mc.user_id = m.mate_user_id
        join public.profiles pr on pr.id = m.mate_user_id
        where m.user_id = d.user_id and m.connection_accepted
          and (mc.checked_in_at at time zone p.timezone)::date = d.reminder_date
          and nullif(btrim(pr.username), '') is not null
        order by mc.checked_in_at desc
        limit 5
      ) names
    ), '{}'::text[]),
    public.get_user_badge_count(d.user_id) +
      case when coalesce((select pr.needs_check_in from public.profiles pr where pr.id = d.user_id), false)
        then 0 else 1 end
  from claimed d
  join public.reminder_preferences p on p.user_id = d.user_id
  join public.push_tokens t on t.id = d.token_id
  left join public.checkins c on c.user_id = d.user_id;
end;
$$;

create function public.finish_checkin_reminder_delivery(
  p_delivery_id uuid,
  p_lease_id uuid,
  p_outcome text,
  p_token text
)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  delivery public.checkin_reminder_deliveries%rowtype;
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'invalid') or p_token is null then
    raise exception 'Invalid delivery outcome';
  end if;

  select * into delivery from public.checkin_reminder_deliveries d
  where d.id = p_delivery_id and d.lease_id = p_lease_id and d.sent_at is null
  for update;
  if not found then return false; end if;

  if p_outcome = 'sent' then
    update public.checkin_reminder_deliveries
    set sent_at = now(), lease_id = null, lease_expires_at = null where id = delivery.id;
    update public.reminder_preferences
    set last_sent_on = greatest(coalesce(last_sent_on, delivery.reminder_date), delivery.reminder_date)
    where user_id = delivery.user_id;
    update public.profiles pr set needs_check_in = true
    where pr.id = delivery.user_id and not exists (
      select 1 from public.checkins c
      join public.reminder_preferences p on p.user_id = c.user_id
      where c.user_id = delivery.user_id
        and delivery.reminder_date - (c.checked_in_at at time zone p.timezone)::date < p.interval_days
    );
  elsif p_outcome = 'invalid' then
    -- Do not delete a token that was replaced after this delivery was claimed.
    delete from public.push_tokens
    where id = delivery.token_id and token = p_token and user_id = delivery.user_id;
    if not found then
      delete from public.checkin_reminder_deliveries where id = delivery.id;
    end if;
  else
    update public.checkin_reminder_deliveries
    set lease_id = null, lease_expires_at = now() + interval '15 minutes' where id = delivery.id;
  end if;
  return true;
end;
$$;

revoke all on function public.claim_checkin_reminder_deliveries(integer, integer) from public, anon, authenticated;
revoke all on function public.finish_checkin_reminder_delivery(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_checkin_reminder_deliveries(integer, integer) to service_role;
grant execute on function public.finish_checkin_reminder_delivery(uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
