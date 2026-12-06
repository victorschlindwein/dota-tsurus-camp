# Spec 06 — Chat ao Vivo na Página do Draft

## Objetivo

Adicionar um widget de chat em tempo real na página do Snake Draft exclusivo para usuários autenticados, aproveitando a infraestrutura existente de Neon Postgres + Upstash Redis/SSE.

## Banco de Dados (`src/server/db/schema.ts` + migration)

Tabela `draft_chat_messages`:

- `id`: `serial` primary key
- `tournamentId`: `integer` FK -> `tournaments.id` (`onDelete: cascade`)
- `userId`: `integer` FK -> `users.id` (`onDelete: cascade`)
- `content`: `text` not null (1 a 280 caracteres)
- `createdAt`: `timestamp` defaultNow not null

## Requisitos Funcionais

1. **API & Autorização:**
   - `GET /api/tournaments/[slug]/draft/chat`: retorna as últimas 50 mensagens ordenadas cronologicamente com dados básicos do autor (nome, role, avatar Steam se houver).
   - `POST /api/tournaments/[slug]/draft/chat`: exige `requireAuth()`, sanitiza texto (trim, 1..280 chars), aplica rate limit simples (máx. 1 msg a cada 2s por usuário via Redis ou timestamp da última mensagem), persiste no Postgres e publica evento `DRAFT_CHAT_MESSAGE` no canal Redis/SSE do torneio.
2. **Interface (`src/features/draft/components/draft-live-chat.tsx`):**
   - Widget lateral/flutuante recolhível estilo live stream.
   - Visitantes não autenticados podem ler o histórico em tempo real, mas veem CTA "Faça login para comentar" no lugar do input.
   - Auto-scroll inteligente quando o usuário está no final da lista.
