import { Resend } from "resend";

import { env } from "../../config/env.js";
import logger from "../../config/logger.js";

import { registrationOtpTemplate } from "./templates/registrationOtp.js";
import { forgotPasswordOtpTemplate } from "./templates/forgotPasswordOtp.js";
import { passwordChangedTemplate } from "./templates/passwordChanged.js";

const resend = new Resend(env.resendApiKey);

export const sendRegistrationOtpEmail = async ({
  email,
  name,
  otp,
  verificationId,
}) => {
  const { subject, text, html } = registrationOtpTemplate({
    name,
    otp,
    expiryMinutes: env.otpExpiryMinutes,
  });

  const { data, error } = await resend.emails.send(
    {
      from: env.resendFromEmail,

      to: [email],

      subject,

      text,

      html,
    },
    {
      idempotencyKey: `registration-otp/${verificationId}`,
    },
  );

  if (error) {
    logger.error(
      {
        resendError: error,
        verificationId,
      },
      "Resend failed to send registration OTP",
    );

    const emailError = new Error("Resend failed to send registration OTP");

    emailError.cause = error;

    throw emailError;
  }

  logger.info(
    {
      emailId: data?.id,
      verificationId,
    },
    "Registration OTP email sent",
  );

  return data;
};

export const sendForgotPasswordOtpEmail =
  async ({
    email,
    name,
    otp,
    otpId,
  }) => {
    const {
      subject,
      text,
      html,
    } =
      forgotPasswordOtpTemplate({
        name,
        otp,

        expiryMinutes:
          env.otpExpiryMinutes,
      });


    const {
      data,
      error,
    } =
      await resend.emails.send(
        {
          from:
            env.resendFromEmail,

          to: [
            email,
          ],

          subject,
          text,
          html,
        },

        {
          idempotencyKey:
            `forgot-password-otp/${otpId}`,
        }
      );


    if (error) {
      const emailError =
        new Error(
          "Failed to send password reset OTP"
        );

      emailError.cause =
        error;

      throw emailError;
    }


    return data;
  };


export const sendPasswordChangedEmail =
  async ({
    email,
    name,
    resetSessionId,
  }) => {
    const {
      subject,
      text,
      html,
    } =
      passwordChangedTemplate({
        name,
      });


    const {
      data,
      error,
    } =
      await resend.emails.send(
        {
          from:
            env.resendFromEmail,

          to: [
            email,
          ],

          subject,
          text,
          html,
        },

        {
          idempotencyKey:
            `password-changed/${resetSessionId}`,
        }
      );


    if (error) {
      const emailError =
        new Error(
          "Failed to send password changed email"
        );

      emailError.cause =
        error;

      throw emailError;
    }


    return data;
  };

export async function sendAccountDeletionOtpEmail({ email, otp, requestId }) {
  const { error } = await resend.emails.send({
    from: env.resendFromEmail, to: [email],
    subject: "Confirm your AV Art Academy account deletion",
    text: `Your account deletion OTP is ${otp}. It expires in ${env.otpExpiryMinutes} minutes. Do not share it. If you did not request deletion, ignore this email.`,
  }, { idempotencyKey: `account-deletion-otp/${requestId}` });
  if (error) throw new Error("Failed to send account deletion OTP");
}

export async function sendAccountDeletionNotice({ email, requestId, deletionScheduledAt }) {
  const { error } = await resend.emails.send({
    from: env.resendFromEmail, to: [email],
    subject: "AV Art Academy account deletion scheduled",
    text: `Your account is scheduled for permanent deletion after ${deletionScheduledAt.toISOString()}. Sign in before this deadline and cancel deletion if you wish to keep your account.`,
  }, { idempotencyKey: `account-deletion-scheduled/${requestId}` });
  if (error) throw new Error("Failed to send account deletion confirmation");
}

export async function sendEmailChangeOtpEmail({ email, otp, requestId }) {
  const { error } = await resend.emails.send({
    from: env.resendFromEmail, to: [email],
    subject: "Verify your new AV Art Academy email",
    text: `Your email change code is ${otp}. It expires in ${env.otpExpiryMinutes} minutes. Do not share it. If you did not request this change, ignore this email.`,
  }, { idempotencyKey: `email-change-otp/${requestId}` });
  if (error) throw new Error("Failed to send email change OTP");
}

export async function sendEmailChangedNotice({ email, newEmail, requestId }) {
  const [local, domain] = newEmail.split("@");
  const { error } = await resend.emails.send({
    from: env.resendFromEmail, to: [email],
    subject: "Your AV Art Academy email was changed",
    text: `The sign-in email for your AV Art Academy account was changed to ${local[0]}***@${domain}. All devices were signed out. If you did not make this change, contact the academy immediately.`,
  }, { idempotencyKey: `email-changed/${requestId}` });
  if (error) throw new Error("Failed to send email change notice");
}
