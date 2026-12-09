package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"

	gcm "github.com/paralin/go-dota2/protocol"
)

// errNotFound means the source does not have the match (yet).
var errNotFound = errors.New("partida ainda não encontrada")

// matchSummary is the common shape logged for every source.
type matchSummary struct {
	Source       string          `json:"source"`
	MatchID      uint64          `json:"matchId"`
	RadiantWin   *bool           `json:"radiantWin"`
	RadiantScore *int            `json:"radiantScore"`
	DireScore    *int            `json:"direScore"`
	DurationSec  *int            `json:"durationSec"`
	LobbyType    *int            `json:"lobbyType,omitempty"`
	GameMode     *int            `json:"gameMode,omitempty"`
	Outcome      string          `json:"outcome,omitempty"`
	Players      []playerSummary `json:"players"`
}

type playerSummary struct {
	AccountID  uint32 `json:"accountId"`
	PlayerSlot uint32 `json:"playerSlot"`
	IsDire     bool   `json:"isDire"`
	HeroID     int32  `json:"heroId"`
	Kills      int32  `json:"kills"`
	Deaths     int32  `json:"deaths"`
	Assists    int32  `json:"assists"`
}

// gcLookupFunc fetches match details through the Dota GC (nil disables it).
type gcLookupFunc func(ctx context.Context, matchID uint64) (*gcm.CMsgGCMatchDetailsResponse, error)

var httpClient = &http.Client{Timeout: 20 * time.Second}

// scrubURLError strips the request URL (which may contain an API key) from
// net/http errors before they reach the log.
func scrubURLError(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		return fmt.Errorf("%s: %w", ue.Op, ue.Err)
	}
	return err
}

