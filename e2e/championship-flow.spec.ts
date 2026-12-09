import { expect, test } from "@playwright/test";
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  cleanupE2EData,
  loginViaUi,
  trackPageErrors,
} from "./helpers";

const TAG_RANK: Record<string, number> = {
  ALP: 1,
  BRV: 2,
  CHR: 3,
  DLT: 4,
};

// Este spec percorre o ciclo inteiro do campeonato contra o banco remoto (Neon);
// a latência de cada Server Action/consulta acumula. Por isso o teste tem 10 min
// e as asserções que aguardam respostas do servidor usam 45s em vez dos 15s globais.
const slowExpect = expect.configure({ timeout: 45_000 });

test.describe("Fluxo Completo de Campeonato (N=4), Isolamento de Capitães e Portal MEMBER", () => {
  test.setTimeout(600_000);

  const stamp = Date.now();
  const slug = `e2e-spec03-${stamp}`;
  const tournamentName = `E2E Spec03 Cup ${stamp}`;
  const cap1Username = `e2e_flow_cap1_${stamp}`;
  const cap2Username = `e2e_flow_cap2_${stamp}`;
  const memberUsername = `e2e_flow_mem_${stamp}`;
  const userPass = `FlowPass_${stamp}!`;

  test.afterAll(async () => {
    await cleanupE2EData({
      tournamentSlugs: [slug],
      usernames: [cap1Username, cap2Username, memberUsername],
    });
  });

  test("executa ciclo completo: criação, draft com isolamento + SSE, grupos, playoffs e portal do integrante", async ({
    browser,
    page: adminPage,
  }) => {
    const adminTracker = trackPageErrors(adminPage);

    // 1. Login ADMIN
    await loginViaUi(adminPage, ADMIN_USERNAME, ADMIN_PASSWORD, /\/admin$/);

    // Criar contas CAPTAIN 1, CAPTAIN 2 e MEMBER via API admin autenticada
    const createdUsers: Record<string, string> = {};
    for (const u of [
      {
        username: cap1Username,
        displayName: "E2E Flow Cap 1",
        role: "CAPTAIN",
      },
      {
        username: cap2Username,
        displayName: "E2E Flow Cap 2",
        role: "CAPTAIN",
      },
      {
        username: memberUsername,
        displayName: "E2E Flow Member",
        role: "MEMBER",
      },
    ]) {
      const res = await adminPage.request.post("/api/admin/users", {
        data: {
          username: u.username,
          displayName: u.displayName,
          password: userPass,
          role: u.role,
        },
      });
      expect(res.status()).toBe(201);
      const json = (await res.json()) as { user: { id: string } };
      createdUsers[u.username] = json.user.id;
    }

    // 2. Criar campeonato N=4 via UI
    await adminPage.locator("#tournament-name").fill(tournamentName);
    await adminPage.locator("#tournament-slug").fill(slug);
    await adminPage.locator("#draft-seconds").fill("60");
    await adminPage.locator("#group-best-of").selectOption("1");
    await adminPage.locator("#playoff-best-of").selectOption("3");
    await adminPage.locator("#gf-best-of").selectOption("3");
    await adminPage.getByRole("button", { name: "Criar Campeonato" }).click();

    await slowExpect(adminPage).toHaveURL(new RegExp(`/admin/t/${slug}$`));
    await slowExpect(
      adminPage.getByRole("heading", { name: tournamentName }),
    ).toBeVisible();

    // 3. Cadastrar 4 capitães + 16 jogadores no pool (total 20 jogadores)
    await adminPage.getByRole("tab", { name: /Elenco & Times/i }).click();

    const captainNicks = ["E2ECap1", "E2ECap2", "E2ECap3", "E2ECap4"];
    const poolNicks = [
      "E2EMemberStar",
      ...Array.from(
        { length: 15 },
        (_, i) => `E2EPool${String(i + 2).padStart(2, "0")}`,
      ),
    ];

    for (const nick of [...captainNicks, ...poolNicks]) {
      await adminPage.locator("#new-player-nick").fill(nick);
      await adminPage
        .getByRole("button", { name: "Adicionar Jogador" })
        .click();
      await slowExpect(adminPage.locator("#new-player-nick")).toHaveValue("");
    }

    // Cadastrar 4 times vinculando capitães e draftOrder 1..4
    const teamsInput = [
      { name: "Alpha Squad", tag: "ALP", order: "1", capNick: "E2ECap1" },
      { name: "Bravo Squad", tag: "BRV", order: "2", capNick: "E2ECap2" },
      { name: "Charlie Squad", tag: "CHR", order: "3", capNick: "E2ECap3" },
      { name: "Delta Squad", tag: "DLT", order: "4", capNick: "E2ECap4" },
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
      await slowExpect(adminPage.locator("#new-team-name")).toHaveValue("");
    }

    // Buscar IDs reais via /api/admin/users para vincular CAPTAIN 1 -> ALP, CAPTAIN 2 -> BRV, MEMBER -> E2EMemberStar
    const adminUsersRes = await adminPage.request.get("/api/admin/users");
    expect(adminUsersRes.status()).toBe(200);
    const adminUsersData = (await adminUsersRes.json()) as {
      tournaments: Array<{
        id: string;
        slug: string;
        teams: Array<{ id: string; tag: string }>;
        players: Array<{ id: string; nickname: string }>;
      }>;
    };

    const tourData = adminUsersData.tournaments.find((t) => t.slug === slug)!;
    expect(tourData).toBeTruthy();
    const team1Id = tourData.teams.find((t) => t.tag === "ALP")!.id;
    const team2Id = tourData.teams.find((t) => t.tag === "BRV")!.id;
    const memberPlayerId = tourData.players.find(
      (p) => p.nickname === "E2EMemberStar",
    )!.id;
    const poolPlayer2Id = tourData.players.find(
      (p) => p.nickname === "E2EPool02",
    )!.id;
    const poolPlayer3Id = tourData.players.find(
      (p) => p.nickname === "E2EPool03",
    )!.id;

    const linkCap1Res = await adminPage.request.patch(
      `/api/admin/users/${createdUsers[cap1Username]}`,
      { data: { tournamentId: tourData.id, teamId: team1Id } },
    );
    expect(linkCap1Res.status()).toBe(200);

    const linkCap2Res = await adminPage.request.patch(
      `/api/admin/users/${createdUsers[cap2Username]}`,
      { data: { tournamentId: tourData.id, teamId: team2Id } },
    );
    expect(linkCap2Res.status()).toBe(200);

    const linkMemberRes = await adminPage.request.patch(
      `/api/admin/users/${createdUsers[memberUsername]}`,
      { data: { tournamentId: tourData.id, playerId: memberPlayerId } },
    );
    expect(linkMemberRes.status()).toBe(200);

    // 4. Iniciar Snake Draft
    await adminPage.getByRole("tab", { name: /Controle do Draft/i }).click();
    await slowExpect(
      adminPage.getByText("Pronto para iniciar (4 times, 16 picks)."),
    ).toBeVisible();
    await adminPage
      .getByRole("button", { name: "Iniciar Snake Draft" })
      .click();
    await slowExpect(
      adminPage.getByText("Snake Draft iniciado!"),
    ).toBeVisible();

    // 5. Abrir 3 contextos independentes: Capitão 1, Capitão 2 e Observador
    const cap1Context = await browser.newContext();
    const cap2Context = await browser.newContext();
    const observerContext = await browser.newContext();

    const cap1Page = await cap1Context.newPage();
    const cap2Page = await cap2Context.newPage();
    const observerPage = await observerContext.newPage();

    const cap1Tracker = trackPageErrors(cap1Page);
    const cap2Tracker = trackPageErrors(cap2Page);
    const observerTracker = trackPageErrors(observerPage);

    await loginViaUi(cap1Page, cap1Username, userPass, /\/portal$/);
    await cap1Page.goto(`/t/${slug}/captain`);

    await loginViaUi(cap2Page, cap2Username, userPass, /\/portal$/);
    await cap2Page.goto(`/t/${slug}/captain`);

    await observerPage.goto(`/t/${slug}/draft`);

    // Verificar isolamento inicial: é a vez do Time 1 (Alpha Squad)
    await slowExpect(
      cap1Page.getByText("É A SUA VEZ DE ESCOLHER!"),
    ).toBeVisible();
    await slowExpect(
      cap1Page.getByText("Conectado", { exact: true }),
    ).toBeVisible();
    await slowExpect(
      cap2Page.getByText(/Aguardando escolha de/i),
    ).toBeVisible();
    await slowExpect(
      cap2Page.getByText("Conectado", { exact: true }),
    ).toBeVisible();
    await slowExpect(observerPage.getByText("Modo Observador")).toBeVisible();
    await slowExpect(
      observerPage.getByText("Tempo Real Conectado"),
    ).toBeVisible();
    await slowExpect(
      observerPage.getByRole("button", { name: /Draftar/i }),
    ).toHaveCount(0);

    const cap1StarBtn = cap1Page
      .locator("section")
      .filter({ hasText: "Pool Disponível" })
      .locator("div.grid > div")
      .filter({ hasText: "E2EMemberStar" })
      .getByRole("button", { name: "Draftar" });
    await slowExpect(cap1StarBtn).toBeEnabled();

    const cap2StarBtn = cap2Page
      .locator("section")
      .filter({ hasText: "Pool Disponível" })
      .locator("div.grid > div")
      .filter({ hasText: "E2EMemberStar" })
      .getByRole("button", { name: "Draftar" });
    await slowExpect(cap2StarBtn).toBeDisabled();

    // Capturar o ID da Server Action quando Capitão 1 realiza o Pick #1
    let capturedActionId: string | null = null;
    cap1Page.on("request", (req) => {
      if (req.method() === "POST") {
        const actionHeader = req.headers()["next-action"];
        if (actionHeader) capturedActionId = actionHeader;
      }
    });

    // Capitão 1 escolhe E2EMemberStar
    await cap1StarBtn.click();
    await slowExpect(
      cap1Page.getByText("Pick confirmado: E2EMemberStar"),
    ).toBeVisible();

    // Verificar SSE em tempo real no Observador e no Capitão 2 (SEM reload!)
    await slowExpect(
      observerPage.getByText("E2EMemberStar").first(),
    ).toBeVisible();
    await slowExpect(
      observerPage.getByText("Última Escolha").first(),
    ).toBeVisible();
    await slowExpect(
      cap2Page.getByText("É A SUA VEZ DE ESCOLHER!"),
    ).toBeVisible();

    // Tentativa direta com sessão do Capitão 2 mirando team1Id -> FORBIDDEN
    expect(capturedActionId).toBeTruthy();
    const forbiddenRes = await cap2Context.request.post(`/t/${slug}/captain`, {
      headers: {
        "next-action": capturedActionId!,
        accept: "text/x-component",
        "content-type": "text/plain;charset=UTF-8",
      },
      data: JSON.stringify([
        {
          tournamentId: tourData.id,
          teamId: team1Id,
          playerId: poolPlayer3Id,
        },
      ]),
    });
    const forbiddenBody = await forbiddenRes.text();
    expect(forbiddenBody).toContain("FORBIDDEN");
    expect(forbiddenBody).toContain(
      "Você não é o capitão vinculado a este time.",
    );

    // Tentativa direta com sessão do Capitão 1 fora de turno -> NOT_YOUR_TURN
    const wrongTurnRes = await cap1Context.request.post(`/t/${slug}/captain`, {
      headers: {
        "next-action": capturedActionId!,
        accept: "text/x-component",
        "content-type": "text/plain;charset=UTF-8",
      },
      data: JSON.stringify([
        {
          tournamentId: tourData.id,
          teamId: team1Id,
          playerId: poolPlayer3Id,
        },
      ]),
    });
    const wrongTurnBody = await wrongTurnRes.text();
    expect(wrongTurnBody).toContain("NOT_YOUR_TURN");

    // Capitão 2 realiza Pick #2 (E2EPool02) em tempo real
    const cap2Pool02Btn = cap2Page
      .locator("section")
      .filter({ hasText: "Pool Disponível" })
      .locator("div.grid > div")
      .filter({ hasText: "E2EPool02" })
      .getByRole("button", { name: "Draftar" });
    await slowExpect(cap2Pool02Btn).toBeEnabled();
    await cap2Pool02Btn.click();
    await slowExpect(
      cap2Page.getByText("Pick confirmado: E2EPool02"),
    ).toBeVisible();

    // Observador recebe Pick #2 via SSE e passa para [CHR] Charlie Squad
    await slowExpect(observerPage.getByText("E2EPool02").first()).toBeVisible();
    await slowExpect(
      observerPage.locator("h2").filter({ hasText: "Charlie Squad" }),
    ).toBeVisible();

    // Sanity: poolPlayer2Id was drafted
    expect(poolPlayer2Id).toBeTruthy();

    cap1Tracker.assertClean();
    cap2Tracker.assertClean();
    observerTracker.assertClean();
    await cap1Context.close();
    await cap2Context.close();
    await observerContext.close();

    // 6. Admin completa os 14 picks restantes via Forçar Pick -> transição automática para GROUP_STAGE
    const overrideSelect = adminPage.getByLabel(
      "Selecionar jogador para forçar pick",
    );
    const forcePickBtn = adminPage.getByRole("button", {
      name: "Forçar Pick",
    });

    for (let i = 3; i <= 16; i++) {
      await slowExpect(overrideSelect).toBeVisible();
      const firstPlayerVal = await overrideSelect
        .locator("option")
        .evaluateAll((opts) => {
          const valid = opts.find((o) => (o as HTMLOptionElement).value !== "");
          return valid ? (valid as HTMLOptionElement).value : "";
        });
      expect(firstPlayerVal).not.toBe("");
      await overrideSelect.selectOption(firstPlayerVal);
      await forcePickBtn.click();

      if (i < 16) {
        await slowExpect(
          adminPage.getByRole("button", {
            name: new RegExp(`Desfazer Último Pick \\(#${i}\\)`),
          }),
        ).toBeVisible();
      }
    }

    // Confirmar transição automática para GROUP_STAGE (draft Concluído)
    await slowExpect(
      adminPage
        .locator("p", { hasText: "Estado atual:" })
        .getByText("Concluído", { exact: true }),
    ).toBeVisible();
    await slowExpect(
      adminPage.locator("section").first().getByText("Fase de Grupos"),
    ).toBeVisible();

    // 7. Registrar resultados dos 6 jogos da Fase de Grupos (sem empates: ALP > BRV > CHR > DLT)
    await adminPage.getByRole("tab", { name: /Partidas & Playoffs/i }).click();
    const groupSection = adminPage
      .locator("section")
      .filter({ hasText: "Fase de Grupos (Round Robin)" });
    const groupCards = groupSection.locator("div.grid.gap-3 > div");
    await slowExpect(groupCards).toHaveCount(6);

    for (let idx = 0; idx < 6; idx++) {
      const card = groupCards.nth(idx);
      const forceButtons = card
        .locator("div")
        .filter({ hasText: "Forçar Vencedor:" })
        .last()
        .getByRole("button");

      const firstTag = (await forceButtons.nth(0).innerText()).trim();
      const secondTag = (await forceButtons.nth(1).innerText()).trim();
      const winnerIdx =
        (TAG_RANK[firstTag] ?? 99) < (TAG_RANK[secondTag] ?? 99) ? 0 : 1;

      await forceButtons.nth(winnerIdx).click();
      await slowExpect(card.getByText("FINALIZADA")).toBeVisible();
    }

    // 8. Avançar para PLAYOFFS
    await adminPage
      .getByRole("tab", { name: /Configurações & Fases/i })
      .click();
    await slowExpect(
      adminPage.getByText("Progresso da Fase de Grupos: 6 / 6 partidas"),
    ).toBeVisible();
    await adminPage
      .getByRole("button", { name: "Avançar para Playoffs" })
      .click();
    await slowExpect(
      adminPage.getByText(
        "Playoffs Asymmetric Double Elimination gerados com sucesso!",
      ),
    ).toBeVisible();

    // 9. Finalizar partidas de Upper, Lower e Grand Final até FINISHED
    await adminPage.getByRole("tab", { name: /Partidas & Playoffs/i }).click();

    const playoffSlotsOrder = [
      "UB_R1_M1",
      "UB_R1_M2",
      "UB_FINAL",
      "LB_R1",
      "LB_FINAL",
      "GRAND_FINAL",
    ];

    for (const slot of playoffSlotsOrder) {
      const card = adminPage
        .locator("div.rounded-xl")
        .filter({ hasText: slot })
        .filter({ has: adminPage.getByText("Forçar Vencedor:") })
        .first();

      await slowExpect(card).toBeVisible();
      const forceRow = card
        .locator("div")
        .filter({ hasText: "Forçar Vencedor:" })
        .last();
      const buttons = forceRow.getByRole("button");
      const tagA = (await buttons.nth(0).innerText()).trim();
      const tagB = (await buttons.nth(1).innerText()).trim();
      const winnerIdx = (TAG_RANK[tagA] ?? 99) < (TAG_RANK[tagB] ?? 99) ? 0 : 1;
      await buttons.nth(winnerIdx).click();
      await slowExpect(card.getByText("FINALIZADA")).toBeVisible();
    }

    // Verificar status FINISHED no header do painel
    await slowExpect(
      adminPage.locator("section").first().getByText("Finalizado"),
    ).toBeVisible();

    // Verificar tela pública do bracket
    await adminPage.goto(`/t/${slug}/bracket`);
    await slowExpect(adminPage.getByText("Alpha Squad").first()).toBeVisible();

    // 10. Login como MEMBER vinculado e validação do /portal
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    const memberTracker = trackPageErrors(memberPage);

    await loginViaUi(memberPage, memberUsername, userPass, /\/portal$/);
    await slowExpect(
      memberPage.getByRole("heading", { name: /Portal de E2E Flow Member/i }),
    ).toBeVisible();

    const tournamentSection = memberPage
      .locator("section")
      .filter({ hasText: tournamentName });
    await slowExpect(tournamentSection).toBeVisible();
    await slowExpect(
      tournamentSection.getByText("E2EMemberStar").first(),
    ).toBeVisible();
    await slowExpect(tournamentSection.getByText("DRAFTED")).toBeVisible();
    await slowExpect(
      tournamentSection.getByText("Alpha Squad", { exact: true }),
    ).toBeVisible();
    await slowExpect(tournamentSection.getByText("Você")).toBeVisible();
    await slowExpect(
      tournamentSection.getByText(/Resultados Recentes \([1-9]\d*\)/),
    ).toBeVisible();

    // Sem ações administrativas no portal do MEMBER
    await slowExpect(
      memberPage.getByRole("link", { name: /Painel Admin/i }),
    ).toHaveCount(0);
    await slowExpect(
      memberPage.getByRole("link", { name: /Gerenciar Usuários/i }),
    ).toHaveCount(0);

    memberTracker.assertClean();
    await memberContext.close();

    adminTracker.assertClean();
  });
});
