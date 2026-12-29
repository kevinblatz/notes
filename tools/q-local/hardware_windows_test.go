//go:build windows

package main

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"unsafe"
)

func TestNativeMemoryLayouts(t *testing.T) {
	if unsafe.Sizeof(memoryStatusEx{}) != 64 {
		t.Fatal("MEMORYSTATUSEX size mismatch")
	}
	var d adapterDesc1
	if unsafe.Sizeof(uintptr(0)) == 8 && (unsafe.Sizeof(d) != 312 || unsafe.Offsetof(d.video) != 272 || unsafe.Offsetof(d.flags) != 304) {
		t.Fatal("DXGI_ADAPTER_DESC1 layout mismatch")
	}
}

func TestDedicatedVideoMemoryOnly(t *testing.T) {
	if unsafe.Sizeof(uintptr(0)) < 8 {
		t.Skip("64-bit Windows required")
	}
	var names []string
	var vram float64
	for i, bits := range []uint32{0, 0, 0, 1, 2} {
		size := []uint64{12, 16, 8, 24, 32}[i]
		d := adapterDesc1{video: uintptr(size * bytesPerGiB), sharedSystem: uintptr(4 * size * bytesPerGiB), flags: bits}
		name, _ := syscall.UTF16FromString(" Hardware adapter ")
		copy(d.description[:], name)
		names, vram = addAdapter(names, vram, &d)
	}
	if vram != 16 || len(names) != 3 || names[0] != "Hardware adapter" {
		t.Fatalf("got %v, %v GiB", names, vram)
	}
}

func TestOllamaStorage(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Setenv("OLLAMA_MODELS", "")
	if got := modelStoragePath(); got != filepath.Join(home, ".ollama", "models") {
		t.Fatalf("wrong default path %q", got)
	}
	dir := filepath.Join(home, "Owner's models & tests", "models")
	t.Setenv("OLLAMA_MODELS", `"`+dir+`"`)
	if got := modelStoragePath(); got != dir {
		t.Fatalf("wrong override %q", got)
	}
	if _, ok := diskSpaceForModels(dir); !ok {
		t.Error("did not use the closest existing directory")
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Error("inspection created the model directory")
	}
	for _, invalid := range []string{`relative\models`, `D:models`, `\\server\share\models`} {
		t.Setenv("OLLAMA_MODELS", invalid)
		if got := modelStoragePath(); got != "" {
			t.Errorf("%q should be unknown", got)
		}
	}
}

func TestInspectWindowsHost(t *testing.T) {
	t.Setenv("OLLAMA_MODELS", t.TempDir())
	h, err := inspectHardware()
	if err != nil || h.RAM <= 0 || h.Available < 0 || h.Available > h.RAM || !h.DiskKnown || h.Disk < 0 || h.VRAM < 0 {
		t.Fatalf("invalid host report %+v, error %v", h, err)
	}
	// CI can be headless. A missing DXGI device is valid.
	if len(h.GPUs) == 0 && h.VRAM != 0 {
		t.Fatal("no hardware adapters but positive dedicated memory")
	}
}
