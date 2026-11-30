package cmd

import (
	"os"
	"path/filepath"

	"github.com/spotifast/cli/src/utils"
)

// BlockSpotifyUpdates toggles Spotify auto-update blocking. This replica
// enforces the setting through Spotify's prefs file plus a marker file in
// the state folder (the original performs a byte-level executable patch,
// which is version-specific and out of scope here).
func BlockSpotifyUpdates(block bool) {
	setPref("auto_update_disabled", boolStr(block))

	marker := filepath.Join(backupFolder, "updates-blocked")
	if block {
		utils.CheckExistAndCreate(backupFolder)
		if _, err := os.Create(marker); err == nil {
			utils.PrintSuccess("Spotify updates blocked.")
		}
	} else {
		utils.CheckExistAndDelete(marker)
		utils.PrintSuccess("Spotify updates unblocked.")
	}
	utils.PrintInfo("Restart Spotify for the change to take effect.")
}

func boolStr(b bool) string {
	if b {
		return "true"
	}
	return "false"
}
