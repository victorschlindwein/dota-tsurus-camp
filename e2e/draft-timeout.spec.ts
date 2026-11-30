import { expect, test } from "@playwright/test";
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  assertNoSensitiveLeaks,
  cleanupE2EData,
  loginViaUi,
  trackPageErrors,
} from "./helpers";

test.describe("Auto-Pick por Timeout do Draft (Fallback sem QStash)", () => {
  test.setTimeout(120_000);

  const stamp = Date.now();
  const slug = `e2e-timeout-${stamp}`;
  const tournamentName = `E2E Timeout Cup ${stamp}`;

  test.afterAll(async () => {
    await cleanupE2EData({
      tournamentSlugs: [slug],
    });
  });

  test("executa auto-pick automático ao zerar timer (8s), propaga via SSE e valida endpoint de reconciliação", async ({
    browser,
    page: adminPage,
  }) => {
    const adminTracker = trackPageErrors(adminPage);

    // 1. Login ADMIN
    await loginViaUi(adminPage, ADMIN_USERNAME, ADMIN_PASSWORD, /\/admin$/);

    // 2. Criar campeonato com draftPickSeconds = 8
    await adminPage.locator("#tournament-name").fill(tournamentName);
    await adminPage.locator("#tournament-slug").fill(slug);
    await adminPage.locator("#draft-seconds").fill("8");
    await adminPage.locator("#group-best-of").selectOption("1");
    await adminPage.locator("#playoff-best-of").selectOption("3");
    await adminPage.locator("#gf-best-of").selectOption("3");
    await adminPage.getByRole("button", { name: "Criar Campeonato" }).click();

    await expect(adminPage).toHaveURL(new RegExp(`/admin/t/${slug}$`));
    await expect(
      adminPage.getByRole("heading", { name: tournamentName }),
    ).toBeVisible();

    // Cadastrar 4 capitães + 16 jogadores no pool
    await adminPage.getByRole("tab", { name: /Elenco & Times/i }).click();

    const captainNicks = ["AutoCap1", "AutoCap2", "AutoCap3", "AutoCap4"];
    const poolNicks = Array.from(
      { length: 16 },
      (_, i) => `AutoPool${String(i + 1).padStart(2, "0")}`,
    );

    for (const nick of [...captainNicks, ...poolNicks]) {
      await adminPage.locator("#new-player-nick").fill(nick);
      await adminPage
        .getByRole("button", { name: "Adicionar Jogador" })
        .click();
      await expect(adminPage.locator("#new-player-nick")).toHaveValue("");
    }

    // Cadastrar 4 times vinculando capitães e draftOrder 1..4
    const teamsInput = [
      { name: "Alpha Timeout", tag: "ALP", order: "1", capNick: "AutoCap1" },
      { name: "Bravo Timeout", tag: "BRV", order: "2", capNick: "AutoCap2" },
      { name: "Charlie Timeout", tag: "CHR", order: "3", capNick: "AutoCap3" },
      { name: "Delta Timeout", tag: "DLT", order: "4", capNick: "AutoCap4" },
    ];

    for (const tm of teamsInput) {
      await adminPage.locator("#new-team-name").fill(tm.name);
      await adminPage.locator("#new-team-tag").fill(tm.tag);
      await adminPage.locator("#new-team-order").fill(tm.order);

      const capOptionValue = await adminPage
        .locator("#new-team-cap option")
        .evaluateAll((opts, targetNick) => {
          const match = opts.find((o) =>
            (o.textContent ?? "").includes(targetNick),
          );
          return match ? (match as HTMLOptionElement).value : "";
        }, tm.capNick);
      expect(capOptionValue).not.toBe("");
      await adminPage.locator("#new-team-cap").selectOption(capOptionValue);

      await adminPage.getByRole("button", { name: "Cadastrar Time" }).click();
      await expect(adminPage.locator("#new-team-name")).toHaveValue("");
    }

    // Preparar aba de Controle do Draft
    await adminPage.getByRole("tab", { name: /Controle do Draft/i }).click();
    await expect(
      adminPage.getByText("Pronto para iniciar (4 times, 16 picks)."),
    ).toBeVisible();

    // 3. Abrir segunda página pública em /t/[slug]/draft (Observador)
    const observerContext = await browser.newContext();
    const observerPage = await observerContext.newPage();
    const observerTracker = trackPageErrors(observerPage);

    await observerPage.goto(`/t/${slug}/draft`);
    await expect(observerPage.getByText("Modo Observador")).toBeVisible();
    await expect(observerPage.getByText("Tempo Real Conectado")).toBeVisible();
    await expect(
      observerPage.getByText("Aguardando Início do Snake Draft"),
    ).toBeVisible();
    await expect(
      observerPage.getByText("Jogadores Disponíveis (16 de 16)"),
    ).toBeVisible();

    // 4. Iniciar Snake Draft na página do ADMIN
    await adminPage
      .getByRole("button", { name: "Iniciar Snake Draft" })
      .click();
    await expect(adminPage.getByText("Snake Draft iniciado!")).toBeVisible();

    // Confirmar início do turno #1 (Alpha Timeout) no Observador e no Admin
    await expect(observerPage.getByText("Pick #1/16")).toBeVisible();
    await expect(
      observerPage.locator("h2").filter({ hasText: "Alpha Timeout" }),
    ).toBeVisible();
    await expect(
      adminPage.getByText(/Vez de \[ALP\] Alpha Timeout \(Rodada 1\)/),
    ).toBeVisible();

    // 5. Sem fazer pick manual, aguardar timeout (8s) + reconciliação automática (até 15s)
    await expect(observerPage.getByText("Rodada 1/4 • Pick #2/16")).toBeVisible(
      { timeout: 15_000 },
    );

    // 6. Validar POST /api/tournaments/${slug}/draft/reconcile imediatamente no início do Pick #2 (ainda não expirado)
    const notExpiredRes = await observerPage.request.post(
      `/api/tournaments/${slug}/draft/reconcile`,
      {
        data: { expectedPickIndex: 1 },
      },
    );
    expect(notExpiredRes.status()).toBe(200);
    const notExpiredBodyText = await notExpiredRes.text();
    assertNoSensitiveLeaks(
      notExpiredBodyText,
      "POST /draft/reconcile (NOT_EXPIRED)",
    );
    const notExpiredJson = JSON.parse(notExpiredBodyText) as {
      reconciled: boolean;
      reason?: string;
      activeTurnEndsAt?: number | null;
    };
    expect(notExpiredJson.reconciled).toBe(false);
    expect(notExpiredJson.reason).toBe("NOT_EXPIRED");
    expect(typeof notExpiredJson.activeTurnEndsAt).toBe("number");

    // Validar expectedPickIndex antigo (0) -> ALREADY_ADVANCED
    const alreadyAdvancedRes = await observerPage.request.post(
      `/api/tournaments/${slug}/draft/reconcile`,
      {
        data: { expectedPickIndex: 0 },
      },
    );
    expect(alreadyAdvancedRes.status()).toBe(200);
    const alreadyAdvancedBodyText = await alreadyAdvancedRes.text();
    assertNoSensitiveLeaks(
      alreadyAdvancedBodyText,
      "POST /draft/reconcile (ALREADY_ADVANCED)",
    );
    const alreadyAdvancedJson = JSON.parse(alreadyAdvancedBodyText) as {
      reconciled: boolean;
      reason?: string;
      activeTurnEndsAt?: number | null;
    };
    expect(alreadyAdvancedJson.reconciled).toBe(false);
    expect(alreadyAdvancedJson.reason).toBe("ALREADY_ADVANCED");

    // Confirmar transição de turno, badge Auto-Pick, pool reduzido (15 de 15) e Slot 2 do Time 1 preenchido
    await expect(
      observerPage.locator("h2").filter({ hasText: "Bravo Timeout" }),
    ).toBeVisible({ timeout: 5_000 });
    await expect(observerPage.getByText("Auto-Pick").first()).toBeVisible();
    await expect(
      observerPage.getByText("Jogadores Disponíveis (15 de 15)"),
    ).toBeVisible();

    const alphaColumn = observerPage
      .locator("div.w-\\[240px\\]")
      .filter({ hasText: "Alpha Timeout" });
    await expect(alphaColumn).toContainText(/AutoPool\d{2}/);

    // Confirmar atualização no painel Admin (Pick #1 registrado e turno no Time 2)
    await expect(
      adminPage.getByText(/Vez de \[BRV\] Bravo Timeout \(Rodada 1\)/),
    ).toBeVisible();
    await expect(
      adminPage.getByRole("button", { name: /Desfazer Último Pick \(#1\)/ }),
    ).toBeVisible();

    // 7. Verificar ausência de vazamentos e erros de página/console/5xx
    assertNoSensitiveLeaks(
      await observerPage.content(),
      `GET /t/${slug}/draft`,
    );
    assertNoSensitiveLeaks(await adminPage.content(), `GET /admin/t/${slug}`);

    observerTracker.assertClean();
    adminTracker.assertClean();

    await observerContext.close();
  });
});
