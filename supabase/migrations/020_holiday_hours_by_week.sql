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

-- The counts on the menu handed the old column to the screen, which no
-- longer reads it, so it can be dropped without taking them down.
create or replace function public.my_badges(restaurant uuid) returns jsonb
    language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
    my_role text := public.get_my_role();
    my_restaurant uuid := public.get_my_restaurant_id();
    me uuid := public.get_my_employee_id();
    today date := (now() at time zone 'Europe/Dublin')::date;
    -- The Hub's weeks start on Sunday (weekStartOf).
    this_week date := today - (extract(dow from today))::int;
    last_week date := today - (extract(dow from today))::int - 7;
    out jsonb := '{}'::jsonb;
    first_read timestamptz;
begin
    -- get_my_role is null for a switched off account.
    if my_role is null then
        return out;
    end if;

    -- A colleague asking them to take or swap a shift still to come. By the
    -- shifts' real dates, which staff cannot read once edited. Either shift:
    -- "can I take your Saturday" has only the one being taken. The earlier
    -- of the two, the same as requestDate in lib/shiftRequests.
    if me is not null then
        out := out || jsonb_build_object('asks', (
            select count(*) from public.shift_requests sr
              left join public.roster_shifts g on g.id = sr.give_shift_id
              left join public.roster_shifts t on t.id = sr.take_shift_id
             where sr.to_employee_id = me and sr.status = 'asked'
               and least(g.shift_date, t.shift_date) >= today));
    end if;

    -- Everything else is about one restaurant: their own, or any one for
    -- the super admin.
    if my_role <> 'super_admin' and restaurant is distinct from my_restaurant then
        return out;
    end if;

    -- Checklists, which everybody at the restaurant ticks: each live list
    -- with something on it to tick, and when a round of it last ended.
    -- Whether that falls inside the list's current stretch, and how near
    -- its end today is, is lib/checklists' periodOf, the card's own rule.
    out := out || jsonb_build_object(
        'today', today,
        'checklists', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', l.id, 'repeats', l.repeats, 'every_weeks', l.every_weeks,
                'starts_on', l.starts_on, 'finish_by', l.finish_by,
                'ended_at', (select max(r.ended_at) from public.checklist_rounds r where r.checklist_id = l.id)))
              from public.checklists l
             where l.restaurant_id = restaurant and l.is_active and l.starts_on <= today
               and exists (select 1 from public.checklist_tasks t
                             join public.checklist_categories c on c.id = t.category_id
                             left join public.checklist_tasks p on p.id = t.parent_id
                            where t.checklist_id = l.id and t.is_active and c.is_active
                              and (t.parent_id is null or p.is_active))), '[]'::jsonb));

    -- The rest is for managers.
    if my_role not in ('store_manager', 'owner', 'super_admin') then
        return out;
    end if;

    out := out || jsonb_build_object(
        'me', me,
        'role', my_role,

        -- Roster: swaps both people agreed, still to come, and time off not
        -- answered. Who may answer which is worked out by the app (lib/badges).
        'swaps', (
            select count(*) from public.shift_requests sr
              left join public.roster_shifts g on g.id = sr.give_shift_id
              left join public.roster_shifts t on t.id = sr.take_shift_id
             where sr.restaurant_id = restaurant and sr.status = 'accepted'
               and least(g.shift_date, t.shift_date) >= today),
        'absences', coalesce((
            select jsonb_agg(jsonb_build_object(
                'employee_id', a.employee_id, 'kind', a.kind,
                'can_work_from', a.can_work_from, 'can_work_to', a.can_work_to,
                'asker_role', u.role))
              from public.absences a
              join public.employees e on e.id = a.employee_id
              left join public.users u on u.id = e.user_id
             where a.restaurant_id = restaurant and a.status = 'requested'), '[]'::jsonb),
        'has_store_manager', exists (
            select 1 from public.users u
             where u.restaurant_id = restaurant and u.role = 'store_manager' and u.is_active and not u.is_test),
        -- The shifts from today to the end of next week (Saturday), for what
        -- needs publishing.
        'shifts', coalesce((
            select jsonb_agg(jsonb_build_object('shift_date', s.shift_date, 'published_at', s.published_at))
              from public.roster_shifts s
             where s.restaurant_id = restaurant and s.shift_date between today and this_week + 13), '[]'::jsonb),

        -- Hours taken off the roster by time off still to come, with the
        -- shifts on those days, for whether anybody now covers them
        -- (lib/timeOff openGaps, the roster's own rule).
        'freed', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', a.id, 'employee_id', a.employee_id, 'status', a.status, 'cleared_shifts', a.cleared_shifts))
              from public.absences a
             where a.restaurant_id = restaurant and a.status = 'approved' and a.ends_on >= today
               and jsonb_typeof(a.cleared_shifts) = 'array' and jsonb_array_length(a.cleared_shifts) > 0), '[]'::jsonb),
        'cover', coalesce((
            select jsonb_agg(jsonb_build_object(
                'employee_id', s.employee_id, 'shift_date', s.shift_date, 'starts_at', s.starts_at, 'ends_at', s.ends_at))
              from public.roster_shifts s
             where s.restaurant_id = restaurant and s.shift_date >= today
               and s.shift_date in (
                   select (g->>'date')::date
                     from public.absences a, jsonb_array_elements(a.cleared_shifts) g
                    where a.restaurant_id = restaurant and a.status = 'approved' and a.ends_on >= today
                      and jsonb_typeof(a.cleared_shifts) = 'array')), '[]'::jsonb),

        -- Team: whoever is rostered this week or next whose permission to
        -- work has run out, or runs out by the end of next week. Whether a
        -- renewal covers them is lib/workRules' graceFor, under the
        -- restaurant's own rule, the same as the roster's check.
        'permits', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', e.id, 'work_permission_expires', e.work_permission_expires,
                'permission_renewal_applied', e.permission_renewal_applied))
              from public.employees e
             where e.restaurant_id = restaurant and e.work_permission_expires is not null
               and e.work_permission_expires <= this_week + 13
               and (e.ended_on is null or e.ended_on >= today)
               and exists (select 1 from public.roster_shifts s
                            where s.employee_id = e.id and s.shift_date between today and this_week + 13)), '[]'::jsonb),
        'rules', (select r.roster_rules from public.restaurants r where r.id = restaurant),

        -- Public allergens: when the sheet was last printed, how often it is
        -- due, and whether that print kept a copy of its lines. Whether the
        -- sheet has changed since is the app's to work out.
        'sheet', (
            select jsonb_build_object(
                'printed_at', r.allergen_sheet_printed_at,
                'every_months', r.allergen_sheet_every_months,
                'kept', coalesce((select p.rows is not null from public.allergen_sheet_prints p
                                   where p.restaurant_id = r.id
                                   order by p.printed_at desc, p.id desc limit 1), false))
              from public.restaurants r where r.id = restaurant),

        -- Dishes on sale on the allergen sheet with nothing in them.
        'empty_dishes', (
            select count(*) from public.menu_items m
              join public.menu_categories c on c.id = m.category_id
             where m.is_active and c.is_active and c.on_allergen_sheet
               and not exists (select 1 from public.menu_item_components mc where mc.menu_item_id = m.id)),

        -- A stock take left open with nothing counted for a day.
        'stock_open', (
            select count(*) from public.stock_takes t
             where t.restaurant_id = restaurant and t.status = 'in_progress'
               and greatest(t.started_at, t.reopened_at,
                            (select max(l.counted_at) from public.stock_take_lines l where l.stock_take_id = t.id))
                   < now() - interval '24 hours'),

        -- Delivery problems a week old with nothing, or only part, back. No
        -- older than the sixty days Delivery problems lists, or the badge
        -- would count one the page does not show.
        'claims_late', (
            select count(*) from public.invoice_line_claims cl
             where cl.restaurant_id = restaurant and cl.status = 'open'
               and cl.raised_on <= today - 7 and cl.raised_on >= today - 60
               and (cl.amount is null or coalesce(cl.credited_amount, 0) < cl.amount))
    );

    -- Reports owed and re-opened, and last week's sales and timesheet, for
    -- whoever writes the report.
    if my_role in ('store_manager', 'super_admin') then
        out := out || jsonb_build_object(
            'reports', coalesce((
                select jsonb_agg(jsonb_build_object('week_start', w.week_start, 'weeks', w.weeks, 'status', w.status,
                                                    'send_count', w.send_count, 'sent_to', w.sent_to))
                  from public.weekly_reports w
                 where w.restaurant_id = restaurant and w.week_start >= this_week - 7 * 10), '[]'::jsonb),
            -- Logins at this restaurant joined to nobody on the team. Not an
            -- owner, who is often on no roster at all and would keep it on.
            'unlinked', (
                select count(*) from public.users u
                 where u.restaurant_id = restaurant and u.is_active and not u.is_test
                   and u.role in ('employee', 'store_manager')
                   and not exists (select 1 from public.employees e where e.user_id = u.id)),

            -- Weekly sales: last week's days with nothing saved, the Reports
            -- list's own test (weekReadiness: a day with no row; a day marked
            -- closed has one). Only where the Hub keeps the sales at all: a
            -- restaurant with none saved in the ten weeks before last is not
            -- reminded every Sunday.
            'sales_missing', (
                select count(*) from generate_series(last_week, last_week + 6, interval '1 day') d
                 where not exists (select 1 from public.sales_records s
                                    where s.restaurant_id = restaurant and s.sale_date = d::date)),
            'keeps_sales', exists (
                select 1 from public.sales_records s
                 where s.restaurant_id = restaurant and s.sale_date >= last_week - 70 and s.sale_date < last_week),

            -- Timesheet: last week as the Reports list reads it, for the
            -- same rule (lib/timesheet personWeek and unanswered): who was
            -- on the team, what they were rostered, what was clocked or
            -- typed, who was away, and whether the till's file was read in.
            'timesheet', jsonb_build_object(
                'week_start', last_week,
                'imported', exists (
                    select 1 from public.timesheet_weeks w
                     where w.restaurant_id = restaurant and w.week_start = last_week and w.imported_at is not null),
                'people', coalesce((
                    select jsonb_agg(jsonb_build_object('id', e.id))
                      from public.employees e
                     where e.restaurant_id = restaurant
                       and (e.ended_on is null or e.ended_on >= last_week)
                       and (e.started_on is null or e.started_on <= last_week + 6)), '[]'::jsonb),
                'shifts', coalesce((
                    select jsonb_agg(jsonb_build_object('employee_id', s.employee_id, 'shift_date', s.shift_date))
                      from public.roster_shifts s
                     where s.restaurant_id = restaurant and s.shift_date between last_week and last_week + 6), '[]'::jsonb),
                'entries', coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'id', t.id, 'employee_id', t.employee_id, 'person_name', t.person_name, 'work_date', t.work_date,
                        'starts_at', t.starts_at, 'ends_at', t.ends_at, 'kind', t.kind, 'source', t.source, 'note', t.note))
                      from public.timesheet_entries t
                     where t.restaurant_id = restaurant and t.work_date between last_week and last_week + 6), '[]'::jsonb),
                'absences', coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'employee_id', a.employee_id, 'kind', a.kind, 'starts_on', a.starts_on, 'ends_on', a.ends_on,
                        'status', a.status, 'can_work_from', a.can_work_from, 'can_work_to', a.can_work_to))
                      from public.absences a
                     where a.restaurant_id = restaurant and a.starts_on <= last_week + 6 and a.ends_on >= last_week), '[]'::jsonb)),
            -- The pay period: where the fortnights fall, which recent weeks
            -- have gone to the accountant, and whether any ever has. A test
            -- send never files a week, so a restaurant that has never really
            -- sent one is never told a period is waiting.
            'pay', jsonb_build_object(
                'start', (select r.pay_period_start from public.restaurants r where r.id = restaurant),
                'filed', coalesce((
                    select jsonb_agg(w.week_start) from public.timesheet_weeks w
                     where w.restaurant_id = restaurant and w.filed_at is not null and w.week_start >= this_week - 35), '[]'::jsonb),
                'ever_filed', exists (
                    select 1 from public.timesheet_weeks w
                     where w.restaurant_id = restaurant and w.filed_at is not null)));
    end if;

    -- Published reports an owner has not opened. Only once they have opened
    -- one in the Hub at all, and only those published after that: an owner
    -- who reads the mail and never the Hub is never shown a pile.
    if my_role = 'owner' then
        select min(rr.read_at) into first_read from public.report_reads rr where rr.user_id = auth.uid();
        out := out || jsonb_build_object('unread', case when first_read is null then 0 else (
            select count(*) from public.weekly_reports w
             where w.restaurant_id = restaurant and w.status = 'published'
               and w.published_at > greatest(first_read, now() - interval '28 days')
               and not exists (select 1 from public.report_reads rr
                                where rr.report_id = w.id and rr.user_id = auth.uid() and rr.send_count >= w.send_count))
        end);
    end if;

    -- Products: what store managers sent for review, for whoever answers
    -- it. Every restaurant's for the super admin, their own for an owner.
    if my_role in ('owner', 'super_admin') then
        out := out || jsonb_build_object('requests', (
            select count(*) from public.product_requests pr
             where pr.answer is null and (my_role = 'super_admin' or pr.restaurant_id = restaurant)));
    end if;

    -- A listings page that has not been read for eight days, for the super admin.
    if my_role = 'super_admin' then
        out := out || jsonb_build_object('dead_pages', (
            select count(*) from public.places p
              join public.restaurant_places rp on rp.place_id = p.id
             where rp.restaurant_id = restaurant and rp.is_active and p.page_url is not null
               and (p.last_read_at is null or p.last_read_at < now() - interval '8 days')));
    end if;

    return out;
end $$;

commit;
