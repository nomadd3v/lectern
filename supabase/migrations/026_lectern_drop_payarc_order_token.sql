-- 026_lectern_drop_payarc_order_token.sql
-- Reverses 025. That column existed to authenticate `GET /v1/orders/{id}`, which
-- rejects the merchant key. PayArc's certification tracker then showed the
-- endpoint we actually wanted: `GET /v1/orders/{id}/charge` — merchant-key
-- authenticated, and it embeds the settled charge under `charge.data[]`, which
-- plain `/orders/{id}` never returned at all. No per-order credential needed, so
-- don't store one.
alter table lectern.registration_payments
  drop column if exists payarc_order_token;
