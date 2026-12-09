package main

import (
	"context"
	"crypto/rand"
	"fmt"
	"log/slog"
	"runtime"
	"time"

	dota2 "github.com/paralin/go-dota2"
	"github.com/paralin/go-dota2/cso"
	devents "github.com/paralin/go-dota2/events"
	gcm "github.com/paralin/go-dota2/protocol"
	"github.com/paralin/go-dota2/socache"
	steam "github.com/paralin/go-steam"
	"github.com/paralin/go-steam/protocol/steamlang"
	"github.com/paralin/go-steam/steamid"
)

type phase string

const (
	phaseConnecting phase = "CONNECTING"
	phaseGCHello    phase = "GC_HELLO"
	phaseCreating   phase = "CREATING_LOBBY"
	phaseWaiting    phase = "WAITING_PLAYERS"
	phaseCountdown  phase = "COUNTDOWN"
	phaseLaunched   phase = "LAUNCHED"
	phaseFinished   phase = "FINISHED"
	phaseStats      phase = "STATS"
	phaseShutdown   phase = "SHUTDOWN"
)

// invitee is one simulated captain (1v1: TIME-A on Radiant, TIME-B on Dire).
type invitee struct {
	id        steamid.SteamId
	accountID uint32
	tag       string
	side      gcm.DOTA_GC_TEAM
	status    string // OK | WRONG_SIDE | IN_LOBBY_UNASSIGNED | INVITED | ABSENT
	pdg       bool
}

// countdownSteps mirrors Spec 09 §5.6: messages at 10, 5, 3, 2, 1 then launch.
var countdownSteps = []struct {
	at  time.Duration
	msg string
}{
	{0, "partida comeca em 10s (!cancelar interrompe)"},
	{5 * time.Second, "5"},
	{7 * time.Second, "3"},
	{8 * time.Second, "2"},
	{9 * time.Second, "1"},
	{10 * time.Second, "valendo! boa partida"},
}

type poc struct {
	cfg *config
	log *slog.Logger

	client   *steam.Client
	dota     *dota2.Dota2
	lobbyCtr *socache.SOCacheContainer

	events chan any    // pumped from client.Events()
	tasks  chan func() // results of background work, run on the main loop

	lookupOnly bool
	rootCtx    context.Context

	phase          phase
	shuttingDown   bool
	exitCode       int
	loggedOn       bool
	welcomed       bool
	helloTicker    *time.Ticker
	reconnectDelay time.Duration
	disconnectedAt time.Time

	lobbyID         uint64
	lobbyPassword   string
	createRequested bool
	joinedPool      bool
	invitesSent     bool
	chatChannelID   uint64
	chatChannelName string
	chatJoining     bool

	invitees       []*invitee
	readyAnnounced bool
	lastMemberSig  string
	lastLobbySig   string
	lastStatusAt   time.Time

	countdownStep   int
	countdownTimer  *time.Timer
	countdownStart  time.Time
	countdownForced bool

	launchedAt    time.Time
	matchID       uint64
	matchIDSeenAt time.Time
	outcome       gcm.EMatchOutcome
	outcomeTimer  *time.Timer
	statsStarted  bool
}

func newPoc(cfg *config, log *slog.Logger) *poc {
	p := &poc{
		cfg:            cfg,
		log:            log,
		events:         make(chan any, 1024),
		tasks:          make(chan func(), 64),
		phase:          phaseConnecting,
		reconnectDelay: 5 * time.Second,
	}
	tags := []string{"TIME-A", "TIME-B"}
	sides := []gcm.DOTA_GC_TEAM{gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_GOOD_GUYS, gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_BAD_GUYS}
	for i, id := range cfg.InviteIDs {
		p.invitees = append(p.invitees, &invitee{id: id, accountID: id.GetAccountId(), tag: tags[i], side: sides[i], status: "ABSENT"})
	}
	return p
}

func sideName(t gcm.DOTA_GC_TEAM) string {
	switch t {
	case gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_GOOD_GUYS:
		return "Radiant"
	case gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_BAD_GUYS:
		return "Dire"
	default:
		return t.String()
	}
}

func (p *poc) setPhase(ph phase) {
	if p.phase == ph {
		return
	}
	p.log.Info("phase", "from", string(p.phase), "to", string(ph), "lobbyId", p.lobbyID)
	p.phase = ph
}

// post schedules fn on the main loop from any goroutine.
func (p *poc) post(fn func()) {
	p.tasks <- fn
}

