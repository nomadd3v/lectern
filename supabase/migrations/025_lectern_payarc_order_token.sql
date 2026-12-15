-- 025_lectern_payarc_order_token.sql
-- PayArc's order-retrieve endpoint (GET /v1/orders/{id}) does NOT accept the
-- merchant bearer key — it 401s "Unauthenticated". It authenticates with the
-- per-order `token` that POST /v1/orders returns alongside `payment_form_url`
-- (confirmed against sandbox 2026-08-11, trace a27994ec/a27994ed). Without
-- storing that token the settlement re-fetch in lib/payments-confirm.ts could
-- never succeed, so hosted-checkout payments would sit 'pending' forever.
--
-- Opaque per-order credential, server-only: no new grants, and the existing
-- registration_payments policies (student SELECT of own rows) already expose it
-- to the payer whose order it is, which is the same trust boundary as the
-- checkout URL they were just redirected to.
alter table lectern.registration_payments
  add column if not exists payarc_order_token text;

comment on column lectern.registration_payments.payarc_order_token is
  'PayArc per-order auth token from POST /v1/orders; required to re-fetch the order for settlement confirmation.';
