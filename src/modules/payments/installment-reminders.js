import { setTimeout as sleep } from "node:timers/promises";
import { indiaToday } from "../enrollment/enrollment.pricing.js";

// Only yesterday's installments qualify. Old arrears are not mass-mailed on rollout.
// Use the existing settled collection/refund ledger rather than a cached paid flag.
const dueSql = `
  select i.id, to_char(i.due_date, 'YYYY-MM-DD') as "dueDate",
    i.installment_number as "installmentNumber",
    i.amount_paise::text as "amountPaise",
    balance.paid::text as "paidPaise",
    (i.amount_paise - balance.paid)::text as "outstandingPaise",
    coalesce(c.title, m.title) as "courseTitle", u.name, u.email
  from installments i
  join enrollment_orders o on o.id = i.order_id
  join course_enrollments e on e.id = o.enrollment_id
  join users u on u.id = e.user_id
  left join courses c on c.id = e.course_id
  left join masterclasses m on m.id = e.masterclass_id
  cross join lateral (
    select coalesce(sum(case when p.transaction_type = 'refund'
      then -p.amount_paise else p.amount_paise end), 0) as paid
    from payments p
    where p.installment_id = i.id and p.order_id = o.id and p.status = 'succeeded'
  ) balance
  where o.environment = $1 and o.status = 'confirmed'
    and o.collection_mode = 'installments'
    and e.status in ('active', 'pending') and u.account_status = 'active'
    and (m.id is null or m.status <> 'cancelled')
    and i.due_date = $2::date - 1
    and balance.paid >= 0 and balance.paid < i.amount_paise
    and ($3::uuid is null or i.id = $3::uuid)
    and not exists (
      select 1 from installment_reminders r
      where r.installment_id = i.id and r.due_date = i.due_date
    )
    and not exists (
      select 1 from payments p where p.installment_id = i.id
        and p.order_id = o.id and p.status = 'pending'
    )
  order by i.due_date, i.id
`;

export async function processInstallmentReminders(client, {
  environment, send = false, sendReminder, clock = () => new Date(),
  pause = () => sleep(600), onFailure = () => {},
}) {
  if (!["live", "test"].includes(environment)) throw new Error("Invalid payment environment");
  if (send && (environment !== "live" || typeof sendReminder !== "function")) {
    throw new Error("Sending installment reminders requires the live payment environment");
  }
  const summary = { due: 0, sent: 0, skipped: 0, failed: 0, locked: false };
  // A dedicated session prevents multiple scheduler processes sending concurrently.
  const lockKey = 7024892;
  const { rows: [lock] } = await client.query("select pg_try_advisory_lock($1) as locked", [lockKey]);
  if (!lock.locked) { summary.locked = true; return summary; }
  try {
    const today = indiaToday(clock());
    const { rows: due } = await client.query(dueSql, [environment, today, null]);
    summary.due = due.length;
    if (!send) return summary;
    for (const { id } of due) {
      // Re-read just before sending: payment, rescheduling or account changes may
      // have happened since the first query. Stop if the Indian calendar day changed.
      if (indiaToday(clock()) !== today) break;
      try {
        const { rows: [current] } = await client.query(dueSql, [environment, today, id]);
        if (!current) { summary.skipped++; continue; }
        await sendReminder(current);
        await client.query(
          "insert into installment_reminders (installment_id, due_date) values ($1, $2) on conflict (installment_id, due_date) do nothing",
          [current.id, current.dueDate],
        );
        summary.sent++;
      } catch {
        summary.failed++;
        // Do not write a sent marker on failure. The next run can retry today.
        onFailure(id);
      }
      await pause();
    }
    return summary;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [lockKey]);
  }
}