// run executes the PoC until it finishes or receives SIGINT. Returns the exit code.
func (p *poc) run(ctx context.Context) int {
	p.rootCtx = ctx
	p.log.Info("poc_start",
		"mode", map[bool]string{true: "lookup", false: "lobby"}[p.lookupOnly],
		"loginStrategy", p.cfg.loginStrategy(),
		"username", p.cfg.Username,
		"invitees", p.inviteeIDs(),
		"serverRegion", p.cfg.ServerRegion,
		"requireSides", p.cfg.RequireSides,
		"go", runtime.Version(),
	)
	if p.cfg.RefreshToken != "" {
		logTokenInfo(p.log, p.cfg.RefreshToken, "env")
	}

	if p.lookupOnly && !p.cfg.hasSteamCredentials() {
		p.log.Info("gc_lookup_skipped", "reason", "sem credenciais Steam; consultando só OpenDota/Steam Web API")
		runStatsLookups(ctx, p.log, p.cfg, p.matchID, nil)
		return 0
	}

	p.client = steam.NewClient()
	p.dota = dota2.New(p.client, libLogger())
	ctr, err := p.dota.GetCache().GetContainerForTypeID(uint32(cso.Lobby))
	if err != nil {
		p.log.Error("cache_init_failed", "err", err.Error())
		return 1
	}
	p.lobbyCtr = ctr
	lobbyEvents, unsubscribe, err := ctr.Subscribe()
	if err != nil {
		p.log.Error("cache_subscribe_failed", "err", err.Error())
		return 1
	}
	defer unsubscribe()

	// Pump Steam events continuously: go-steam blocks if its channel fills.
	pumpDone := make(chan struct{})
	defer close(pumpDone)
	go func() {
		for {
			select {
			case ev := <-p.client.Events():
				select {
				case p.events <- ev:
				case <-pumpDone:
					return
				}
			case <-pumpDone:
				return
			}
		}
	}()

	p.connect(ctx)

	procTicker := time.NewTicker(time.Minute)
	defer procTicker.Stop()

	for !p.shuttingDown {
		var helloC, countdownC, outcomeC <-chan time.Time
		if p.helloTicker != nil {
			helloC = p.helloTicker.C
		}
		if p.countdownTimer != nil {
			countdownC = p.countdownTimer.C
		}
		if p.outcomeTimer != nil {
			outcomeC = p.outcomeTimer.C
		}

		select {
		case <-ctx.Done():
			p.log.Info("signal_received", "phase", string(p.phase))
			p.shutdown("sigint")
		case ev := <-p.events:
			p.handleEvent(ctx, ev)
		case fn := <-p.tasks:
			fn()
		case ce := <-lobbyEvents:
			p.handleLobbyCacheEvent(ctx, ce)
		case <-helloC:
			p.log.Debug("gc_hello")
			p.dota.SayHello()
		case <-countdownC:
			p.countdownTimer = nil
			p.countdownTick()
		case <-outcomeC:
			p.outcomeTimer = nil
			p.log.Warn("outcome_timeout", "matchId", p.matchID, "after", p.cfg.OutcomeTimeout.String())
			p.finishGame(ctx, "timeout")
		case <-procTicker.C:
			p.logProcStats()
		}
	}
	return p.exitCode
}

func (p *poc) inviteeIDs() []string {
	out := make([]string, 0, len(p.cfg.InviteIDs))
	for _, id := range p.cfg.InviteIDs {
		out = append(out, id.ToString())
	}
	return out
}

func (p *poc) logProcStats() {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	attrs := []any{
		"phase", string(p.phase),
		"goroutines", runtime.NumGoroutine(),
		"heapAllocMiB", float64(ms.HeapAlloc) / (1 << 20),
		"sysMiB", float64(ms.Sys) / (1 << 20),
		"steamConnected", p.client != nil && p.client.Connected(),
	}
	if user, sys, rss, ok := cpuTimes(); ok {
		attrs = append(attrs, "cpuUser", user.Round(time.Millisecond).String(), "cpuSys", sys.Round(time.Millisecond).String(), "maxRssMiB", float64(rss)/1024)
	}
	p.log.Info("proc_stats", attrs...)
}

// connect dials a Steam CM in the background; failures schedule a retry.
func (p *poc) connect(ctx context.Context) {
	p.setPhase(phaseConnecting)
	go func() {
		addr, err := p.client.ConnectContext(ctx)
		if err != nil {
			p.post(func() {
				p.log.Warn("steam_connect_failed", "err", err.Error(), "retryIn", p.reconnectDelay.String())
				p.scheduleReconnect(ctx)
			})
			return
		}
		p.post(func() { p.log.Info("steam_dialed", "cm", addr.String()) })
	}()
}

func (p *poc) scheduleReconnect(ctx context.Context) {
	if p.shuttingDown || ctx.Err() != nil {
		return
	}
	delay := p.reconnectDelay
	p.reconnectDelay = min(p.reconnectDelay*2, time.Minute)
	time.AfterFunc(delay, func() {
		p.post(func() {
			if !p.shuttingDown && ctx.Err() == nil && !p.client.Connected() {
				p.connect(ctx)
			}
		})
	})
}

// logOn runs the modern auth exchange off the main loop (it does HTTP and may
// wait for Steam Guard input).
func (p *poc) logOn(ctx context.Context) {
	details, err := buildLogOnDetails(p.cfg, p.log, false)
	if err != nil {
		p.log.Error("logon_details_invalid", "err", err.Error())
		p.exitCode = 2
		p.shutdown("config")
		return
	}
	p.log.Info("steam_logon_start", "strategy", p.cfg.loginStrategy(), "username", p.cfg.Username)
	go func() {
		if err := p.client.Auth.LogOn(ctx, details); err != nil {
			// A LogOnFailedEvent with the details is also emitted by go-steam.
			p.post(func() { p.log.Error("steam_logon_error", "err", err.Error()) })
		}
	}()
}

