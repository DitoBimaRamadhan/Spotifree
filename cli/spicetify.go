package main

import (
	"errors"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"sync"

	colorable "github.com/mattn/go-colorable"
	"github.com/spotifree/cli/src/cmd"
	spotifystatus "github.com/spotifree/cli/src/status/spotify"
	"github.com/spotifree/cli/src/utils"
	"github.com/spotifree/cli/src/utils/isAdmin"
)

var version string

var (
	flags            = []string{}
	commands         = []string{}
	quiet            = false
	extensionFocus   = false
	appFocus         = false
	styleFocus       = false
	noRestart        = false
	liveRefresh      = false
	bypassAdminCheck = false
)

func init() {
	if runtime.GOOS != "windows" && runtime.GOOS != "darwin" && runtime.GOOS != "linux" {
		utils.PrintError("Unsupported OS.")
		os.Exit(1)
	}
	if version == "" {
		version = "Dev"
	}
	log.SetFlags(0)
	log.SetOutput(colorable.NewColorableStdout())

	parseFlags := true
	for _, v := range os.Args[1:] {
		if parseFlags && v == "--" {
			parseFlags = false
			continue
		}
		if parseFlags && len(v) > 0 && v[0] == '-' {
			if len(v) > 2 && v[1] != '-' {
				for _, char := range v[1:] {
					flags = append(flags, "-"+string(char))
				}
			} else {
				flags = append(flags, v)
			}
		} else {
			commands = append(commands, v)
		}
	}

	for _, v := range flags {
		switch v {
		case "--bypass-admin":
			bypassAdminCheck = true
		case "-e", "--extension":
			extensionFocus, liveRefresh = true, true
		case "-a", "--app":
			appFocus, liveRefresh = true, true
		case "-s", "--style":
			styleFocus, liveRefresh = true, true
		case "-l", "--live-refresh":
			extensionFocus, appFocus, styleFocus = true, true, true
			liveRefresh = true
		case "-q", "--quiet":
			quiet = true
		case "-n", "--no-restart":
			noRestart = true
		case "-c", "--config":
			log.Println(cmd.GetConfigPath())
			os.Exit(0)
		case "-v", "--version":
			log.Println(version)
			os.Exit(0)
		case "-h", "--help":
			if len(commands) > 0 && commands[0] == "config" {
				helpConfig()
			} else {
				help()
			}
			os.Exit(0)
		}
	}

	if quiet {
		log.SetOutput(io.Discard)
		os.Stdout = nil
		utils.Quiet = true
	}

	if isAdmin.Check(bypassAdminCheck) {
		utils.PrintError("Spotifree should NOT be run with administrator or root privileges.")
		utils.PrintError("Doing so can cause Spotify to show a black/blank window after applying!")
		utils.PrintError("Use the '--bypass-admin' flag if you understand the risks.")
		os.Exit(1)
	}

	utils.MigrateConfigFolder()
	utils.MigrateFolders()
	cmd.InitConfig(quiet)

	if len(commands) < 1 {
		help()
		cmd.CheckUpdate(version)
		os.Exit(0)
	}
}

