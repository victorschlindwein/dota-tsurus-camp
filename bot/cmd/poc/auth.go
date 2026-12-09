package main

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	steam "github.com/paralin/go-steam"
	"github.com/paralin/go-steam/protocol/protobuf/unified"
)

// deviceFriendlyName labels the bot session in the account's authorized devices.
const deviceFriendlyName = "tsurus-bot-poc"

// steamGuardAlphabet is the character set Steam uses for mobile codes.
const steamGuardAlphabet = "23456789BCDFGHJKMNPQRTVWXY"

// steamTOTP generates the 5-character Steam Guard mobile code from a base64
// shared_secret, the same algorithm the Steam mobile app uses.
func steamTOTP(sharedSecret string, at time.Time) (string, error) {
	key, err := base64.StdEncoding.DecodeString(strings.TrimSpace(sharedSecret))
	if err != nil {
		return "", errors.New("STEAM_BOT_SHARED_SECRET não é base64 válido")
	}
	var counter [8]byte
	binary.BigEndian.PutUint64(counter[:], uint64(at.Unix()/30))
	mac := hmac.New(sha1.New, key)
	mac.Write(counter[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	code := binary.BigEndian.Uint32(sum[offset:offset+4]) & 0x7fffffff
	out := make([]byte, 5)
	for i := range out {
		out[i] = steamGuardAlphabet[code%uint32(len(steamGuardAlphabet))]
		code /= uint32(len(steamGuardAlphabet))
	}
	return string(out), nil
}

// tokenInfo holds the non-secret claims of a Steam JWT.
type tokenInfo struct {
	ExpiresAt time.Time
	IssuedAt  time.Time
	Audience  []string
}

// inspectSteamToken decodes the JWT payload (without verifying it) to learn the
// expiry. The token itself is never logged.
func inspectSteamToken(token string) (*tokenInfo, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("token não parece um JWT")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("payload do token ilegível")
	}
	var claims struct {
		Exp int64           `json:"exp"`
		Iat int64           `json:"iat"`
		Aud json.RawMessage `json:"aud"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return nil, errors.New("claims do token ilegíveis")
	}
	info := &tokenInfo{ExpiresAt: time.Unix(claims.Exp, 0).UTC(), IssuedAt: time.Unix(claims.Iat, 0).UTC()}
	var auds []string
	if json.Unmarshal(claims.Aud, &auds) != nil {
		var one string
		if json.Unmarshal(claims.Aud, &one) == nil {
			auds = []string{one}
		}
	}
	info.Audience = auds
	return info, nil
}

func logTokenInfo(log *slog.Logger, token, source string) {
	info, err := inspectSteamToken(token)
	if err != nil {
		log.Warn("token_inspect_failed", "source", source, "err", err.Error())
		return
	}
	daysLeft := time.Until(info.ExpiresAt).Hours() / 24
	level := slog.LevelInfo
	if daysLeft < 30 {
		level = slog.LevelWarn
	}
	log.Log(context.Background(), level, "token_info",
		"source", source,
		"issuedAt", info.IssuedAt,
		"expiresAt", info.ExpiresAt,
		"daysLeft", int(daysLeft),
		"audience", info.Audience,
	)
}

// terminalSteamGuard asks the operator for a Steam Guard code on the terminal.
// An empty answer means "I approved the login in the Steam mobile app".
func terminalSteamGuard(log *slog.Logger) func(context.Context, []steam.SteamGuardConfirmation) (string, unified.EAuthSessionGuardType, error) {
	return func(ctx context.Context, confs []steam.SteamGuardConfirmation) (string, unified.EAuthSessionGuardType, error) {
		kinds := make([]string, 0, len(confs))
		codeKind := unified.EAuthSessionGuardType_k_EAuthSessionGuardType_Unknown
		manualKind := unified.EAuthSessionGuardType_k_EAuthSessionGuardType_Unknown
		for _, c := range confs {
			kinds = append(kinds, c.Type.String())
			switch c.Type {
			case unified.EAuthSessionGuardType_k_EAuthSessionGuardType_DeviceCode:
				codeKind = c.Type
			case unified.EAuthSessionGuardType_k_EAuthSessionGuardType_EmailCode:
				if codeKind == unified.EAuthSessionGuardType_k_EAuthSessionGuardType_Unknown {
					codeKind = c.Type
				}
			case unified.EAuthSessionGuardType_k_EAuthSessionGuardType_DeviceConfirmation,
				unified.EAuthSessionGuardType_k_EAuthSessionGuardType_EmailConfirmation:
				manualKind = c.Type
			}
		}
		log.Info("steam_guard_required", "allowed", kinds)
		fmt.Fprintln(os.Stderr, "\n>>> Steam Guard: digite o código (app do celular ou e-mail) e Enter,")
		fmt.Fprintln(os.Stderr, ">>> ou aprove o login no app Steam do celular e aperte só Enter (você tem ~50s depois do Enter).")
		fmt.Fprint(os.Stderr, "código> ")

		lineCh := make(chan string, 1)
		go func() {
			line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
			lineCh <- strings.TrimSpace(line)
		}()
		select {
		case <-ctx.Done():
			return "", 0, ctx.Err()
		case code := <-lineCh:
			if code == "" {
				if manualKind == unified.EAuthSessionGuardType_k_EAuthSessionGuardType_Unknown {
					manualKind = unified.EAuthSessionGuardType_k_EAuthSessionGuardType_DeviceConfirmation
				}
				return "", manualKind, nil
			}
			if codeKind == unified.EAuthSessionGuardType_k_EAuthSessionGuardType_Unknown {
				codeKind = unified.EAuthSessionGuardType_k_EAuthSessionGuardType_DeviceCode
			}
			return strings.ToUpper(code), codeKind, nil
		}
	}
}

// buildLogOnDetails returns the details for the configured strategy. The TOTP
// is generated at call time, so call it right before LogOn.
func buildLogOnDetails(cfg *config, log *slog.Logger, rememberPassword bool) (*steam.LogOnDetails, error) {
	d := &steam.LogOnDetails{
		Username:               cfg.Username,
		DeviceFriendlyName:     deviceFriendlyName,
		ShouldRememberPassword: rememberPassword,
	}
	if cfg.RefreshToken != "" && !rememberPassword {
		d.AccessToken = cfg.RefreshToken
		return d, nil
	}
	d.Password = cfg.Password
	if cfg.SharedSecret != "" {
		code, err := steamTOTP(cfg.SharedSecret, time.Now())
		if err != nil {
			return nil, err
		}
		d.TwoFactorCode = code
	}
	d.ConfirmSteamGuard = terminalSteamGuard(log)
	return d, nil
}

// runGetToken exchanges username+password(+Steam Guard) for a reusable refresh
// token and stores it in <dir>/.env.token (mode 0600, ignored by git). The
// token is never printed.
func runGetToken(ctx context.Context, cfg *config, log *slog.Logger, envDir string) error {
	if cfg.Username == "" || cfg.Password == "" {
		return errors.New("defina STEAM_BOT_USERNAME e STEAM_BOT_PASSWORD no .env para gerar o token")
	}
	details, err := buildLogOnDetails(cfg, log, true)
	if err != nil {
		return err
	}
	log.Info("get_token_start", "username", cfg.Username, "totp", cfg.SharedSecret != "")
	client := steam.NewClient()
	authCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	token, err := client.Auth.Authenticate(authCtx, details)
	if err != nil {
		var authErr *steam.AuthSessionError
		if errors.As(err, &authErr) {
			log.Error("get_token_failed", "authState", string(authErr.State), "err", authErr.Error())
		} else {
			log.Error("get_token_failed", "err", err.Error())
		}
		return err
	}
	path := filepath.Join(envDir, ".env.token")
	content := "# Gerado por `go run ./cmd/poc -get-token`. NÃO commitar. Contém STEAM_BOT_REFRESH_TOKEN.\n" +
		"STEAM_BOT_REFRESH_TOKEN=" + token + "\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		return fmt.Errorf("gravar %s: %w", path, err)
	}
	log.Info("get_token_saved", "file", path)
	logTokenInfo(log, token, "new")
	return nil
}