func (p *poc) handleEvent(ctx context.Context, ev any) {
	switch e := ev.(type) {
	case *steam.ConnectedEvent:
		p.log.Info("steam_connected")
		p.logOn(ctx)

	case *steam.LoggedOnEvent:
		p.loggedOn = true
		p.reconnectDelay = 5 * time.Second
		p.log.Info("steam_logged_on", "steamId", p.client.SteamId().ToString(), "result", e.Result.String())
		p.client.Social.SetPersonaState(steamlang.EPersonaState_Online)
		p.setPhase(phaseGCHello)
		p.dota.SetPlaying(true)
		p.dota.SayHello()
		if p.helloTicker == nil {
			p.helloTicker = time.NewTicker(5 * time.Second)
		}

	case *steam.LogOnFailedEvent:
		attrs := []any{"result", e.Result.String(), "authState", string(e.AuthSessionState)}
		if e.Err != nil {
			attrs = append(attrs, "err", e.Err.Error())
		}
		p.log.Error("steam_logon_failed", attrs...)
		if p.cfg.RefreshToken != "" {
			p.log.Error("hint", "msg", "o token pode ter expirado ou sido revogado: gere outro com `go run ./cmd/poc -get-token`")
		}
		p.exitCode = 1
		p.shutdown("logon_failed")

	case *steam.LoggedOffEvent:
		p.loggedOn = false
		p.log.Warn("steam_logged_off", "result", e.Result.String())
		if e.Result == steamlang.EResult_LoggedInElsewhere || e.Result == steamlang.EResult_LogonSessionReplaced {
			p.log.Error("hint", "msg", "a conta entrou em outro lugar (cliente Steam ou serviço do Railway). Use a conta do bot só aqui.")
		}

	case *steam.SteamFailureEvent:
		p.log.Warn("steam_failure", "result", e.Result.String())

	case *steam.DisconnectedEvent:
		p.loggedOn = false
		p.welcomed = false
		p.disconnectedAt = time.Now()
		if p.helloTicker != nil {
			p.helloTicker.Stop()
			p.helloTicker = nil
		}
		p.log.Warn("steam_disconnected", "phase", string(p.phase), "lobbyId", p.lobbyID, "matchId", p.matchID)
		if !p.shuttingDown {
			p.dota.SetPlaying(false)
			p.scheduleReconnect(ctx)
		}

	case *steam.AccountInfoEvent:
		p.log.Info("steam_account_info", "persona", e.PersonaName, "country", e.Country, "authedComputers", e.CountAuthedComputers)

	case *devents.GCConnectionStatusChanged:
		p.log.Info("gc_status", "old", e.OldState.String(), "new", e.NewState.String())

	case *devents.ClientWelcomed:
		p.onWelcome(ctx)

	case *devents.JoinedChatChannel:
		p.log.Info("chat_join_event", "channelName", e.GetChannelName(), "channelId", e.GetChannelId(),
			"channelType", e.GetChannelType().String(), "result", e.GetResult().String(), "gcInitiated", e.GetGcInitiatedJoin(),
			"maxMembers", e.GetMaxMembers())
		if p.chatChannelID == 0 && e.GetChannelType() == gcm.DOTAChatChannelTypeT_DOTAChannelType_Lobby && e.GetChannelId() != 0 {
			p.chatChannelID = e.GetChannelId()
			p.chatChannelName = e.GetChannelName()
		}

	case *devents.ChatMessage:
		p.onChat(e)

	case *devents.InvitationCreated:
		p.log.Info("invitation_created", "steamId", e.GetSteamId(), "groupId", e.GetGroupId(), "userOffline", e.GetUserOffline())

	case *devents.UnhandledGCPacket:
		p.logUnhandledGC(e)

	case devents.ClientStateChanged, *devents.ClientStateChanged:
		// Already covered by gc_status.

	case error:
		// go-steam reports FatalErrorEvent and recoverable errors as error values.
		p.log.Warn("steam_error", "err", e.Error())

	default:
		p.log.Debug("event", "type", typeName(ev))
	}
}

func (p *poc) logUnhandledGC(e *devents.UnhandledGCPacket) {
	pk := e.Packet
	name := gcm.EDOTAGCMsg(pk.MsgType).String()
	if base := gcm.EGCBaseMsg(pk.MsgType).String(); len(name) > 0 && name[0] >= '0' && name[0] <= '9' {
		name = base
	}
	attrs := []any{"msgType", pk.MsgType, "name", name, "bytes", len(pk.Body)}
	// Decode the messages that matter for the checklist (create/join result).
	if pk.MsgType == uint32(gcm.EDOTAGCMsg_k_EMsgGCPracticeLobbyResponse) {
		var r gcm.CMsgPracticeLobbyJoinResponse
		if r.UnmarshalVT(pk.Body) == nil {
			attrs = append(attrs, "result", r.GetResult().String())
		}
	}
	p.log.Info("gc_unhandled", attrs...)
}

func (p *poc) onWelcome(ctx context.Context) {
	p.welcomed = true
	if p.helloTicker != nil {
		p.helloTicker.Stop()
		p.helloTicker = nil
	}
	reconnected := !p.disconnectedAt.IsZero()
	p.log.Info("gc_welcome", "reconnected", reconnected, "offlineFor", durSince(p.disconnectedAt))

	if p.lookupOnly {
		if !p.statsStarted {
			p.startStats(ctx)
		}
		return
	}
	if p.lobbyID != 0 {
		lob := p.currentLobby()
		p.log.Info("lobby_after_reconnect", "lobbyId", p.lobbyID, "stillInCache", lob != nil && lob.GetLobbyId() == p.lobbyID,
			"state", lobbyState(lob), "gameState", gameState(lob), "matchId", lob.GetMatchId())
		if lob != nil && lob.GetLobbyId() == p.lobbyID && p.chatChannelID == 0 {
			p.joinChat(ctx)
		}
		return
	}
	if !p.createRequested {
		p.createLobby(ctx)
	}
}

