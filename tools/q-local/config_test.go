package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func makeTestProfile(t *testing.T, dir string) string {
	t.Helper()
	lib := filepath.Join(dir, "library")
	if err := os.MkdirAll(lib, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(lib, "notes.db"), []byte("untouched"), 0600); err != nil {
		t.Fatal(err)
	}
	return dir
}

func providerContents(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestProfilePath(t *testing.T) {
	base := t.TempDir()
	t.Setenv("APPDATA", base)
	t.Setenv("TRADING_NOTES_DATA_DIR", "")
	if _, err := profilePath(); err == nil {
		t.Fatal("accepted a nonexistent profile")
	}
	dir := makeTestProfile(t, filepath.Join(base, "Trading Notes"))
	if p, err := profilePath(); err != nil || p != dir {
		t.Fatal("wrong packaged profile")
	}
	override := t.TempDir()
	t.Setenv("TRADING_NOTES_DATA_DIR", override)
	if _, err := profilePath(); err == nil {
		t.Fatal("fell back to packaged profile after bad override")
	}
	if err := useModel(override, "gemma3:1b"); err == nil {
		t.Fatal("wrote to unverified profile")
	}
	makeTestProfile(t, override)
	if p, err := profilePath(); err != nil || p != override {
		t.Fatal("wrong override")
	}
	t.Setenv("TRADING_NOTES_DATA_DIR", "relative")
	if _, err := profilePath(); err == nil {
		t.Fatal("accepted relative profile")
	}
}

func TestUseModelFirstRun(t *testing.T) {
	dir := makeTestProfile(t, t.TempDir())
	for _, invalid := range []string{"", "gemma3:12b", "gemma3:4b-cloud", "gemma3:4b ", "GEMMA3:4B"} {
		if err := useModel(dir, invalid); err == nil {
			t.Fatal("accepted unsupported model")
		}
	}
	if err := useModel(dir, "gemma3:1b"); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "q-provider.json")
	if providerContents(t, path) != `{"provider":"ollama","model":"gemma3:1b","encrypted":""}` {
		t.Fatal("unexpected initial settings")
	}
}

func TestUseModelDropsPriorKeyAndKeepsBackups(t *testing.T) {
	dir := makeTestProfile(t, t.TempDir())
	path := filepath.Join(dir, "q-provider.json")
	const prior = `{ "provider": "openai", "model": "gpt-5", "encrypted": "aBC+/def==" }`
	if err := os.WriteFile(path, []byte(prior), 0600); err != nil {
		t.Fatal(err)
	}
	var first string
	for i, model := range []string{"gemma3:4b", "gemma3:1b", "gemma3:1b"} {
		if err := useModel(dir, model); err != nil {
			t.Fatal(err)
		}
		body := providerContents(t, path)
		var v map[string]string
		// Q keeps no API key: the new settings hold none, and only the backup keeps the old file.
		if err := json.Unmarshal([]byte(body), &v); err != nil || len(v) != 3 || v["provider"] != "ollama" || v["model"] != model || v["encrypted"] != "" {
			t.Fatal("wrong model, or the old key was carried into the new settings")
		}
		if i == 0 {
			first = body
		}
	}
	contents, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(contents) != 4 {
		t.Fatal("expected library, settings, two distinct backups and no temporary files")
	}
	found := map[string]bool{}
	for _, item := range contents {
		if strings.HasSuffix(item.Name(), ".bak") {
			found[providerContents(t, filepath.Join(dir, item.Name()))] = true
		}
	}
	if !found[prior] || !found[first] {
		t.Fatal("original backup was lost or changed")
	}
	if providerContents(t, filepath.Join(dir, "library", "notes.db")) != "untouched" {
		t.Fatal("changed journal")
	}
}

func TestUseModelRejectsInvalidSettings(t *testing.T) {
	dir := makeTestProfile(t, t.TempDir())
	path := filepath.Join(dir, "q-provider.json")
	for i, bad := range []string{
		"", "{}", "null", "{", strings.Repeat("x", 65537),
		`{"provider":"off","model":"","encrypted":null}`,
		`{"provider":"off","model":"","encrypted":"\ud800"}`,
		`{"provider":"off","model":"","encrypted":"sensitive","encrypted":""}`,
		`{"provider":"off","model":"","Encrypted":"sensitive"}`,
		`{"provider":"off","model":"","encrypted":"sensitive","extra":0}`,
		`{"provider":"invalid","model":"","encrypted":""}`,
		`{"provider":"openai","model":"sk-sensitive","encrypted":""}`,
		`{"provider":"ollama","model":"oops space","encrypted":""}`,
		`{"provider":"off","model":"","encrypted":""} {}`,
		`{"provider":"off","model":"","encrypted":"` + strings.Repeat("x", 8193) + `"}`,
	} {
		if err := os.WriteFile(path, []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		err := useModel(dir, "gemma3:1b")
		if err == nil || strings.Contains(err.Error(), "sensitive") || providerContents(t, path) != bad {
			t.Fatalf("invalid settings case %d was accepted, exposed or modified", i)
		}
	}
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != 2 {
		t.Fatal("unexpected extra files")
	}
}

func TestUseModelRefusesSymlink(t *testing.T) {
	dir := makeTestProfile(t, t.TempDir())
	target := filepath.Join(t.TempDir(), "outside.json")
	if err := os.Symlink(target, filepath.Join(dir, "q-provider.json")); err != nil {
		t.Skip("symlinks unavailable")
	}
	if err := useModel(dir, "gemma3:4b"); err == nil {
		t.Fatal("replaced symlink")
	}
}
