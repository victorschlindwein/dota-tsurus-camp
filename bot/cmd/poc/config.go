package main

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/paralin/go-steam/protocol/steamlang"
	"github.com/paralin/go-steam/steamid"
)

// steamID64Base is the SteamID64 of account id 0 in the public universe.
const steamID64Base = 76561197960265728

// defaultServerRegionBrazil is the Dota 2 server region id used for Brazil in
// the client's region list. Fase 0 checklist item 8 confirms it in the client.
const defaultServerRegionBrazil = 10

// config holds the PoC settings. Secret fields must never be logged.
type config struct {
	Username     string
	Password     string // secret
	SharedSecret string // secret
	RefreshToken string // secret

	InviteIDs []steamid.SteamId

	ServerRegion  uint32
	LobbyName     string
	LobbyPassword string // secret
	RequireSides  bool

	OpenDotaKey string // secret
	SteamWebKey string // secret

	OutcomeTimeout time.Duration
	StatsTimeout   time.Duration
	StatsInterval  time.Duration

	LogLevel string
}

func envStr(key string) string { return strings.TrimSpace(os.Getenv(key)) }

func envDuration(key string, def time.Duration) (time.Duration, error) {
	v := envStr(key)
	if v == "" {
		return def, nil
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return 0, fmt.Errorf("%s: duração inválida (use ex.: 90m, 2h)", key)
	}
	return d, nil
}

func envBool(key string, def bool) (bool, error) {
	v := envStr(key)
	if v == "" {
		return def, nil
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return false, fmt.Errorf("%s: use true ou false", key)
	}
	return b, nil
}

// parseSteamID accepts a SteamID64 (7656...) or a 32-bit account id.
func parseSteamID(raw string) (steamid.SteamId, error) {
	raw = strings.TrimSpace(raw)
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("steam id %q não é numérico", raw)
	}
	if n >= steamID64Base {
		return steamid.SteamId(n), nil
	}
	if n == 0 || n > 0xFFFFFFFF {
		return 0, fmt.Errorf("steam id %q inválido", raw)
	}
	return steamid.NewIdAdv(uint32(n), 1, int32(steamlang.EUniverse_Public), steamlang.EAccountType_Individual), nil
}

// loadConfig reads the environment. needLobby=false is used by -lookup and
// -get-token, which do not create a lobby.
func loadConfig(needLobby bool) (*config, error) {
	c := &config{
		Username:      envStr("STEAM_BOT_USERNAME"),
		Password:      os.Getenv("STEAM_BOT_PASSWORD"),
		SharedSecret:  envStr("STEAM_BOT_SHARED_SECRET"),
		RefreshToken:  envStr("STEAM_BOT_REFRESH_TOKEN"),
		LobbyName:     envStr("POC_LOBBY_NAME"),
		LobbyPassword: envStr("POC_LOBBY_PASSWORD"),
		OpenDotaKey:   envStr("OPENDOTA_API_KEY"),
		SteamWebKey:   envStr("STEAM_WEB_API_KEY"),
		LogLevel:      envStr("LOG_LEVEL"),
		ServerRegion:  defaultServerRegionBrazil,
	}
	var errs []error

	if v := envStr("BOT_DEFAULT_SERVER_REGION"); v != "" {
		n, err := strconv.ParseUint(v, 10, 32)
		if err != nil {
			errs = append(errs, errors.New("BOT_DEFAULT_SERVER_REGION: número inválido"))
		}
		c.ServerRegion = uint32(n)
	}
	if c.LobbyName == "" {
		c.LobbyName = "Tsurus Camp · PoC · Jogo 1"
	}

	var err error
	if c.RequireSides, err = envBool("POC_REQUIRE_SIDES", true); err != nil {
		errs = append(errs, err)
	}
	if c.OutcomeTimeout, err = envDuration("POC_OUTCOME_TIMEOUT", 3*time.Hour); err != nil {
		errs = append(errs, err)
	}
	if c.StatsTimeout, err = envDuration("POC_STATS_TIMEOUT", 30*time.Minute); err != nil {
		errs = append(errs, err)
	}
	if c.StatsInterval, err = envDuration("POC_STATS_INTERVAL", time.Minute); err != nil {
		errs = append(errs, err)
	}

	if needLobby {
		if c.Username == "" {
			errs = append(errs, errors.New("STEAM_BOT_USERNAME é obrigatório"))
		}
		if c.RefreshToken == "" && c.Password == "" {
			errs = append(errs, errors.New("defina STEAM_BOT_REFRESH_TOKEN ou STEAM_BOT_PASSWORD"))
		}
		raw := envStr("POC_INVITE_STEAM_IDS")
		for _, part := range strings.Split(raw, ",") {
			if strings.TrimSpace(part) == "" {
				continue
			}
			id, err := parseSteamID(part)
			if err != nil {
				errs = append(errs, fmt.Errorf("POC_INVITE_STEAM_IDS: %w", err))
				continue
			}
			c.InviteIDs = append(c.InviteIDs, id)
		}
		if len(c.InviteIDs) < 1 || len(c.InviteIDs) > 2 {
			errs = append(errs, errors.New("POC_INVITE_STEAM_IDS deve ter 1 ou 2 Steam IDs separados por vírgula (2 para o teste 1v1)"))
		}
		if c.LobbyPassword != "" && len(c.LobbyPassword) > 32 {
			errs = append(errs, errors.New("POC_LOBBY_PASSWORD muito longa"))
		}
	}
	return c, errors.Join(errs...)
}

// hasSteamCredentials reports whether a Steam login can be attempted.
func (c *config) hasSteamCredentials() bool {
	return c.Username != "" && (c.RefreshToken != "" || c.Password != "")
}

// loginStrategy names the strategy without revealing any secret.
func (c *config) loginStrategy() string {
	switch {
	case c.RefreshToken != "":
		return "refresh_token"
	case c.SharedSecret != "":
		return "password_totp"
	default:
		return "password_interactive"
	}
}
