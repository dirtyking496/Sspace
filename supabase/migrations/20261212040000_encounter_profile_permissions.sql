-- SSPACE RENCONTRE: allow authenticated profile upsert/update while keeping verification server-controlled.
grant insert, update on table public.encounter_profiles to authenticated;

create or replace function private.encounter_lock_verification_status()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if current_setting('role', true) = 'authenticated' then
    if tg_op = 'INSERT' then new.verification_status := 'unverified';
    else new.verification_status := old.verification_status;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.encounter_lock_verification_status() from public, anon, authenticated;
drop trigger if exists encounter_lock_verification_status on public.encounter_profiles;
create trigger encounter_lock_verification_status before insert or update on public.encounter_profiles for each row execute function private.encounter_lock_verification_status();
notify pgrst, 'reload schema';