func durSince(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return time.Since(t).Round(time.Second).String()
}

func lobbyState(l *gcm.CSODOTALobby) string {
	if l == nil {
		return ""
	}
	return l.GetState().String()
}

func gameState(l *gcm.CSODOTALobby) string {
	if l == nil {
		return ""
	}
	return l.GetGameState().String()
}

func (p *poc) currentLobby() *gcm.CSODOTALobby {
	if p.lobbyCtr == nil {
		return nil
	}
	obj := p.lobbyCtr.GetOne()
	if obj == nil {
		return nil
	}
	lob, _ := obj.(*gcm.CSODOTALobby)
	return lob
}

// randomPassKey returns 6 random characters [a-z0-9] (Spec 09 §5.3).
func randomPassKey() string {
	const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = alphabet[int(b[i])%len(alphabet)]
	}
	return string(b)
}

// createLobby builds the §5.3 settings and asks go-dota2 to leave any stale
// lobby (destroying it if we lead it) and create ours.
func (p *poc) createLobby(ctx context.Context) {
	p.createRequested = true
	p.setPhase(phaseCreating)
	pwSource := "env"
	p.lobbyPassword = p.cfg.LobbyPassword
	if p.lobbyPassword == "" {
		p.lobbyPassword = randomPassKey()
		pwSource = "random"
	}
	gameMode := uint32(gcm.DOTA_GameMode_DOTA_GAMEMODE_CM)
	details := &gcm.CMsgPracticeLobbySetDetails{
		GameName:               new(p.cfg.LobbyName),
		PassKey:                new(p.lobbyPassword),
		ServerRegion:           new(p.cfg.ServerRegion),
		GameMode:               &gameMode,
		CmPick:                 gcm.DOTA_CM_PICK_DOTA_CM_RANDOM.Enum(),
		SelectionPriorityRules: gcm.DOTASelectionPriorityRules_k_DOTASelectionPriorityRules_Automatic.Enum(),
		AllowSpectating:        new(true),
		PauseSetting:           gcm.LobbyDotaPauseSetting_LobbyDotaPauseSetting_Unlimited.Enum(),
		DotaTvDelay:            gcm.LobbyDotaTVDelay_LobbyDotaTV_120.Enum(),
		Visibility:             gcm.DOTALobbyVisibility_DOTALobbyVisibility_Unlisted.Enum(),
		SeriesType:             new(uint32(0)),
		RadiantSeriesWins:      new(uint32(0)),
		DireSeriesWins:         new(uint32(0)),
		FillWithBots:           new(false),
		AllowCheats:            new(false),
	}
	p.log.Info("lobby_create_request", "gameName", p.cfg.LobbyName, "serverRegion", p.cfg.ServerRegion,
		"gameMode", "CM", "selectionPriority", "Automatic", "pause", "Unlimited", "dotaTvDelay", "120s",
		"visibility", "Unlisted", "passwordSource", pwSource)
	go func() {
		cctx, cancel := context.WithTimeout(ctx, 60*time.Second)
		defer cancel()
		err := p.dota.LeaveCreateLobby(cctx, details, true)
		p.post(func() {
			if err != nil {
				p.log.Error("lobby_create_failed", "err", err.Error())
				p.createRequested = false
				if !p.shuttingDown && p.welcomed {
					time.AfterFunc(10*time.Second, func() {
						p.post(func() {
							if !p.createRequested && p.welcomed && p.lobbyID == 0 {
								p.createLobby(ctx)
							}
						})
					})
				}
				return
			}
			lob := p.currentLobby()
			if lob == nil {
				p.log.Error("lobby_create_no_cache")
				return
			}
			p.onLobbyCreated(ctx, lob)
		})
	}()
}

func (p *poc) onLobbyCreated(ctx context.Context, lob *gcm.CSODOTALobby) {
	p.lobbyID = lob.GetLobbyId()
	p.log.Info("lobby_created", "lobbyId", p.lobbyID, "gameName", lob.GetGameName(), "serverRegion", lob.GetServerRegion(),
		"gameMode", lob.GetGameMode(), "lobbyType", lob.GetLobbyType().String(), "leaderIsBot", lob.GetLeaderId() == p.client.SteamId().ToUint64(),
		"allowSpectating", lob.GetAllowSpectating(), "seriesType", lob.GetSeriesType(), "passKeySet", lob.GetPassKey() != "")
	p.setPhase(phaseWaiting)

	// The bot never takes a player slot: move it to the unassigned pool.
	p.dota.JoinLobbyTeam(gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_PLAYER_POOL, 1)
	p.joinedPool = true
	p.log.Info("lobby_join_pool_sent")

	p.joinChat(ctx)

	for _, inv := range p.invitees {
		p.dota.InviteLobbyMember(inv.id)
		p.log.Info("lobby_invite_sent", "steamId", inv.id.ToString(), "accountId", inv.accountID, "tag", inv.tag, "expectedSide", sideName(inv.side))
	}
	p.invitesSent = true
	p.evaluateLobby(lob)
}

