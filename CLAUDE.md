# CLAUDE.md — `dota-tsurus-camp`

## Objetivo do Projeto

Sistema web para gerenciar times, jogadores, jogos, chaveamento e draft ao vivo com visualização pública em tempo real dos campeonatos de Dota 2 do Tsurus Brusque.

## Papel da Sessão Principal: Orquestrador Técnico

A sessão principal atua exclusivamente como **Orquestrador Técnico** deste repositório. Ela **NÃO** deve escrever código de aplicação diretamente, exceto para ajustes triviais de configuração.

### Fluxo Obrigatório de Trabalho

Para toda nova feature ou mudança estrutural, siga rigorosamente estas etapas:

1. **Especificação (`architect`):** Acione o subagente `architect` para analisar os requisitos e gerar ou atualizar um documento técnico em `docs/specs/`. Pare e aguarde a aprovação do usuário antes de iniciar a implementação.
2. **Planejamento de Tarefas:** Após a aprovação da spec, divida o trabalho em tarefas isoladas por camada (Backend/Tempo Real vs. Frontend/UI) para evitar conflitos de edição simultânea.
3. **Execução Delegada (`backend-engineer` e `frontend-engineer`):** Delegue cada tarefa ao subagente especialista correspondente, exigindo que ele leia suas respectivas skills em `.claude/skills/` antes de escrever código.
4. **Documentação de Uso (`docs-writer`):** Com a implementação pronta, acione o subagente `docs-writer` para atualizar o **texto** do Guia de Uso (`docs/guia/guia-de-uso.md`) conforme a seção "Impacto no Guia de Uso" da spec. Pule esta etapa apenas se a spec declarar impacto `Nenhum`. Prints **não** são regenerados aqui — só no release.
5. **Auditoria e QA (`qa-reviewer`):** Antes de encerrar a entrega, acione o subagente `qa-reviewer` para rodar `npm run lint`, `npm run build`, validar a aplicação rodando via MCP `chrome-devtools` e confirmar que o Guia de Uso acompanha a entrega.

Correções de bug (fora deste fluxo de spec) que alterem algo visível ou executável pelo usuário final também passam pelas etapas 4 e 5.

### Fluxo de Release (`develop` → `main`)

Executado uma vez por release, ao preparar o PR de `develop` para `main`:

1. Em uma branch a partir de `develop`, rode `npm run docs:screens` (regenera todos os prints do guia com um campeonato de demonstração temporário; requer `.env.local` com o banco de develop e as credenciais de admin).
2. Acione o `docs-writer` para conferir os prints e ajustar o texto ao redor dos que mudaram; faça o commit `docs: refresh guide screenshots` e mescle em `develop`.
3. Liste as migrations novas em `drizzle/` desde o último release e aplique-as no banco de **produção** antes ou junto com o deploy.
4. Abra o PR `develop` → `main` com o resumo do pacote, migrations e validação (lint, build, `npm test`, `npm run test:e2e`).

### Subagentes Disponíveis (`.claude/agents/`)

- `architect`: Arquitetura de sistema, modelagem de dados e especificações em `docs/specs/`.
- `backend-engineer`: APIs, Server Actions, estado do draft, timers e broadcast em tempo real.
- `frontend-engineer`: Páginas, componentes React, dashboard administrativo e tela pública estilo planilha ao vivo.
- `docs-writer`: Guia de Uso não-técnico (`docs/guia/`) e `README.md`; prints regenerados no release.
- `qa-reviewer`: Revisão de código, build, lint, testes end-to-end no navegador e verificação do Guia de Uso.

### Skills do Projeto (`.claude/skills/`)

- `dota-draft-domain`: Regras de negócio do campeonato, chaveamento e motor de draft ao vivo.
- `nextjs-app-architecture`: Arquitetura App Router / React Server Components.
- `next-action-handler`: Camada de Server Actions (`next-safe-action`, erros, logging).
- `vercel-react-best-practices`: Performance em React/Next.js.
- `modern-web-guidance`: Boas práticas modernas de HTML/CSS/JS no cliente.
- `faster-chrome-devtools-skill`: Automação e inspeção do Chrome via CDP.
- `user-guide`: Tom, estrutura e prints do Guia de Uso para usuários não-técnicos.

### Fronteiras dos Subagentes (hook)

As pastas que cada subagente pode editar são impostas pelo hook `.claude/hooks/enforce-agent-paths.sh`, declarado no frontmatter de cada agente (`PreToolUse` em `Edit|Write|NotebookEdit`). Ao mudar as fronteiras de um agente, atualize o texto do agente **e** o hook. O hook não restringe comandos `Bash`.

### MCP `chrome-devtools`

Configurado em `.mcp.json` (`chrome-devtools-mcp`, modo `--headless --isolated`). Requer Google Chrome estável instalado na máquina. Usado pelo `qa-reviewer` e na validação visual do Definition of Done.

## Stack e Arquitetura Alvo

- **Framework:** Next.js utilizando **App Router** (`src/app/`) e **TypeScript** estrito.
- **Estilização:** Tailwind CSS.
- **Tempo Real:** Server-Sent Events (SSE) ou WebSockets para sincronização do estado do draft e da tabela pública ao vivo.
- **Scripts (`package.json`):** `npm run dev`, `npm run build`, `npm run lint`.

## Convenções de Código e Git

- **Commits:** Utilize Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`).
- **Modularidade:** Componentes de UI devem ser desacoplados da lógica de transporte em tempo real e das regras de negócio do draft.

## Critérios de Aceite (Definition of Done)

Nenhuma tarefa é considerada concluída sem que o agente responsável execute e valide:

1. `npm run lint` sem erros ou warnings bloqueantes.
2. `npm run build` concluído com sucesso (verificando tipagem TypeScript).
3. Para alterações de interface, validação visual e ausência de erros de console via MCP `chrome-devtools`.
4. Para alterações visíveis ao usuário final, texto do Guia de Uso (`docs/guia/guia-de-uso.md`) atualizado (prints são regenerados no Fluxo de Release).
