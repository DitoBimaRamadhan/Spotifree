package cmd

import (
	"os"
	"strings"

	"github.com/spotifast/cli/src/utils"
)

// setPref ensures a key=value pair exists in Spotify's prefs file.
func setPref(key, value string) {
	content, err := os.ReadFile(prefsPath)
	if err != nil {
		utils.PrintError("Cannot read prefs file: " + prefsPath)
		return
	}
	lines := strings.Split(string(content), "\n")
	found := false
	for i, line := range lines {
		if strings.HasPrefix(line, key+"=") {
			lines[i] = key + "=" + value
			found = true
		}
	}
	if !found {
		lines = append(lines, key+"="+value)
	}
	if err := os.WriteFile(prefsPath, []byte(strings.Join(lines, "\n")), 0644); err != nil {
		utils.PrintError("Cannot write prefs file: " + err.Error())
	}
}

// EnableDevTools enables Spotify's developer tools via its prefs file.
func EnableDevTools() {
	setPref("enable_dev_devtools", "true")
	setPref("enable_debug_log", "true")
	utils.PrintSuccess("DevTools enabled. Press Ctrl+Shift+I (Win/Linux) or Cmd+Option+I (macOS) in Spotify.")
}
