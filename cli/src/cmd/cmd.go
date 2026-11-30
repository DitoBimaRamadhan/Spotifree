package cmd

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/go-ini/ini"
	"github.com/spotifast/cli/src/utils"
)

var (
	spicetifyFolder         = utils.GetSpotifastFolder()
	rawFolder, themedFolder = getExtractFolder()
	backupFolder            = utils.GetStateFolder("Backup")
	userThemesFolder        = utils.GetSubFolder(spicetifyFolder, "Themes")
	quiet                   bool
	isAppX                  = false
	spotifyPath             string
	prefsPath               string
	appPath                 string
	appDestPath             string
	cfg                     utils.Config
	settingSection          *ini.Section
	backupSection           *ini.Section
	preprocSection          *ini.Section
	featureSection          *ini.Section
	patchSection            *ini.Section
	themeFolder             string
	colorCfg                *ini.File
	colorSection            *ini.Section
	injectCSS               bool
	injectJS                bool
	replaceColors           bool
	overwriteAssets         bool
)

// InitConfig parses config and caches sections.
func InitConfig(isQuiet bool) {
	quiet = isQuiet
	cfg = utils.ParseConfig(GetConfigPath())
	settingSection = cfg.GetSection("Setting")
	backupSection = cfg.GetSection("Backup")
	preprocSection = cfg.GetSection("Preprocesses")
	featureSection = cfg.GetSection("AdditionalOptions")
	patchSection = cfg.GetSection("Patch")
}

// InitPaths validates and auto-detects Spotify paths.
func InitPaths() {
	spotifyPath = settingSection.Key("spotify_path").String()
	prefsPath = settingSection.Key("prefs_path").String()
	spotifyPath = utils.ReplaceEnvVarsInString(spotifyPath)
	prefsPath = utils.ReplaceEnvVarsInString(prefsPath)

	if _, err := os.Stat(filepath.Join(spotifyPath, "Apps")); err != nil {
		actual := utils.FindAppPath()
		if len(actual) == 0 {
			if len(spotifyPath) != 0 {
				utils.PrintError(spotifyPath + ` is not a valid path. Please manually set "spotify_path" in config-xpui.ini to correct directory of Spotify.`)
			} else {
				utils.PrintError(`Cannot detect Spotify location. Please manually set "spotify_path" in config-xpui.ini`)
			}
			os.Exit(1)
		}
		spotifyPath = actual
		settingSection.Key("spotify_path").SetValue(spotifyPath)
		cfg.Write()
	}

	if _, err := os.Stat(prefsPath); err != nil {
		actual := utils.FindPrefFilePath()
		if len(actual) == 0 {
			if len(prefsPath) != 0 {
				utils.PrintError(prefsPath + ` does not exist or is not a valid path. Please manually set "prefs_path" in config-xpui.ini to correct path of "prefs" file.`)
			} else {
				utils.PrintError(`Cannot detect Spotify "prefs" file location. Please manually set "prefs_path" in config-xpui.ini`)
			}
			os.Exit(1)
		}
		prefsPath = actual
		settingSection.Key("prefs_path").SetValue(prefsPath)
		cfg.Write()
	}

	if runtime.GOOS == "windows" {
		if strings.Contains(spotifyPath, "SpotifyAB.SpotifyMusic") || strings.Contains(prefsPath, "SpotifyAB.SpotifyMusic") {
			isAppX = true
		}
	}
	appPath = filepath.Join(spotifyPath, "Apps")
	if isAppX {
		appDestPath = filepath.Join(spicetifyFolder, "AppX")
	} else {
		appDestPath = appPath
	}
	if err := os.MkdirAll(appDestPath, 0700); err != nil {
		utils.Fatal(err)
	}
}

