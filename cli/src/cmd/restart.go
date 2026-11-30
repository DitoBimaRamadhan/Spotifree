package cmd

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/spotifree/cli/src/utils"
)

func spotifyExecutable() string {
	if runtime.GOOS == "windows" {
		return filepath.Join(spotifyPath, "Spotify.exe")
	}
	if runtime.GOOS == "darwin" {
		return "open"
	}
	return "spotify"
}

func killSpotify() {
	switch runtime.GOOS {
	case "windows":
		_ = exec.Command("taskkill", "/IM", "Spotify.exe", "/F").Run()
	case "darwin":
		_ = exec.Command("pkill", "-x", "Spotify").Run()
	default:
		_ = exec.Command("pkill", "-x", "spotify").Run()
	}
}

func launchFlags() []string {
	val := settingSection.Key("spotify_launch_flags").String()
	if val == "" {
		return nil
	}
	var flags []string
	for _, f := range strings.Split(val, "|") {
		if f = strings.TrimSpace(f); f != "" {
			flags = append(flags, f)
		}
	}
	return flags
}

// SpotifyRestart kills the Spotify process and relaunches it with the
// configured launch flags.
func SpotifyRestart() {
	killSpotify()

	exe := spotifyExecutable()
	if runtime.GOOS == "darwin" {
		args := append([]string{"-a", "Spotify"}, launchFlags()...)
		_ = exec.Command(exe, args...).Start()
		return
	}
	cmd := exec.Command(exe, launchFlags()...)
	cmd.Env = os.Environ()
	_ = cmd.Start()
}

// spotifyWriteError is a helper naming the write problem to the user.
func spotifyWriteError(err error) {
	utils.PrintError("Cannot write to Spotify directory. Make sure you have write permission.")
	utils.Fatal(err)
}
