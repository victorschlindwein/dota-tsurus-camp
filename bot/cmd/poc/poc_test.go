package main

import (
	"encoding/base64"
	"strings"
	"testing"
	"time"
)

func TestSteamTOTPFormatAndWindow(t *testing.T) {
	secret := base64.StdEncoding.EncodeToString([]byte("0123456789abcdefghij"))
	at := time.Unix(1_700_000_010, 0)
	a, err := steamTOTP(secret, at)
	if err != nil {
		t.Fatal(err)
	}
	if len(a) != 5 {
		t.Fatalf("code length %d", len(a))
	}
	for _, r := range a {
		if !strings.ContainsRune(steamGuardAlphabet, r) {
			t.Fatalf("char %q outside Steam alphabet", r)
		}
	}
	same, _ := steamTOTP(secret, at.Add(5*time.Second)) // same 30s window
	if same != a {
		t.Fatalf("same window produced %s and %s", a, same)
	}
	if _, err := steamTOTP("not base64!!", at); err == nil {
		t.Fatal("expected error for invalid secret")
	}
}

func TestParseSteamID(t *testing.T) {
	id64, err := parseSteamID("76561198000000000")
	if err != nil {
		t.Fatal(err)
	}
	id32, err := parseSteamID("39734272")
	if err != nil {
		t.Fatal(err)
	}
	if id64.ToUint64() != id32.ToUint64() {
		t.Fatalf("id64 %d != id32 %d", id64.ToUint64(), id32.ToUint64())
	}
	if id64.GetAccountId() != 39734272 {
		t.Fatalf("account id %d", id64.GetAccountId())
	}
	if _, err := parseSteamID("abc"); err == nil {
		t.Fatal("expected error")
	}
}

func TestInspectSteamToken(t *testing.T) {
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"iat":1700000000,"exp":1717280000,"aud":["client","web"]}`))
	info, err := inspectSteamToken("eyJhbGciOiJFZERTQSJ9." + payload + ".sig")
	if err != nil {
		t.Fatal(err)
	}
	if info.ExpiresAt.Unix() != 1717280000 || len(info.Audience) != 2 {
		t.Fatalf("unexpected %+v", info)
	}
	if _, err := inspectSteamToken("nope"); err == nil {
		t.Fatal("expected error")
	}
}

func TestNormalizeCommand(t *testing.T) {
	cases := map[string]string{"!PDG": "!pdg", "!pdg agora": "!pdg", "  ": "", "!Cancelar": "!cancelar"}
	for in, want := range cases {
		if got := normalizeCommand(strings.TrimLeft(in, " ")); got != want {
			t.Errorf("normalizeCommand(%q)=%q want %q", in, got, want)
		}
	}
}

func TestRandomPassKey(t *testing.T) {
	k := randomPassKey()
	if len(k) != 6 || strings.Trim(k, "abcdefghijklmnopqrstuvwxyz0123456789") != "" {
		t.Fatalf("bad passkey %q", k)
	}
}

func TestScrubURLErrorHidesKey(t *testing.T) {
	_, err := getJSON(t.Context(), "GET", "http://127.0.0.1:1/x?key=SECRET123", nil)
	if err == nil {
		t.Skip("unexpected success")
	}
	if strings.Contains(err.Error(), "SECRET123") {
		t.Fatalf("error leaks key: %v", err)
	}
}