// InitSetting loads the active theme and its color section.
func InitSetting() {
	replaceColors = settingSection.Key("replace_colors").MustBool(false)
	injectCSS = settingSection.Key("inject_css").MustBool(false)
	injectJS = settingSection.Key("inject_theme_js").MustBool(false)
	overwriteAssets = settingSection.Key("overwrite_assets").MustBool(false)

	themeName := settingSection.Key("current_theme").String()
	if len(themeName) == 0 {
		injectCSS, injectJS, replaceColors, overwriteAssets = false, false, false, false
		return
	}

	themeFolder = getThemeFolder(themeName)
	colorPath := filepath.Join(themeFolder, "color.ini")
	cssPath := filepath.Join(themeFolder, "user.css")
	assetsPath := filepath.Join(themeFolder, "assets")
	jsPath := filepath.Join(themeFolder, "theme.js")

	if replaceColors {
		_, err := os.Stat(colorPath)
		replaceColors = err == nil
	}
	if injectCSS {
		_, err := os.Stat(cssPath)
		injectCSS = err == nil
	}
	if injectJS {
		_, err := os.Stat(jsPath)
		injectJS = err == nil
		if err != nil {
			utils.CheckExistAndDelete(filepath.Join(appDestPath, "xpui", "extensions/theme.js"))
		}
	}
	if overwriteAssets {
		_, err := os.Stat(assetsPath)
		overwriteAssets = err == nil
	}

	var err error
	colorCfg, err = ini.InsensitiveLoad(colorPath)
	if err != nil {
		utils.PrintError("Cannot open file " + colorPath)
		replaceColors = false
	}
	if !replaceColors {
		return
	}

	sections := colorCfg.Sections()
	if len(sections) < 2 {
		utils.PrintError("No section found in " + colorPath)
		replaceColors = false
		return
	}

	schemeName := settingSection.Key("color_scheme").String()
	if len(schemeName) == 0 {
		colorSection = sections[1]
		return
	}
	schemeSection, err := colorCfg.GetSection(schemeName)
	if err != nil {
		utils.PrintWarning("Color scheme '" + schemeName + "' not found; using first scheme")
		colorSection = sections[1]
		return
	}
	colorSection = schemeSection
}

// GetConfigPath returns the config file path.
func GetConfigPath() string {
	return filepath.Join(spicetifyFolder, "config-xpui.ini")
}

// GetSpotifyPath returns the Spotify client directory.
func GetSpotifyPath() string { return spotifyPath }

// GetSpotifastFolder exposes the user folder to other packages.
func GetSpotifastFolder() string { return spicetifyFolder }

func getExtractFolder() (string, string) {
	dir := utils.GetStateFolder("Extracted")
	raw := filepath.Join(dir, "Raw")
	themed := filepath.Join(dir, "Themed")
	utils.CheckExistAndCreate(raw)
	utils.CheckExistAndCreate(themed)
	return raw, themed
}

func getThemeFolder(themeName string) string {
	for _, base := range []string{userThemesFolder, filepath.Join(utils.GetExecutableDir(), "Themes")} {
		folder := filepath.Join(base, themeName)
		if _, err := os.Stat(folder); err == nil {
			return folder
		}
	}
	utils.PrintError(`Theme "` + themeName + `" not found`)
	os.Exit(1)
	return ""
}

// ReadAnswer prompts y/n with a default (or returns quietModeAnswer in quiet mode).
func ReadAnswer(info string, defaultAnswer, quietModeAnswer bool) bool {
	if quiet {
		return quietModeAnswer
	}
	prompt := info
	if defaultAnswer {
		prompt += " [Y/n]: "
	} else {
		prompt += " [y/N]: "
	}
	reader := bufio.NewReader(os.Stdin)
	fmt.Print(prompt)
	text, _ := reader.ReadString('\n')
	text = strings.TrimRight(strings.TrimRight(text, "\n"), "\r")
	if text == "" {
		return defaultAnswer
	}
	if text == "y" || text == "Y" {
		return true
	}
	if text == "n" || text == "N" {
		return false
	}
	return ReadAnswer(info, defaultAnswer, quietModeAnswer)
}

// CheckUpdate warns when a newer release exists.
func CheckUpdate(version string) {
	if !settingSection.Key("check_spicetify_update").MustBool() || version == "Dev" {
		return
	}
	latestTag, err := utils.FetchLatestTag()
	if err != nil {
		utils.PrintError("Cannot fetch latest release info")
		return
	}
	if latestTag != version {
		utils.PrintInfo("New version available: v" + latestTag + " (currently on: v" + version + ")")
		utils.PrintInfo(`Run "spotifast update" or use a package manager to update spotifast`)
	}
}
