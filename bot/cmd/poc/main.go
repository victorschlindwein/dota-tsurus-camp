// Command poc is the Fase 0 proof of concept of the Tsurus Camp lobby bot
// (Spec 09 §12). It logs in to Steam, opens a Dota 2 GC session, creates a
// private Captains Mode lobby, invites 1–2 Steam accounts, accepts !pdg from
// each one, launches the match and, once it ends, looks the match id up on
// OpenDota, the GC and the Steam Web API. It uses no database and no site.
//
// Run from bot/: go run ./cmd/poc            (full 1v1 flow)
//
//	go run ./cmd/poc -get-token  (generate a reusable login token)
//	go run ./cmd/poc -lookup ID  (only query the three result sources)
package main

import (
	"context"
	"flag"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/sirupsen/logrus"
)

func main() {
	envPath := flag.String("env", ".env", "arquivo .env com as variáveis (o .env.token na mesma pasta também é lido)")
	getToken := flag.Bool("get-token", false, "troca usuário+senha(+Steam Guard) por um token de login reutilizável e grava em .env.token")
	lookup := flag.Uint64("lookup", 0, "apenas consulta o match id informado na OpenDota, no GC e na Steam Web API")
	flag.Parse()

	envDir := filepath.Dir(*envPath)
	// Real environment wins over .env, and .env wins over .env.token.
	nEnv, errEnv := loadEnvFile(*envPath)
	nTok, errTok := loadEnvFile(filepath.Join(envDir, ".env.token"))

	log := newLogger(os.Getenv("LOG_LEVEL"))
	configureLibLogger(os.Getenv("LOG_LEVEL"))
	if errEnv != nil || errTok != nil {
		log.Error("env_load_failed", "env", errString(errEnv), "envToken", errString(errTok))
		os.Exit(2)
	}
	log.Info("env_loaded", "envFile", *envPath, "keysFromEnv", nEnv, "keysFromEnvToken", nTok)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	switch {
	case *getToken:
		cfg, err := loadConfig(false)
		if err != nil {
			log.Error("config_invalid", "err", err.Error())
			os.Exit(2)
		}
		if err := runGetToken(ctx, cfg, log, envDir); err != nil {
			os.Exit(1)
		}
	case *lookup != 0:
		cfg, err := loadConfig(false)
		if err != nil {
			log.Error("config_invalid", "err", err.Error())
			os.Exit(2)
		}
		p := newPoc(cfg, log)
		p.lookupOnly = true
		p.matchID = *lookup
		os.Exit(p.run(ctx))
	default:
		cfg, err := loadConfig(true)
		if err != nil {
			log.Error("config_invalid", "err", err.Error())
			os.Exit(2)
		}
		p := newPoc(cfg, log)
		os.Exit(p.run(ctx))
	}
}

func errString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func parseLevel(s string) slog.Level {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "debug":
		return slog.LevelDebug
	case "warn", "warning":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}

// newLogger emits structured JSON on stdout. Secrets are never passed to it.
func newLogger(level string) *slog.Logger {
	h := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: parseLevel(level)})
	return slog.New(h).With("svc", "tsurus-bot-poc")
}

// configureLibLogger makes go-dota2's logrus output JSON too. At info level the
// library is kept at warn to avoid noise; LOG_LEVEL=debug shows everything.
func configureLibLogger(level string) {
	logrus.SetFormatter(&logrus.JSONFormatter{})
	logrus.SetOutput(os.Stdout)
	switch parseLevel(level) {
	case slog.LevelDebug:
		logrus.SetLevel(logrus.DebugLevel)
	case slog.LevelError:
		logrus.SetLevel(logrus.ErrorLevel)
	default:
		logrus.SetLevel(logrus.WarnLevel)
	}
}

// libLogger returns the logrus entry handed to go-dota2.
func libLogger() logrus.FieldLogger {
	return logrus.WithField("lib", "go-dota2")
}
