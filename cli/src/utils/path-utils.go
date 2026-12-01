package utils

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// MigrateConfigFolder migrates a legacy ".spicetify" folder on Windows.
func MigrateConfigFolder() {
	if runtime.GOOS == "windows" {
		source := filepath.Join(os.Getenv("USERPROFILE"), ".spicetify")
		if _, err := os.Stat(source); err == nil {
			destination := GetSpotifreeFolder()
			if err := Copy(source, destination, true, nil); err == nil {
				os.RemoveAll(source)
			} else {
				PrintWarning("MigrateConfigFolder: copy gagal, sumber dipertahankan: " + err.Error())
			}
		}
	}
}

// MigrateFolders moves legacy Backup/Extracted folders into the state folder.
func MigrateFolders() {
	backupPath := filepath.Join(GetSpotifreeFolder(), "Backup")
	extractedPath := filepath.Join(GetSpotifreeFolder(), "Extracted")

	if _, err := os.Stat(backupPath); err == nil {
		if err := Copy(backupPath, GetStateFolder("Backup"), true, nil); err == nil {
			os.RemoveAll(backupPath)
		} else {
			PrintWarning("MigrateFolders: copy Backup gagal, sumber dipertahankan: " + err.Error())
		}
	}
	if _, err := os.Stat(extractedPath); err == nil {
		if err := Copy(extractedPath, GetStateFolder("Extracted"), true, nil); err == nil {
			os.RemoveAll(extractedPath)
		} else {
			PrintWarning("MigrateFolders: copy Extracted gagal, sumber dipertahankan: " + err.Error())
		}
	}
}

// ReplaceEnvVarsInString replaces $VAR occurrences with environment values.
func ReplaceEnvVarsInString(input string) string {
	var replacements []string
	for _, v := range os.Environ() {
		pair := strings.SplitN(v, "=", 2)
		replacements = append(replacements, "$"+pair[0], pair[1])
	}
	return strings.NewReplacer(replacements...).Replace(input)
}

// GetSpotifreeFolder returns the per-user config folder.
func GetSpotifreeFolder() string {
	if result, ok := os.LookupEnv("SPOTIFREE_CONFIG"); ok && len(result) > 0 {
		CheckExistAndCreate(result)
		return result
	}
	var result string
	switch runtime.GOOS {
	case "windows":
		result = filepath.Join(os.Getenv("APPDATA"), "spotifree")
	case "linux", "darwin":
		parent, ok := os.LookupEnv("XDG_CONFIG_HOME")
		if !ok || len(parent) == 0 {
			parent = filepath.Join(os.Getenv("HOME"), ".config")
		}
		CheckExistAndCreate(parent)
		result = filepath.Join(parent, "spotifree")
	}
	CheckExistAndCreate(result)
	return result
}

// GetStateFolder returns a named subfolder inside the state directory.
func GetStateFolder(name string) string {
	if result, ok := os.LookupEnv("SPOTIFREE_STATE"); ok && len(result) > 0 {
		return GetSubFolder(result, name)
	}
	var parent string
	switch runtime.GOOS {
	case "windows":
		parent = os.Getenv("APPDATA")
	case "linux", "darwin":
		var ok bool
		parent, ok = os.LookupEnv("XDG_STATE_HOME")
		if !ok || len(parent) == 0 {
			parent = filepath.Join(os.Getenv("HOME"), ".local", "state")
		}
	}
	return GetSubFolder(filepath.Join(parent, "spotifree"), name)
}

// GetSubFolder creates and returns "<folder>/<name>".
func GetSubFolder(folder, name string) string {
	dir := filepath.Join(folder, name)
	CheckExistAndCreate(dir)
	return dir
}

// UserAppsFolder is the per-user custom apps directory.
var UserAppsFolder = GetSubFolder(GetSpotifreeFolder(), "CustomApps")

// UserExtensionsFolder is the per-user extensions directory.
var UserExtensionsFolder = GetSubFolder(GetSpotifreeFolder(), "Extensions")

// GetCustomAppPath resolves a custom app folder from user dir or bundled dir.
func GetCustomAppPath(name string) (string, error) {
	candidates := []string{
		filepath.Join(UserAppsFolder, name),
		filepath.Join(GetExecutableDir(), "CustomApps", name),
	}
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	return "", os.ErrNotExist
}

// GetExtensionPath resolves an extension file from user dir or bundled dir.
func GetExtensionPath(name string) (string, error) {
	candidates := []string{
		filepath.Join(UserExtensionsFolder, name),
		filepath.Join(GetExecutableDir(), "Extensions", name),
	}
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	return "", os.ErrNotExist
}
