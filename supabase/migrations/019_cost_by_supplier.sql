-- Who the money went to, on the cost view, so the weekly report can draw
-- "Spent with each supplier" from the same money the week's costs use rather
-- than a second rule of its own. supplier_id is appended as the last column;
-- no total changes. A category on a day that two suppliers delivered on is now
-- two rows with the same sum, so nothing may count rows on this view for more
-- than "is there any" (the report only asks that).
--
-- Run once. Safe to run again. Grants and security_invoker are kept.

begin;

CREATE OR REPLACE VIEW public.invoice_cost_by_category WITH (security_invoker='true') AS
 SELECT i.restaurant_id,
    i.invoice_date AS cost_date,
    l.category,
    sum(((l.line_total + l.vat_amount) + l.deposit_amount)) AS amount,
    'lines'::text AS came_from,
    i.supplier_id
   FROM (public.invoices i
     JOIN public.invoice_lines l ON ((l.invoice_id = i.id)))
  WHERE (i.counts_in_cost AND (l.category IS NOT NULL))
  GROUP BY i.restaurant_id, i.invoice_date, l.category, i.supplier_id
UNION ALL
 SELECT i.restaurant_id,
    i.invoice_date AS cost_date,
    i.category,
    i.total_amount AS amount,
    'header'::text AS came_from,
    i.supplier_id
   FROM public.invoices i
  WHERE (i.counts_in_cost AND (NOT (EXISTS ( SELECT 1
           FROM public.invoice_lines l
          WHERE ((l.invoice_id = i.id) AND (l.category IS NOT NULL))))))
UNION ALL
 SELECT c.restaurant_id,
    c.counted_week AS cost_date,
    COALESCE(l.category, i.category, 'food'::text) AS category,
    - CASE WHEN (c.status = 'open'::text) THEN c.amount ELSE c.credited_amount END AS amount,
    'claim'::text AS came_from,
    COALESCE(c.supplier_id, i.supplier_id) AS supplier_id
   FROM ((public.invoice_line_claims c
     LEFT JOIN public.invoice_lines l ON ((l.id = c.invoice_line_id)))
     LEFT JOIN public.invoices i ON ((i.id = c.invoice_id)))
  WHERE ((c.status = ANY (ARRAY['open'::text, 'settled'::text, 'refused'::text]))
     AND (c.counted_week IS NOT NULL)
     AND (c.amount IS NOT NULL)
     AND (CASE WHEN (c.status = 'open'::text) THEN c.amount ELSE c.credited_amount END > (0)::numeric));

comment on view public.invoice_cost_by_category is 'What was spent, split by category, for every screen that asks. What each invoice charged, VAT and deposit included: its lines where it has them, each with its share of both, and the header where it does not. Claims come off as a deduction in the week the delivery happened: the whole ask while open, what came back once settled. A credit note that settles a claim does not count on its own. supplier_id is last: who the money went to, so the report can split a week by supplier; the totals do not change.';

commit;
