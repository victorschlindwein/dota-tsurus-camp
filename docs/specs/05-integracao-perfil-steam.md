# Spec 05 — Integração de Perfil Steam (Avatar, Nickname e Medalha)

## Objetivo

Permitir que usuários e jogadores vinculem seu identificador Steam (`SteamID64`, URL de perfil ou `AccountID`), buscando automaticamente nome, avatar e medalha ranqueada oficial do Dota 2.

## Variável de Ambiente

- `STEAM_WEB_API_KEY` (opcional com fallback gracioso para OpenDota caso ausente).

## Banco de Dados (`src/server/db/schema.ts` + migration)

Adicionar na tabela `users` (e/ou `players`):

- `steamId64`: `text` (`unique`, nullable)
- `steamPersonaName`: `text` (nullable)
- `steamAvatarUrl`: `text` (nullable)
- `dotaRankTier`: `integer` (nullable — padrão OpenDota, ex: `53` = Legend 3, `80` = Immortal)
- `steamSyncedAt`: `timestamp` (nullable)

## Requisitos Funcionais

1. **Normalização:** Converter entradas (`76561198...`, `steamcommunity.com/profiles/...`, `steamcommunity.com/id/...` via `ISteamUser/ResolveVanityURL`) para `SteamID64` e `AccountID` 32-bit (`steamid`).
   - _Atualização — correção de resolução de vanity URL:_ a resolução de `/id/<vanity>` segue a cadeia definida na Spec 05b, seção 3.2 (`ISteamUser/ResolveVanityURL` quando houver `STEAM_WEB_API_KEY` -> Steam Community XML público `https://steamcommunity.com/id/<vanity>/?xml=1` -> OpenDota `/search` apenas em `UPSTREAM_UNAVAILABLE`), funcionando também sem key.
2. **Coleta Oficial & Cache:**
   - Buscar perfil via Steam Web API (`GetPlayerSummaries`) quando `STEAM_WEB_API_KEY` estiver configurada.
   - Buscar medalha (`rank_tier`) e fallback de nome/avatar via OpenDota API (`GET https://api.opendota.com/api/players/{accountId}`) com timeout de 5s.
   - Persistir no banco (cache de 24h com botão "Atualizar dados Steam").
3. **Endpoints & UI:**
   - `POST /api/profile/steam`: valida sessão (`requireAuth`), resolve o ID, busca dados e salva no usuário logado.
   - Exibir avatar e badge da medalha Dota 2 nos cards de jogadores, cabeçalho logado e listas de times.
