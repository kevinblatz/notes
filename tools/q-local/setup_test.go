package main

import (
	"bufio"
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// No subprocesses, network or actual user profile. Inventory reads are allowed
// before consent. Record all other calls, including the final app-closed check.
type setupFixture struct {
	hardware
	profile, failAt string
	app, online     bool
	models, actions []string
	openChecks      int
	onProbe         func()
	output          bytes.Buffer
}

func newSetupFixture(t *testing.T) *setupFixture {
	t.Helper()
	dir := makeTestProfile(t, t.TempDir())
	t.Setenv("TRADING_NOTES_DATA_DIR", dir)
	t.Cleanup(func() {
		if providerContents(t, filepath.Join(dir, "library", "notes.db")) != "untouched" {
			t.Error("setup changed the journal")
		}
	})
	return &setupFixture{profile: filepath.Join(dir, "q-provider.json"),
		hardware: hardware{CPU: "test cpu", RAM: 16, Available: 8, Disk: 15, DiskKnown: true}}
}
func (f *setupFixture) run(input string, check bool) error {
	w := wizard{pc: f, client: f, in: bufio.NewReader(strings.NewReader(input)), out: &f.output}
	return w.run(check)
}
func (f *setupFixture) action(name string) error {
	f.actions = append(f.actions, name)
	if name == f.failAt {
		return errors.New("mock failure")
	}
	return nil
}
func (f *setupFixture) inspect() (hardware, error) { return f.hardware, nil }
func (f *setupFixture) installedApp() bool         { return f.app }
func (f *setupFixture) installed() ([]string, error) {
	if !f.online {
		return nil, errors.New("offline")
	}
	return f.models, nil
}
func (f *setupFixture) install() error {
	f.app = true
	f.online = f.failAt != "offline" && f.failAt != "no auto launch"
	return f.action("install")
}
func (f *setupFixture) launchOllama() error {
	f.online = f.failAt != "offline"
	return f.action("launch")
}
func (f *setupFixture) pull(model string, progress func(string)) error {
	progress("mock progress")
	return f.action("pull " + model)
}
func (f *setupFixture) test(model string, vision bool) (bool, error) {
	if f.onProbe != nil {
		f.onProbe()
	}
	mode := "text"
	if vision {
		mode = "image"
	}
	return vision && f.failAt != "vision", f.action(mode + " " + model)
}
func (f *setupFixture) notesRunning() (bool, error) {
	f.openChecks--
	return f.openChecks >= 0, f.action("check closed")
}
func (f *setupFixture) unchanged(t *testing.T, original string) {
	t.Helper()
	files, err := os.ReadDir(filepath.Dir(f.profile))
	want := 1
	if original != "" {
		want++
		if providerContents(t, f.profile) != original {
			t.Error("existing settings changed")
		}
	}
	if err != nil || len(files) != want {
		t.Fatalf("unexpected profile contents %v, %v", files, err)
	}
}

func TestSetupCheckIsReadOnly(t *testing.T) {
	for _, online := range []bool{false, true} {
		f := newSetupFixture(t)
		f.online = online
		// --check should not even require the app's library to exist.
		t.Setenv("TRADING_NOTES_DATA_DIR", filepath.Join(t.TempDir(), "missing"))
		if err := f.run("", true); err != nil || len(f.actions) != 0 || !strings.Contains(f.output.String(), "4B") {
			t.Fatalf("check: %v, %v, %s", err, f.actions, f.output.String())
		}
		f.unchanged(t, "")
	}
}

func TestSetupConsentBeforeActions(t *testing.T) {
	for _, input := range []string{"", "y", "q\n", "N\n", "no\r\n", "maybe\n"} {
		f := newSetupFixture(t)
		if err := f.run(input, false); err == nil || len(f.actions) != 0 {
			t.Fatalf("input %q led to %v, err %v", input, f.actions, err)
		}
		s := f.output.String()
		if !strings.Contains(s, "WinGet") || !strings.Contains(s, visionModel) || !strings.Contains(s, "Enter to continue") {
			t.Fatal("missing disclosure or confirmation prompt")
		}
		f.unchanged(t, "")
	}
}

func TestSetupModelSelection(t *testing.T) {
	for _, tc := range []struct {
		name, input, model string
		prepare            func(*setupFixture)
		actions            []string
	}{
		{"install and test image", "\n", visionModel, func(*setupFixture) {},
			[]string{"install", "pull " + visionModel, "image " + visionModel, "check closed"}},
		{"start after silent install", "\n", visionModel, func(f *setupFixture) { f.failAt = "no auto launch" },
			[]string{"install", "launch", "pull " + visionModel, "image " + visionModel, "check closed"}},
		{"low memory text only", "Yes\r\n", textModel, func(f *setupFixture) { f.RAM = 8; f.Available = 4; f.Disk = 10 },
			[]string{"install", "pull " + textModel, "text " + textModel, "check closed"}},
		{"restart and reuse existing model", "y\n\n", visionModel, func(f *setupFixture) {
			f.app = true
			f.VRAM = 6
			f.Available = 5
			f.models = []string{visionModel}
			f.openChecks = 1
		},
			[]string{"launch", "image " + visionModel, "check closed", "check closed"}},
		{"known model with unknown disk", "\n", textModel, func(f *setupFixture) { f.online = true; f.DiskKnown = false; f.models = []string{textModel} },
			[]string{"text " + textModel, "check closed"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newSetupFixture(t)
			tc.prepare(f)
			if err := f.run(tc.input, false); err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(f.actions, tc.actions) {
				t.Fatalf("got %v, want %v", f.actions, tc.actions)
			}
			saved, err := decodeProvider([]byte(providerContents(t, f.profile)))
			if err != nil || saved.Provider != "ollama" || saved.Model != tc.model {
				t.Fatalf("wrong provider for %s", tc.model)
			}
			if tc.model == textModel && !strings.Contains(f.output.String(), "text only") {
				t.Error("missing text-only warning")
			}
		})
	}
}

func TestSetupFailurePreservesProfile(t *testing.T) {
	const old = `{"provider":"openai","model":"gpt-5","encrypted":"prior-profile-secret"}`
	for _, stage := range []string{"memory", "storage", "install", "offline", "pull " + visionModel, "image " + visionModel, "vision", "check closed", "quit cancelled"} {
		t.Run(stage, func(t *testing.T) {
			for _, original := range []string{"", old} {
				f := newSetupFixture(t)
				if original != "" {
					if err := os.WriteFile(f.profile, []byte(original), 0600); err != nil {
						t.Fatal(err)
					}
				}
				f.failAt = stage
				switch stage {
				case "memory":
					f.Available = 3
				case "storage":
					f.Disk = 9
				case "quit cancelled":
					f.openChecks = 1
				}
				if err := f.run("yes\nq\n", false); err == nil {
					t.Fatal("setup unexpectedly succeeded")
				}
				if strings.Contains(f.output.String(), "prior-profile-secret") {
					t.Fatal("printed provider credentials")
				}
				if (stage == "memory" || stage == "storage") && len(f.actions) > 0 {
					t.Fatalf("insufficient resources, got %v", f.actions)
				}
				f.unchanged(t, original)
			}
		})
	}
}

func TestSetupConcurrentProfileEdit(t *testing.T) {
	f := newSetupFixture(t)
	const other = `{"provider":"off","model":"","encrypted":""}`
	f.onProbe = func() {
		if err := os.WriteFile(f.profile, []byte(other), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.run("yes\n", false); err == nil {
		t.Fatal("ignored new settings written during probe")
	}
	f.unchanged(t, other)
}

// Q keeps no API key: the OpenAI line shows only for settings that named OpenAI or held a key, it
// names the backup that keeps that key, and the new settings hold none.
func TestSetupDropsAnOldKey(t *testing.T) {
	for _, tc := range []struct {
		name, old string
		told      bool
	}{
		{"no earlier settings", "", false},
		{"built-in, no key", `{"provider":"off","model":"","encrypted":""}`, false},
		{"ollama, no key", `{"provider":"ollama","model":"gemma3:1b","encrypted":""}`, false},
		{"openai with a key", `{"provider":"openai","model":"gpt-5","encrypted":"prior-profile-secret"}`, true},
		{"built-in with a key left over", `{"provider":"off","model":"","encrypted":"prior-profile-secret"}`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newSetupFixture(t)
			f.online = true
			f.models = []string{visionModel}
			if tc.old != "" {
				if err := os.WriteFile(f.profile, []byte(tc.old), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err := f.run("\n", false); err != nil {
				t.Fatal(err)
			}
			s := f.output.String()
			if strings.Contains(s, "no longer uses OpenAI") != tc.told {
				t.Fatalf("OpenAI line shown = %v, want %v:\n%s", !tc.told, tc.told, s)
			}
			if tc.told && !strings.Contains(s, filepath.Join(filepath.Dir(f.profile), "q-provider.json.*.bak")) {
				t.Fatal("the line does not name the backup that keeps the key")
			}
			if strings.Contains(s, "prior-profile-secret") {
				t.Fatal("printed provider credentials")
			}
			saved, err := decodeProvider([]byte(providerContents(t, f.profile)))
			if err != nil || saved.Provider != "ollama" || saved.Encrypted != "" {
				t.Fatalf("new settings %+v, %v", saved, err)
			}
		})
	}
}
