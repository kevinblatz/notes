//go:build windows

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

const bytesPerGiB = 1 << 30

// kernel32 is a Windows KnownDLL. Load DXGI separately by absolute system path.
var hwKernel = syscall.NewLazyDLL("kernel32.dll")

type memoryStatusEx struct {
	length, load                                                                          uint32
	totalPhys, availPhys, totalPage, availPage, totalVirtual, availVirtual, availExtended uint64
}

func inspectHardware() (hardware, error) {
	var h hardware
	var mem memoryStatusEx
	mem.length = uint32(unsafe.Sizeof(mem))
	if ok, _, err := hwKernel.NewProc("GlobalMemoryStatusEx").Call(uintptr(unsafe.Pointer(&mem))); ok == 0 {
		return h, fmt.Errorf("reading physical memory: %w", err)
	}
	h.Available = float64(mem.availPhys) / bytesPerGiB
	h.RAM = float64(mem.totalPhys) / bytesPerGiB
	// SMBIOS includes RAM reserved for hardware. If unavailable, report the
	// smaller amount Windows can use, never virtual memory or page file space.
	var kib uint64
	installed := hwKernel.NewProc("GetPhysicallyInstalledSystemMemory")
	if installed.Find() == nil {
		if ok, _, _ := installed.Call(uintptr(unsafe.Pointer(&kib))); ok != 0 && kib >= mem.totalPhys/1024 {
			h.RAM = float64(kib) / (1 << 20)
		}
	}
	h.CPU = cpuModel()
	h.GPUs, h.VRAM = graphicsAdapters()
	h.Disk, h.DiskKnown = diskSpaceForModels(modelStoragePath())
	return h, nil
}

func cpuModel() string {
	path, _ := syscall.UTF16PtrFromString(`HARDWARE\DESCRIPTION\System\CentralProcessor\0`)
	var key syscall.Handle
	if syscall.RegOpenKeyEx(syscall.HKEY_LOCAL_MACHINE, path, 0, syscall.KEY_QUERY_VALUE, &key) != nil {
		return ""
	}
	defer syscall.RegCloseKey(key)
	name, _ := syscall.UTF16PtrFromString("ProcessorNameString")
	var buf [512]uint16
	var kind uint32
	size := uint32(unsafe.Sizeof(buf))
	if syscall.RegQueryValueEx(key, name, nil, &kind, (*byte)(unsafe.Pointer(&buf[0])), &size) != nil || kind != syscall.REG_SZ {
		return ""
	}
	return strings.TrimSpace(syscall.UTF16ToString(buf[:]))
}

// Match Ollama's default per-user model location and OLLAMA_MODELS override.
func modelStoragePath() string {
	dir := strings.TrimSpace(strings.Trim(os.Getenv("OLLAMA_MODELS"), " \t\r\n\"'"))
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return ""
		}
		dir = filepath.Join(home, ".ollama", "models")
	}
	// A relative override depends on the server's working directory.
	if !filepath.IsAbs(dir) || len(filepath.VolumeName(dir)) != 2 {
		return ""
	}
	return filepath.Clean(dir)
}

func diskSpaceForModels(path string) (float64, bool) {
	vol := filepath.VolumeName(path)
	if len(vol) != 2 || !filepath.IsAbs(path) {
		return 0, false // unknown or UNC, do not probe network shares
	}
	root, err := syscall.UTF16PtrFromString(vol + `\`)
	if err != nil {
		return 0, false
	}
	kind, _, _ := hwKernel.NewProc("GetDriveTypeW").Call(uintptr(unsafe.Pointer(root)))
	if kind != 2 && kind != 3 && kind != 6 { // removable, fixed or RAM disk
		return 0, false
	}
	for {
		info, err := os.Stat(path)
		if err == nil {
			if !info.IsDir() {
				return 0, false
			}
			break
		}
		parent := filepath.Dir(path)
		if !os.IsNotExist(err) || parent == path {
			return 0, false
		}
		path = parent
	}
	dir, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return 0, false
	}
	var free uint64
	ok, _, _ := hwKernel.NewProc("GetDiskFreeSpaceExW").Call(uintptr(unsafe.Pointer(dir)), uintptr(unsafe.Pointer(&free)), 0, 0)
	return float64(free) / bytesPerGiB, ok != 0
}

// DXGI_ADAPTER_DESC1 uses SIZE_T, unlike Win32_VideoController.AdapterRAM
// which cannot represent a modern GPU's memory above 4 GiB.
type adapterDesc1 struct {
	description                          [128]uint16
	vendor, device, subsystem, revision  uint32
	video, dedicatedSystem, sharedSystem uintptr
	luid                                 uint64
	flags                                uint32
}

type dxgiObject struct {
	vtable *[13]uintptr
}

func (obj *dxgiObject) release() {
	syscall.SyscallN(obj.vtable[2], uintptr(unsafe.Pointer(obj))) // IUnknown::Release
}

func addAdapter(names []string, largest float64, d *adapterDesc1) ([]string, float64) {
	if d.flags&3 != 0 { // remote or software adapter
		return names, largest
	}
	if name := strings.TrimSpace(syscall.UTF16ToString(d.description[:])); name != "" {
		names = append(names, name)
	}
	// Keep the largest single device. Never add GPUs or shared system memory.
	if v := float64(d.video) / bytesPerGiB; v > largest {
		largest = v
	}
	return names, largest
}

func graphicsAdapters() ([]string, float64) {
	var sysdir [32768]uint16
	n, _, _ := hwKernel.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&sysdir[0])), uintptr(len(sysdir)))
	if n == 0 || n >= uintptr(len(sysdir)) {
		return nil, 0
	}
	dll, err := syscall.LoadDLL(filepath.Join(syscall.UTF16ToString(sysdir[:n]), "dxgi.dll"))
	if err != nil {
		return nil, 0
	}
	defer dll.Release()
	create, err := dll.FindProc("CreateDXGIFactory1")
	if err != nil {
		return nil, 0
	}
	// IID_IDXGIFactory1 = 770aae78-f26f-4dba-a829-253c83d1b387
	iid := syscall.GUID{Data1: 0x770aae78, Data2: 0xf26f, Data3: 0x4dba, Data4: [8]byte{0xa8, 0x29, 0x25, 0x3c, 0x83, 0xd1, 0xb3, 0x87}}
	var factory *dxgiObject
	hr, _, _ := create.Call(uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&factory)))
	if int32(hr) < 0 || factory == nil {
		return nil, 0
	}
	defer factory.release()
	var names []string
	var largest float64
	for i := uintptr(0); i < 64; i++ {
		var adapter *dxgiObject
		// IDXGIFactory1::EnumAdapters1, then IDXGIAdapter1::GetDesc1.
		hr, _, _ = syscall.SyscallN(factory.vtable[12], uintptr(unsafe.Pointer(factory)), i, uintptr(unsafe.Pointer(&adapter)))
		if int32(hr) < 0 || adapter == nil {
			break
		}
		var d adapterDesc1
		hr, _, _ = syscall.SyscallN(adapter.vtable[10], uintptr(unsafe.Pointer(adapter)), uintptr(unsafe.Pointer(&d)))
		adapter.release()
		if int32(hr) >= 0 {
			names, largest = addAdapter(names, largest, &d)
		}
	}
	return names, largest
}
