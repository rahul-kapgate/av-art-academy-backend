import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const root = fileURLToPath(new URL("../", import.meta.url));

const [environment] = process.argv.slice(2);

const environments = {
  development: ".env",
  production: ".env.prod",
};

if (!Object.hasOwn(environments, environment)) {
  console.error("Usage: node scripts/check-env.mjs <development|production>");
  process.exit(1);
}

const envFile = resolve(root, environments[environment]);

if (!existsSync(envFile)) {
  console.error(`Environment file not found: ${environments[environment]}`);
  process.exit(1);
}

const variables = dotenv.parse(readFileSync(envFile));

if (variables.NODE_ENV !== environment) {
  console.error(`NODE_ENV must be ${environment}`);
  process.exit(1);
}

console.log(`Validating ${environments[environment]}...`);

const result = spawnSync(
  process.execPath,
  ["--input-type=module", "-e", "await import('./src/config/env.js')"],
  {
    cwd: root,
    stdio: "inherit",

    // Isolated environment to prevent variables from
    // another environment masking missing values.
    env: {
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      ...variables,
      DOTENV_CONFIG_PATH: envFile,
    },
  },
);

if (result.error || result.status !== 0) {
  console.error("Environment validation failed.");
  process.exit(1);
}

console.log(`Environment: ${environment}`);
console.log("Environment validation passed.");
