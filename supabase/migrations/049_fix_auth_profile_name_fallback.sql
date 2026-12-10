-- Native identity tokens may not contain a name when the auth user is created.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  display_name text;
begin
  display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    'NUJ user'
  );

  begin
    insert into public.profiles (id, username, name, email)
    values (new.id, display_name, display_name, coalesce(new.email, ''))
    on conflict (id) do update
      set username = excluded.username,
          name = excluded.name,
          email = excluded.email;
  exception
    when unique_violation then
      insert into public.profiles (id, username, name, email)
      values (
        new.id,
        trim(display_name || ' ' || new.id::text),
        display_name,
        coalesce(new.email, '')
      )
      on conflict (id) do update
        set username = excluded.username,
            name = excluded.name,
            email = excluded.email;
  end;

  return new;
end;
$$;
