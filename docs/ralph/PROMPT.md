Leia docs/ralph/prd.json e execute o Ralph Loop para as Specs 04, 05 e 06 (tasks SPEC04-01 até SPEC06-02) seguindo este fluxo por Spec:

1. Para cada Spec (04, depois 05, depois 06):
   a) Crie uma branch limpa a partir de `develop` (ex: `feat/spec-04-multifiltro`, `feat/spec-05-perfil-steam`, `feat/spec-06-chat-draft`).
   b) Execute as tasks dessa Spec em `docs/ralph/prd.json` uma por vez, lendo a Spec correspondente em `docs/specs/`.
   c) Se alterar `src/server/db/schema.ts`, gere a migration Drizzle e aplique no banco de dev (`.env.local`).
   d) Gate obrigatório após cada task: `npm run typecheck && npm run lint && npm run test`. Se falhar 3 vezes na mesma task, registre o erro em `docs/ralph/progress.txt`, reverta arquivos não commitados e pare imediatamente.
   e) Com o gate verde, marque `"passes": true` em `docs/ralph/prd.json`, registre o resumo em `docs/ralph/progress.txt` e faça commit isolado da task.
2. Ao concluir TODAS as tasks da Spec atual:
   a) Rode `npm run build` para garantir que o build de produção da Vercel não quebre.
   b) Faça `git push -u origin <branch-da-spec>` e abra um Pull Request contra `develop` usando `gh pr create --base develop --title "<título da spec>" --body "<resumo técnico e checklist de validação>"` (NÃO faça merge do PR).
   c) Retorne para `develop` antes de iniciar a próxima Spec.

Pare após abrir o PR da Spec 06 e apresente os links dos 3 PRs criados.
