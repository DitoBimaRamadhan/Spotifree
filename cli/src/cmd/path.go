package cmd

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"

	"github.com/spotifree/cli/src/utils"
)

func currentThemeFolder() string {
	name := settingSection.Key("current_theme").String()
	if name == "" {
		return ""
	}
	return getThemeFolder(name)
}

// ThemeAllAssetsPath returns the user themes folder.
func ThemeAllAssetsPath() string { return userThemesFolder }

// ThemeAssetPath returns a specific asset path of the active theme.
func ThemeAssetPath(option string) string {
	folder := currentThemeFolder()
	if folder == "" {
		utils.PrintError("No current theme set.")
		os.Exit(1)
	}
	switch option {
	case "root":
		return folder
	case "folder":
		return folder
	case "color":
		return filepath.Join(folder, "color.ini")
	case "css":
		return filepath.Join(folder, "user.css")
	case "js":
		return filepath.Join(folder, "theme.js")
	case "assets":
		return filepath.Join(folder, "assets")
	}
	utils.PrintError("Invalid option. Available: root, folder, color, css, js, assets")
	os.Exit(1)
	return ""
}

// ExtensionAllPath returns the extensions folder.
func ExtensionAllPath() string { return utils.UserExtensionsFolder }

// ExtensionPath resolves a single extension path.
func ExtensionPath(name string) string {
	p, err := utils.GetExtensionPath(name)
	if err != nil {
		utils.PrintError("extension not found")
		os.Exit(1)
	}
	return p
}

// AppAllPath returns the user custom apps folder.
func AppAllPath() string { return utils.UserAppsFolder }

// AppPath resolves a single custom app path.
func AppPath(name string) string {
	p, err := utils.GetCustomAppPath(name)
	if err != nil {
		utils.PrintError("custom app not found")
		os.Exit(1)
	}
	return p
}

// AllPaths returns a multiline listing of key paths.
func AllPaths() string {
	return joinPaths([]string{
		"Spotify executable path: " + utils.FindAppPath(),
		"Spotify prefs path:     " + utils.FindPrefFilePath(),
		"Config path:            " + GetConfigPath(),
		"Themes folder:          " + ThemeAllAssetsPath(),
		"Extensions folder:      " + ExtensionAllPath(),
		"Custom apps folder:     " + AppAllPath(),
		"Backup folder:          " + backupFolder,
		"Spotifree folder:       " + GetSpotifreeFolder(),
	})
}

// ShowConfigDirectory opens the config directory in the system file viewer.
func ShowConfigDirectory() {
	dir := filepath.Dir(GetConfigPath())
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("explorer", dir)
	case "darwin":
		cmd = exec.Command("open", dir)
	default:
		cmd = exec.Command("xdg-open", dir)
	}
	_ = cmd.Start()
}