// joinChat joins the lobby chat channel (name "Lobby_<id>", type Lobby — the
// convention used by Valve's client; Fase 0 confirms it).
func (p *poc) joinChat(ctx context.Context) {
	if p.chatJoining || p.lobbyID == 0 {
		return
	}
	p.chatJoining = true
	name := "Lobby_" + uitoa(p.lobbyID)
	go func() {
		cctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
		resp, err := p.dota.JoinChatChannel(cctx, name, gcm.DOTAChatChannelTypeT_DOTAChannelType_Lobby, false)
		p.post(func() {
			p.chatJoining = false
			if err != nil {
				p.log.Error("chat_join_failed", "channelName", name, "err", err.Error())
				return
			}
			p.log.Info("chat_joined", "channelName", resp.GetChannelName(), "channelId", resp.GetChannelId(),
				"channelType", resp.GetChannelType().String(), "result", resp.GetResult().String(), "members", len(resp.GetMembers()))
			if resp.GetChannelId() != 0 {
				p.chatChannelID = resp.GetChannelId()
				p.chatChannelName = resp.GetChannelName()
				p.say("bot Tsurus Camp na sala. comandos: !pdg !cancelar !status !ajuda")
			}
		})
	}()
}

func uitoa(v uint64) string {
	if v == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for v > 0 {
		i--
		b[i] = byte('0' + v%10)
		v /= 10
	}
	return string(b[i:])
}

func (p *poc) say(msg string) {
	if p.chatChannelID == 0 {
		p.log.Warn("chat_send_skipped", "reason", "canal ainda não conhecido", "text", msg)
		return
	}
	p.dota.SendChannelMessage(p.chatChannelID, msg)
	p.log.Info("chat_sent", "channelId", p.chatChannelID, "text", msg)
}

func (p *poc) handleLobbyCacheEvent(ctx context.Context, ce *socache.CacheEvent) {
	if ce == nil {
		return
	}
	p.log.Debug("lobby_cache_event", "type", ce.EventType.String())
	lob := p.currentLobby()
	if ce.EventType == socache.EventTypeDestroy || lob == nil {
		if p.lobbyID != 0 {
			p.log.Warn("lobby_gone", "lobbyId", p.lobbyID, "phase", string(p.phase), "matchId", p.matchID,
				"outcome", p.outcome.String(), "sinceLaunch", durSince(p.launchedAt))
			if p.phase == phaseLaunched {
				p.finishGame(ctx, "lobby_destroyed")
			}
		}
		return
	}
	if p.lobbyID == 0 || lob.GetLobbyId() != p.lobbyID {
		// LeaveCreateLobby is still running; it reports completion separately.
		p.log.Debug("lobby_cache_other", "lobbyId", lob.GetLobbyId())
		return
	}
	p.evaluateLobby(lob)
}

// currentMembers returns the members actually present, honoring member_indices.
func currentMembers(lob *gcm.CSODOTALobby) []*gcm.CSODOTALobbyMember {
	all := lob.GetAllMembers()
	if idx := lob.GetMemberIndices(); len(idx) > 0 {
		out := make([]*gcm.CSODOTALobbyMember, 0, len(idx))
		for _, i := range idx {
			if int(i) < len(all) {
				out = append(out, all[i])
			}
		}
		return out
	}
	skip := map[uint32]bool{}
	for _, i := range lob.GetLeftMemberIndices() {
		skip[i] = true
	}
	for _, i := range lob.GetFreeMemberIndices() {
		skip[i] = true
	}
	out := make([]*gcm.CSODOTALobbyMember, 0, len(all))
	for i, m := range all {
		if !skip[uint32(i)] {
			out = append(out, m)
		}
	}
	return out
}

type memberLog struct {
	AccountID uint32 `json:"accountId"`
	Tag       string `json:"tag,omitempty"`
	Team      string `json:"team"`
	Slot      uint32 `json:"slot"`
	Status    string `json:"status,omitempty"`
	IsBot     bool   `json:"isBot,omitempty"`
}

