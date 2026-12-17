package main

// Memory and storage use GiB. Unknown video memory is zero.
type hardware struct {
	RAM, Available, VRAM, Disk float64
	GPUs                       []string
	CPU                        string
	DiskKnown                  bool
}