func main() {
	if slices.Contains(commands, "config-dir") {
		cmd.ShowConfigDirectory()
		return
	}

	switch commands[0] {
	case "config":
		commands = commands[1:]
		if len(commands) == 0 {
			cmd.DisplayAllConfig()
		} else if len(commands) == 1 {
			cmd.DisplayConfig(commands[0])
		} else {
			cmd.EditConfig(commands)
		}
		return

	case "color":
		commands = commands[1:]
		if len(commands) == 0 {
			cmd.DisplayColors()
		} else {
			cmd.EditColor(commands)
		}
		return

	case "spotify-updates":
		cmd.InitPaths()
		commands = commands[1:]
		if len(commands) == 0 {
			utils.PrintError("No parameter given. It has to be \"block\" or \"unblock\".")
			return
		}
		switch commands[0] {
		case "block":
			cmd.BlockSpotifyUpdates(true)
		case "unblock":
			cmd.BlockSpotifyUpdates(false)
		default:
			utils.PrintError("Invalid parameter. It has to be \"block\" or \"unblock\".")
		}
		return

	case "path":
		cmd.InitPaths()
		commands = commands[1:]
		path, err := (func() (string, error) {
			if styleFocus {
				if len(commands) == 0 {
					return cmd.ThemeAllAssetsPath(), nil
				}
				return cmd.ThemeAssetPath(commands[0]), nil
			} else if extensionFocus {
				if len(commands) == 0 {
					return cmd.ExtensionAllPath(), nil
				}
				return cmd.ExtensionPath(commands[0]), nil
			} else if appFocus {
				if len(commands) == 0 {
					return cmd.AppAllPath(), nil
				}
				return cmd.AppPath(commands[0]), nil
			} else {
				if len(commands) == 0 && len(flags) == 0 {
					return utils.GetExecutableDir(), nil
				} else if slices.Contains(flags, "-c") {
					return cmd.GetConfigPath(), nil
				} else if commands[0] == "all" {
					return cmd.AllPaths(), nil
				} else if commands[0] == "userdata" {
					return cmd.GetSpotifreeFolder(), nil
				}
				return "", errors.New("invalid option\navailable options: all, userdata")
			}
		})()
		if err != nil {
			utils.Fatal(err)
		}
		log.Println(path)
		return

	case "watch":
		cmd.InitPaths()
		var name []string
		if len(commands) > 1 {
			name = commands[1:]
		}
		var watchGroup sync.WaitGroup
		if extensionFocus {
			watchGroup.Add(1)
			go func() { defer watchGroup.Done(); cmd.WatchExtensions(name, liveRefresh) }()
		}
		if appFocus {
			watchGroup.Add(1)
			go func() { defer watchGroup.Done(); cmd.WatchCustomApp(name, liveRefresh) }()
		}
		if styleFocus {
			watchGroup.Add(1)
			go func() { defer watchGroup.Done(); cmd.Watch(liveRefresh) }()
		}
		watchGroup.Wait()
		return
	}

	cmd.InitPaths()

	utils.PrintBold("spotifree v" + version)
	if slices.Contains(commands, "upgrade") || slices.Contains(commands, "update") {
		if cmd.Update(version) {
			spotifyPath := filepath.Join(cmd.GetSpotifyPath(), "Apps")
			ex, err := os.Executable()
			if err != nil {
				ex = "spotifree"
			}
			_ = spotifyPath
			cmds := []string{"backup", "apply"}
			restartArgs := slices.DeleteFunc(append([]string{}, commands...), func(s string) bool {
				return s == "update" || s == "upgrade"
			})
			cmds = append(cmds, restartArgs...)
			_ = exec.Command(ex, cmds...).Start()
			return
		}
		spotStat := spotifystatus.Get(filepath.Join(cmd.GetSpotifyPath(), "Apps"))
		if spotStat.IsBackupable() {
			utils.PrintNote("spotifree is up-to-date! If you ran this because spotifree disappeared after Spotify updated, we'll attempt to fix it for you right now.")
			cmd.Backup(version, true)
			cmd.CheckStates()
			cmd.InitSetting()
			cmd.Apply(version)
			if !noRestart {
				cmd.SpotifyRestart()
			}
		}
		return
	} else {
		cmd.CheckUpdate(version)
	}

	var shouldRestart bool
	for _, v := range commands {
		switch v {
		case "backup":
			cmd.Backup(version, slices.Contains(commands, "apply"))
		case "clear":
			cmd.Clear()
		case "apply":
			cmd.CheckStates()
			cmd.InitSetting()
			cmd.Apply(version)
			shouldRestart = true
		case "refresh":
			cmd.CheckStates()
			cmd.InitSetting()
			if extensionFocus {
				cmd.RefreshExtensions()
			} else if appFocus {
				cmd.RefreshApps()
			} else {
				cmd.RefreshTheme()
			}
		case "restore":
			cmd.Restore()
			shouldRestart = true
		case "enable-devtools":
			cmd.EnableDevTools()
			shouldRestart = true
		case "restart":
			cmd.SpotifyRestart()
		case "auto":
			cmd.Auto(version)
			shouldRestart = true
		default:
			utils.Fatal(errors.New(`Command "` + v + `" not found.
Run "spotifree -h" for a list of valid commands.`))
		}
	}

	if !noRestart && !slices.Contains(commands, "restart") && shouldRestart {
		cmd.SpotifyRestart()
	}
}

