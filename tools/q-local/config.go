package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

// Mirror the packaged app in src/main/index.ts. Never guess at a development
// profile or create a new library if Trading Notes hasn't been run yet.
func profilePath() (string, error) {
	dir := os.Getenv("TRADING_NOTES_DATA_DIR")
	if dir == "" {
		base := os.Getenv("APPDATA")
		if base == "" {
			return "", errors.New("Could not locate the Windows application data folder.")
		}
		dir = filepath.Join(base, "Trading Notes")
	}
	dir = filepath.Clean(dir)
	if err := verifyProfile(dir); err != nil {
		return "", err
	}
	return dir, nil
}

func verifyProfile(dir string) error {
	if filepath.IsAbs(dir) {
		info, err := os.Lstat(filepath.Join(dir, "library", "notes.db"))
		if err == nil && info.Mode().IsRegular() {
			return nil
		}
	}
	return errors.New("Could not find an existing Trading Notes library. Open Trading Notes once, then quit it and try again.")
}

type providerSettings struct {
	Provider  string `json:"provider"`
	Model     string `json:"model"`
	Encrypted string `json:"encrypted"`
}

var providerModel = regexp.MustCompile(`^[a-zA-Z0-9._:/-]{0,100}$`)
var invalidSettings = errors.New("Q's provider settings could not be verified. Check q-provider.json before trying again.")

// Keep the encrypted field opaque. The strict saved schema in src/main/qAi.ts
// requires all three strings. Ordinary Go struct decoding also accepts null,
// case-insensitive keys and duplicates, which might discard a saved credential.
func decodeProvider(raw []byte) (providerSettings, error) {
	if !utf8.Valid(raw) || !json.Valid(raw) {
		return providerSettings{}, invalidSettings
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if first, err := d.Token(); err != nil || first != json.Delim('{') {
		return providerSettings{}, invalidSettings
	}
	var s providerSettings
	fields := map[string]*string{"provider": &s.Provider, "model": &s.Model, "encrypted": &s.Encrypted}
	for d.More() {
		key, _ := d.Token()
		name, _ := key.(string)
		value, _ := d.Token()
		text, ok := value.(string)
		// encoding/json silently replaces malformed UTF-16 escapes with U+FFFD.
		if !ok || fields[name] == nil || strings.ContainsRune(text, utf8.RuneError) {
			return providerSettings{}, invalidSettings
		}
		*fields[name] = text
		delete(fields, name)
	}
	model := strings.TrimSpace(s.Model)
	if len(fields) != 0 || (s.Provider != "off" && s.Provider != "ollama" && s.Provider != "openai") ||
		!providerModel.MatchString(model) || strings.HasPrefix(model, "sk-") || len(utf16.Encode([]rune(s.Encrypted))) > 8192 {
		return providerSettings{}, invalidSettings
	}
	return s, nil
}

// A missing settings file is normal on first use. A damaged or unreadable file
// must never be treated as missing. Keep file contents out of diagnostics.
func readProvider(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	const maxSize = 64 << 10
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > maxSize {
		return nil, invalidSettings
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, invalidSettings
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxSize+1))
	if err != nil || int64(len(data)) != info.Size() {
		return nil, invalidSettings
	}
	return data, nil
}

// CreateTemp uses exclusive creation. A second run can never overwrite an
// earlier backup. Both temporary and backup files stay outside library/.
func writeProviderCopy(dir, pattern string, data []byte) (string, error) {
	f, err := os.CreateTemp(dir, pattern)
	if err != nil {
		return "", err
	}
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		if saved, e := readProvider(f.Name()); e != nil || !bytes.Equal(saved, data) {
			err = invalidSettings
		}
	}
	if err != nil {
		os.Remove(f.Name())
		return "", err
	}
	return f.Name(), nil
}

// Call while Trading Notes is closed. Q reads these settings at startup.
func useModel(dir, model string) error {
	if model != "gemma3:1b" && model != "gemma3:4b" {
		return errors.New("Choose gemma3:1b or gemma3:4b.")
	}
	if err := verifyProfile(dir); err != nil {
		return err
	}
	path := filepath.Join(dir, "q-provider.json")
	old, err := readProvider(path)
	if err != nil {
		return err
	}
	// Q keeps no API key: a key an earlier version saved is not carried into the new settings.
	// The backup written below keeps the old file as it was.
	next := providerSettings{Provider: "ollama", Model: model}
	if old != nil {
		current, err := decodeProvider(old)
		if err != nil {
			return err
		}
		if current == next {
			return nil
		}
	}
	data, err := json.Marshal(next)
	if err != nil {
		return invalidSettings
	}
	temp, err := writeProviderCopy(dir, ".q-provider-*.tmp", data)
	if err != nil {
		return err
	}
	defer os.Remove(temp)
	if old != nil {
		if _, err := writeProviderCopy(dir, "q-provider.json.*.bak", old); err != nil {
			return err
		}
	}
	if current, err := readProvider(path); err != nil || !bytes.Equal(old, current) {
		return errors.New("Q settings changed during setup. Close Trading Notes and try again.")
	}
	// Same-directory replacement. Never delete the existing file to make room.
	if err := os.Rename(temp, path); err != nil {
		return err
	}
	saved, err := readProvider(path)
	if err != nil || !bytes.Equal(saved, data) {
		return invalidSettings
	}
	return nil
}
