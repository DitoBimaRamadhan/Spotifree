package cmd

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/spotifast/cli/src/utils"
	spotifystatus "github.com/spotifast/cli/src/status/spotify"
)

// Backup copies the stock Spotify app files into the backup folder, extracts
// the .spa archives into the raw folder, and pre-processes them into the
// themed folder for later application.
func Backup(version string, silent bool) {
	if isAppX {
		utils.PrintWarning("Spotify is installed via Microsoft Store. Backup may be incomplete.")
		if !silent && !ReadAnswer("Continue anyway?", false, false) {
			return
		}
	}

	stat := spotifystatus.Get(appPath)
	if stat.IsBackupable() {
		if !silent && !ReadAnswer("Backup already exists. Overwrite?", false, false) {
			utils.PrintInfo("Backup kept as-is.")
			return
		}
		clearBackup()
	}

	spinner, _ := utils.Spinner.Start("Backing up Spotify app files")
	// copy stock files into backup folder
	if err := copyStockApps(); err != nil {
		spinner.Fail("Backup failed: " + err.Error())
		utils.Fatal(err)
	}

	// extract .spa archives into raw folder
	if err := extractSpas(); err != nil {
		spinner.Fail("Extraction failed: " + err.Error())
		utils.Fatal(err)
	}

	// pre-process: copy raw into themed
	utils.CheckExistAndCreate(themedFolder)
	if err := utils.Copy(rawFolder, themedFolder, true, nil); err != nil {
		spinner.Fail("Preprocess failed: " + err.Error())
		utils.Fatal(err)
	}
	spinner.Success("Backup complete")

	backupSection.Key("version").SetValue(utils.GetSpotifyVersion(prefsPath))
	backupSection.Key("with").SetValue(version)
	if err := cfg.Write(); err != nil {
		utils.PrintWarning("Failed to save config: " + err.Error())
	}
}

func copyStockApps() error {
	entries, err := os.ReadDir(appPath)
	if err != nil {
		return err
	}
	utils.CheckExistAndCreate(backupFolder)
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		src := filepath.Join(appPath, e.Name())
		// keep a copy of .spa for restore; copy everything else too
		if err := utils.Copy(src, filepath.Join(backupFolder, e.Name()), false, nil); err != nil {
			return err
		}
	}
	return nil
}

func extractSpas() error {
	utils.CheckExistAndCreate(rawFolder)
	for _, name := range []string{"xpui.spa", "login.spa"} {
		archive := filepath.Join(backupFolder, name)
		if _, err := os.Stat(archive); err != nil {
			continue
		}
		dest := filepath.Join(rawFolder, strings.TrimSuffix(name, ".spa"))
		utils.CheckExistAndCreate(dest)
		if err := utils.Unzip(archive, dest); err != nil {
			return err
		}
	}
	return nil
}

// clearBackup wipes backup/raw/themed folders and resets backup metadata.
func clearBackup() {
	for _, dir := range []string{backupFolder, rawFolder, themedFolder} {
		utils.CheckExistAndDelete(dir)
		utils.CheckExistAndCreate(dir)
	}
	backupSection.Key("version").SetValue("")
	backupSection.Key("with").SetValue("")
	cfg.Write()
}

// Clear removes the existing backup after confirmation.
func Clear() {
	stat := spotifystatus.Get(appPath)
	if !stat.IsBackupable() {
		utils.PrintWarning("No valid backup found.")
		return
	}
	if !ReadAnswer("Clear backup? This cannot be undone.", false, false) {
		return
	}
	clearBackup()
	utils.PrintSuccess("Backup cleared.")
}

// Restore restores the original Spotify app files from backup.
func Restore() {
	checkState()
	utils.PrintInfo("Restoring Spotify to original state…")
	utils.CheckExistAndDelete(appDestPath)
	utils.CheckExistAndCreate(appDestPath)
	if err := utils.Copy(backupFolder, appDestPath, false, nil); err != nil {
		utils.Fatal(err)
	}
	clearBackup()
	utils.PrintSuccess("Restore complete.")
}

// CheckStates validates that a backup exists and matches the current state.
func CheckStates() {
	checkState()
}

func checkState() {
	stat := spotifystatus.Get(appPath)
	if !stat.IsBackupable() {
		utils.PrintError("No backup found. Run \"spotifast backup\" first.")
		os.Exit(1)
	}
}
