# AGENTS.md — Contratos Técnicos (`dota-tsurus-camp`)

## Objetivo do Projeto

Sistema web para gerenciar times, jogadores, jogos, chaveamento e draft ao vivo com visualização pública em tempo real dos campeonatos de Dota 2 do Tsurus Brusque.

## Stack e Arquitetura Alvo

- **Framework:** Next.js utilizando **App Router** (`src/app/`) e **TypeScript** estrito (migrar a estrutura inicial de `pages/` para `src/app/` na primeira entrega).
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
