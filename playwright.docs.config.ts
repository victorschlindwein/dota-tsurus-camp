import { defineConfig } from "@playwright/test";
// O config padrão já carrega o `.env.local` ao ser importado.
import baseConfig from "./playwright.config";

/**
 * Config dedicado à jornada de prints do Guia de Uso (`npm run docs:screens`).
 * Spec: docs/specs/10-captura-prints-guia-de-uso.md.
 *
 * O sufixo `.screens.ts` não casa com o `testMatch` padrão do Playwright, então
 * `npm run test:e2e` nunca executa esta jornada.
 */
const DOCS_PORT = 3100;
const externalBaseUrl = process.env.DOCS_SCREENS_BASE_URL?.trim();
const baseURL = externalBaseUrl || `http://127.0.0.1:${DOCS_PORT}`;

export default defineConfig({
  ...baseConfig,
  testDir: "./e2e/docs-screens",
  testMatch: "**/*.screens.ts",
  workers: 1,
  retries: 0,
  fullyParallel: false,
  timeout: 15 * 60_000,
  outputDir: "test-results/docs-screens",
  reporter: [["list"]],
  expect: {
    timeout: 20_000,
  },
  use: {
    ...baseConfig.use,
    baseURL,
    viewport: { width: 1400, height: 900 },
    deviceScaleFactor: 1,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    colorScheme: "dark",
    trace: "retain-on-failure",
    // Sem limite, uma ação presa (seletor errado) trava a jornada indefinidamente.
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    // A jornada mantém vários perfis abertos; `/dev/shm` pequeno (containers)
    // derruba o renderer sem esta flag.
    launchOptions: {
      ...baseConfig.use?.launchOptions,
      args: [
        ...(baseConfig.use?.launchOptions?.args ?? []),
        "--disable-dev-shm-usage",
      ],
    },
  },
  webServer: externalBaseUrl
    ? undefined
    : {
        // Build de produção: sem overlay nem indicador do dev server nos prints.
        command: `npm run build && npm run start -- -p ${DOCS_PORT}`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 300_000,
      },
});
