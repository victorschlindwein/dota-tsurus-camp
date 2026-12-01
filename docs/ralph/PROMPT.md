Você está operando em modo **Ralph Loop** no repositório `dota-tsurus-camp` (branch `feat/ralph-specs-04-08`).

## Protocolo Obrigatório por Iteração

1. Leia `docs/ralph/prd.json` e `docs/ralph/progress.txt`.
2. Selecione a **primeira** task com `"passes": false`. Se todas estiverem `"passes": true`, encerre e apresente o resumo final.
3. Leia o arquivo de Spec indicado no campo `"spec"` da task selecionada.
4. Implemente **apenas** o escopo dessa única task, respeitando o padrão Drizzle ORM (Neon Postgres), Next.js App Router, sessão (`src/server/auth/session.ts`) e Upstash Redis/SSE existentes.
   - Sempre que alterar `src/server/db/schema.ts`, gere a migration Drizzle (`npm run db:generate` ou `npx drizzle-kit generate`) e aplique no banco de desenvolvimento (`npx drizzle-kit push` / migrate) para manter o Neon `preview-dev` sincronizado.
5. Execute o Gate de Qualidade completo:
   `npm run typecheck && npm run lint && npm run test`
   - Se algum comando falhar, corrija e rode o gate novamente (máximo 3 tentativas na mesma task). Se persistir o erro após 3 tentativas, registre a falha detalhada em `docs/ralph/progress.txt`, reverta mudanças não commitadas (`git checkout -- .`) e **pare imediatamente** solicitando intervenção.
6. Com o gate verde:
   - Atualize `"passes": true` apenas para essa task em `docs/ralph/prd.json`.
   - Adicione uma linha objetiva em `docs/ralph/progress.txt` com `[ID] - resumo do que foi feito`.
   - Faça um commit git limpo: `feat(spec-XX): <título da task>`.
7. Avance imediatamente para a próxima task `"passes": false` até zerar `docs/ralph/prd.json`.
