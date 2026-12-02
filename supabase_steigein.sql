-- Privater Speicher für die SteigEin-Fragen (einmal im Supabase-Dashboard > SQL Editor ausführen)
-- Lesen dürfen nur Konten in steigein_access. Weil die Registrierung offen ist,
-- werden nur die beim Ausführen vorhandenen Konten freigegeben (nicht automatisch neue Fremde).

insert into storage.buckets (id, name, public)
values ('steigein', 'steigein', false)
on conflict (id) do nothing;

create table if not exists public.steigein_access (
    user_id uuid primary key references auth.users on delete cascade
);
alter table public.steigein_access enable row level security;

-- Jedes Konto darf nur die eigene Freigabe-Zeile sehen (noetig fuer die Speicher-Regel unten).
drop policy if exists "eigene freigabe lesen" on public.steigein_access;
create policy "eigene freigabe lesen" on public.steigein_access
for select to authenticated
using (user_id = auth.uid());

-- Alle derzeit vorhandenen Konten freigeben.
-- Später für ein neues Konto einfach diese Zeile nochmal ausführen.
insert into public.steigein_access (user_id)
select id from auth.users
on conflict do nothing;

drop policy if exists "steigein lesen" on storage.objects;
create policy "steigein lesen" on storage.objects
for select to authenticated
using (
    bucket_id = 'steigein'
    and exists (select 1 from public.steigein_access a where a.user_id = auth.uid())
);
