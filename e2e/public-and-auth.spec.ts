import { expect, test } from "@playwright/test";
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  assertNoSensitiveLeaks,
  loginViaUi,
  trackPageErrors,
} from "./helpers";

test.describe("Acesso Público, Segurança de DTOs e Autenticação", () => {
  test("visitante sem login acessa rotas públicas em modo observador sem erros nem vazamentos", async ({
    page,
    request,
    baseURL,
  }) => {
    const tracker = trackPageErrors(page);

    // Health check
    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const healthBody = (await healthRes.json()) as { ok: boolean; db: string };
    expect(healthBody.ok).toBe(true);
    expect(healthBody.db).toBe("connected");

    // 1. Home /
    await page.goto("/");
    await expect(page.getByText("Tsurus Brusque Cup #01")).toBeVisible();
    assertNoSensitiveLeaks(await page.content(), "GET /");

    // 2. Visão geral do torneio /t/tsurus-cup-01
    await page.goto("/t/tsurus-cup-01");
    await expect(
      page.getByRole("heading", { name: /Tsurus Brusque Cup #01/i }),
    ).toBeVisible();
    assertNoSensitiveLeaks(await page.content(), "GET /t/tsurus-cup-01");

    // 3. Planilha pública do draft /t/tsurus-cup-01/draft
    await page.goto("/t/tsurus-cup-01/draft");
    await expect(page.getByText("Modo Observador")).toBeVisible();
    await expect(page.getByText("Tempo Real Conectado")).toBeVisible();
    await expect(page.getByRole("button", { name: /Draftar/i })).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /Gerenciar no Admin/i }),
    ).toHaveCount(0);
    assertNoSensitiveLeaks(await page.content(), "GET /t/tsurus-cup-01/draft");

    // 4. Tabela e chaveamento públicos /t/tsurus-cup-01/bracket
    await page.goto("/t/tsurus-cup-01/bracket");
    await expect(
      page.getByText(/Fase de Grupos|Playoffs|Classificação/i).first(),
    ).toBeVisible();
    assertNoSensitiveLeaks(
      await page.content(),
      "GET /t/tsurus-cup-01/bracket",
    );

    // 5. Stream SSE inicial não vaza dados sensíveis
    const sseController = new AbortController();
    const sseResponse = await fetch(
      `${baseURL}/api/tournaments/tsurus-cup-01/events`,
      { signal: sseController.signal },
    );
    expect(sseResponse.status).toBe(200);
    const reader = sseResponse.body!.getReader();
    const decoder = new TextDecoder();
    let sseSample = "";
    for (let i = 0; i < 6; i++) {
      const { value, done } = await reader.read();
      if (done) break;
      sseSample += decoder.decode(value, { stream: true });
      if (sseSample.includes("sync_snapshot")) break;
    }
    sseController.abort();
    expect(sseSample).toContain("sync_snapshot");
    assertNoSensitiveLeaks(
      sseSample,
      "SSE /api/tournaments/tsurus-cup-01/events",
    );

    tracker.assertClean();
  });

  test("fluxo de login inválido, /api/auth/me, login ADMIN e logout com revogação", async ({
    page,
  }) => {
    const tracker = trackPageErrors(page);

    // Sem sessão: GET /api/auth/me -> 401
    const unauthMe = await page.request.get("/api/auth/me");
    expect(unauthMe.status()).toBe(401);

    // Login inválido exibe erro genérico e mantém usuário em /login
    await page.goto("/login");
    await page.locator("#username").fill("usuario_inexistente");
    await page.locator("#password").fill("senha-errada-123");
    await page.getByRole("button", { name: "Entrar" }).click();

    await expect(page.locator('form [role="alert"]')).toContainText(
      "Usuário ou senha inválidos.",
    );
    await expect(page).toHaveURL(/\/login/);

    // Login ADMIN válido redireciona para /admin e autentica /api/auth/me
    await loginViaUi(page, ADMIN_USERNAME, ADMIN_PASSWORD, /\/admin$/);
    await expect(
      page.getByRole("heading", { name: "Gerenciamento de Campeonatos" }),
    ).toBeVisible();

    const authedMe = await page.request.get("/api/auth/me");
    expect(authedMe.status()).toBe(200);
    const meJson = (await authedMe.json()) as {
      user: { username: string; role: string; passwordHash?: unknown };
    };
    expect(meJson.user.username).toBe(ADMIN_USERNAME.toLowerCase());
    expect(meJson.user.role).toBe("ADMIN");
    expect(meJson.user.passwordHash).toBeUndefined();

    // Logout ("Sair") revoga sessão
    await page.getByRole("button", { name: "Sair" }).first().click();
    await expect(page).toHaveURL(/\/login/);

    const afterLogoutMe = await page.request.get("/api/auth/me");
    expect(afterLogoutMe.status()).toBe(401);

    tracker.assertClean();
  });
});
