package utils

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
)

// GetSpotifyVersion reads Spotify's build version from its prefs file.
func GetSpotifyVersion(prefsPath string) string {
	data, err := os.ReadFile(prefsPath)
	if err != nil {
		return ""
	}
	re := regexp.MustCompile(`version\s*=\s*([0-9]+\.[0-9]+\.[0-9]+)`)
	if m := re.FindSubmatch(data); len(m) > 1 {
		return string(m[1])
	}
	return ""
}

// SpotifyVersion is a comparable (major, minor, patch) triple.
type SpotifyVersion [3]int

// ParseSpotifyVersion parses "X.Y.Z".
func ParseSpotifyVersion(s string) SpotifyVersion {
	var v SpotifyVersion
	parts := regexp.MustCompile(`[0-9]+`).FindAllString(s, 3)
	for i, p := range parts {
		n, _ := strconv.Atoi(p)
		v[i] = n
	}
	return v
}

// AtLeast reports whether the version is at least (major, minor, patch).
func (v SpotifyVersion) AtLeast(major, minor, patch int) bool {
	if v[0] != major {
		return v[0] > major
	}
	if v[1] != minor {
		return v[1] > minor
	}
	return v[2] >= patch
}

// GetJsHelperDir returns the directory of the bundled JS helper.
func GetJsHelperDir() string {
	ex := filepath.Join(GetExecutableDir(), "jsHelper")
	if _, err := os.Stat(ex); err == nil {
		return ex
	}
	return filepath.Join(GetExecutableDir(), "src", "jsHelper")
}
