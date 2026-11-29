import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

let env;
try {
  const { candidatePassword, recruiterPassword } = JSON.parse(readFileSync(0, "utf8"));
  if ([candidatePassword, recruiterPassword].some((p) => typeof p !== "string" || p.length < 24)) {
    throw new Error("invalid input");
  }
  env = {
    ...process.env,
    E2E_LIVE_CANDIDATE_PASSWORD: candidatePassword,
    E2E_LIVE_RECRUITER_PASSWORD: recruiterPassword,
  };
} catch {
  console.error("Provide the private beta fixture credentials as JSON on stdin.");
  process.exit(2);
}

const cli = fileURLToPath(new URL("../node_modules/@playwright/test/cli.js", import.meta.url));
const { status, error } = spawnSync(
  process.execPath,
  [cli, "test", "--config", "playwright.live.config.js"],
  { stdio: "inherit", env },
);
if (error) console.error("Could not start the live Playwright suite.");
process.exitCode = status ?? 1;
