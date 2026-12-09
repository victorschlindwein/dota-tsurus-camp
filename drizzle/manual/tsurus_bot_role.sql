-- =============================================================================
-- Spec 09 §3.4 — Role Postgres dedicada do bot de sala (`tsurus_bot`)
-- =============================================================================
--
-- NÃO é uma migration (o drizzle-kit só aplica os arquivos listados em
-- drizzle/meta/_journal.json). Role com senha não vai para o git nem para
-- migrations: este script é executado MANUALMENTE pelo admin no SQL Editor do
-- Neon, uma vez por banco (produção / preview), DEPOIS de aplicar a migration
-- 0006_bot_lobby.
--
-- Passo a passo:
--   1. Gere uma senha forte (ex.: `openssl rand -base64 32`).
--   2. Substitua <SENHA_FORTE> abaixo (não salve o arquivo com a senha).
--   3. Rode o script inteiro no SQL Editor do Neon (role dona do banco).
--   4. Monte a DATABASE_URL do bot com o host DIRETO (sem "-pooler"):
--        postgresql://tsurus_bot:<SENHA_FORTE>@<host-direto>/<banco>?sslmode=require
--      e configure-a só no Railway (variável do serviço do bot).
--
-- Contrato (resumo de §3.4):
--   match_games              UPDATE só das colunas "bot" e "bot/admin" + status,
--                            status_reason, version, updated_at. Sem INSERT/DELETE.
--   match_game_player_stats  INSERT/UPDATE/DELETE (fase 2).
--   match_game_commands      SELECT + UPDATE (consumed_at, result). Sem INSERT.
--   match_game_logs          INSERT (+ SELECT). Sem UPDATE/DELETE.
--   bot_accounts             SELECT + UPDATE (a restrição à própria linha
--                            `id = BOT_ACCOUNT_KEY` é garantida pelo código do bot;
--                            ver bloco opcional de RLS no fim).
--   matches, teams, tournaments, bot_player_steam   somente SELECT.
--   tournament_events, users, sessions, players e demais   nenhum acesso
--                            (a view bot_player_steam roda com os privilégios do
--                            dono e basta para ler a Steam efetiva).
-- =============================================================================

CREATE ROLE tsurus_bot WITH LOGIN PASSWORD '<SENHA_FORTE>';

GRANT CONNECT ON DATABASE neondb TO tsurus_bot; -- ajuste o nome do banco se não for "neondb"
GRANT USAGE ON SCHEMA public TO tsurus_bot;

-- Leitura do domínio (sem escrita).
GRANT SELECT ON TABLE matches, teams, tournaments, bot_player_steam TO tsurus_bot;

-- match_games: leitura total, escrita só nas colunas do bot.
GRANT SELECT ON TABLE match_games TO tsurus_bot;
GRANT UPDATE (
  status,
  status_reason,
  version,
  updated_at,
  bot_account_id,
  claim_attempt,
  roster_snapshot,
  lobby_id,
  lobby_name,
  lobby_password,
  lobby_members,
  pdg_team_a_at,
  pdg_team_b_at,
  countdown_ends_at,
  lobby_created_at,
  walkover_deadline_at,
  observation_continuous,
  observation_broken_reason,
  ready_at,
  launched_at,
  ended_at,
  no_show_alerted_at,
  dota_match_id,
  radiant_team_id,
  winner_team_id,
  is_walkover,
  radiant_win,
  duration_seconds,
  kills_team_a,
  kills_team_b,
  result_source,
  lobby_outcome,
  stats_status,
  stats_attempts,
  stats_next_attempt_at,
  stats_fetched_at,
  site_sync_pending,
  last_error_code,
  last_error_message
) ON TABLE match_games TO tsurus_bot;

-- Estatísticas por jogador (fase 2).
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE match_game_player_stats TO tsurus_bot;
GRANT USAGE ON SEQUENCE match_game_player_stats_id_seq TO tsurus_bot;

-- Comandos do admin: o bot só marca como consumidos.
GRANT SELECT ON TABLE match_game_commands TO tsurus_bot;
GRANT UPDATE (consumed_at, result) ON TABLE match_game_commands TO tsurus_bot;

-- Linha do tempo do jogo: só inserção.
GRANT SELECT, INSERT ON TABLE match_game_logs TO tsurus_bot;
GRANT USAGE ON SEQUENCE match_game_logs_id_seq TO tsurus_bot;

-- Conta do bot: lease, heartbeat, estado.
GRANT SELECT ON TABLE bot_accounts TO tsurus_bot;
GRANT UPDATE (
  steam_id64,
  persona_name,
  state,
  current_game_id,
  lease_owner,
  lease_expires_at,
  last_heartbeat_at,
  bot_version,
  updated_at
) ON TABLE bot_accounts TO tsurus_bot;

-- -----------------------------------------------------------------------------
-- Opcional: restringir o UPDATE de bot_accounts à linha 'main' via RLS.
-- (RLS afeta só roles sem BYPASSRLS; a role do site continua sem restrição
--  porque é dona da tabela.)
-- -----------------------------------------------------------------------------
-- ALTER TABLE bot_accounts ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY bot_accounts_select ON bot_accounts FOR SELECT TO tsurus_bot USING (true);
-- CREATE POLICY bot_accounts_own_row ON bot_accounts FOR UPDATE TO tsurus_bot
--   USING (id = 'main') WITH CHECK (id = 'main');

-- -----------------------------------------------------------------------------
-- Para revogar tudo (ex.: rotação completa da role):
-- -----------------------------------------------------------------------------
-- REASSIGN OWNED BY tsurus_bot TO <role_dona>; DROP OWNED BY tsurus_bot; DROP ROLE tsurus_bot;