// evaluateLobby recomputes sides/presence (§5.5) and logs lobby-level changes
// (state, game state, match id, outcome) — the core of checklist items 2 and 3.
func (p *poc) evaluateLobby(lob *gcm.CSODOTALobby) {
	botAcc := p.client.SteamId().GetAccountId()
	members := currentMembers(lob)
	byAcc := map[uint32]*gcm.CSODOTALobbyMember{}
	for _, m := range members {
		byAcc[steamid.SteamId(m.GetId()).GetAccountId()] = m
	}
	pending := map[uint32]bool{}
	for _, id := range lob.GetPendingInvites() {
		pending[steamid.SteamId(id).GetAccountId()] = true
	}

	var logs []memberLog
	known := map[uint32]bool{botAcc: true}
	for _, inv := range p.invitees {
		known[inv.accountID] = true
		m := byAcc[inv.accountID]
		switch {
		case m != nil && m.GetTeam() == inv.side:
			inv.status = "OK"
		case m != nil && (m.GetTeam() == gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_GOOD_GUYS || m.GetTeam() == gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_BAD_GUYS):
			inv.status = "WRONG_SIDE"
		case m != nil:
			inv.status = "IN_LOBBY_UNASSIGNED"
		case pending[inv.accountID]:
			inv.status = "INVITED"
		default:
			inv.status = "ABSENT"
		}
		ml := memberLog{AccountID: inv.accountID, Tag: inv.tag, Status: inv.status}
		if m != nil {
			ml.Team, ml.Slot = sideName(m.GetTeam()), m.GetSlot()
		}
		logs = append(logs, ml)
	}
	for _, m := range members {
		acc := steamid.SteamId(m.GetId()).GetAccountId()
		if acc == botAcc {
			logs = append(logs, memberLog{AccountID: acc, Team: sideName(m.GetTeam()), Slot: m.GetSlot(), IsBot: true})
			continue
		}
		if !known[acc] {
			status := "STRANGER"
			if m.GetTeam() == gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_GOOD_GUYS || m.GetTeam() == gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_BAD_GUYS {
				status = "STRANGER_IN_SLOT"
			}
			logs = append(logs, memberLog{AccountID: acc, Team: sideName(m.GetTeam()), Slot: m.GetSlot(), Status: status})
		}
	}

	sig := ""
	for _, l := range logs {
		sig += uitoa(uint64(l.AccountID)) + l.Team + uitoa(uint64(l.Slot)) + l.Status + "|"
	}
	sig += "p" + uitoa(uint64(len(pending)))
	if sig != p.lastMemberSig {
		p.lastMemberSig = sig
		p.log.Info("lobby_members", "lobbyId", lob.GetLobbyId(), "phase", string(p.phase), "members", logs,
			"pendingInvites", len(lob.GetPendingInvites()), "allMembers", len(lob.GetAllMembers()),
			"memberIndices", len(lob.GetMemberIndices()), "leftMemberIndices", len(lob.GetLeftMemberIndices()))
	}

	lobSig := lob.GetState().String() + "|" + lob.GetGameState().String() + "|" + uitoa(lob.GetMatchId()) + "|" + lob.GetMatchOutcome().String() +
		"|" + uitoa(lob.GetServerId()) + "|" + uitoa(uint64(lob.GetServerRegion()))
	if lobSig != p.lastLobbySig {
		p.lastLobbySig = lobSig
		p.log.Info("lobby_state", "lobbyId", lob.GetLobbyId(), "phase", string(p.phase), "state", lob.GetState().String(),
			"gameState", lob.GetGameState().String(), "matchId", lob.GetMatchId(), "matchOutcome", lob.GetMatchOutcome().String(),
			"serverRegion", lob.GetServerRegion(), "serverIdSet", lob.GetServerId() != 0, "sinceLaunch", durSince(p.launchedAt))
	}

	if id := lob.GetMatchId(); id != 0 && p.matchID == 0 {
		p.matchID = id
		p.matchIDSeenAt = time.Now()
		p.log.Info("match_id_seen", "matchId", id, "state", lob.GetState().String(), "gameState", lob.GetGameState().String(),
			"sinceLaunch", durSince(p.launchedAt))
	}

	switch p.phase {
	case phaseWaiting:
		p.checkReady()
	case phaseCountdown:
		if !p.countdownForced && !p.allOnCorrectSide() {
			p.cancelCountdown("time incompleto ou lado errado: " + p.problems())
		}
	case phaseLaunched:
		if oc := lob.GetMatchOutcome(); oc != gcm.EMatchOutcome_k_EMatchOutcome_Unknown && p.outcome == gcm.EMatchOutcome_k_EMatchOutcome_Unknown {
			p.outcome = oc
			p.onOutcome(lob)
		}
	}
}

func (p *poc) allOnCorrectSide() bool {
	for _, inv := range p.invitees {
		if inv.status != "OK" {
			return false
		}
	}
	return true
}

func (p *poc) problems() string {
	out := ""
	for _, inv := range p.invitees {
		if inv.status == "OK" {
			continue
		}
		if out != "" {
			out += ", "
		}
		switch inv.status {
		case "WRONG_SIDE":
			out += inv.tag + " lado errado (va para " + sideName(inv.side) + ")"
		default:
			out += inv.tag + " " + inv.status
		}
	}
	return out
}

func (p *poc) checkReady() {
	ok := p.allOnCorrectSide()
	if ok && !p.readyAnnounced {
		p.readyAnnounced = true
		p.say("times prontos, aguardando o !pdg de cada capitao")
	} else if !ok && p.readyAnnounced {
		p.readyAnnounced = false
		p.log.Info("teams_not_ready_anymore", "problems", p.problems())
	}
}

func (p *poc) findInvitee(acc uint32) *invitee {
	for _, inv := range p.invitees {
		if inv.accountID == acc {
			return inv
		}
	}
	return nil
}

