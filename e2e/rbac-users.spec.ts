import { expect, test } from "@playwright/test";
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  cleanupE2EData,
  loginViaUi,
  trackPageErrors,
} from "./helpers";

test.describe("RBAC e Gestão de Usuários (/admin/users)", () => {
  const stamp = Date.now();
  const cap1Username = `e2e_rbac_cap1_${stamp}`;
  const cap2Username = `e2e_rbac_cap2_${stamp}`;
  const memberUsername = `e2e_rbac_mem_${stamp}`;
  const initialPass = `PassInit_${stamp}!`;
  const resetPass = `PassReset_${stamp}!`;

  test.afterAll(async () => {
    await cleanupE2EData({
      usernames: [cap1Username, cap2Username, memberUsername],
    });
  });

  test("ADMIN cria CAPTAIN 1, CAPTAIN 2 e MEMBER; RBAC bloqueia admin; reset de senha revoga sessão", async ({
    browser,
    page,
  }) => {
    const adminTracker = trackPageErrors(page);

    // Sem sessão: API administrativa retorna 401
    const unauthApi = await page.request.get("/api/admin/users");
    expect(unauthApi.status()).toBe(401);

    // 1. ADMIN acessa /admin/users e cria 3 contas via UI
    await loginViaUi(page, ADMIN_USERNAME, ADMIN_PASSWORD, /\/admin$/);
    await page.goto("/admin/users");
    await expect(
      page.getByRole("heading", { name: "Gerenciamento de Usuários" }),
    ).toBeVisible();

    const usersToCreate: Array<{
      username: string;
      displayName: string;
      role: "CAPTAIN" | "MEMBER";
    }> = [
      {
        username: cap1Username,
        displayName: "E2E Captain One",
        role: "CAPTAIN",
      },
      {
        username: cap2Username,
        displayName: "E2E Captain Two",
        role: "CAPTAIN",
      },
      {
        username: memberUsername,
        displayName: "E2E Member One",
        role: "MEMBER",
      },
    ];

    for (const u of usersToCreate) {
      await page.locator("#new-username").fill(u.username);
      await page.locator("#new-display-name").fill(u.displayName);
      await page.locator("#new-password").fill(initialPass);
      await page.locator("#new-role").selectOption(u.role);
      await page.getByRole("button", { name: "Criar Usuário" }).click();

      await expect(page.getByRole("status").first()).toContainText(
        `@${u.username}`,
      );
      await expect(
        page.getByText(`@${u.username}`, { exact: true }),
      ).toBeVisible();
    }

    // 2. CAPTAIN login e verificação de RBAC
    const capContext = await browser.newContext();
    const capPage = await capContext.newPage();
    const capTracker = trackPageErrors(capPage);

    await loginViaUi(capPage, cap1Username, initialPass, /\/portal$/);
    await expect(
      capPage.getByRole("heading", { name: /Portal de E2E Captain One/i }),
    ).toBeVisible();

    // CAPTAIN bloqueado em /admin e /admin/users e API /api/admin/users
    await capPage.goto("/admin");
    await expect(
      capPage.getByRole("heading", {
        name: "Acesso restrito a administradores",
      }),
    ).toBeVisible();

    await capPage.goto("/admin/users");
    await expect(capPage).toHaveURL(/\/portal$/);

    const capGetAdminUsers = await capPage.request.get("/api/admin/users");
    expect(capGetAdminUsers.status()).toBe(403);

    const capPostAdminUsers = await capPage.request.post("/api/admin/users", {
      data: {
        username: `e2e_forbidden_${stamp}`,
        displayName: "Forbidden",
        password: initialPass,
        role: "MEMBER",
      },
    });
    expect(capPostAdminUsers.status()).toBe(403);

    capTracker.assertClean();
    await capContext.close();

    // 3. MEMBER login, verificação de RBAC e teste de revogação por reset de senha
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    const memberTracker = trackPageErrors(memberPage);

    await loginViaUi(memberPage, memberUsername, initialPass, /\/portal$/);
    await expect(
      memberPage.getByRole("heading", { name: /Portal de E2E Member One/i }),
    ).toBeVisible();

    // MEMBER bloqueado em /admin, /admin/users e /api/admin/users
    await memberPage.goto("/admin");
    await expect(
      memberPage.getByRole("heading", {
        name: "Acesso restrito a administradores",
      }),
    ).toBeVisible();

    await memberPage.goto("/admin/users");
    await expect(memberPage).toHaveURL(/\/portal$/);

    const memGetAdminUsers = await memberPage.request.get("/api/admin/users");
    expect(memGetAdminUsers.status()).toBe(403);

    const memPostAdminUsers = await memberPage.request.post(
      "/api/admin/users",
      {
        data: {
          username: `e2e_forbidden_mem_${stamp}`,
          displayName: "Forbidden",
          password: initialPass,
          role: "MEMBER",
        },
      },
    );
    expect(memPostAdminUsers.status()).toBe(403);

    // Sessão ativa antes do reset
    const meBeforeReset = await memberPage.request.get("/api/auth/me");
    expect(meBeforeReset.status()).toBe(200);

    // 4. ADMIN reseta a senha do MEMBER em /admin/users
    await page
      .getByLabel("Buscar usuário por username ou nome")
      .fill(memberUsername);
    const memberCard = page
      .locator("article")
      .filter({ hasText: `@${memberUsername}` });
    await memberCard.getByRole("button", { name: "Resetar Senha" }).click();

    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible();
    await dialog.locator('input[name="newPassword"]').fill(resetPass);
    await dialog.getByRole("button", { name: "Confirmar Nova Senha" }).click();

    await expect(page.getByRole("status").first()).toContainText(
      `Senha de @${memberUsername} redefinida e sessões ativas revogadas.`,
    );

    // Sessão antiga do MEMBER deve estar revogada imediatamente
    const meAfterReset = await memberPage.request.get("/api/auth/me");
    expect(meAfterReset.status()).toBe(401);

    await memberPage.goto("/portal");
    await expect(memberPage).toHaveURL(/\/login/);

    // Senha antiga não funciona mais
    await memberPage.locator("#username").fill(memberUsername);
    await memberPage.locator("#password").fill(initialPass);
    await memberPage.getByRole("button", { name: "Entrar" }).click();
    await expect(memberPage.locator('form [role="alert"]')).toContainText(
      "Usuário ou senha inválidos.",
    );

    // Nova senha funciona e mostra banner de senha redefinida
    await loginViaUi(memberPage, memberUsername, resetPass, /\/portal$/);
    await expect(
      memberPage.getByText(/Sua senha foi definida ou redefinida/i),
    ).toBeVisible();

    memberTracker.assertClean();
    await memberContext.close();

    adminTracker.assertClean();
  });
});
