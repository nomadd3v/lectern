-- Waived vs scholarship — two different things, two places.
--
--   • WAIVED is a price: the student owes nothing — no tuition, no registration.
--     No money moves, so it is a classification on student_billing, not a $0
--     "payment" (a $0 paid row would count as a payment the books can't match,
--     and would consume the one-paid-registration-per-year slot).
--
--   • SCHOLARSHIP is a payment: tuition is still owed at full price, and Example
--     pays it by moving money between its own accounts. So it is a real paid
--     row in registration_payments whose PAYER is Example, not the student —
--     `funded_by = 'scholarship'` — which lets the office split student-paid
--     from fund-paid when reconciling. The student still pays their own $99.

alter table lectern.student_billing
  drop constraint student_billing_classification_check,
  add constraint student_billing_classification_check
    check (classification in ('standard', 'audit', 'audit_member', 'leadership', 'waived'));

alter table lectern.registration_payments
  add column funded_by text not null default 'student'
    check (funded_by in ('student', 'scholarship'));
