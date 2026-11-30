-- One place per product (his, 29 November 2026): a product is kept and
-- counted in one place, so Guacamole is counted once, under Freezer, even with
-- a tub in the fridge, and the drinks once, under Dry. The app stopped reading
-- and writing Also in first; this takes it out of the database, the way 010
-- took a version's own places out.
--
-- Each restaurant keeps its own one place (restaurant_kept_in.section, his
-- decision of 18 October 2026, kept on 29 November). The stock take lines
-- keep the place each was counted in, so the counts from before still show
-- as they were counted.
--
-- Run when no stock take is in progress. One go, so staff_products is never
-- missing for anybody counting. Run once. Safe to run again.

begin;

-- -- What each one had, in the change log ----------------------------------------

-- Dropping a column is not logged, so the places go as ordinary changes first
-- and the log keeps what each product and restaurant had.
do $$
begin
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'products' and column_name = 'also_in') then
        update public.products set also_in = '{}' where also_in <> '{}';
    end if;
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'restaurant_kept_in' and column_name = 'also_in') then
        update public.restaurant_kept_in set also_in = '{}' where also_in <> '{}';
    end if;
end $$;

-- A restaurant's row that says the product's own section says nothing once
-- Also in is gone, and would hold the product there if its section changed.
-- No row means the product's own, which is what the app writes.
delete from public.restaurant_kept_in k
 using public.products p
 where p.id = k.product_id and k.section = p.section::text;

-- -- A restaurant's one place ----------------------------------------------------

alter table public.restaurant_kept_in drop constraint if exists restaurant_kept_in_also_in_not_section;
alter table public.restaurant_kept_in drop constraint if exists restaurant_kept_in_also_in_known;
alter table public.restaurant_kept_in drop column if exists also_in;

comment on table public.restaurant_kept_in is 'Where a restaurant keeps a product, when that is not the product''s own section: the one place its stock take lists it and counts it. One row per restaurant and product, changed only by that restaurant''s managers. No row means the product''s own section. It carries no supplier, code or price, because staff read it to count.';
comment on column public.restaurant_kept_in.section is 'Where this restaurant keeps it, the one place its stock take lists it and counts it.';

-- -- The products staff read -----------------------------------------------------

-- A view cannot lose a column by being replaced, so it is made again, and a
-- new view gets the default grants: the revoke and the grant go back on, or
-- staff could write products through it.
drop view if exists public.staff_products;
create view public.staff_products as
 select p.id,
    p.name,
    p.section,
    p.unit,
    p.category,
    p.is_mix,
    p.batch_yield,
    p.held_for,
    p.is_active
   from public.products p
  where (( select public.get_my_role()) is not null);

comment on view public.staff_products is 'The products, as far as a count and the Waste page need them: the name, where it is kept, its unit, whether it is a MIX and what a batch makes, whose it is and whether it is still in use. Not the notes, the weight loss, what one piece weighs or how often it is counted, which stay on the products table for the managers. A switched off account reads nothing.';
revoke all on public.staff_products from anon, authenticated, public;
grant select on public.staff_products to authenticated;

-- -- A product's own places --------------------------------------------------------

alter table public.products drop constraint if exists products_also_in_known;
alter table public.products drop column if exists also_in;

commit;
