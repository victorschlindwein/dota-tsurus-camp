import { expect, type Page } from "@playwright/test";
import { Pool } from "@neondatabase/serverless";

export const ADMIN_USERNAME =
  process.env.SEED_ADMIN_USERNAME?.trim() || "admin";
export const ADMIN_PASSWORD =
  process.env.SEED_ADMIN_PASSWORD?.trim() || "tsurus-dev-admin-password";

export const SENSITIVE_PATTERNS = [
  "passwordHash",
  "captainTokenHash",
  "qstashScheduleMessageId",
] as const;

export function assertNoSensitiveLeaks(content: string, contextLabel: string) {
  for (const needle of SENSITIVE_PATTERNS) {
    expect(
      content.includes(needle),
      `Sensitive field "${needle}" leaked in ${contextLabel}`,
    ).toBe(false);
  }
}

export interface PageErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: string[];
  assertClean: () => void;
}

export function trackPageErrors(page: Page): PageErrorTracker {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    assertClean() {
      expect(consoleErrors, "Unexpected console.error entries").toEqual([]);
      expect(pageErrors, "Unexpected uncaught pageerror entries").toEqual([]);
      expect(serverErrors, "Unexpected HTTP 5xx responses").toEqual([]);
    },
  };
}

export async function loginViaUi(
  page: Page,
  username: string,
  password: string,
  expectedPathPattern?: RegExp,
) {
  await page.goto("/login");
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  if (expectedPathPattern) {
    await expect(page).toHaveURL(expectedPathPattern);
  }
}

export async function cleanupE2EData(params: {
  tournamentSlugs?: string[];
  usernames?: string[];
}): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return;

  const pool = new Pool({ connectionString });
  try {
    for (const slug of params.tournamentSlugs ?? []) {
      await pool.query("DELETE FROM tournaments WHERE slug = $1", [slug]);
    }
    for (const username of params.usernames ?? []) {
      await pool.query("DELETE FROM users WHERE username = $1", [
        username.trim().toLowerCase(),
      ]);
    }
  } finally {
    await pool.end();
  }
}
