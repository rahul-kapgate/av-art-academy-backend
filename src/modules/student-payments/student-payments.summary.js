import { enrollmentAccessStatus, summarizeInstallment, summarizePayments } from "../enrollment/enrollment.pricing.js";

// Only academy-collected (manual) orders can have dues. An online purchase is
// confirmed only when paid in full, so a refund must not appear as money owed.
export function summarizeOrder({ order, enrollment, course }, plan, ledger, now) {
  const { status: paymentStatus, ...balance } = summarizePayments(order.finalAmountPaise, ledger);
  const collectable = order.source === "manual" && order.status === "confirmed";
  return {
    id: order.id, course, status: order.status, source: order.source, collectionMode: order.collectionMode, currency: order.currency,
    accessStatus: enrollmentAccessStatus(enrollment, now), paymentStatus,
    listPricePaise: order.listPricePaise,
    discountPaise: order.saleDiscountPaise + order.manualDiscountPaise + order.couponDiscountPaise,
    finalAmountPaise: order.finalAmountPaise,
    paidPaise: balance.paidPaise, refundedPaise: balance.refundedPaise, overpaidPaise: balance.overpaidPaise,
    duePaise: collectable ? balance.outstandingPaise : 0n,
    createdAt: order.createdAt,
    installments: plan.map(item => {
      const { paidPaise, outstandingPaise, status } = summarizeInstallment(item, ledger, now);
      return { id: item.id, installmentNumber: item.installmentNumber, dueDate: item.dueDate, amountPaise: item.amountPaise,
        paidPaise, outstandingPaise, status };
    }),
  };
}

export function summarizeAccount(orders) {
  const confirmed = orders.filter(order => order.status === "confirmed");
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0n);
  const unpaid = confirmed.filter(order => order.duePaise > 0n)
    .flatMap(order => order.installments.map(item => ({ ...item, course: order.course })))
    .filter(item => item.outstandingPaise > 0n)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.installmentNumber - b.installmentNumber);
  const overdue = unpaid.filter(item => item.status === "overdue");
  const next = unpaid.find(item => item.status !== "overdue");
  return {
    paidPaise: sum(confirmed, "paidPaise"), duePaise: sum(confirmed, "duePaise"),
    overduePaise: sum(overdue, "outstandingPaise"), overdueCount: overdue.length,
    nextInstallment: next ? { courseTitle: next.course.title, installmentNumber: next.installmentNumber,
      dueDate: next.dueDate, outstandingPaise: next.outstandingPaise } : null,
  };
}

// Stable number derived from the payment record; no separate counter is stored.
export function receiptNumber(id, settledAt) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(settledAt).replaceAll("-", "");
  return `AV-${day}-${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}
