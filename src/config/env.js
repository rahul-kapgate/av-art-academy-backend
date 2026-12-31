import "dotenv/config";

const requiredEnv = [
  // Application
  "NODE_ENV",
  "PORT",
  "SITE_URL",
  "TRUST_PROXY_HOPS",
  "FRONTEND_URLS",

  // Database and JWT
  "DATABASE_URL",
  "JWT_SECRET",

  // Resend
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",

  // OTP
  "OTP_HMAC_SECRET",
  "OTP_EXPIRY_MINUTES",
  "PENDING_USER_EXPIRY_MINUTES",
  "OTP_MAX_ATTEMPTS",
  "OTP_RESEND_COOLDOWN_SECONDS",
  "REGISTRATION_OTP_MAX_PER_HOUR",

  // Password reset
  "PASSWORD_RESET_TOKEN_EXPIRY_MINUTES",
  "PASSWORD_RESET_MAX_PER_HOUR",

  // Authentication
  "ACCESS_TOKEN_EXPIRY_MINUTES",
  "SESSION_EXPIRY_DAYS",
  "REFRESH_COOKIE_NAME",
  "REFRESH_COOKIE_SAME_SITE",

  // Google OAuth
  "GOOGLE_WEB_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",

  // ImageKit
  "IMAGEKIT_PRIVATE_KEY",
  "IMAGEKIT_PUBLIC_KEY",
  "IMAGEKIT_URL_ENDPOINT",

  // Account deletion
  "ACCOUNT_DELETION_RECOVERY_DAYS",

  // Storage
  "STORAGE_PROVIDER",
  "STORAGE_ENDPOINT",
  "STORAGE_REGION",
  "STORAGE_ACCESS_KEY_ID",
  "STORAGE_SECRET_ACCESS_KEY",
  "STORAGE_BUCKET",
  "STORAGE_FORCE_PATH_STYLE",
];

const getRequired = (key) => {
  const value = process.env[key]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return value;
};

const getPositiveInteger = (key) => {
  const value = Number(getRequired(key));

  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${key} must be a positive integer`);
  }

  return value;
};

const getBoolean = (key) => {
  const value = getRequired(key);

  if (value !== "true" && value !== "false") {
    throw new Error(`${key} must be true or false`);
  }

  return value === "true";
};

const getEnum = (key, allowedValues) => {
  const value = getRequired(key);

  if (!allowedValues.includes(value)) {
    throw new Error(`${key} must be one of: ${allowedValues.join(", ")}`);
  }

  return value;
};

const getHttpsUrl = (key) => {
  const value = getRequired(key);

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${key} must be a valid URL`);
  }

  if (url.protocol !== "https:" || !url.hostname) {
    throw new Error(`${key} must be a valid HTTPS URL`);
  }

  return value;
};

// Validate all required variables
for (const key of requiredEnv) {
  getRequired(key);
}

// Application environment
const nodeEnv = getEnum("NODE_ENV", ["development", "test", "production"]);

// Select Razorpay credentials based on environment
const razorpayEnvironment = nodeEnv === "production" ? "live" : "test";

const razorpayPrefix = `RAZORPAY_${razorpayEnvironment.toUpperCase()}`;

const razorpayKeyId = getRequired(`${razorpayPrefix}_KEY_ID`);

const razorpayKeySecret = getRequired(`${razorpayPrefix}_KEY_SECRET`);

const razorpayWebhookSecret = getRequired(`${razorpayPrefix}_WEBHOOK_SECRET`);

if (!razorpayKeyId.startsWith(`rzp_${razorpayEnvironment}_`)) {
  throw new Error(
    `Invalid Razorpay Key ID for ${razorpayEnvironment} environment`,
  );
}

export const env = {
  // Application
  nodeEnv,

  port: getPositiveInteger("PORT"),

  trustProxyHops: getPositiveInteger("TRUST_PROXY_HOPS"),

  siteUrl: getRequired("SITE_URL").replace(/\/+$/, ""),

  frontendUrls: getRequired("FRONTEND_URLS")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean),

  // Database
  databaseUrl: getRequired("DATABASE_URL"),

  // JWT
  jwtSecret: getRequired("JWT_SECRET"),

  // Resend
  resendApiKey: getRequired("RESEND_API_KEY"),

  resendFromEmail: getRequired("RESEND_FROM_EMAIL"),

  // OTP
  otpHmacSecret: getRequired("OTP_HMAC_SECRET"),

  otpExpiryMinutes: getPositiveInteger("OTP_EXPIRY_MINUTES"),

  pendingUserExpiryMinutes: getPositiveInteger("PENDING_USER_EXPIRY_MINUTES"),

  otpMaxAttempts: getPositiveInteger("OTP_MAX_ATTEMPTS"),

  otpResendCooldownSeconds: getPositiveInteger("OTP_RESEND_COOLDOWN_SECONDS"),

  registrationOtpMaxPerHour: getPositiveInteger(
    "REGISTRATION_OTP_MAX_PER_HOUR",
  ),

  // Password reset
  passwordResetTokenExpiryMinutes: getPositiveInteger(
    "PASSWORD_RESET_TOKEN_EXPIRY_MINUTES",
  ),

  passwordResetMaxPerHour: getPositiveInteger("PASSWORD_RESET_MAX_PER_HOUR"),

  // Authentication
  accessTokenExpiryMinutes: getPositiveInteger("ACCESS_TOKEN_EXPIRY_MINUTES"),

  sessionExpiryDays: getPositiveInteger("SESSION_EXPIRY_DAYS"),

  refreshCookieName: getRequired("REFRESH_COOKIE_NAME"),

  refreshCookieSameSite: getEnum("REFRESH_COOKIE_SAME_SITE", [
    "lax",
    "strict",
    "none",
  ]),

  // Google OAuth
  googleWebClientId: getRequired("GOOGLE_WEB_CLIENT_ID"),

  googleClientSecret: getRequired("GOOGLE_CLIENT_SECRET"),

  // ImageKit
  imagekitPrivateKey: getRequired("IMAGEKIT_PRIVATE_KEY"),

  imagekitPublicKey: getRequired("IMAGEKIT_PUBLIC_KEY"),

  imagekitUrlEndpoint: getHttpsUrl("IMAGEKIT_URL_ENDPOINT"),

  // Account deletion
  accountDeletionRecoveryDays: getPositiveInteger(
    "ACCOUNT_DELETION_RECOVERY_DAYS",
  ),

  // Storage
  storageProvider: getRequired("STORAGE_PROVIDER"),

  storageEndpoint: getHttpsUrl("STORAGE_ENDPOINT"),

  storageRegion: getRequired("STORAGE_REGION"),

  storageAccessKeyId: getRequired("STORAGE_ACCESS_KEY_ID"),

  storageSecretAccessKey: getRequired("STORAGE_SECRET_ACCESS_KEY"),

  storageBucket: getRequired("STORAGE_BUCKET"),

  storageForcePathStyle: getBoolean("STORAGE_FORCE_PATH_STYLE"),

  // Razorpay
  razorpayEnvironment,

  razorpayKeyId,

  razorpayKeySecret,

  razorpayWebhookSecret,
};