func getJSON(ctx context.Context, method, rawURL string, out any) (int, error) {
	req, err := http.NewRequestWithContext(ctx, method, rawURL, nil)
	if err != nil {
		return 0, errors.New("montar requisição falhou")
	}
	req.Header.Set("User-Agent", "tsurus-bot-poc")
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return 0, scrubURLError(err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return resp.StatusCode, scrubURLError(err)
	}
	if resp.StatusCode == http.StatusNotFound {
		return resp.StatusCode, errNotFound
	}
	if resp.StatusCode >= 300 {
		return resp.StatusCode, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	if out != nil {
		if err := json.Unmarshal(body, out); err != nil {
			return resp.StatusCode, fmt.Errorf("JSON inválido: %w", err)
		}
	}
	return resp.StatusCode, nil
}

type openDotaMatch struct {
	MatchID      uint64 `json:"match_id"`
	RadiantWin   *bool  `json:"radiant_win"`
	RadiantScore *int   `json:"radiant_score"`
	DireScore    *int   `json:"dire_score"`
	Duration     *int   `json:"duration"`
	LobbyType    *int   `json:"lobby_type"`
	GameMode     *int   `json:"game_mode"`
	Error        string `json:"error"`
	Players      []struct {
		AccountID  *uint32 `json:"account_id"`
		PlayerSlot uint32  `json:"player_slot"`
		HeroID     int32   `json:"hero_id"`
		Kills      int32   `json:"kills"`
		Deaths     int32   `json:"deaths"`
		Assists    int32   `json:"assists"`
	} `json:"players"`
}

func withKey(base string, key, keyParam string) string {
	if key == "" {
		return base
	}
	return base + "?" + keyParam + "=" + url.QueryEscape(key)
}

func fetchOpenDota(ctx context.Context, matchID uint64, apiKey string) (*matchSummary, error) {
	var m openDotaMatch
	u := withKey("https://api.opendota.com/api/matches/"+strconv.FormatUint(matchID, 10), apiKey, "api_key")
	if _, err := getJSON(ctx, http.MethodGet, u, &m); err != nil {
		return nil, err
	}
	if m.Error != "" || m.MatchID == 0 {
		return nil, errNotFound
	}
	s := &matchSummary{Source: "opendota", MatchID: m.MatchID, RadiantWin: m.RadiantWin, RadiantScore: m.RadiantScore,
		DireScore: m.DireScore, DurationSec: m.Duration, LobbyType: m.LobbyType, GameMode: m.GameMode}
	for _, p := range m.Players {
		var acc uint32
		if p.AccountID != nil {
			acc = *p.AccountID
		}
		s.Players = append(s.Players, playerSummary{AccountID: acc, PlayerSlot: p.PlayerSlot, IsDire: p.PlayerSlot&128 != 0,
			HeroID: p.HeroID, Kills: p.Kills, Deaths: p.Deaths, Assists: p.Assists})
	}
	return s, nil
}

// requestOpenDotaParse asks OpenDota to fetch/parse the match (POST /request).
func requestOpenDotaParse(ctx context.Context, matchID uint64, apiKey string) error {
	u := withKey("https://api.opendota.com/api/request/"+strconv.FormatUint(matchID, 10), apiKey, "api_key")
	_, err := getJSON(ctx, http.MethodPost, u, nil)
	return err
}

type steamMatchDetails struct {
	Result struct {
		Error        string `json:"error"`
		MatchID      uint64 `json:"match_id"`
		RadiantWin   *bool  `json:"radiant_win"`
		RadiantScore *int   `json:"radiant_score"`
		DireScore    *int   `json:"dire_score"`
		Duration     *int   `json:"duration"`
		LobbyType    *int   `json:"lobby_type"`
		GameMode     *int   `json:"game_mode"`
		Players      []struct {
			AccountID  uint32 `json:"account_id"`
			PlayerSlot uint32 `json:"player_slot"`
			HeroID     int32  `json:"hero_id"`
			Kills      int32  `json:"kills"`
			Deaths     int32  `json:"deaths"`
			Assists    int32  `json:"assists"`
		} `json:"players"`
	} `json:"result"`
}

func fetchSteamWebAPI(ctx context.Context, matchID uint64, apiKey string) (*matchSummary, error) {
	var m steamMatchDetails
	u := "https://api.steampowered.com/IDOTA2Match_570/GetMatchDetails/v1/?match_id=" +
		strconv.FormatUint(matchID, 10) + "&key=" + url.QueryEscape(apiKey)
	if _, err := getJSON(ctx, http.MethodGet, u, &m); err != nil {
		return nil, err
	}
	r := m.Result
	if r.Error != "" || r.MatchID == 0 {
		return nil, errNotFound
	}
	s := &matchSummary{Source: "steam_web_api", MatchID: r.MatchID, RadiantWin: r.RadiantWin, RadiantScore: r.RadiantScore,
		DireScore: r.DireScore, DurationSec: r.Duration, LobbyType: r.LobbyType, GameMode: r.GameMode}
	for _, p := range r.Players {
		s.Players = append(s.Players, playerSummary{AccountID: p.AccountID, PlayerSlot: p.PlayerSlot, IsDire: p.PlayerSlot&128 != 0,
			HeroID: p.HeroID, Kills: p.Kills, Deaths: p.Deaths, Assists: p.Assists})
	}
	return s, nil
}

func fetchGC(ctx context.Context, matchID uint64, fn gcLookupFunc) (*matchSummary, error) {
	reqCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	resp, err := fn(reqCtx, matchID)
	if err != nil {
		return nil, err
	}
	m := resp.GetMatch()
	if m == nil || m.GetMatchId() == 0 {
		return nil, fmt.Errorf("%w (result=%d)", errNotFound, resp.GetResult())
	}
	outcome := m.GetMatchOutcome()
	var radiantWin *bool
	switch outcome {
	case gcm.EMatchOutcome_k_EMatchOutcome_RadVictory:
		radiantWin = new(true)
	case gcm.EMatchOutcome_k_EMatchOutcome_DireVictory:
		radiantWin = new(false)
	}
	rs, ds, dur := int(m.GetRadiantTeamScore()), int(m.GetDireTeamScore()), int(m.GetDuration())
	lt, gmode := int(m.GetLobbyType()), int(m.GetGameMode())
	s := &matchSummary{Source: "gc", MatchID: m.GetMatchId(), RadiantWin: radiantWin, RadiantScore: &rs, DireScore: &ds,
		DurationSec: &dur, LobbyType: &lt, GameMode: &gmode, Outcome: outcome.String()}
	for _, p := range m.GetPlayers() {
		s.Players = append(s.Players, playerSummary{AccountID: p.GetAccountId(), PlayerSlot: p.GetPlayerSlot(),
			IsDire: p.GetPlayerSlot()&128 != 0, HeroID: p.GetHeroId(), Kills: int32(p.GetKills()),
			Deaths: int32(p.GetDeaths()), Assists: int32(p.GetAssists())})
	}
	return s, nil
}

// runStatsLookups polls every configured source in parallel until each returns
// the match or the timeout elapses, logging how long each one took.
func runStatsLookups(ctx context.Context, log *slog.Logger, cfg *config, matchID uint64, gc gcLookupFunc) {
	start := time.Now()
	log.Info("stats_lookup_start", "matchId", matchID, "timeout", cfg.StatsTimeout.String(), "interval", cfg.StatsInterval.String(),
		"sources", map[string]bool{"opendota": true, "gc": gc != nil, "steam_web_api": cfg.SteamWebKey != ""})

	type source struct {
		name  string
		fetch func(context.Context) (*matchSummary, error)
	}
	sources := []source{{"opendota", func(c context.Context) (*matchSummary, error) { return fetchOpenDota(c, matchID, cfg.OpenDotaKey) }}}
	if gc != nil {
		sources = append(sources, source{"gc", func(c context.Context) (*matchSummary, error) { return fetchGC(c, matchID, gc) }})
	}
	if cfg.SteamWebKey != "" {
		sources = append(sources, source{"steam_web_api", func(c context.Context) (*matchSummary, error) { return fetchSteamWebAPI(c, matchID, cfg.SteamWebKey) }})
	} else {
		log.Info("stats_source_skipped", "source", "steam_web_api", "reason", "STEAM_WEB_API_KEY vazio")
	}

	lookupCtx, cancel := context.WithTimeout(ctx, cfg.StatsTimeout)
	defer cancel()
	var wg sync.WaitGroup
	for _, src := range sources {
		wg.Go(func() {
			parseRequested := false
			for attempt := 1; ; attempt++ {
				s, err := src.fetch(lookupCtx)
				elapsed := time.Since(start).Round(time.Second).String()
				if err == nil {
					log.Info("stats_result", "source", src.name, "attempt", attempt, "elapsed", elapsed, "summary", s)
					return
				}
				log.Info("stats_attempt", "source", src.name, "attempt", attempt, "elapsed", elapsed, "err", err.Error())
				if src.name == "opendota" && errors.Is(err, errNotFound) && !parseRequested {
					parseRequested = true
					if perr := requestOpenDotaParse(lookupCtx, matchID, cfg.OpenDotaKey); perr != nil {
						log.Info("opendota_request_parse", "ok", false, "err", perr.Error())
					} else {
						log.Info("opendota_request_parse", "ok", true)
					}
				}
				select {
				case <-lookupCtx.Done():
					log.Warn("stats_gave_up", "source", src.name, "attempts", attempt, "elapsed", elapsed)
					return
				case <-time.After(cfg.StatsInterval):
				}
			}
		})
	}
	wg.Wait()
	log.Info("stats_lookup_done", "matchId", matchID, "elapsed", time.Since(start).Round(time.Second).String())
}
