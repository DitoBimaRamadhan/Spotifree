package utils

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/go-ini/ini"
)

var configLayout = map[string]map[string]string{
	"Setting": {
		"spotify_path":           "",
		"prefs_path":             "",
		"current_theme":          "",
		"color_scheme":           "",
		"inject_theme_js":        "1",
		"inject_css":             "1",
		"replace_colors":         "1",
		"overwrite_assets":       "0",
		"spotify_launch_flags":   "",
		"check_spicetify_update": "1",
		"always_enable_devtools": "0",
	},
	"Preprocesses": {
		"disable_sentry":     "1",
		"disable_ui_logging": "1",
		"remove_rtl_rule":    "1",
		"expose_apis":        "1",
	},
	"AdditionalOptions": {
		"extensions":            "",
		"custom_apps":           "",
		"sidebar_config":        "0",
		"home_config":           "1",
		"experimental_features": "1",
	},
	"Patch": {},
}

type config struct {
	path    string
	content *ini.File
}

// Config wraps the parsed ini file.
type Config interface {
	Write() error
	GetSection(string) *ini.Section
	GetPath() string
}

// ParseConfig reads a config file, creating a default one if missing.
func ParseConfig(configPath string) Config {
	cfg, err := ini.LoadSources(
		ini.LoadOptions{IgnoreContinuation: true, IgnoreInlineComment: true},
		configPath,
	)
	if err != nil {
		defaultConfig := config{path: configPath, content: getDefaultConfig()}
		if err := defaultConfig.Write(); err != nil {
			PrintWarning(fmt.Sprintf("Failed to save config: %s", err.Error()))
		} else {
			PrintSuccess("Default config-xpui.ini generated")
		}
		return defaultConfig
	}

	needRewrite := false
	for sectionName, keyList := range configLayout {
		section, err := cfg.GetSection(sectionName)
		if err != nil {
			section, _ = cfg.NewSection(sectionName)
			needRewrite = true
		}
		for keyName, defaultValue := range keyList {
			if _, err := section.GetKey(keyName); err != nil {
				section.NewKey(keyName, defaultValue)
				needRewrite = true
			}
		}
	}

	if needRewrite {
		PrintSuccess("Config is updated")
		cfg.SaveTo(configPath)
	}

	return config{path: configPath, content: cfg}
}

func (c config) Write() error { return c.content.SaveTo(c.path) }

func (c config) GetSection(name string) *ini.Section {
	sec, err := c.content.GetSection(name)
	if err != nil {
		sec, _ = c.content.NewSection(name)
		for keyName, defaultValue := range configLayout[name] {
			sec.NewKey(keyName, defaultValue)
		}
	}
	return sec
}

func (c config) GetPath() string { return c.path }

func getDefaultConfig() *ini.File {
	cfg := ini.Empty()

	spotifyPath := FindAppPath()
	prefsFilePath := FindPrefFilePath()

	if len(spotifyPath) == 0 {
		PrintError("Could not detect Spotify location")
	} else {
		configLayout["Setting"]["spotify_path"] = spotifyPath
	}
	if len(prefsFilePath) == 0 {
		PrintError("Could not detect \"prefs\" file location")
	} else {
		configLayout["Setting"]["prefs_path"] = prefsFilePath
	}

	for sectionName, keyList := range configLayout {
		section, err := cfg.NewSection(sectionName)
		if err != nil {
			panic(err)
		}
		for keyName, defaultValue := range keyList {
			section.NewKey(keyName, defaultValue)
		}
	}

	version, err := cfg.NewSection("Backup")
	if err != nil {
		panic(err)
	}
	version.Comment = "DO NOT CHANGE!"
	version.NewKey("version", "")
	version.NewKey("with", "")
	return cfg
}

// FindAppPath returns the Spotify app directory for the current OS.
func FindAppPath() string {
	switch runtime.GOOS {
	case "windows":
		if p := winApp(); len(p) > 0 {
			return p
		}
		return WinXApp()
	case "linux":
		return linuxApp()
	case "darwin":
		return darwinApp()
	}
	return ""
}

