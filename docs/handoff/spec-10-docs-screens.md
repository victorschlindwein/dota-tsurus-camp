# Handoff — Spec 10 (`npm run docs:screens`)

> Nota de continuação, criada em 2026-12-06, ao pausar o trabalho no Codespace. **Apague este arquivo no commit que concluir a Spec 10.**

## Onde paramos

- **Branch:** `feat/guide-screenshot-journey` (PR em rascunho para `develop`)
- **Spec aprovada:** `docs/specs/10-captura-prints-guia-de-uso.md`
- **T0 (configuração):** ✅ concluída. O hook libera `e2e/**` e `playwright*.config.ts` para o `backend-engineer`, e o `package.json` já tem o script `docs:screens`.
- **T1/T2 (script):** ⚠️ código completo, mas **nunca terminou uma execução**.
  - Fase A (pré-draft): ✅ passa e gera 9 prints (`01, 02, 06, 08, 11, 12, 13, 14, 15`).
  - Fase B (draft ao vivo): ⚠️ passa até os picks #1–#9 e o chat. Falha no pick #10 + print 03 com **"Target crashed"**.
  - Fases C1, C2, D, E e a publicação: código escrito (passa lint, typecheck e build), mas **nunca executado**.
- **T3 (`docs-writer`, texto do guia) e T4 (`qa-reviewer`):** ⏳ pendentes.
- `docs/guia/img/` **não foi alterado** (continuam os 17 prints originais).

## Causa do bloqueio: memória do ambiente, não bug

O Chrome headless trava por falta de memória no Codespace de 8 GB, que tinha cerca de 1,9 GB livres. O problema foi reproduzido **fora do script**: 6 abas carregando páginas simples já derrubam o renderer, e com 1 a 3 abas funciona. O pick #10 mantém 3 abas abertas ao mesmo tempo (admin, observador e capitão).

**Requisito para continuar:** cerca de **2,5 GB de RAM livre ou mais** durante a execução (feche navegadores e IDEs pesados).

## Como retomar em ambiente local

1. **Pré-requisitos:**
   - Node 24 e `npm ci`;
   - **Google Chrome estável**. O config usa `/usr/bin/google-chrome` se existir; caso contrário, rode `npx playwright install chromium`.
2. **`.env.local`** (não versionado), apontando para o banco de **develop**:
   - `vercel link` e depois `vercel env pull .env.local --environment=preview --git-branch=develop`, **ou** copie as variáveis manualmente. O `env pull` padrão puxa o ambiente _Development_, que tinha uma connection string antiga.
   - Variáveis necessárias: `DATABASE_URL` (develop), `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` (a senha real do admin do banco de develop) e `SESSION_SECRET`.
   - ⚠️ Se a senha do Neon tiver sido rotacionada, use a string nova.
3. **Validar o ambiente:** `npm run lint`, `npm run build`, `npm test` (105 testes).
4. **Rodar a jornada sem tocar no guia:**
   ```bash
   DOCS_SCREENS_OUT_DIR=/tmp/docs-screens-dev npm run docs:screens
   ```
   Ajuste as fases C1–E até o comando terminar com código 0 e gerar os 23 prints do manifesto. Com memória sobrando, pode aumentar `MAX_CRASH_RETRIES` em `e2e/docs-screens/resilience.ts` (hoje 6) ou mantê-lo como rede de segurança.
5. **Execução oficial:** `npm run docs:screens`, sem `DOCS_SCREENS_OUT_DIR`. Ela grava em `docs/guia/img/`.
6. **T3:** atualizar o texto do guia para os 6 prints novos (`18`–`23`) e os 8 que mudaram de estado. A spec, na seção "Impacto no Guia de Uso", mapeia cada um. Siga a skill `.claude/skills/user-guide`.
7. **T4:** `qa-reviewer`, incluindo `npm run test:e2e` (não rodou nesta sessão por causa dos crashes).
8. Apagar este arquivo, tirar o PR de rascunho e pedir revisão.

## Segurança do banco (já implementada; manter)

- O script só cria e apaga dados com o prefixo `docs-guia-` (torneio) ou `docs_guia_` (usuários). Ele apaga sobras antes de começar, limpa no `afterAll` mesmo em falha e confirma no final que não sobrou nada.
- O torneio do seed `tsurus-cup-01` nunca é lido para escrita nem alterado. Estado em 2026-12-06: `DRAFT_PENDING`, 6 times, 36 jogadores, 37 usuários.
- Para conferir sobras:
  ```sql
  select count(*) from tournaments where slug like 'docs-guia-%';
  select count(*) from users where username like 'docs_guia_%';
  ```

## Desvios da spec (já aplicados no código)

1. **Mock draft:** foram usadas 1/3/5/7/9/11 trocas, gerando 22/18/14/10/6/2 acertos. Os números da spec (0/3/6/9/12/16) produziam empates.
2. **Ordem dos prints da fase B:** 03 → 18 → 10 → 09 → 16, para manter no máximo 3 abas abertas.
3. **Marcadores de "tela pronta"** ajustados para textos reais. Exemplos: `Gerenciamento de Usuários` e `Placar ao Vivo (SSE)`.
4. **Config:** `actionTimeout` de 30s, `navigationTimeout` de 60s e `--disable-dev-shm-usage`.

## Comportamentos da aplicação descobertos

- "Desfazer Último Pick" com o draft em andamento deixa o draft **pausado**. O script retoma o draft depois disso.
- A busca de `/admin/users` tem role `searchbox`.
- Os campos Pts e Kills dos cards de partida são acessíveis por `getByLabel("Pts")` e `getByLabel("Kills")`.

## Outras pendências do projeto (fora da Spec 10)

- Mesclar os PRs **#17** (prints só no release) e **#18** (quality gate de ESLint e Prettier).
- Depois do #18: no GitHub, marcar as verificações `ESLint` e `Prettier` como **obrigatórias** em `develop` e `main` (_Settings → Branches/Rulesets_).
- **Release `develop` → `main`:** leva a correção da Steam (#16) e o novo fluxo de documentação. Não há migrations novas desde a `0005`, que já foi aplicada em produção. Seguir a seção "Fluxo de Release" do `CLAUDE.md`, depois que o #17 for mesclado.
- **Rotacionar a senha do Neon:** develop e produção usam o mesmo usuário `neondb_owner` e a mesma senha. Depois de rotacionar, atualize a Vercel (Production e Preview) e o `.env.local`.
- Opcional: configurar `STEAM_WEB_API_KEY` na Vercel. Não é necessário depois do #16.
- Ideia para o futuro: rodar `docs:screens` agendado no GitHub Actions, com os secrets do banco de develop e do admin.
