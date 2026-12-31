# Installment payment reminders

A transactional email is eligible on the Indian calendar day after an installment's due date. The job only looks at yesterday's due dates, so enabling it will not send emails for historic arrears. It uses confirmed installment orders and settled collection/refund records. Partially paid installments show the remaining balance, and fully paid, pending-payment, cancelled/revoked, inactive-account and cancelled-masterclass records are skipped.

One reminder can be sent per installment and due date. Rescheduling can make a new due date eligible; the original notification record remains. Successful sends are recorded in `installment_reminders`, with a stable Resend idempotency key. A failed send can be retried the same day. The job rechecks the database immediately before sending; a manually received payment must be recorded in the admin panel for the system to know about it. Access and payment status are not changed by the job.

## Deployment

1. Apply the migration in the correct database with `npm run db:migrate`.
2. With your normal environment configured, run `npm run installments:remind` (dry run: counts only, sends no emails). Development checks test orders and production checks live orders.
3. Configure a production scheduler/cron service using the backend repository, the same production environment and a direct or session-mode Postgres connection. Schedule `0 4,10 * * *` in UTC (09:30 and 15:30 IST; the second run retries any failures from the morning).
4. Command: `npm run installments:remind -- --send`. Sending requires `NODE_ENV=production`. Use only on the live backend; never point it at production data just to test delivery.

The scheduler requires the existing database/Resend/SITE_URL configuration and other required backend environment variables. No new API key or frontend change is needed. If all runs on an eligible day fail or are missed, the job does not mail the overdue installment on a later day; this avoids unexpected historic-arrears emails. Review the job failure logs.

## Local isolated tests

`node --test scripts/test-emails.mjs` uses a fake Resend server. The database regression scenario uses PGlite (optional local test dependency): `node scripts/test-installment-reminders.mjs`. Neither sends real email.