// FindPrefFilePath returns the Spotify "prefs" file path.
func FindPrefFilePath() string {
	switch runtime.GOOS {
	case "windows":
		if p := winPrefs(); len(p) > 0 {
			return p
		}
		if p := WinXPrefs(); len(p) > 0 {
			return p
		}
		PrintError("No valid path options found, ensure you have Spotify installed and have ran it for at least 30 seconds")
		return ""
	case "linux":
		return linuxPrefs()
	case "darwin":
		return darwinPrefs()
	}
	return ""
}

func winApp() string {
	path := filepath.Join(os.Getenv("APPDATA"), "Spotify")
	if _, err := os.Stat(filepath.Join(path, "Spotify.exe")); err == nil {
		return path
	}
	return ""
}

func winPrefs() string {
	path := filepath.Join(os.Getenv("APPDATA"), "Spotify", "prefs")
	if _, err := os.Stat(path); err == nil {
		return path
	}
	return ""
}

// WinXApp finds Spotify via the Microsoft Store package.
func WinXApp() string {
	ps, _ := exec.LookPath("powershell.exe")
	cmd := exec.Command(ps, "-NoProfile", "-NonInteractive",
		`(Get-AppxPackage | Where-Object -Property Name -Eq "SpotifyAB.SpotifyMusic").InstallLocation`)
	stdOut, err := cmd.CombinedOutput()
	if err == nil {
		return strings.TrimSpace(string(stdOut))
	}
	return ""
}

// WinXPrefs resolves the prefs path for the Store package.
func WinXPrefs() string {
	ps, _ := exec.LookPath("powershell.exe")
	cmd := exec.Command(ps, "-NoProfile", "-NonInteractive",
		`(Get-AppxPackage | Where-Object -Property Name -Match "^SpotifyAB").PackageFamilyName`)
	stdOut, err := cmd.CombinedOutput()
	if err == nil {
		path := filepath.Join(os.Getenv("LOCALAPPDATA"), "Packages",
			strings.TrimSpace(string(stdOut)), "LocalState", "Spotify", "prefs")
		if _, err := os.Stat(path); err == nil {
			return path
		}
	}
	return ""
}

func linuxApp() string {
	path, err := exec.Command("whereis", "-b", "spotify").Output()
	if err == nil {
		pathString := strings.Replace(strings.TrimSpace(string(path)), "spotify: ", "", 1)
		for _, bin := range strings.Split(pathString, " ") {
			if bin == "" {
				continue
			}
			stat, err := os.Lstat(bin)
			if err != nil {
				continue
			}
			if stat.Mode()&os.ModeSymlink != 0 {
				if dest, err := os.Readlink(bin); err == nil {
					bin = dest
				}
			}
			dir := filepath.Dir(bin)
			if _, err := os.Stat(filepath.Join(dir, "Apps")); err == nil {
				return dir
			}
		}
	}
	potentialList := []string{
		"/opt/spotify/",
		"/opt/spotify/spotify-client/",
		"/usr/share/spotify/",
		"/usr/libexec/spotify/",
		"/usr/share/spotify-client/",
		"/var/lib/flatpak/app/com.spotify.Client/x86_64/stable/active/files/extra/share/spotify/",
		"$HOME/.local/share/flatpak/app/com.spotify.Client/x86_64/stable/active/files/extra/share/spotify/",
		"$HOME/.local/share/spotify-launcher/install/usr/share/spotify/",
	}
	for _, v := range potentialList {
		p := ReplaceEnvVarsInString(v)
		if _, err := os.Stat(filepath.Join(p, "Apps")); err == nil {
			if _, err2 := os.Stat(filepath.Join(p, "spotify")); err2 == nil {
				return v
			}
		}
	}
	return ""
}

func linuxPrefs() string {
	dotConfig := os.Getenv("XDG_CONFIG_HOME")
	if len(dotConfig) == 0 {
		dotConfig = filepath.Join(os.Getenv("HOME"), ".config")
	}
	pref := filepath.Join(dotConfig, "spotify", "prefs")
	if _, err := os.Stat(pref); err == nil {
		return pref
	}
	return ""
}

func darwinApp() string {
	path := filepath.Join("/Applications", "Spotify.app", "Contents", "Resources")
	if _, err := os.Stat(path); err == nil {
		return path
	}
	return ""
}

func darwinPrefs() string {
	pref := filepath.Join(os.Getenv("HOME"), "Library/Application Support/Spotify/prefs")
	if _, err := os.Stat(pref); err == nil {
		return pref
	}
	return ""
}
