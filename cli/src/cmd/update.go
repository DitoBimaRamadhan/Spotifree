package cmd

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/spotifree/cli/src/utils"
)

type releaseAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

type releaseInfo struct {
	TagName string        `json:"tag_name"`
	Assets  []releaseAsset `json:"assets"`
}

func fetchLatestRelease() (*releaseInfo, error) {
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Get("https://api.github.com/repos/DitoBimaRamadhan/Spotifree/releases/latest")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("github api status %d", resp.StatusCode)
	}
	var rel releaseInfo
	if err := json.NewDecoder(resp.Body).Decode(&rel); err != nil {
		return nil, err
	}
	return &rel, nil
}

func pickAsset(rel *releaseInfo) *releaseAsset {
	suffix := runtime.GOOS + "-" + runtime.GOARCH
	for i := range rel.Assets {
		if strings.Contains(rel.Assets[i].Name, suffix) {
			return &rel.Assets[i]
		}
	}
	for i := range rel.Assets {
		if strings.HasSuffix(rel.Assets[i].Name, ".zip") {
			return &rel.Assets[i]
		}
	}
	return nil
}

// Update checks for a newer release and self-replaces the binary if one
// is found. It returns true when an update was applied.
func Update(version string) bool {
	if version == "Dev" {
		return false
	}
	rel, err := fetchLatestRelease()
	if err != nil {
		utils.PrintError("Cannot fetch latest release info")
		return false
	}
	if rel.TagName == version {
		return false
	}

	asset := pickAsset(rel)
	if asset == nil {
		utils.PrintInfo("New version available: v" + rel.TagName + ". Install it manually from the releases page.")
		return false
	}

	utils.PrintInfo("Downloading v" + rel.TagName + "...")
	exe, err := os.Executable()
	if err != nil {
		utils.PrintError("Cannot determine executable path")
		return false
	}

	tmp, err := os.CreateTemp("", "spotifree-*.zip")
	if err != nil {
		utils.PrintError("Cannot create temp file")
		return false
	}
	defer os.Remove(tmp.Name())

	resp, err := http.Get(asset.BrowserDownloadURL)
	if err != nil {
		utils.PrintError("Download failed: " + err.Error())
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		utils.PrintError("Download failed: status " + resp.Status)
		return false
	}
	if _, err := io.Copy(tmp, resp.Body); err != nil {
		utils.PrintError("Download failed: " + err.Error())
		return false
	}
	tmp.Close()

	if err := replaceFromZip(tmp.Name(), exe); err != nil {
		utils.PrintError("Update failed: " + err.Error())
		return false
	}

	utils.PrintSuccess("Updated to v" + rel.TagName)
	return true
}

func replaceFromZip(zipPath, exe string) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer zr.Close()

	base := filepath.Base(exe)
	var target *zip.File
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if filepath.Base(f.Name) == base || strings.Contains(f.Name, base) {
			target = f
			break
		}
	}
	if target == nil {
		return fmt.Errorf("no matching binary found in archive")
	}

	rc, err := target.Open()
	if err != nil {
		return err
	}
	defer rc.Close()

	backup := exe + ".old"
	_ = os.Remove(backup)
	// keep old binary around so a failed replacement can be rolled back
	if data, err := os.ReadFile(exe); err == nil {
		_ = os.WriteFile(backup, data, 0755)
	}

	out, err := os.OpenFile(exe, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, rc); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}
