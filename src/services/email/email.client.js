import { setTimeout as sleep } from "node:timers/promises";
import { Resend } from "resend";

import { env } from "../../config/env.js";
import logger from "../../config/logger.js";

const resend = new Resend(env.resendApiKey);
const TIMEOUT_MS = 10000;

// Only temporary problems are worth retrying. A null status is a network error.
const canRetry = (error) => error.statusCode === null || error.statusCode >= 500 ||
  ["rate_limit_exceeded", "concurrent_idempotent_requests"].includes(error.name);

async function sendOnce(message, idempotencyKey) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({
      error: { name: "timeout", message: "Resend did not respond in time", statusCode: null },
    }), TIMEOUT_MS);
  });
  try {
    return await Promise.race([resend.emails.send(message, { idempotencyKey }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Every email goes through here, so every failure is logged with Resend's reason.
 * The idempotency key stops a retry from delivering the same email twice.
 * Never log the recipient, the subject or the content: they can contain OTPs.
 */
export async function sendEmail({ type, id, to, template, attempts = 2 }) {
  const message = { from: env.resendFromEmail, to: [to], ...template };
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await sendOnce(message, `${type}/${id}`);
    if (!error) {
      logger.info({ emailType: type, id, emailId: data?.id, attempt }, "Email sent");
      return data;
    }
    const retry = attempt < attempts && canRetry(error);
    logger[retry ? "warn" : "error"]({
      emailType: type, id, attempt,
      resendError: { name: error.name, statusCode: error.statusCode, message: error.message },
    }, retry ? "Email failed; retrying" : "Email failed");
    if (!retry) throw new Error(`Failed to send ${type} email`, { cause: error });
    await sleep(500 * 2 ** (attempt - 1));
  }
}

const running = new Set();

// For work the HTTP response must not wait for. The task handles its own errors.
export function runInBackground(task) {
  const job = Promise.resolve().then(task)
    .catch((error) => logger.error({ err: error }, "Background email task failed"))
    .finally(() => running.delete(job));
  running.add(job);
}

// Called on shutdown, before the database pool is closed.
export const waitForBackgroundEmails = () => Promise.all(running);