func (p *poc) onChat(e *devents.ChatMessage) {
	text := e.GetText()
	p.log.Info("chat_received", "channelId", e.GetChannelId(), "accountId", e.GetAccountId(), "persona", e.GetPersonaName(), "text", text)
	if p.chatChannelID != 0 && e.GetChannelId() != p.chatChannelID {
		return
	}
	if e.GetAccountId() == p.client.SteamId().GetAccountId() {
		return
	}
	inv := p.findInvitee(e.GetAccountId())
	switch normalizeCommand(text) {
	case "!pdg":
		p.cmdPdg(inv)
	case "!cancelar":
		p.cmdCancel(inv)
	case "!status":
		if time.Since(p.lastStatusAt) < 10*time.Second {
			return
		}
		p.lastStatusAt = time.Now()
		p.say(p.statusLine())
	case "!ajuda":
		p.say("!pdg (capitao: time pronto) | !cancelar (capitao: para a contagem) | !status | poc: !forcar !flood")
	case "!forcar":
		// PoC only: launch ignoring sides (checklist 6, LaunchLobby with incomplete teams).
		if inv == nil {
			return
		}
		if p.phase == phaseWaiting {
			p.say("forcando inicio (teste da PoC)")
			p.startCountdown(true)
		}
	case "!flood":
		// PoC only: measures the chat rate limit (checklist 4).
		if inv == nil {
			return
		}
		for i := 1; i <= 10; i++ {
			p.say("teste de flood " + uitoa(uint64(i)) + "/10")
		}
	}
}

func normalizeCommand(s string) string {
	out := []rune{}
	for _, r := range s {
		if r == ' ' || r == '\t' {
			break
		}
		if r >= 'A' && r <= 'Z' {
			r += 'a' - 'A'
		}
		out = append(out, r)
	}
	return string(out)
}

func (p *poc) statusLine() string {
	s := "fase " + string(p.phase) + " | "
	for _, inv := range p.invitees {
		pdg := "sem !pdg"
		if inv.pdg {
			pdg = "!pdg ok"
		}
		s += inv.tag + ": " + inv.status + " (" + sideName(inv.side) + ", " + pdg + ") "
	}
	return s
}

func (p *poc) pdgCount() int {
	n := 0
	for _, inv := range p.invitees {
		if inv.pdg {
			n++
		}
	}
	return n
}

func (p *poc) cmdPdg(inv *invitee) {
	if inv == nil {
		p.say("apenas os capitaes convidados podem dar !pdg")
		return
	}
	if p.phase != phaseWaiting {
		p.log.Info("pdg_ignored", "tag", inv.tag, "phase", string(p.phase))
		return
	}
	if p.cfg.RequireSides && !p.allOnCorrectSide() {
		p.say("time incompleto / lado errado: " + p.problems())
		return
	}
	if inv.pdg {
		p.say(inv.tag + " ja deu !pdg")
		return
	}
	inv.pdg = true
	p.log.Info("pdg_accepted", "tag", inv.tag, "accountId", inv.accountID, "count", p.pdgCount(), "of", len(p.invitees))
	p.say(inv.tag + " pronto (" + uitoa(uint64(p.pdgCount())) + "/" + uitoa(uint64(len(p.invitees))) + ")")
	if p.pdgCount() == len(p.invitees) {
		// POC_REQUIRE_SIDES=false: the countdown also ignores sides.
		p.startCountdown(!p.cfg.RequireSides)
	}
}

func (p *poc) cmdCancel(inv *invitee) {
	if inv == nil {
		return
	}
	switch p.phase {
	case phaseCountdown:
		p.cancelCountdown("contagem cancelada por " + inv.tag)
	case phaseWaiting:
		if inv.pdg {
			inv.pdg = false
			p.say(inv.tag + " retirou o !pdg")
		}
	}
}

func (p *poc) startCountdown(forced bool) {
	p.setPhase(phaseCountdown)
	p.countdownForced = forced
	p.countdownStart = time.Now()
	p.countdownStep = 0
	p.countdownTick()
}

func (p *poc) countdownTick() {
	if p.phase != phaseCountdown {
		return
	}
	if !p.countdownForced && !p.allOnCorrectSide() {
		p.cancelCountdown("time incompleto ou lado errado: " + p.problems())
		return
	}
	step := countdownSteps[p.countdownStep]
	p.say(step.msg)
	if p.countdownStep == len(countdownSteps)-1 {
		p.launch()
		return
	}
	p.countdownStep++
	next := countdownSteps[p.countdownStep].at - time.Since(p.countdownStart)
	p.countdownTimer = time.NewTimer(max(next, 0))
}

func (p *poc) cancelCountdown(reason string) {
	if p.countdownTimer != nil {
		p.countdownTimer.Stop()
		p.countdownTimer = nil
	}
	for _, inv := range p.invitees {
		inv.pdg = false
	}
	p.say(reason + " — mandem !pdg de novo quando estiverem prontos")
	p.log.Info("countdown_cancelled", "reason", reason)
	p.setPhase(phaseWaiting)
	p.readyAnnounced = false
	p.checkReady()
}

func (p *poc) launch() {
	p.dota.LaunchLobby()
	p.launchedAt = time.Now()
	p.setPhase(phaseLaunched)
	p.log.Info("lobby_launch_sent", "lobbyId", p.lobbyID, "forced", p.countdownForced, "members", p.statusLine())
	p.outcomeTimer = time.NewTimer(p.cfg.OutcomeTimeout)
}

