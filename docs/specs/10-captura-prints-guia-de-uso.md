# Spec 10 — Captura Automatizada dos Prints do Guia de Uso (`npm run docs:screens`)

> O número 09 fica reservado ao futuro Bot Worker de Lobby, citado na spec 05b.

## Objetivo

Criar um comando versionado, `npm run docs:screens`, que:

1. monta um **campeonato de demonstração temporário** (slug e usuários únicos) no banco do `.env.local`;
2. simula a jornada completa: preparação, mock draft, draft ao vivo, fase de grupos, bolão, playoffs e campeão;
3. captura de forma determinística **todos** os prints de `docs/guia/img/`, ou seja, os 17 atuais regenerados e os novos das etapas avançadas;
4. **falha** se houver `console.error`, `pageerror` ou resposta HTTP 5xx durante a captura;
5. **apaga tudo** o que criou ao final, inclusive se falhar no meio.

O comando é a fonte oficial de prints citada pela skill `user-guide` ("se existir o script `docs:screens`, use-o").

Fora de escopo: mudanças em `src/`, vínculo real com a Steam (não há chave de API no `.env.local`), comparação pixel a pixel e execução em CI.

---

## 1. Decisões de Arquitetura

### 1.1 Onde o script fica: projeto Playwright separado (e não `scripts/`)

**Decisão:** um config próprio `playwright.docs.config.ts` com um arquivo de jornada em `e2e/docs-screens/guide-journey.screens.ts`.

Justificativa:

- reaproveita sem adaptação `loginViaUi`, `trackPageErrors`, `cleanupE2EData` e os padrões de seletores já testados em `e2e/championship-flow.spec.ts`;
- ganha de graça o `webServer`, o `afterAll` (limpeza mesmo em falha), o trace em falha, os contextos de navegador isolados por perfil e `page.screenshot`;
- um script solto em `scripts/` teria de reimplementar o ciclo de vida do servidor, o tratamento de erro e a limpeza, e criaria uma nova pasta sem dono no hook.

**Isolamento do `npm run test:e2e`:** o sufixo `.screens.ts` **não** casa com o `testMatch` padrão do Playwright (`*.spec.ts` / `*.test.ts`). Por isso o `playwright.config.ts` padrão não precisa mudar e nunca executa a jornada de prints. O config de docs usa `testMatch: "**/*.screens.ts"`.

Estrutura de arquivos:

```
playwright.docs.config.ts               # config dedicado (estende o padrão)
e2e/docs-screens/
  guide-journey.screens.ts              # jornada única, serial, em fases (test.step)
  fixtures.ts                           # dados de demonstração (times, jogadores, picks, placares, votos, mocks, chat)
  manifest.ts                           # lista canônica de prints (arquivo -> rota, perfil, fase, enquadramento)
  capture.ts                            # helper capture(page, id): espera, checa erros, faz o screenshot
  cleanup.ts                            # varredura por prefixo (pré e pós-execução)
e2e/helpers.ts                          # sem quebrar a API atual; pode ganhar helpers genéricos
```

`package.json`:

```json
"docs:screens": "playwright test -c playwright.docs.config.ts"
```

### 1.2 `playwright.docs.config.ts`

Importa o config padrão e sobrescreve:

| Opção                           | Valor                                                                    | Motivo                                                                   |
| :------------------------------ | :----------------------------------------------------------------------- | :----------------------------------------------------------------------- |
| `testDir` / `testMatch`         | `./e2e/docs-screens` / `**/*.screens.ts`                                 | isolamento                                                               |
| `workers`, `retries`            | `1`, `0`                                                                 | jornada serial; um retry duplicaria dados                                |
| `timeout`                       | `15 * 60_000`                                                            | jornada longa (build fora da conta)                                      |
| `outputDir`                     | `test-results/docs-screens`                                              | já coberto pelo `.gitignore`                                             |
| `reporter`                      | `[["list"]]`                                                             | sem relatório HTML                                                       |
| `use.viewport`                  | `{ width: 1400, height: 900 }`                                           | convenção do guia                                                        |
| `use.deviceScaleFactor`         | `1`                                                                      | convenção do guia                                                        |
| `use.locale` / `use.timezoneId` | `pt-BR` / `America/Sao_Paulo`                                            | datas e números estáveis                                                 |
| `use.colorScheme`               | `dark` (ou o padrão atual do app; fixar um)                              | estabilidade                                                             |
| `use.baseURL`                   | `process.env.DOCS_SCREENS_BASE_URL ?? "http://127.0.0.1:3100"`           | não colide com `npm run dev`                                             |
| `webServer`                     | `npm run build && npm run start -- -p 3100`, `reuseExistingServer: true` | **build de produção**: sem overlay ou indicador do dev server nos prints |

