//go:build windows

package isAdmin

import "golang.org/x/sys/windows"

// Check returns true if the process runs with administrator privileges.
func Check(bypass bool) bool {
	if bypass {
		return false
	}
	token, err := windows.OpenCurrentProcessToken()
	if err != nil {
		return false
	}
	defer token.Close()
	return token.IsElevated()
}