func (p *poc) onOutcome(lob *gcm.CSODOTALobby) {
	// Map the winner to our invitees by the side they are on now (the real side
	// after automatic priority may differ from the slot side — checklist 3).
	var winnerSide gcm.DOTA_GC_TEAM
	switch p.outcome {
	case gcm.EMatchOutcome_k_EMatchOutcome_RadVictory:
		winnerSide = gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_GOOD_GUYS
	case gcm.EMatchOutcome_k_EMatchOutcome_DireVictory:
		winnerSide = gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_BAD_GUYS
	default:
		winnerSide = gcm.DOTA_GC_TEAM_DOTA_GC_TEAM_NOTEAM
	}
	byAcc := map[uint32]*gcm.CSODOTALobbyMember{}
	for _, m := range currentMembers(lob) {
		byAcc[steamid.SteamId(m.GetId()).GetAccountId()] = m
	}
	var winners, realSides []string
	for _, inv := range p.invitees {
		if m := byAcc[inv.accountID]; m != nil {
			realSides = append(realSides, inv.tag+"="+sideName(m.GetTeam()))
			if m.GetTeam() == winnerSide {
				winners = append(winners, inv.tag)
			}
		} else {
			realSides = append(realSides, inv.tag+"=fora")
		}
	}
	p.log.Info("match_outcome", "lobbyId", p.lobbyID, "matchId", lob.GetMatchId(), "outcome", p.outcome.String(),
		"winnerSide", sideName(winnerSide), "winnersBySteamId", winners, "realSidesNow", realSides,
		"sinceLaunch", durSince(p.launchedAt), "sinceMatchId", durSince(p.matchIDSeenAt))
	if p.matchID == 0 {
		p.matchID = lob.GetMatchId()
	}
	p.finishGame(p.rootCtx, "outcome")
}

// finishGame leaves the lobby (Fase 0 flow) and starts the result lookups.
func (p *poc) finishGame(ctx context.Context, reason string) {
	if p.phase == phaseFinished || p.phase == phaseStats || p.shuttingDown {
		return
	}
	if p.outcomeTimer != nil {
		p.outcomeTimer.Stop()
		p.outcomeTimer = nil
	}
	p.setPhase(phaseFinished)
	p.log.Info("game_finished", "reason", reason, "matchId", p.matchID, "lobbyId", p.lobbyID)
	if p.chatChannelID != 0 {
		p.say("fim de jogo registrado (match " + uitoa(p.matchID) + "). obrigado!")
		p.dota.LeaveChatChannel(p.chatChannelID)
	}
	if p.currentLobby() != nil {
		p.dota.LeaveLobby()
		p.log.Info("lobby_leave_sent", "lobbyId", p.lobbyID)
	}
	if p.matchID == 0 {
		p.log.Warn("no_match_id", "msg", "sem match id: nada para consultar")
		p.shutdown("no_match_id")
		return
	}
	p.startStats(ctx)
}

func (p *poc) startStats(ctx context.Context) {
	p.statsStarted = true
	p.setPhase(phaseStats)
	gc := func(c context.Context, id uint64) (*gcm.CMsgGCMatchDetailsResponse, error) {
		return p.dota.RequestMatchDetails(c, id)
	}
	matchID := p.matchID
	go func() {
		runStatsLookups(ctx, p.log, p.cfg, matchID, gc)
		p.post(func() { p.shutdown("stats_done") })
	}()
}

// shutdown leaves/destroys the lobby and disconnects. Runs on the main loop.
func (p *poc) shutdown(reason string) {
	if p.shuttingDown {
		return
	}
	p.log.Info("shutdown_start", "reason", reason, "phase", string(p.phase), "lobbyId", p.lobbyID)
	if p.countdownTimer != nil {
		p.countdownTimer.Stop()
		p.countdownTimer = nil
	}
	if p.helloTicker != nil {
		p.helloTicker.Stop()
		p.helloTicker = nil
	}
	if p.dota != nil && p.client != nil && p.client.Connected() {
		p.cleanupLobby()
		p.dota.SetPlaying(false)
		p.dota.Close()
		p.client.Disconnect()
		wctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		_ = p.client.Wait(wctx)
		cancel()
	}
	p.shuttingDown = true
	p.setPhase(phaseShutdown)
	p.logProcStats()
	p.log.Info("shutdown_done", "reason", reason, "exitCode", p.exitCode)
}

// cleanupLobby destroys our lobby if the match did not start (we are leader),
// otherwise only leaves it, so a running match is never killed.
func (p *poc) cleanupLobby() {
	lob := p.currentLobby()
	if lob == nil {
		return
	}
	if p.chatChannelID != 0 {
		p.dota.LeaveChatChannel(p.chatChannelID)
	}
	notStarted := lob.GetState() == gcm.CSODOTALobby_UI
	isLeader := lob.GetLeaderId() == p.client.SteamId().ToUint64()
	if notStarted && isLeader && p.welcomed {
		dctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		resp, err := p.dota.DestroyLobby(dctx)
		cancel()
		if err != nil {
			p.log.Warn("lobby_destroy_failed", "lobbyId", lob.GetLobbyId(), "err", err.Error())
		} else {
			p.log.Info("lobby_destroyed", "lobbyId", lob.GetLobbyId(), "result", resp.GetResult().String())
		}
	}
	p.dota.LeaveLobby()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) && p.currentLobby() != nil {
		time.Sleep(200 * time.Millisecond)
	}
	p.log.Info("lobby_left", "lobbyId", lob.GetLobbyId(), "cacheCleared", p.currentLobby() == nil)
}

func typeName(v any) string { return fmt.Sprintf("%T", v) }