O config continua carregando o `.env.local` como o padrão faz.

### 1.3 Seed vs. campeonato temporário: só o temporário

**Decisão:** **todos** os prints usam apenas o campeonato de demonstração. O `tsurus-cup-01` nunca é lido para captura nem alterado.

- Os prints pré-draft atuais (02, 12, 15 etc.) passam a ser tirados do campeonato demo na Fase A. Assim todos os 23 prints mostram **o mesmo campeonato, com os mesmos times e jogadores**, e o guia fica coerente do começo ao fim.
- Telas globais (01 `/`, 11 `/admin`) listam também os outros campeonatos do banco, como o `tsurus-cup-01`. Isso é aceito porque reflete o uso real. O script **avisa** no log, sem falhar, se encontrar campeonatos com prefixo `e2e-` sobrando de outros testes, porque eles poluiriam esses prints.
- Telas globais com dados pessoais são **filtradas** para o demo: em 13 `/admin/users`, a busca recebe o prefixo dos usuários demo; em 14 `/admin/players`, o filtro de campeonato fica no demo. Nenhum print expõe contas reais além do admin logado.

### 1.4 Identidade, credenciais e segurança do banco compartilhado

- **Credenciais:** `SEED_ADMIN_USERNAME` e `SEED_ADMIN_PASSWORD` vêm **obrigatoriamente** do ambiente. Diferente de `e2e/helpers.ts`, o script **não** usa o fallback `admin` / `tsurus-dev-admin-password`: se faltarem as variáveis ou `DATABASE_URL`, aborta antes de abrir o navegador. A senha dos usuários demo é gerada em tempo de execução (`crypto.randomUUID()`) e nunca fica escrita no código nem no log.
- **Sufixo único:** `run = Date.now().toString(36)`.
  - Slug: `docs-guia-<run>`. Nome exibido: `Tsurus Cup Demo` (apresentável e sem carimbo).
  - Usernames: `docs_guia_<run>_<apelido>`. O `displayName` é apresentável e fictício.
- **Limpeza em três camadas:**
  1. **Pré-varredura** (início do teste): apaga campeonatos `slug LIKE 'docs-guia-%'` e usuários `username LIKE 'docs\_guia\_%'` (escape do `_`) de execuções anteriores abortadas com `kill -9`.
  2. **`test.afterAll`:** apaga o slug e os usernames da execução atual, com `cleanupE2EData`. Roda em falha e em `Ctrl+C`.
  3. **Asserção pós-limpeza:** uma contagem por prefixo deve retornar 0, senão a execução falha com uma mensagem clara.
- **Guardas:** a limpeza recusa qualquer slug ou username sem o prefixo `docs-guia-` / `docs_guia_` (`assert` antes do `DELETE`). As FKs já têm `onDelete: cascade` (times, jogadores, partidas, picks, palpites, simulações, chat, sessões). As chaves Redis de eventos e de rate limit têm TTL e não precisam de limpeza.
- **QStash:** o `.env.local` não define `QSTASH_TOKEN`, então o timeout cai no fallback por reconciliação no cliente. Com tempo por pick de 180s (§1.5), nenhum auto-pick dispara durante a jornada.

### 1.5 Velocidade e riqueza visual da jornada

