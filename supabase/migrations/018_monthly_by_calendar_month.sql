-- The monthly report covers a calendar month (his, 1 December 2026): the 1st
-- to its last day, worked out by the report page from the month's own days,
-- rather than four Sunday to Saturday weeks added up (016, 13 November). It is
-- still a row in weekly_reports with weeks = 4, the marker kept so the app and
-- the database never disagree between this and the release, and week_start is
-- now always the 1st.
--
-- Nothing makes it on its own any more: a manager starts it from the Reports
-- list once every day of the month is in, the way a week is started. So the
-- trigger and the function 016 made it with go, and the two four-week drafts
-- they made with them (October and November 2026, empty and never sent).
--
-- Run once. Safe to run again.

begin;

-- Only a draft the old trigger made (it set no created_by) and nobody sent.
-- One that was sent is never deleted here: this stops instead.
do $$
begin
    if exists (select 1 from public.weekly_reports
                where weeks = 4 and created_by is null and (status <> 'draft' or send_count > 0)) then
        raise exception 'A four-week monthly report has been sent. Nothing was changed: look at it before running this again.';
    end if;
end $$;

delete from public.weekly_reports
 where weeks = 4 and created_by is null and status = 'draft' and send_count = 0;

drop trigger if exists weekly_reports_make_four_weeks on public.weekly_reports;
drop function if exists public.four_weeks_when_sent();
drop function if exists public.make_four_week_reports(uuid, date);

alter table public.weekly_reports drop constraint if exists weekly_reports_four_weeks_on_the_count;
alter table public.weekly_reports drop constraint if exists weekly_reports_month_on_its_first;
alter table public.weekly_reports add constraint weekly_reports_month_on_its_first
    check (weeks = 1 or extract(day from week_start) = 1);

comment on table public.weekly_reports is 'One weekly report per restaurant per week, identified by its Sunday, and one monthly report per calendar month (weeks = 4), identified by its 1st. A week and a month can share a date, 1 November 2026 is both, so weeks is in the key.';
comment on column public.weekly_reports.weeks is '1 for a week. 4 for a monthly report: the calendar month from week_start, always the 1st, worked out by the report page from the month''s own days and frozen when it is sent (his, 1 December 2026). 4 is a marker kept from when it was four weeks (13 November 2026), not a count. Started by a manager from the Reports list, never made by the database.';

commit;
