//go:build windows

package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

type windowsPC struct{}

func (windowsPC) inspect() (hardware, error) { return inspectHardware() }
func (windowsPC) notesRunning() (bool, error) {
	snap, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return false, err
	}
	defer syscall.CloseHandle(snap)
	var entry syscall.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err = syscall.Process32First(snap, &entry); err == nil; err = syscall.Process32Next(snap, &entry) {
		if strings.EqualFold(syscall.UTF16ToString(entry.ExeFile[:]), "Trading Notes.exe") {
			return true, nil
		}
	}
	if errors.Is(err, syscall.ERROR_NO_MORE_FILES) {
		return false, nil
	}
	return false, err
}
func localProgram(parts ...string) string {
	base := os.Getenv("LOCALAPPDATA")
	if !filepath.IsAbs(base) || len(filepath.VolumeName(base)) != 2 {
		return ""
	}
	return filepath.Join(append([]string{base}, parts...)...)
}
func ollamaApp() string { return localProgram("Programs", "Ollama", "ollama app.exe") }
func (windowsPC) installedApp() bool {
	for _, path := range []string{ollamaApp(), localProgram("Programs", "Ollama", "ollama.exe")} {
		if s, err := os.Stat(path); err == nil && s.Mode().IsRegular() {
			return true
		}
	}
	return false
}
func (windowsPC) launchOllama() error {
	path := ollamaApp()
	cmd := exec.Command(path)
	cmd.Dir = filepath.Dir(path)
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
func (windowsPC) install() error {
	const fallback = "WinGet could not install Ollama. Install it from https://ollama.com/download/windows then run Q Local Setup again."
	manager := localProgram("Microsoft", "WindowsApps", "winget.exe")
	if manager == "" {
		return errors.New(fallback)
	}
	if free, ok := diskSpaceForModels(os.Getenv("LOCALAPPDATA")); ok && free < 8 {
		return errors.New("Ollama needs space on the Windows profile drive. Free at least 8 GiB and try again.")
	}
	cmd := exec.Command(manager, "install", "--id", "Ollama.Ollama", "--exact", "--source", "winget", "--scope", "user", "--silent")
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		return errors.New(fallback)
	}
	return nil
}
func main() {
	w := &wizard{pc: windowsPC{}, client: localOllama(), in: bufio.NewReader(os.Stdin), out: os.Stdout, wait: 90 * time.Second}
	check := len(os.Args) > 1 && os.Args[1] == "--check"
	err := w.run(check)
	if err != nil {
		fmt.Println("\nSetup stopped.", err)
	}
	if !check {
		fmt.Print("\nPress Enter to close. ")
		_, _ = w.in.ReadString('\n')
	}
	if err != nil {
		os.Exit(1)
	}
}