- **N = 6 times** (mesmo tamanho do seed e de um evento real). Isso dá 24 picks e 15 jogos de grupo, e os playoffs passam a ter Lower Bracket com seeds 5–6. Fica mais rico que N=4.
- **Draft rápido:** quase todos os picks são feitos por **"Forçar Pick"** do admin, escolhendo o jogador **pelo nickname** definido no roteiro (não "a primeira opção"). Só o pick que antecede o snapshot da Fase B é feito por **clique real do capitão** na Sala do Capitão, para gerar o toast "Pick confirmado" e o destaque "Última Escolha" via SSE.
- **Tempo por pick: 180s.** É curto o bastante para o cronômetro aparecer como algo real (≈2:5x nos prints) e longo o bastante para que as 5 capturas da Fase B (≈30–60s) terminem antes de um auto-pick. Antes de cada captura da Fase B, o script confirma que o pick atual ainda é o `#11` (por exemplo, o admin vê "Desfazer Último Pick (#10)"). Se não for, falha.
- **Dados apresentáveis** (`fixtures.ts`): nomes e tags de times fictícios com tema regional (ex.: `Tsurus Vale`, `TSV`), 30 jogadores fictícios (6 capitães e 24 no pool) com nicknames estilo Dota, `roles` variados (1 a 5 posições), MMR e medalha. Atributos aplicados via `PATCH /api/admin/players/[id]` após a criação pela UI. Nenhum nome de pessoa real.
- **Contas demo** (criadas via `POST /api/admin/users`, vinculadas via `PATCH /api/admin/users/[id]`):
  - `cap_b` → capitão do time de `draftOrder` 2; `cap_c` → capitão do time de `draftOrder` 3;
  - `m1`..`m5` → MEMBER vinculados a jogadores do pool (`m1` é o "jogador do guia", draftado no pick #7 pelo time 6 e com partidas no portal).
- **Mock draft** (Fase A, antes do draft começar): 6 contas (`cap_b`, `cap_c`, `m1`..`m4`) salvam simulações completas de 24 picks via `POST /api/tournaments/[slug]/mock-draft`. Cada simulação é o roteiro oficial com uma quantidade fixa de trocas (0, 3, 6, 9, 12, 16), o que dá um ranking com acertos distintos. A ordem de salvamento é fixa para estabilizar o desempate por `createdAt`.
- **Bolão** (Fase C, assim que os 15 jogos de grupo existem): 7 contas votam em **todos** os 15 jogos via `POST /api/tournaments/[slug]/matches/[matchId]/predict`. A matriz de votos é fixa no fixture e gera porcentagens variadas (nada de 100% / 0% em todos os jogos) e pontuações diferentes no ranking.
- **Placares e kills:** a tabela fixa em `fixtures.ts` (jogo → placar, kills A/B) é lançada pela UI ("Salvar Placar"). Ela foi desenhada para **não** produzir "Empate absoluto", com uma ou duas zebras para dar interesse. Playoffs em Md3 com placares 2–0 / 2–1 e kills por série. O script verifica que o alerta de empate absoluto **não** aparece antes de avançar.
- **Chat** (Fase B): 6 mensagens curtas em pt-BR de 6 contas diferentes via `POST /api/tournaments/[slug]/draft/chat`, em ordem fixa. Uma mensagem por usuário respeita o rate limit.

### 1.6 Determinismo

"Determinístico" aqui significa **mesmas telas, no mesmo estado, com os mesmos dados e o mesmo enquadramento** a cada execução. Bytes idênticos não são meta: o cronômetro e os horários relativos variam alguns segundos.

O helper `capture(page, id)` aplica, nesta ordem:

1. `await expect(readyLocator).toBeVisible()`, com o marcador de prontidão da tela vindo do `manifest.ts`. Exemplos: "Tempo Real Conectado", "SSE Conectado", título da seção.
2. `await page.evaluate(() => document.fonts.ready)`.
3. Enquadramento: `scrollTo(0,0)` ou `locator.scrollIntoViewIfNeeded()` da seção-alvo (ex.: ranking do mock draft).
4. `await page.waitForTimeout(1500)`. Páginas com SSE nunca chegam a `networkidle`, então **não** se usa `networkidle`.
5. `tracker.assertClean()` do contexto, com o id do print na mensagem de falha.
6. `page.screenshot({ path, type: "png", fullPage: false, animations: "disabled", caret: "hide" })`.

**Gravação atômica:** os PNGs vão primeiro para `test-results/docs-screens/out/`. Só no último passo, com a jornada inteira aprovada e **todos** os ids do manifesto presentes, eles são copiados para o destino. O destino padrão é `docs/guia/img/`, sobrescrevível por `DOCS_SCREENS_OUT_DIR`, que o QA usa para não sujar o repositório. Uma execução que falha não deixa o guia com metade dos prints atualizada.

O script também lista (aviso, não erro) arquivos em `docs/guia/img/` que não estão no manifesto, para o `docs-writer` tratar órfãos.

### 1.7 Detecção de erros

- `trackPageErrors` (de `e2e/helpers.ts`) é instalado em **toda** página de **todo** contexto (admin, visitante, capitães, membros), e `assertClean()` roda a cada captura e no fim.
- Toda chamada `request.*` à API confere o status 2xx esperado. Uma 5xx em chamada de API também quebra o fluxo.
- Nenhum 4xx esperado faz parte do roteiro. Se a UI emitir `Failed to load resource` (4xx), a execução falha, de propósito.

---

## 2. Modelagem: Entidades e Estados da Jornada

Não há entidades novas no banco. A jornada usa as entidades existentes no papel de **fixture**:

| Entidade         | Instâncias demo                                                | Origem                               |
| :--------------- | :------------------------------------------------------------- | :----------------------------------- |
| Campeonato       | 1 (`docs-guia-<run>`, `draftPickSeconds=180`, Md1 / Md3 / Md3) | UI `/admin`                          |
| Time             | 6 (`draftOrder` 1..6, capitão vinculado)                       | UI Elenco & Times                    |
| Jogador          | 30 (6 capitães e 24 no pool; roles, MMR e medalha)             | UI e `PATCH /api/admin/players/[id]` |
| Usuário          | 7 demo (`cap_b`, `cap_c`, `m1`..`m5`) + admin do env           | `POST/PATCH /api/admin/users`        |
| Sessão de Draft  | 1 (`PENDING` → `ACTIVE` → `COMPLETED`)                         | UI Controle do Draft                 |
| Partida          | 15 de grupo e as de playoffs geradas                           | geradas pelo sistema                 |
| Simulação (mock) | 6                                                              | `POST .../mock-draft`                |
| Palpite          | 7 × 15                                                         | `POST .../matches/[id]/predict`      |
| Mensagem de chat | 6                                                              | `POST .../draft/chat`                |

Máquina de estados da jornada. Cada fase termina com as capturas daquele estado:

```
[0 Pré-varredura] → [A Pré-draft: DRAFT_PENDING]
   → [B Draft ativo: pick atual #11, vez do time 2]
   → [C1 Grupos em andamento: 9/15 finalizados, 1 Ao Vivo, 5 abertos]
   → [C2 Grupos concluídos: 15/15, antes de avançar]
   → [D Playoffs em andamento: UB R1 e LB R1 finalizados, 1 série Ao Vivo]
   → [E FINISHED: campeão definido]
   → [F Publicação atômica dos PNGs] → (afterAll) [Limpeza + asserção de zero resíduos]
```

Roteiro do draft (snake, N=6): R1 `#1–6` = times 1..6; R2 `#7–12` = 6..1; R3 `#13–18` = 1..6; R4 `#19–24` = 6..1.

- `#1–#9`: Forçar Pick pelo admin (jogadores do roteiro).
- `#10` (time 3): **clique do capitão `cap_c`** na Sala do Capitão, com o observador e `cap_b` já conectados.
- **Snapshot da Fase B:** turno `#11` = time 2 (`cap_b`).
- `#11–#24`: Forçar Pick pelo admin → transição automática para `GROUP_STAGE`.

---

## 3. Contratos de Dados e Eventos

### 3.1 Interface do comando

| Item            | Contrato                                                                                                                                  |
| :-------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| Comando         | `npm run docs:screens` (aceita flags do Playwright, ex.: `-- --headed`)                                                                   |
| Obrigatórias    | `DATABASE_URL`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` (do `.env.local`)                                                            |
| Opcionais       | `DOCS_SCREENS_BASE_URL` (servidor já rodando), `DOCS_SCREENS_OUT_DIR` (destino; padrão `docs/guia/img`)                                   |
| Saída           | 23 PNGs 1400×900 em `<OUT_DIR>/NN-nome.png`; log com a lista gravada e os avisos (órfãos, campeonatos `e2e-` sobrando)                    |
| Código de saída | ≠ 0 se houver erro de console, `pageerror`, 5xx, divergência de estado (ex.: auto-pick inesperado), print faltante ou resíduo pós-limpeza |

### 3.2 Manifesto (`e2e/docs-screens/manifest.ts`)

```ts
export interface ScreenSpec {
  id: string; // "03-planilha-draft"
  phase: "A" | "B" | "C1" | "C2" | "D" | "E";
  profile: "visitor" | "member" | "captainTurn" | "captainWaiting" | "admin";
  path: (slug: string) => string;
  ready: string; // texto/role que indica tela pronta
  frame?: "top" | { scrollTo: string }; // enquadramento
  setup?: string; // ação de UI antes do print (descrição; implementada na jornada)
}
export const SCREENS: readonly ScreenSpec[];
```

### 3.3 APIs consumidas (existentes, sem mudança)

| Chamada                                                  | Payload                                                              | Uso                                      |
| :------------------------------------------------------- | :------------------------------------------------------------------- | :--------------------------------------- |
| `POST /api/admin/users`                                  | `{ username, displayName, password, role }` → `201 { user: { id } }` | criar contas demo                        |
| `PATCH /api/admin/users/[id]`                            | `{ tournamentId, teamId }` ou `{ tournamentId, playerId }`           | vínculos                                 |
| `GET /api/admin/users`                                   | → `tournaments[].teams/players`                                      | resolver IDs                             |
| `PATCH /api/admin/players/[id]`                          | `{ mmr?, rankLabel?, roles? }`                                       | atributos apresentáveis                  |
| `POST /api/tournaments/[slug]/mock-draft`                | `{ picks: [{ pickOrder, teamId, playerId }] }` (24 itens)            | simulações (só em `PENDING`)             |
| `POST /api/tournaments/[slug]/matches/[matchId]/predict` | `{ predictedWinnerTeamId }`                                          | votos (só com o jogo ainda não iniciado) |
| `POST /api/tournaments/[slug]/draft/chat`                | `{ content }` (≤ 280) → `201`                                        | mensagens                                |

Tudo o mais (criar campeonato, times, jogadores, iniciar draft, forçar pick, placares, Ao Vivo, avançar fases) é feito **pela UI**, como na jornada real. Isso também valida que as telas que aparecem nos prints funcionam.

### 3.4 Eventos em tempo real (apenas observados)

A jornada não define payloads SSE novos. Ela **espera** pelos efeitos visíveis dos eventos existentes de `/api/tournaments/[slug]/events`:

| Efeito esperado                                      | Onde                                    | Indica                                                            |
| :--------------------------------------------------- | :-------------------------------------- | :---------------------------------------------------------------- |
| "Tempo Real Conectado" / "SSE Conectado"             | planilha / Sala do Capitão / competição | stream aberto antes do print                                      |
| "Última Escolha" visível                             | planilha                                | evento de pick recebido; o print sai em ≤ 3s (o destaque dura 5s) |
| "É A SUA VEZ DE ESCOLHER!" / "Aguardando escolha de" | Sala do Capitão                         | evento de avanço de turno                                         |
| "Campeão do Torneio"                                 | `/t/[slug]/bracket`                     | evento de fim de torneio                                          |

---

## 4. Lista Completa de Prints

Legenda: **R** = regenerado (mesmo nome do atual), **R*** = regenerado em **estado diferente** do print atual, **N** = novo.

| Arquivo                          | Tela (rota / aba)                          | Perfil    | Fase / estado                                                                                    | Enquadramento           | Seção do guia                                    |
| :------------------------------- | :----------------------------------------- | :-------- | :----------------------------------------------------------------------------------------------- | :---------------------- | :----------------------------------------------- |
| `01-inicio.png`                  | `/`                                        | visitante | A                                                                                                | topo                    | 1                                                |
| `02-visao-geral.png`             | `/t/[slug]`                                | visitante | A: times, capitães, ordem do draft                                                               | topo                    | 5 › Visão Geral                                  |
| `03-planilha-draft.png`          | `/t/[slug]/draft`                          | visitante | **B**: vez do time 2, cronômetro, "Última Escolha" do pick #10 em destaque, 10 slots preenchidos | topo                    | 5 › Planilha de Draft (**R***)                   |
| `04-grupos-playoffs.png`         | `/t/[slug]/bracket`                        | visitante | **C1**: classificação parcial (pts, V/D, kills), partidas com placar e 1 "Ao Vivo"               | topo                    | 5 › Grupos & Playoffs (**R***)                   |
| `05-bolao.png`                   | `/t/[slug]/predictions`                    | visitante | **C1**: jogos abertos com % de votos e ranking com pontos                                        | topo                    | 5 › Bolão & Ranking (**R***)                     |
| `06-login.png`                   | `/login`                                   | visitante | — (formulário vazio)                                                                             | topo                    | 6 › Como entrar                                  |
| `07-portal-jogador.png`          | `/portal`                                  | `m1`      | **C1**: DRAFTED, time, picks do time, próximos confrontos e resultados recentes                  | topo                    | 6 › Meu Portal (**R***)                          |
| `08-mock-draft.png`              | `/t/[slug]/mock-draft`                     | `m1`      | A: simulação salva carregada no tabuleiro                                                        | topo                    | 6 › Simular o draft                              |
| `09-chat-draft.png`              | `/t/[slug]/draft` + "Chat do Draft" aberto | `m2`      | **B**: 6 mensagens, campo de envio habilitado                                                    | painel do chat visível  | 6 › Conversar no chat (**R***)                   |
| `10-sala-capitao.png`            | `/t/[slug]/captain`                        | `cap_b`   | **B**: "É A SUA VEZ", cronômetro, "Draftar" habilitado, elenco com 2 jogadores                   | topo                    | 7 › Durante o draft (**R***)                     |
| `11-admin-campeonatos.png`       | `/admin`                                   | admin     | A                                                                                                | topo                    | 8.1                                              |
| `12-admin-painel-campeonato.png` | `/admin/t/[slug]` › Configurações & Fases  | admin     | A                                                                                                | topo                    | 8.2                                              |
| `13-admin-usuarios.png`          | `/admin/users`, busca = `docs_guia_<run>`  | admin     | A: só contas demo                                                                                | topo                    | 8.3                                              |
| `14-admin-jogadores.png`         | `/admin/players`, filtro = demo            | admin     | A: jogadores com roles/MMR, Steam pendente                                                       | topo                    | 8.4                                              |
| `15-admin-elenco-times.png`      | `/admin/t/[slug]` › Elenco & Times         | admin     | A: 6 times, pool completo                                                                        | topo                    | 8.2                                              |
| `16-admin-controle-draft.png`    | `/admin/t/[slug]` › Controle do Draft      | admin     | **B**: draft ativo, Pausar, Forçar Pick, "Desfazer Último Pick (#10)"                            | topo                    | 8.5 (**R***)                                     |
| `17-admin-partidas-playoffs.png` | `/admin/t/[slug]` › Partidas & Playoffs    | admin     | **C1**: jogos finalizados, 1 Ao Vivo, pendentes com formulário                                   | topo                    | 8.6 (**R***)                                     |
| `18-sala-capitao-aguardando.png` | `/t/[slug]/captain`                        | `cap_c`   | B: "Aguardando escolha de …", "Draftar" desabilitado, elenco com o pick #10                      | topo                    | 7 › Durante o draft (**N**)                      |
| `19-bolao-palpite.png`           | `/t/[slug]/predictions`                    | `m1`      | C1: voto próprio marcado num jogo aberto, jogo Ao Vivo travado                                   | topo                    | 6 › Dar seus palpites (**N**)                    |
| `20-mock-draft-ranking.png`      | `/t/[slug]/mock-draft`                     | visitante | C1 (draft concluído): ranking de acertos das 6 simulações                                        | rolar até o ranking     | 5 › Mock Draft e 6 › Simular o draft (**N**)     |
| `21-admin-avancar-playoffs.png`  | `/admin/t/[slug]` › Configurações & Fases  | admin     | C2: "Progresso 15 / 15", classificação final, "Avançar para Playoffs"                            | seção de fases          | 8.6 › Passagem para os playoffs (**N**)          |
| `22-playoffs-chaveamento.png`    | `/t/[slug]/bracket`                        | visitante | D: Upper/Lower preenchidos, 1 série Ao Vivo, Grande Final pendente                               | rolar até o chaveamento | 5 › Grupos & Playoffs e 4 (**N**)                |
| `23-campeao.png`                 | `/t/[slug]/bracket`                        | visitante | E: "Campeão do Torneio" e chaveamento completo                                                   | topo                    | 4 › Grande Final e 5 › Grupos & Playoffs (**N**) |

Total: **23 prints** (17 regenerados, 8 deles em estado novo, e 6 novos).

Ordem de captura dentro da Fase B, sensível ao tempo: **03** (≤ 3s após o evento do pick #10) → 10 → 18 → 09 → 16. Antes de cada uma, o script confirma que o pick atual ainda é o `#11`.

---

## 5. Fronteiras dos Agentes

**Implementador:** `backend-engineer`. A jornada é integração ponta a ponta sobre APIs, Server Actions, estado do draft e SSE, que é o domínio dele. O `frontend-engineer` só entra se faltar um seletor estável numa tela. Nesse caso, o backend-engineer reporta e o Orquestrador delega uma tarefa pontual. O preferido é usar role e texto, sem `data-testid` novo.

Ajustes de configuração (feitos pelo Orquestrador, tarefa T0):

1. `.claude/hooks/enforce-agent-paths.sh`, no bloco `backend-engineer)`, antes do `deny`:
   ```bash
   e2e/* | playwright*.config.ts) exit 0 ;;
   ```
   Atualizar também a mensagem do `deny` para listar `e2e/` e `playwright*.config.ts`.
2. `.claude/agents/backend-engineer.md`, em "Pode editar": acrescentar `e2e/**` (testes e2e e a jornada de prints) e `playwright*.config.ts`.
3. `package.json`: acrescentar `"docs:screens": "playwright test -c playwright.docs.config.ts"`. É um ajuste trivial de configuração feito pelo Orquestrador, para não abrir `package.json` a nenhum engenheiro.
4. Nenhum agente ganha `scripts/**` (a pasta não é usada).
5. Quando a branch do `docs-writer` for mesclada: ele **executa** `npm run docs:screens` via Bash (o hook não restringe Bash, e a saída cai em `docs/guia/img/`, que já é dele) e edita só `docs/guia/**`.
6. `qa-reviewer`: executa com `DOCS_SCREENS_OUT_DIR=/tmp/docs-screens-qa npm run docs:screens` para auditar sem alterar o repositório.

---

## 6. Impacto no Guia de Uso

Prints novos e onde entram em `docs/guia/guia-de-uso.md`:

| Print                            | Seção                                                  | Observação para o texto                                                                    |
| :------------------------------- | :----------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| `18-sala-capitao-aguardando.png` | 7 › Durante o draft                                    | logo após `10`: "quando não é a sua vez, o botão fica bloqueado e aparece de quem é a vez" |
| `19-bolao-palpite.png`           | 6 › Dar seus palpites (Bolão)                          | ilustra o voto marcado e o jogo travado ao ficar "Ao Vivo"                                 |
| `20-mock-draft-ranking.png`      | 5 › Mock Draft (hoje sem imagem) e 6 › Simular o draft | ranking de acertos após o draft oficial                                                    |
| `21-admin-avancar-playoffs.png`  | 8.6 › Passagem para os playoffs                        | classificação final e o botão "Avançar para Playoffs"                                      |
| `22-playoffs-chaveamento.png`    | 5 › Grupos & Playoffs                                  | depois de `04`: chaveamento Upper/Lower preenchido                                         |
| `23-campeao.png`                 | 4 (passo 5, Grande Final) e/ou 5 › Grupos & Playoffs   | destaque do campeão                                                                        |

Prints regenerados **em estado diferente** (o `docs-writer` deve revisar a legenda e o texto ao redor para não contradizer a imagem): `03`, `04`, `05`, `07`, `09`, `10`, `16`, `17`. Todos passam a mostrar o campeonato **em andamento**, como o texto já descreve. Os nomes dos times e jogadores dos prints passam a ser os do campeonato demo (`Tsurus Cup Demo`). Se o guia citar nomes do seed, eles devem ser ajustados.

**Responsável:** o `docs-writer`, depois da implementação do script (tarefa T3). Ele deve:

- rodar `npm run docs:screens` e conferir visualmente os 23 prints;
- referenciar os 6 prints novos nas seções acima, com texto alternativo descritivo;
- garantir que não haja prints órfãos nem links quebrados;
- acrescentar no guia, ou no README de docs, uma nota curta: "os prints são gerados por `npm run docs:screens`".

---

## 7. Plano de Execução

As tarefas são sequenciais (T1 depende de T0; T3 depende de T1). Não há tarefa de Frontend: nenhuma mudança de UI é necessária.

### T0 — Configuração (Orquestrador)

- Ajustes do §5 (hook, texto do `backend-engineer`, script no `package.json`).
- **Aceite:** o hook permite `e2e/**` e `playwright*.config.ts` ao `backend-engineer` e continua negando aos demais; `npm run docs:screens` existe.

### T1 — Backend: config, infraestrutura e fases A–B (`backend-engineer`)

- `playwright.docs.config.ts` (§1.2); `e2e/docs-screens/{manifest,fixtures,capture,cleanup}.ts`; validação de env obrigatória; pré-varredura, `afterAll` e asserção de zero resíduos (§1.4).
- Jornada: Fase A (criação via UI, atributos via API, contas, vínculos, mock drafts e os prints 01, 02, 06, 08, 11–15) e Fase B (picks #1–#9 forçados, chat, observador e capitães conectados, pick #10 pelo `cap_c`, prints 03, 10, 18, 09, 16 com a guarda do pick #11).
- **Aceite:**
  - `npm run test:e2e` continua sem executar a jornada (conferir com `npx playwright test --list`);
  - credenciais e senhas não aparecem no código nem no log;
  - uma falha provocada no meio (ex.: `throw` após a Fase A) deixa 0 campeonatos `docs-guia-%` e 0 usuários `docs_guia_%`, e nenhum PNG em `docs/guia/img/` é alterado;
  - o `tsurus-cup-01` fica intacto (contagens de times, jogadores, picks e partidas iguais antes e depois).

### T2 — Backend: fases C1–E e publicação (`backend-engineer`)

- Fechamento do draft (#11–#24), votos, placares e kills do fixture, Ao Vivo, avançar para playoffs, laço genérico pelas séries dos playoffs (sem nomes de slot fixos, já que N=6), prints 04, 05, 07, 17, 19, 20, 21, 22, 23, e a publicação atômica (§1.6).
- **Aceite:**
  - `npm run docs:screens` termina com código 0 e grava exatamente os 23 arquivos do manifesto, todos PNG 1400×900;
  - duas execuções seguidas produzem os mesmos estados e dados em cada print (diferenças só em cronômetro e horários);
  - um `console.error` injetado ou uma 5xx faz a execução falhar indicando o id do print;
  - `npm run lint` e `npm run typecheck` (ou `npm run build`) passam.

### T3 — Documentação (`docs-writer`), **após T1 e T2**

- Rodar o script, atualizar `docs/guia/guia-de-uso.md` conforme o §6 e commitar os PNGs regenerados.
- **Aceite:** checklist da skill `user-guide` (sem órfãos, sem links quebrados, legendas coerentes com os novos estados).

### T4 — QA (`qa-reviewer`)

- `npm run lint`, `npm run build`, `npm run test:e2e` (sem regressão) e `DOCS_SCREENS_OUT_DIR=/tmp/docs-screens-qa npm run docs:screens`.
- Inspeção visual dos 23 prints. Conferência de resíduos zero no banco e de que o `tsurus-cup-01` não foi alterado.
- **Aceite:** APROVADO sem pendências.
