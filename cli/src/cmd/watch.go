package cmd

import (
	"time"

	"github.com/spotifast/cli/src/utils"
)

func watchLoop(paths []string, liveUpdate bool, onChange func()) {
	utils.PrintInfo("Watching for changes… Press Ctrl+C to stop.")
	interval := 500 * time.Millisecond
	if !liveUpdate {
		// only watch but do not auto-apply
		interval = 1 * time.Second
	}
	utils.PollWatcher(paths, interval, func() {
		utils.PrintInfo("Change detected, refreshing…")
		onChange()
		if liveUpdate {
			SpotifyRestart()
		}
	})
}

// Watch watches the active theme folder.
func Watch(liveUpdate bool) {
	folder := currentThemeFolder()
	if folder == "" {
		utils.PrintError("No current theme set.")
		return
	}
	watchLoop([]string{folder}, liveUpdate, RefreshTheme)
}

// WatchExtensions watches extension files.
func WatchExtensions(names []string, liveUpdate bool) {
	paths := []string{utils.UserExtensionsFolder}
	for _, n := range names {
		if p, err := utils.GetExtensionPath(n); err == nil {
			paths = append(paths, p)
		}
	}
	watchLoop(paths, liveUpdate, func() { RefreshExtensions(names...) })
}

// WatchCustomApp watches custom app folders.
func WatchCustomApp(names []string, liveUpdate bool) {
	paths := []string{utils.UserAppsFolder}
	for _, n := range names {
		if p, err := utils.GetCustomAppPath(n); err == nil {
			paths = append(paths, p)
		}
	}
	watchLoop(paths, liveUpdate, func() { RefreshApps(names...) })
}
