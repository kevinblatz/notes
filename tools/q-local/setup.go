package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type machine interface {
	inspect() (hardware, error)
	notesRunning() (bool, error)
	installedApp() bool
	install() error
	launchOllama() error
}
type daemon interface {
	installed() ([]string, error)
	pull(string, func(string)) error
	test(string, bool) (bool, error)
}

const visionModel = "gemma3:4b"
const textModel = "gemma3:1b"

func recommend(h hardware, needInstall bool, models []string) string {
	// Leave room for Windows, charts, the journal and a short context. These are
	// estimates, not claims about GPU compatibility or a model's minimum specs.
	fits := func(model string, storage float64) bool {
		if slices.Contains(models, model) {
			return true
		}
		if needInstall {
			storage += 8
		}
		return h.DiskKnown && h.Disk >= storage
	}
	if h.RAM >= 15 && (h.Available >= 8 || h.VRAM >= 6 && h.Available >= 5) && fits(visionModel, 7) {
		return visionModel
	}
	if h.RAM >= 7 && h.Available >= 4 && fits(textModel, 2) {
		return textModel
	}
	return ""
}

type wizard struct {
	pc     machine
	client daemon
	in     *bufio.Reader
	out    io.Writer
	wait   time.Duration
}

func (w *wizard) say(format string, args ...any) { fmt.Fprintf(w.out, format+"\n", args...) }
func (w *wizard) choice(prompt string) (string, error) {
	fmt.Fprint(w.out, prompt)
	value, err := w.in.ReadString('\n')
	answer := strings.TrimSpace(strings.ToLower(value))
	if err != nil || answer == "q" || answer == "n" || answer == "no" {
		return "", errors.New("Setup cancelled.")
	}
	return answer, nil
}
func (w *wizard) ensureClosed() error {
	for {
		running, err := w.pc.notesRunning()
		if err != nil {
			return errors.New("Couldn't check whether Trading Notes is running. Please try again.")
		}
		if !running {
			return nil
		}
		w.say("Save your work. Right-click Trading Notes in the system tray and choose Quit.")
		w.say("Closing the window with X leaves the app running.")
		if _, err = w.choice("Press Enter after quitting, or Q to cancel. "); err != nil {
			return err
		}
	}
}
func (w *wizard) run(checkOnly bool) error {
	w.say("Q  /  Local AI setup\n")
	h, err := w.pc.inspect()
	if err != nil {
		return err
	}
	if h.CPU != "" {
		w.say("Processor       %s", h.CPU)
	}
	w.say("Memory          %.1f GiB total / %.1f GiB available", h.RAM, h.Available)
	if len(h.GPUs) > 0 {
		w.say("Graphics        %s", strings.Join(h.GPUs, ", "))
	} else {
		w.say("Graphics        Unconfirmed. CPU inference may be slow.")
	}
	if h.VRAM > 0 {
		w.say("Video memory    %.1f GiB dedicated on the largest adapter", h.VRAM)
	}
	if h.DiskKnown {
		w.say("Free space      %.1f GiB on the model drive", h.Disk)
	}
	names, offline := w.client.installed()
	needsApp := offline != nil && !w.pc.installedApp()
	model := recommend(h, needsApp, names)
	w.say("")
	if model == "" {
		return errors.New("Not enough free memory or verified disk space for this setup. Close heavy apps or free disk space and retry. Local voice logging works without Ollama.")
	}
	if model == visionModel {
		w.say("Recommended     Gemma 3 4B / chat and screenshot review")
	} else {
		w.say("Recommended     Gemma 3 1B / text only. Screenshot review is unavailable.")
		w.say("Free more memory and run setup again to check for the 4B image model.")
	}
	if checkOnly {
		return nil
	}
	dir, err := profilePath()
	if err != nil {
		return err
	}
	old, err := readProvider(filepath.Join(dir, "q-provider.json"))
	if err != nil {
		return err
	}
	var before providerSettings
	if old != nil {
		if before, err = decodeProvider(old); err != nil {
			return err
		}
	}
	if needsApp {
		w.say("Install         Ollama for Windows with WinGet (about 2 GB download).")
	}
	if !slices.Contains(names, model) {
		size := "about 3.4 GB"
		if model == textModel {
			size = "about 806 MB"
		}
		w.say("Model           %s if missing (%s).", model, size)
	} else {
		w.say("Model           %s is already installed.", model)
	}
	w.say("This tests a sample request and switches Q to local Ollama only if it passes.")
	w.say("No journal data is sent. The settings it changes are backed up first.")
	if before.Provider == "openai" || before.Encrypted != "" {
		w.say("Q no longer uses OpenAI or keeps an API key. The saved key leaves Q's settings and stays")
		w.say("only in the backup, %s. Delete that file if you don't need it.", filepath.Join(dir, "q-provider.json.*.bak"))
	}
	w.say("Voice logging runs separately. Q doesn't need an API key.")
	answer, err := w.choice("\nEnter to continue, Q to cancel. ")
	if err != nil {
		return err
	}
	if answer != "" && answer != "y" && answer != "yes" {
		return errors.New("No changes made.")
	}
	if needsApp {
		w.say("Installing Ollama through the Windows Package Manager...")
		if err = w.pc.install(); err != nil {
			return err
		}
	}
	if offline != nil {
		w.say("Waiting for Ollama on this PC...")
		if _, e := w.client.installed(); e != nil {
			// WinGet may start the desktop app. Give it a chance before trying once.
			if needsApp && w.wait >= 5*time.Second {
				time.Sleep(4 * time.Second)
			}
			if _, e = w.client.installed(); e != nil {
				_ = w.pc.launchOllama()
			}
		}
		deadline := time.Now().Add(w.wait)
		for {
			names, err = w.client.installed()
			if err == nil {
				break
			}
			if time.Now().After(deadline) {
				return errors.New("Open Ollama from Start and try again. Q needs the local service on 127.0.0.1:11434.")
			}
			time.Sleep(time.Second)
		}
	}
	if !slices.Contains(names, model) {
		err = w.client.pull(model, func(s string) { fmt.Fprintf(w.out, "\r%-70s", s) })
		w.say("")
		if err != nil {
			return err
		}
	}
	w.say("Testing a local response. The first load can take a couple minutes...")
	vision, err := w.client.test(model, model == visionModel)
	if err != nil {
		return err
	}
	if model == visionModel && !vision {
		return errors.New("The image test did not pass.")
	}
	if err = w.ensureClosed(); err != nil {
		return err
	}
	now, err := readProvider(filepath.Join(dir, "q-provider.json"))
	if err != nil || string(now) != string(old) {
		return errors.New("Q settings changed while setup was running. Run setup again.")
	}
	if err = useModel(dir, model); err != nil {
		return err
	}
	w.say("\nReady. Q is configured for %s. Keep Ollama running.", model)
	if vision {
		w.say("The model accepted a test image and returned a structured response.")
	}
	w.say("Open Q - Trading Notes from Start to try it. You can revert under Q settings > AI.")
	return nil
}
