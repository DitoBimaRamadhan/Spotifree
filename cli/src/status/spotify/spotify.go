package spotify

import (
	"os"

	"github.com/spotifast/cli/src/utils"
)

// Status holds the current state of the Spotify install relative to a
// Spotifast backup/apply.
type Status struct {
	backupable bool
	applied    bool
}

// Get inspects the Spotify Apps directory and the backup state folder.
func Get(appsPath string) Status {
	// backupable: a previous backup exists in the state folder
	backupDir := utils.GetStateFolder("Backup")
	backupable := false
	if entries, err := os.ReadDir(backupDir); err == nil {
		backupable = len(entries) > 0
	}

	// applied: the apps dir carries our injected xpui tree
	applied := false
	if _, err := os.Stat(appsPath + "/xpui"); err == nil {
		applied = true
	}

	return Status{backupable: backupable, applied: applied}
}

// IsBackupable reports whether a safe backup exists.
func (s Status) IsBackupable() bool { return s.backupable }

// IsApplied reports whether the client currently has Spotifast injection.
func (s Status) IsApplied() bool { return s.applied }
