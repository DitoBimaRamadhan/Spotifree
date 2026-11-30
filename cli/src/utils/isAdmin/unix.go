//go:build !windows

package isAdmin

import "os"

// Check returns true if the process runs as root.
func Check(bypass bool) bool {
	return !bypass && os.Getuid() == 0
}