func help() {
	utils.PrintBold("spotifree v" + version)
	log.Println(utils.Bold("USAGE") + "\n" +
		"spotifree [-q] [-e] [-a] \x1B[4mcommand\033[0m...\n" +
		"spotifree {-c | --config} | {-v | --version} | {-h | --help}\n\n" +
		utils.Bold("DESCRIPTION") + "\n" +
		"Customize Spotify client UI and functionality\n\n" +
		utils.Bold("CHAINABLE COMMANDS") + `
backup              Start backup and preprocessing of app files.

apply               Apply customization.

refresh             Refresh the theme's CSS, JS, colors, and assets.
                    Use with flag "-e" to update extensions or with flag "-a" to update custom apps.

restore             Restore Spotify to original state.

clear               Clear current backup files.

enable-devtools     Enable Spotify's developer tools.
                    Press Ctrl + Shift + I (Windows/Linux) or Cmd + Option + I (macOS) in the Spotify client to open.

watch               Enter watch mode.
                    Use with "-e" (extensions), "-a" (custom apps), "-s" (active theme), or "-l" (all).

restart             Restart Spotify client.

` + utils.Bold("NON-CHAINABLE COMMANDS") + `
spotify-updates     Block Spotify updates by patching spotify executable.
                    Accepts "block" or "unblock" as the parameter.

path                Print path of Spotify's executable, userdata, and more.

config              Print all config fields and values, or change one or more.
                    Example: spotifree config current_theme SpicetifyDefault
                    Extensions/custom_apps accept appending; postfix "-" to remove.

color               Print all color fields and values, or change one or more.
                    Example: spotifree color main ff0000

config-dir          Show config directory in file viewer.

upgrade|update      Update spotifree to the latest version if an update is available.

` + utils.Bold("FLAGS") + `
-q, --quiet         Quiet mode (no output).
-s, --style         Use with "watch" or "path" to focus on the active theme.
-e, --extension     Use with "refresh", "watch" or "path" to focus on extensions.
-a, --app           Use with "refresh", "watch" or "path" to focus on custom apps.
-l, --live-refresh  Use with "watch" to watch all custom components.
-n, --no-restart    Do not restart Spotify after running commands.
--bypass-admin      Bypass admin or root (sudo) check. NOT RECOMMENDED.
--                  Stop parsing flags; treat remaining arguments as command values.
-c, --config        Print config file path and quit.
-h, --help          Print this help text and quit.
-v, --version       Print version number and quit.

For config information, run "spotifree -h config".`)
}

func helpConfig() {
	utils.PrintBold("CONFIG MEANING")
	log.Println(utils.Bold("[Setting]") + `
spotify_path
    Path to Spotify directory

prefs_path
    Path to Spotify's "prefs" file

current_theme
    Name of folder of your theme

color_scheme
    Color config section name in color.ini file.
    If color_scheme is blank, first section in color.ini file would be used.

inject_css <0 | 1>
    Whether custom css from user.css in theme folder is applied

inject_theme_js <0 | 1>
    Whether custom js from theme.js in theme folder is applied

replace_colors <0 | 1>
    Whether custom colors is applied

spotify_launch_flags <string>
    Command-line flags used when launching/restarting Spotify.
    Separate each flag with "|".

always_enable_devtools <0 | 1>
    Whether Chrome DevTools is enabled when launching/restarting Spotify.

check_spotifree_update <0 | 1>
    Whether to always check for updates when running Spotifree.

` + utils.Bold("[Preprocesses]") + `
disable_sentry <0 | 1>
    Prevents Sentry and Amazon Qualaroo to send console log/error/warning to Spotify developers.

disable_ui_logging <0 | 1>
    Various elements logs every user clicks, scrolls.

remove_rtl_rule <0 | 1>
    Removes Right-To-Left CSS rules for Left-To-Right users.

expose_apis <0 | 1>
    Leaks some Spotify API to the Spicetify global object.

` + utils.Bold("[AdditionalOptions]") + `
custom_apps <string>
    List of custom apps. Separate each app with "|".

extensions <string>
    List of Javascript files to be executed along with Spotify main script.
    Separate each extension with "|".

experimental_features <0 | 1>
    Enable ability to activate unfinished features.

home_config <0 | 1>
    Enable ability to re-arrange sections in Home page.

sidebar_config <0 | 1>
    Enable ability to stick, hide, re-arrange sidebar items.

` + utils.Bold("[Patch]") + `
Allows you to apply custom patches to Spotify.`)
}
