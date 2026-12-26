-- A holiday carried one hours figure, spread evenly over every day of it, so
-- 40 hours over two and a half weeks came out as 4.44, 15.56, 15.56 and 4.44
-- rather than what each week is paid (his, 26 December 2026). The hours are
-- kept one row a person a week now. The absence still says which days.
--
-- A table of its own rather than a figure on the absence, because hours can be
-- typed for somebody with no days off, and two holidays in one week must not
-- count the week twice.
--
-- The change log trigger goes on by itself. Safe to run again, but run it
-- once, before the new version goes out: a second run afterwards would bring
-- back a week somebody had since emptied.

begin;

create table if not exists public.holiday_hours (
    id uuid default gen_random_uuid() not null primary key,
    restaurant_id uuid not null references public.restaurants(id) on delete cascade,
    employee_id uuid not null references public.employees(id) on delete cascade,
    week_start date not null,
    hours numeric(6,2) not null,
    created_by uuid default auth.uid() references public.users(id) on delete set null,
    created_at timestamp with time zone default now() not null,
    updated_at timestamp with time zone default now() not null,
    constraint holiday_hours_starts_on_a_sunday check (extract(dow from week_start) = 0),
    constraint holiday_hours_fit_in_a_week check (hours >= 0 and hours <= 168),
    constraint holiday_hours_once unique (employee_id, week_start)
);

comment on table public.holiday_hours is 'What one person''s holiday pays in one week, Sunday to Saturday, taken off the payslip. absences says which days they are away; this says what the week pays. No row means nobody has entered it yet, and 0 means nothing that week.';

create index if not exists idx_holiday_hours_restaurant_week on public.holiday_hours (restaurant_id, week_start);

-- Holiday hours a week: managers and above, their own restaurant. No staff
-- screen shows them.
alter table public.holiday_hours enable row level security;

drop policy if exists holiday_hours_all on public.holiday_hours;
create policy holiday_hours_all on public.holiday_hours to authenticated
    using ((select public.get_my_role()) = 'super_admin'
           or ((select public.get_my_role()) = any (array['owner', 'store_manager'])
               and restaurant_id = (select public.get_my_restaurant_id())))
    with check ((select public.get_my_role()) = 'super_admin'
                or ((select public.get_my_role()) = any (array['owner', 'store_manager'])
                    and restaurant_id = (select public.get_my_restaurant_id())));

revoke all on table public.holiday_hours from anon, authenticated, public;
grant select, insert, update, delete on table public.holiday_hours to authenticated;
-- The hours mail reads it with the service key.
grant select, insert, update, delete on table public.holiday_hours to service_role;

create or replace trigger holiday_hours_updated_at before update on public.holiday_hours
    for each row execute function public.update_updated_at();

-- The hours already on approved holidays, shared into their weeks by the days
-- in each, which is what every screen did with them until now. A week two
-- holidays touch gets one row with both. Rounded once, at the end.
insert into public.holiday_hours (restaurant_id, employee_id, week_start, hours)
select a.restaurant_id,
       a.employee_id,
       d.day - extract(dow from d.day)::int,
       round(sum(a.hours / (a.ends_on - a.starts_on + 1)), 2)
  from public.absences a
 cross join lateral (
       select a.starts_on + n as day from generate_series(0, a.ends_on - a.starts_on) as n
 ) d
 where a.kind = 'holiday' and a.status = 'approved' and a.hours is not null
 group by 1, 2, 3
on conflict (employee_id, week_start) do nothing;

comment on column public.absences.hours is 'Not read or written any more: holiday hours are kept a week at a time in holiday_hours (020). Left so the app and the mail from before it keep working until the release, and dropped in a later migration.';

commit;
