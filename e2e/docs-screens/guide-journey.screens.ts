/**
 * Jornada de captura dos prints do Guia de Uso (`npm run docs:screens`).
 * Spec: docs/specs/10-captura-prints-guia-de-uso.md.
 *
 * Monta um campeonato demo temporário (`docs-guia-<run>`), percorre preparação,
 * mock draft, draft ao vivo, grupos, bolão, playoffs e campeão, captura os 23
 * prints do manifesto e apaga tudo ao final (inclusive em falha).
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import {
  expect,
  test,
  type APIResponse,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { loginViaUi } from "../helpers";
import {
  capture,
  ErrorWatch,
  listOrphanGuideImages,
  publishScreens,
  STAGING_DIR,
} from "./capture";
import {
  assertDemoSlug,
  assertDemoUsername,
  assertNoDemoResidue,
  deleteDemoData,
  listLeftoverE2ETournaments,
  sweepDemoResidue,
} from "./cleanup";
import {
  CAPTAIN_CLICK_PICK,
  CHAT_MESSAGES,
  DEMO_ACCOUNTS,
  DEMO_CAPTAINS,
  DEMO_POOL_IN_DRAFT_ORDER,
  DEMO_TEAMS,
  DEMO_TOURNAMENT_NAME,
  DRAFT_PICK_SECONDS,
  MOCK_DRAFT_SWAPS,
  PREDICTION_VOTERS,
  TOTAL_PICKS,
  buildMockDraftNicknames,
  draftOrderForPick,
  groupResult,
  playoffResult,
  predictedWinnerTag,
  type DemoAccountKey,
  type SeriesResult,
} from "./fixtures";
import { resilient, Tab } from "./resilience";

const run = Date.now().toString(36);
const slug = `docs-guia-${run}`;
const usernamePrefix = `docs_guia_${run}`;
const usernameOf = (key: DemoAccountKey) => `${usernamePrefix}_${key}`;
const demoUsernames = DEMO_ACCOUNTS.map((a) => usernameOf(a.key));
// Senha efêmera das contas demo: nunca escrita em código nem em log.
const demoPassword = randomUUID();

assertDemoSlug(slug);
demoUsernames.forEach(assertDemoUsername);

function log(message: string): void {
  console.log(`[docs-screens] ${message}`);
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `[docs-screens] Variável de ambiente obrigatória ausente: ${name}. Defina-a no .env.local.`,
    );
  }
  return value;
}

async function expectStatus(
  res: APIResponse,
  expected: number,
  label: string,
): Promise<void> {
  if (res.status() !== expected) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: string; code?: string };
      detail = ` ${body.code ?? ""} ${body.error ?? ""}`.trimEnd();
    } catch {
      // corpo não-JSON
    }
    throw new Error(
      `[docs-screens] ${label}: HTTP ${res.status()} (esperado ${expected})${detail}`,
    );
  }
}

const tagOfCardTeam = (text: string): string => {
  const match = /^\[([A-Z0-9]+)\]/.exec(text.trim());
  if (!match) throw new Error(`Time sem tag no card: "${text}"`);
  return match[1]!;
};

interface AdminTournamentData {
  id: string;
  slug: string;
  teams: Array<{ id: string; tag: string }>;
  players: Array<{ id: string; nickname: string }>;
}

test.describe.configure({ mode: "serial" });

test.describe("Guia de Uso — jornada de prints", () => {
  const contexts: BrowserContext[] = [];

  test.beforeAll(async () => {
    requireEnv("DATABASE_URL");
    requireEnv("SEED_ADMIN_USERNAME");
    requireEnv("SEED_ADMIN_PASSWORD");

    fs.rmSync(STAGING_DIR, { recursive: true, force: true });

    const swept = await sweepDemoResidue();
    if (swept.tournaments > 0 || swept.users > 0) {
      log(
        `Pré-varredura removeu ${swept.tournaments} campeonato(s) e ${swept.users} usuário(s) de execuções anteriores.`,
      );
    }

    const leftovers = await listLeftoverE2ETournaments();
    if (leftovers.length > 0) {
      log(
        `AVISO: campeonatos "e2e-" sobrando no banco poluem os prints globais (01, 11): ${leftovers.join(", ")}`,
      );
    }
  });

  test.afterAll(async () => {
    for (const ctx of contexts) {
      await ctx.close().catch(() => undefined);
    }
    if (!process.env.DATABASE_URL?.trim()) return;
    await deleteDemoData({ tournamentSlugs: [slug], usernames: demoUsernames });
    await assertNoDemoResidue();
    log("Limpeza concluída: 0 campeonatos e 0 usuários demo restantes.");
  });

  test("monta o campeonato demo, simula a jornada completa e captura os prints", async ({
    browser,
  }) => {
    const adminUsername = requireEnv("SEED_ADMIN_USERNAME");
    const adminPassword = requireEnv("SEED_ADMIN_PASSWORD");
    const watch = new ErrorWatch();

    async function newContext(label: string): Promise<BrowserContext> {
      const ctx = await browser.newContext();
      contexts.push(ctx);
      watch.attach(ctx, label);
      return ctx;
    }
    const step = <T>(
      label: string,
      tabs: Tab[],
      fn: (attempt: number) => Promise<T>,
    ): Promise<T> => resilient(label, tabs, fn, log);

    log(`Campeonato demo: ${slug}`);

    // -------------------------------------------------------------------
    // Perfis (no máximo 3 abas abertas ao mesmo tempo)
    // -------------------------------------------------------------------
    const adminCtx = await newContext("admin");
    const adminTab = await new Tab(adminCtx, "admin").open();
    let adminPanelTab: RegExp | null = null;
    adminTab.onRestore = async (page) => {
      if (adminPanelTab)
        await page.getByRole("tab", { name: adminPanelTab }).click();
    };
    const selectAdminTab = async (name: RegExp) => {
      adminPanelTab = name;
      await adminTab.page.getByRole("tab", { name }).click();
    };
    const TAB_OVERVIEW = /Configurações & Fases/i;
    const TAB_ROSTER = /Elenco & Times/i;
    const TAB_DRAFT = /Controle do Draft/i;
    const TAB_MATCHES = /Partidas & Playoffs/i;
    const gotoAdminPanel = async (tab: RegExp) => {
      await adminTab.page.goto(`/admin/t/${slug}`);
      await selectAdminTab(tab);
    };

    const visitorCtx = await newContext("visitante");
    const visitorTab = await new Tab(visitorCtx, "visitante").open();

    const accountCtx = new Map<DemoAccountKey, BrowserContext>();
    const accountContext = (key: DemoAccountKey): BrowserContext => {
      const ctx = accountCtx.get(key);
      if (!ctx) throw new Error(`Conta ${key} sem contexto`);
      return ctx;
    };
    const accountTab = (key: DemoAccountKey) =>
      new Tab(accountContext(key), key).open();

    const userIds = new Map<DemoAccountKey, string>();
    const teamIdByOrder = new Map<number, string>();
    const teamTagById = new Map<string, string>();
    const playerIdByNick = new Map<string, string>();

    const fetchDemoTournament = async (): Promise<
      AdminTournamentData | undefined
    > => {
      const res = await adminCtx.request.get("/api/admin/users");
      await expectStatus(res, 200, "GET /api/admin/users");
      const data = (await res.json()) as { tournaments: AdminTournamentData[] };
      return data.tournaments.find((t) => t.slug === slug);
    };

    /** Print do manifesto, repetível: navega, prepara e captura. */
    const shoot = (
      tab: Tab,
      id: Parameters<typeof capture>[1],
      prepare: (page: Page) => Promise<void>,
      options?: Parameters<typeof capture>[3],
    ) =>
      step(id, [tab], async () => {
        await prepare(tab.page);
        await capture(tab.page, id, watch, options);
      });

    // ===================================================================
    // FASE A — Pré-draft
    // ===================================================================
    await test.step("A: login do admin e contas demo", async () => {
      await step("login admin", [adminTab], () =>
        loginViaUi(adminTab.page, adminUsername, adminPassword, /\/admin$/),
      );
      for (const account of DEMO_ACCOUNTS) {
        const res = await adminCtx.request.post("/api/admin/users", {
          data: {
            username: usernameOf(account.key),
            displayName: account.displayName,
            password: demoPassword,
            role: account.role,
          },
        });
        await expectStatus(res, 201, `criar conta ${account.key}`);
        const json = (await res.json()) as { user: { id: string } };
        userIds.set(account.key, json.user.id);
      }
    });

    await test.step("A: criar o campeonato pela UI", async () => {
      await step("criar campeonato", [adminTab], async (attempt) => {
        const admin = adminTab.page;
        if (attempt > 0 && (await fetchDemoTournament())) {
          await admin.goto(`/admin/t/${slug}`);
        } else {
          if (attempt > 0) await admin.goto("/admin");
          await admin.locator("#tournament-name").fill(DEMO_TOURNAMENT_NAME);
          await admin.locator("#tournament-slug").fill(slug);
          await admin
            .locator("#draft-seconds")
            .fill(String(DRAFT_PICK_SECONDS));
          await admin.locator("#group-best-of").selectOption("1");
          await admin.locator("#playoff-best-of").selectOption("3");
          await admin.locator("#gf-best-of").selectOption("3");
          await admin.getByRole("button", { name: "Criar Campeonato" }).click();
        }
        await expect(admin).toHaveURL(new RegExp(`/admin/t/${slug}$`));
        await expect(
          admin.getByRole("heading", { name: DEMO_TOURNAMENT_NAME }),
        ).toBeVisible();
      });
    });

    await test.step("A: cadastrar jogadores e times pela UI", async () => {
      await step("aba elenco", [adminTab], () => selectAdminTab(TAB_ROSTER));

      for (const player of [...DEMO_CAPTAINS, ...DEMO_POOL_IN_DRAFT_ORDER]) {
        await step(
          `jogador ${player.nickname}`,
          [adminTab],
          async (attempt) => {
            if (attempt > 0) {
              const t = await fetchDemoTournament();
              if (t?.players.some((p) => p.nickname === player.nickname))
                return;
            }
            const admin = adminTab.page;
            await admin.locator("#new-player-nick").fill(player.nickname);
            await admin
              .getByRole("button", { name: "Adicionar Jogador" })
              .click();
            await expect(admin.locator("#new-player-nick")).toHaveValue("");
          },
        );
      }

      for (const team of DEMO_TEAMS) {
        await step(`time ${team.tag}`, [adminTab], async (attempt) => {
          if (attempt > 0) {
            const t = await fetchDemoTournament();
            if (t?.teams.some((x) => x.tag === team.tag)) return;
          }
          const admin = adminTab.page;
          await admin.locator("#new-team-name").fill(team.name);
          await admin.locator("#new-team-tag").fill(team.tag);
          await admin.locator("#new-team-order").fill(String(team.draftOrder));
          const capValue = await admin
            .locator("#new-team-cap option")
            .evaluateAll((opts, nick) => {
              const match = opts.find((o) =>
                (o.textContent ?? "").trim().startsWith(nick),
              );
              return match ? (match as HTMLOptionElement).value : "";
            }, team.captainNick);
          expect(capValue, `capitão ${team.captainNick} no select`).not.toBe(
            "",
          );
          await admin.locator("#new-team-cap").selectOption(capValue);
          await admin.getByRole("button", { name: "Cadastrar Time" }).click();
          await expect(admin.locator("#new-team-name")).toHaveValue("");
        });
      }
    });

    let tour!: AdminTournamentData;

    await test.step("A: atributos dos jogadores e vínculos das contas (API)", async () => {
      const found = await fetchDemoTournament();
      expect(found, "campeonato demo em /api/admin/users").toBeTruthy();
      tour = found!;
      expect(tour.teams).toHaveLength(DEMO_TEAMS.length);
      expect(tour.players).toHaveLength(
        DEMO_CAPTAINS.length + DEMO_POOL_IN_DRAFT_ORDER.length,
      );

      for (const team of DEMO_TEAMS) {
        const t = tour.teams.find((x) => x.tag === team.tag);
        expect(t, `time ${team.tag}`).toBeTruthy();
        teamIdByOrder.set(team.draftOrder, t!.id);
        teamTagById.set(t!.id, team.tag);
      }
      for (const p of tour.players) playerIdByNick.set(p.nickname, p.id);

      for (const player of [...DEMO_CAPTAINS, ...DEMO_POOL_IN_DRAFT_ORDER]) {
        const id = playerIdByNick.get(player.nickname);
        expect(id, `jogador ${player.nickname}`).toBeTruthy();
        const patch = await adminCtx.request.patch(`/api/admin/players/${id}`, {
          data: {
            roles: player.roles,
            mmr: player.mmr,
            rankLabel: player.rankLabel,
          },
        });
        await expectStatus(patch, 200, `atributos de ${player.nickname}`);
      }

      for (const account of DEMO_ACCOUNTS) {
        const data =
          account.teamDraftOrder !== undefined
            ? {
                tournamentId: tour.id,
                teamId: teamIdByOrder.get(account.teamDraftOrder),
              }
            : {
                tournamentId: tour.id,
                playerId: playerIdByNick.get(account.playerNick!),
              };
        const link = await adminCtx.request.patch(
          `/api/admin/users/${userIds.get(account.key)}`,
          { data },
        );
        await expectStatus(link, 200, `vínculo da conta ${account.key}`);
      }
    });

    await test.step("A: login das contas demo", async () => {
      for (const account of DEMO_ACCOUNTS) {
        const ctx = await newContext(account.key);
        accountCtx.set(account.key, ctx);
        const tab = await accountTab(account.key);
        await step(`login ${account.key}`, [tab], () =>
          loginViaUi(
            tab.page,
            usernameOf(account.key),
            demoPassword,
            /\/portal$/,
          ),
        );
        await tab.close();
      }
    });

    await test.step("A: simulações do mock draft (API)", async () => {
      for (const { account, swaps } of MOCK_DRAFT_SWAPS) {
        const nicknames = buildMockDraftNicknames(swaps);
        const picks = nicknames.map((nick, i) => ({
          pickOrder: i + 1,
          teamId: teamIdByOrder.get(draftOrderForPick(i + 1))!,
          playerId: playerIdByNick.get(nick)!,
        }));
        const res = await accountContext(account).request.post(
          `/api/tournaments/${slug}/mock-draft`,
          { data: { picks } },
        );
        await expectStatus(res, 200, `mock draft de ${account}`);
      }
    });

    await test.step("A: prints pré-draft", async () => {
      await shoot(visitorTab, "01-inicio", async (page) => {
        await page.goto("/");
        await expect(
          page.getByText(DEMO_TOURNAMENT_NAME).first(),
        ).toBeVisible();
      });
      await shoot(visitorTab, "02-visao-geral", (page) =>
        page.goto(`/t/${slug}`).then(() => undefined),
      );
      await shoot(visitorTab, "06-login", async (page) => {
        await page.goto("/login");
        await expect(page.locator("#username")).toBeVisible();
      });

      const m1 = await accountTab("m1");
      await shoot(m1, "08-mock-draft", async (page) => {
        await page.goto(`/t/${slug}/mock-draft`);
        await expect(page.getByText("Tempo Real (SSE)")).toBeVisible();
      });
      await m1.close();
      await visitorTab.page.goto("about:blank");

      await shoot(adminTab, "11-admin-campeonatos", (page) =>
        page.goto("/admin").then(() => undefined),
      );
      await shoot(adminTab, "12-admin-painel-campeonato", async (page) => {
        await page.goto(`/admin/t/${slug}`);
        adminPanelTab = TAB_OVERVIEW;
        await expect(
          page.getByRole("tab", { name: TAB_OVERVIEW }),
        ).toHaveAttribute("aria-selected", "true");
      });
      await shoot(adminTab, "15-admin-elenco-times", () =>
        gotoAdminPanel(TAB_ROSTER),
      );
      await shoot(adminTab, "13-admin-usuarios", async (page) => {
        await page.goto("/admin/users");
        await page
          .getByRole("searchbox", {
            name: "Buscar usuário por username ou nome",
          })
          .fill(usernamePrefix);
        await expect(page.getByText(usernameOf("m5")).first()).toBeVisible();
      });
      await shoot(adminTab, "14-admin-jogadores", async (page) => {
        await page.goto("/admin/players");
        await page
          .locator("#admin-players-tournament-filter")
          .selectOption({ label: DEMO_TOURNAMENT_NAME });
      });
    });

    // ===================================================================
    // FASE B — Draft ativo, snapshot no turno #11 (time 2)
    // ===================================================================
    const undoButton = (pickNumber: number) =>
      adminTab.page.getByRole("button", {
        name: `Desfazer Último Pick (#${pickNumber})`,
      });

    const forcePick = (pickNumber: number) =>
      step(`forçar pick #${pickNumber}`, [adminTab], async (attempt) => {
        const admin = adminTab.page;
        if (attempt > 0) {
          const done =
            pickNumber < TOTAL_PICKS
              ? undoButton(pickNumber)
              : admin.getByText("COMPLETED");
          if (await done.isVisible({ timeout: 5_000 }).catch(() => false))
            return;
        }
        const nick = DEMO_POOL_IN_DRAFT_ORDER[pickNumber - 1]!.nickname;
        const select = admin.getByLabel("Selecionar jogador para forçar pick");
        await expect(select).toBeVisible();
        const value = await select
          .locator("option")
          .evaluateAll((opts, target) => {
            const match = opts.find((o) =>
              (o.textContent ?? "").trim().startsWith(`${target} (`),
            );
            return match ? (match as HTMLOptionElement).value : "";
          }, nick);
        expect(value, `pick #${pickNumber}: ${nick} disponível`).not.toBe("");
        await select.selectOption(value);
        await admin.getByRole("button", { name: "Forçar Pick" }).click();
        if (pickNumber < TOTAL_PICKS) {
          await expect(undoButton(pickNumber)).toBeVisible();
        }
      });

    /**
     * Turno atual consultado pela API pública de reconciliação (no-op enquanto o
     * turno não expira): `expectedPickIndex` já passado => ALREADY_ADVANCED.
     * Evita manter a aba do admin aberta só para conferir o turno.
     */
    const draftReason = async (expectedPickIndex: number): Promise<string> => {
      const res = await visitorCtx.request.post(
        `/api/tournaments/${slug}/draft/reconcile`,
        { data: { expectedPickIndex } },
      );
      await expectStatus(res, 200, "POST draft/reconcile");
      const json = (await res.json()) as {
        reconciled: boolean;
        reason?: string;
      };
      if (json.reconciled) return "RECONCILED";
      return json.reason ?? "UNKNOWN";
    };
    const guardPick11 = async () => {
      expect(
        await draftReason(CAPTAIN_CLICK_PICK),
        "o turno atual deveria continuar no pick #11 (auto-pick inesperado?)",
      ).toBe("NOT_EXPIRED");
    };

    await test.step("B: iniciar o draft e forçar os picks #1–#9", async () => {
      await step("iniciar draft", [adminTab], async (attempt) => {
        await gotoAdminPanel(TAB_DRAFT);
        const admin = adminTab.page;
        if (
          attempt > 0 &&
          (await admin.getByText("Estado atual: ACTIVE").count()) > 0
        ) {
          return;
        }
        await expect(
          admin.getByText(
            `Pronto para iniciar (${DEMO_TEAMS.length} times, ${TOTAL_PICKS} picks).`,
          ),
        ).toBeVisible();
        await admin
          .getByRole("button", { name: "Iniciar Snake Draft" })
          .click();
        await expect(admin.getByText("Snake Draft iniciado!")).toBeVisible();
      });

      for (let pick = 1; pick < CAPTAIN_CLICK_PICK; pick += 1) {
        await forcePick(pick);
      }
    });

    await test.step("B: mensagens do chat (API)", async () => {
      for (const { account, content } of CHAT_MESSAGES) {
        const res = await accountContext(account).request.post(
          `/api/tournaments/${slug}/draft/chat`,
          { data: { content } },
        );
        await expectStatus(res, 201, `chat de ${account}`);
      }
    });

    await test.step("B: pick #10 pelo capitão e prints do draft ao vivo", async () => {
      // Admin fora da tela durante o pick: menos renderers vivos ao mesmo tempo.
      await adminTab.page.goto("about:blank");
      const capC = await accountTab("cap_c");
      const nick = DEMO_POOL_IN_DRAFT_ORDER[CAPTAIN_CLICK_PICK - 1]!.nickname;

      // Observador e capitão conectados ANTES do pick, para receber o evento SSE.
      await step("pick #10 + print 03", [visitorTab, capC], async (attempt) => {
        if (
          attempt > 0 &&
          (await draftReason(CAPTAIN_CLICK_PICK - 1)) === "ALREADY_ADVANCED"
        ) {
          // O destaque só existe ao vivo: desfaz o pick e repete o clique.
          // Desfazer deixa o draft PAUSED: retoma antes do novo clique.
          await step("desfazer pick #10", [adminTab], async () => {
            await gotoAdminPanel(TAB_DRAFT);
            const admin = adminTab.page;
            if ((await undoButton(CAPTAIN_CLICK_PICK).count()) > 0) {
              await undoButton(CAPTAIN_CLICK_PICK).click();
              await expect(undoButton(CAPTAIN_CLICK_PICK - 1)).toBeVisible();
            }
            const resume = admin.getByRole("button", { name: "Retomar Draft" });
            if ((await resume.count()) > 0) {
              await resume.click();
              await expect(
                admin.getByText("Estado atual: ACTIVE"),
              ).toBeVisible();
            }
            await admin.goto("about:blank");
          });
        }
        const observer = visitorTab.page;
        await observer.goto(`/t/${slug}/draft`);
        await expect(observer.getByText("Tempo Real Conectado")).toBeVisible();

        const cap = capC.page;
        await cap.goto(`/t/${slug}/captain`);
        await expect(cap.getByText("SSE Conectado")).toBeVisible();
        await expect(cap.getByText("É A SUA VEZ DE ESCOLHER!")).toBeVisible();

        const draftBtn = cap
          .locator("section")
          .filter({ hasText: "Pool Disponível" })
          .locator("div.grid > div")
          .filter({ hasText: nick })
          .getByRole("button", { name: "Draftar" });
        await expect(draftBtn).toBeEnabled();
        await draftBtn.click();
        await expect(cap.getByText(`Pick confirmado: ${nick}`)).toBeVisible();

        // O destaque "Última Escolha" dura 5s: print em até ~3s após o evento.
        await expect(
          observer.getByText("Última Escolha").first(),
        ).toBeVisible();
        await capture(observer, "03-planilha-draft", watch, {
          settleMs: 400,
          guard: guardPick11,
        });
      });
      await visitorTab.page.goto("about:blank");

      await shoot(
        capC,
        "18-sala-capitao-aguardando",
        async (page) => {
          if (!page.url().endsWith("/captain"))
            await page.goto(`/t/${slug}/captain`);
          await expect(page.getByText(/Aguardando escolha de/i)).toBeVisible();
        },
        { guard: guardPick11 },
      );
      await capC.close();

      const capB = await accountTab("cap_b");
      await shoot(
        capB,
        "10-sala-capitao",
        async (page) => {
          await page.goto(`/t/${slug}/captain`);
          await expect(page.getByText("SSE Conectado")).toBeVisible();
          await expect(
            page.getByText("É A SUA VEZ DE ESCOLHER!"),
          ).toBeVisible();
        },
        { guard: guardPick11 },
      );
      await capB.close();

      const m2 = await accountTab("m2");
      await shoot(
        m2,
        "09-chat-draft",
        async (page) => {
          await page.goto(`/t/${slug}/draft`);
          await expect(page.getByText("Tempo Real Conectado")).toBeVisible();
          await page.getByRole("button", { name: /Chat do Draft/ }).click();
          const chatPanel = page.locator("aside").filter({
            has: page.getByRole("heading", { name: "Chat do Draft" }),
          });
          await expect(
            chatPanel.getByText(`(${CHAT_MESSAGES.length})`),
          ).toBeVisible();
          await expect(
            chatPanel.getByText(
              CHAT_MESSAGES[CHAT_MESSAGES.length - 1]!.content,
            ),
          ).toBeVisible();
          await expect(
            page.getByRole("textbox", { name: /mensagem/i }).first(),
          ).toBeEnabled();
        },
        { guard: guardPick11 },
      );
      await m2.close();

      await shoot(
        adminTab,
        "16-admin-controle-draft",
        () => gotoAdminPanel(TAB_DRAFT),
        {
          guard: guardPick11,
        },
      );
    });

    // ===================================================================
    // FASE C1 — Grupos em andamento
    // ===================================================================
    await test.step("C1: fechar o draft (#11–#24) pelo admin", async () => {
      for (let pick = CAPTAIN_CLICK_PICK + 1; pick <= TOTAL_PICKS; pick += 1) {
        await forcePick(pick);
      }
      await step("draft concluído", [adminTab], () =>
        expect(adminTab.page.getByText("COMPLETED")).toBeVisible(),
      );
    });

    await test.step("C1: votos do bolão em todos os jogos (API)", async () => {
      const res = await visitorCtx.request.get(
        `/api/tournaments/${slug}/predictions`,
      );
      await expectStatus(res, 200, "GET predictions");
      const json = (await res.json()) as {
        predictionsByMatch: Record<
          string,
          {
            matchId: string;
            teamA: { teamId: string | null };
            teamB: { teamId: string | null };
          }
        >;
      };
      const groupMatches: Array<{
        matchId: string;
        teamAId: string;
        teamBId: string;
      }> = [];
      for (const summary of Object.values(json.predictionsByMatch)) {
        if (!summary.teamA.teamId || !summary.teamB.teamId) continue;
        groupMatches.push({
          matchId: summary.matchId,
          teamAId: summary.teamA.teamId,
          teamBId: summary.teamB.teamId,
        });
      }
      expect(groupMatches).toHaveLength(15);
      const pairLabel = (m: { teamAId: string; teamBId: string }) =>
        `${teamTagById.get(m.teamAId)}-${teamTagById.get(m.teamBId)}`;
      groupMatches.sort((a, b) => pairLabel(a).localeCompare(pairLabel(b)));

      for (let v = 0; v < PREDICTION_VOTERS.length; v += 1) {
        const voter = PREDICTION_VOTERS[v]!;
        const request = accountContext(voter).request;
        for (const m of groupMatches) {
          const tagA = teamTagById.get(m.teamAId)!;
          const tagB = teamTagById.get(m.teamBId)!;
          const winnerTag = predictedWinnerTag(tagA, tagB, v);
          const vote = await request.post(
            `/api/tournaments/${slug}/matches/${m.matchId}/predict`,
            {
              data: {
                predictedWinnerTeamId:
                  winnerTag === tagA ? m.teamAId : m.teamBId,
              },
            },
          );
          expect(
            vote.status(),
            `voto de ${voter} em ${tagA}x${tagB}`,
          ).toBeLessThan(300);
        }
      }
    });

    // --- Helpers de partidas (aba "Partidas & Playoffs") ---------------
    const stageCards = (headingPattern: RegExp): Locator => {
      const admin = adminTab.page;
      return admin
        .locator("section")
        .filter({ has: admin.getByRole("heading", { name: headingPattern }) })
        .locator("div.grid.gap-3 > div");
    };
    const groupCards = () => stageCards(/^Fase de Grupos \(Round Robin\)/);
    const playoffCards = () =>
      stageCards(/^(Playoffs — (Upper|Lower) Bracket|Grand Final) \(/);

    const cardTags = async (card: Locator): Promise<[string, string]> => {
      const names = card.locator("p.truncate");
      return [
        tagOfCardTeam(await names.nth(0).innerText()),
        tagOfCardTeam(await names.nth(1).innerText()),
      ];
    };
    const isFinished = async (card: Locator) =>
      (await card.getByText("FINALIZADA").count()) > 0;

    const recordResult = async (
      card: Locator,
      tagA: string,
      result: SeriesResult,
    ) => {
      const aWins = result.winnerTag === tagA;
      const pts = card.getByLabel("Pts", { exact: true });
      const kills = card.getByLabel("Kills", { exact: true });
      await pts
        .nth(0)
        .fill(String(aWins ? result.winnerScore : result.loserScore));
      await pts
        .nth(1)
        .fill(String(aWins ? result.loserScore : result.winnerScore));
      await kills
        .nth(0)
        .fill(String(aWins ? result.winnerKills : result.loserKills));
      await kills
        .nth(1)
        .fill(String(aWins ? result.loserKills : result.winnerKills));
      await card.getByRole("button", { name: "Salvar Placar" }).click();
      await expect(card.getByText("FINALIZADA")).toBeVisible();
    };

    const finishGroupMatch = (index: number) =>
      step(`jogo de grupo ${index + 1}`, [adminTab], async () => {
        const card = groupCards().nth(index);
        await expect(card).toBeVisible();
        if (await isFinished(card)) return;
        const [tagA, tagB] = await cardTags(card);
        await recordResult(card, tagA, groupResult(tagA, tagB));
      });

    const markLive = (getCard: () => Promise<Locator>, label: string) =>
      step(`Ao Vivo ${label}`, [adminTab], async () => {
        const card = await getCard();
        if ((await card.getByText("AO VIVO").count()) > 0) return;
        await card.getByRole("button", { name: "Marcar Ao Vivo" }).click();
        await expect(card.getByText("AO VIVO")).toBeVisible();
      });

    const GROUP_FINISHED_IN_C1 = 9;

    await test.step("C1: placares de 9 jogos e 1 jogo Ao Vivo (UI)", async () => {
      await step("aba partidas", [adminTab], async () => {
        await selectAdminTab(TAB_MATCHES);
        await expect(groupCards()).toHaveCount(15);
      });
      for (let i = 0; i < GROUP_FINISHED_IN_C1; i += 1) {
        await finishGroupMatch(i);
      }
      await markLive(
        async () => groupCards().nth(GROUP_FINISHED_IN_C1),
        "grupo",
      );
    });

    await test.step("C1: prints de grupos em andamento", async () => {
      await shoot(
        adminTab,
        "17-admin-partidas-playoffs",
        async () => undefined,
      );

      await shoot(visitorTab, "04-grupos-playoffs", async (page) => {
        await page.goto(`/t/${slug}/bracket`);
        await expect(page.getByText("AO VIVO").first()).toBeVisible();
      });
      await shoot(visitorTab, "05-bolao", (page) =>
        page.goto(`/t/${slug}/predictions`).then(() => undefined),
      );
      await shoot(visitorTab, "20-mock-draft-ranking", async (page) => {
        await page.goto(`/t/${slug}/mock-draft`);
        await expect(page.getByText("Tempo Real (SSE)")).toBeVisible();
        await expect(
          page.getByText(`${TOTAL_PICKS} / ${TOTAL_PICKS} picks oficiais`),
        ).toBeVisible();
      });
      await visitorTab.page.goto("about:blank");

      const m1 = await accountTab("m1");
      await shoot(m1, "07-portal-jogador", async (page) => {
        await page.goto("/portal");
        await expect(page.getByText("DRAFTED").first()).toBeVisible();
      });
      await shoot(m1, "19-bolao-palpite", (page) =>
        page.goto(`/t/${slug}/predictions`).then(() => undefined),
      );
      await m1.close();
    });

    // ===================================================================
    // FASE C2 — Grupos concluídos, antes de avançar
    // ===================================================================
    const seedOfTag = new Map<string, number>();

    await test.step("C2: concluir os grupos e print da passagem aos playoffs", async () => {
      for (let i = GROUP_FINISHED_IN_C1; i < 15; i += 1) {
        await finishGroupMatch(i);
      }

      await shoot(adminTab, "21-admin-avancar-playoffs", async (page) => {
        await selectAdminTab(TAB_OVERVIEW);
        await expect(
          page.getByText("Progresso da Fase de Grupos: 15 / 15"),
        ).toBeVisible();
        await expect(
          page.getByText("Empate Absoluto Detectado"),
          "o fixture não deveria gerar empate absoluto",
        ).toHaveCount(0);

        // Cada linha da lista de seeds: "Seed #N" + "[TAG] Nome do Time".
        const seedLabels = page.locator("span", { hasText: /^Seed #\d+$/ });
        await expect(seedLabels).toHaveCount(DEMO_TEAMS.length);
        const texts = await seedLabels.evaluateAll((els) =>
          els.map((el) => el.parentElement?.textContent ?? ""),
        );
        seedOfTag.clear();
        for (const text of texts) {
          const m = /Seed #(\d+)\s*\[([A-Z0-9]+)\]/.exec(
            text.replace(/\s+/g, " "),
          );
          if (m) seedOfTag.set(m[2]!, Number(m[1]));
        }
        expect(seedOfTag.size, "seeds lidos da tela de fases").toBe(
          DEMO_TEAMS.length,
        );
      });

      await step("avançar para playoffs", [adminTab], async (attempt) => {
        const admin = adminTab.page;
        const advanced = admin.getByText(
          "God Mode: Reverter Playoffs para Fase de Grupos",
        );
        if (attempt > 0 && (await advanced.count()) > 0) return;
        await admin
          .getByRole("button", { name: "Avançar para Playoffs" })
          .click();
        await expect(
          admin.getByText(
            "Playoffs Asymmetric Double Elimination gerados com sucesso!",
          ),
        ).toBeVisible();
      });
    });

    // ===================================================================
    // FASES D e E — Playoffs e campeão
    // ===================================================================
    const seedOf = (tag: string): number => {
      const seed = seedOfTag.get(tag);
      if (seed === undefined) throw new Error(`Seed desconhecido: ${tag}`);
      return seed;
    };

    /** Próxima série lançável (ambos os times, não finalizada), na ordem da tela. */
    const nextPlayoffCard = async (
      slotFilter: (slot: string) => boolean,
    ): Promise<{
      card: Locator;
      slot: string;
      finishedSoFar: number;
    } | null> => {
      const cards = playoffCards();
      const count = await cards.count();
      let finishedSoFar = 0;
      let found: { card: Locator; slot: string } | null = null;
      for (let i = 0; i < count; i += 1) {
        const card = cards.nth(i);
        if (await isFinished(card)) {
          finishedSoFar += 1;
          continue;
        }
        if (found) continue;
        const slot = (
          await card.locator("span.font-mono").first().innerText()
        ).trim();
        if (!slotFilter(slot)) continue;
        if ((await card.getByText("Forçar Vencedor:").count()) === 0) continue;
        found = { card, slot };
      }
      return found ? { ...found, finishedSoFar } : null;
    };

    const finishPlayoffSeries = async (
      slotFilter: (slot: string) => boolean,
    ) => {
      for (let guard = 0; guard < 20; guard += 1) {
        const done = await step("série de playoff", [adminTab], async () => {
          await expect(playoffCards().first()).toBeVisible();
          const next = await nextPlayoffCard(slotFilter);
          if (!next) return true;
          const [tagA, tagB] = await cardTags(next.card);
          // Índice = séries já finalizadas: estável mesmo após uma repetição.
          const result = playoffResult(tagA, tagB, seedOf, next.finishedSoFar);
          log(
            `Série ${next.slot}: ${result.winnerTag} ${result.winnerScore}–${result.loserScore} ${result.loserTag}`,
          );
          await recordResult(next.card, tagA, result);
          return false;
        });
        if (done) return;
      }
      throw new Error("[docs-screens] Laço de playoffs não convergiu.");
    };

    await test.step("D: primeira rodada dos playoffs e 1 série Ao Vivo", async () => {
      await step("aba partidas", [adminTab], async () => {
        await selectAdminTab(TAB_MATCHES);
        await expect(playoffCards().first()).toBeVisible();
      });
      await finishPlayoffSeries((slot) => /_R1(_|$)/.test(slot));
      await markLive(async () => {
        const live = await nextPlayoffCard(() => true);
        expect(live, "série seguinte para marcar Ao Vivo").toBeTruthy();
        return live!.card;
      }, "playoffs");

      await shoot(visitorTab, "22-playoffs-chaveamento", async (page) => {
        await page.goto(`/t/${slug}/bracket`);
        await expect(page.getByText("AO VIVO").first()).toBeVisible();
      });
    });

    await test.step("E: concluir os playoffs e print do campeão", async () => {
      await finishPlayoffSeries(() => true);
      await step("torneio finalizado", [adminTab], () =>
        expect(
          adminTab.page.locator("section").first().getByText("Finalizado"),
        ).toBeVisible(),
      );

      await shoot(visitorTab, "23-campeao", async (page) => {
        if (!page.url().endsWith("/bracket"))
          await page.goto(`/t/${slug}/bracket`);
        await expect(page.getByText("Campeão do Torneio")).toBeVisible();
      });
    });

    // ===================================================================
    // FASE F — Publicação atômica
    // ===================================================================
    await test.step("F: publicar os prints", async () => {
      watch.assertClean("fim da jornada");
      const { outDir, files } = publishScreens();
      log(`${files.length} prints gravados em ${outDir}:`);
      for (const f of files) log(`  - ${f}`);
      const orphans = listOrphanGuideImages();
      if (orphans.length > 0) {
        log(
          `AVISO: imagens em docs/guia/img fora do manifesto: ${orphans.join(", ")}`,
        );
      }
    });
  });
});
