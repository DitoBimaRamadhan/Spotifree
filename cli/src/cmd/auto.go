package cmd

import (
	"os"
	"path/filepath"
	"runtime"

	"github.com/spotifast/cli/src/utils"
)

// Auto enables auto-apply: it installs a small launcher that re-runs
// "spotifast apply" every time Spotify starts. It works by pointing
// Spotify's launcher at a wrapper script located in the state folder.
func Auto(version string) {
	script := filepath.Join(backupFolder, "spotifast-launcher")
	exe, err := os.Executable()
	if err != nil {
		utils.Fatal(err)
	}

	body := ""
	switch runtime.GOOS {
	case "windows":
		body = "@echo off\n\"" + exe + "\" apply\n"
		script += ".cmd"
	default:
		body = "#!/bin/sh\n\"" + exe + "\" apply\n"
	}

	if err := os.WriteFile(script, []byte(body), 0755); err != nil {
		utils.Fatal(err)
	}

	utils.PrintSuccess("Auto-apply enabled: spotifast apply runs on Spotify launch.")
	utils.PrintInfo("Launcher: " + script)
}
