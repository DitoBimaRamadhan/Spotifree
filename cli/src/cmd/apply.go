package cmd

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"github.com/spotifree/cli/src/utils"
	spotifystatus "github.com/spotifree/cli/src/status/spotify"
)

// Apply injects the extracted, themed assets plus the current theme into the
// Spotify apps directory.
func Apply(version string) {
	if w := backupSection.Key("with").String(); w != "" && w != "Dev" && version != "Dev" && w != version {
		utils.PrintWarning("Preprocessed Spotify data is outdated. Run: spotifree restore backup apply")
		os.Exit(1)
	}

	stat := spotifystatus.Get(appPath)
	applied := stat.IsApplied()

	if !applied {
		utils.PrintInfo("Injecting Spotify resources…")
		utils.CheckExistAndDelete(appDestPath)
		utils.CheckExistAndCreate(appDestPath)
		if err := utils.Copy(rawFolder, appDestPath, true, nil); err != nil {
			utils.Fatal(err)
		}
	}
	if replaceColors {
		if err := utils.Copy(themedFolder, appDestPath, true, nil); err != nil {
			utils.Fatal(err)
		}
	}

	RefreshTheme()

	if preprocSection.Key("expose_apis").MustBool(false) {
		helper := filepath.Join(utils.GetJsHelperDir(), "spicetifyWrapper.js")
		if _, err := os.Stat(helper); err != nil {
			utils.PrintNote("spicetifyWrapper.js helper not built; skipping expose_apis injection.")
		} else {
			dest := filepath.Join(appDestPath, "xpui", "helper")
			utils.CheckExistAndCreate(dest)
			utils.Copy(helper, filepath.Join(dest, "spicetifyWrapper.js"), false, nil)
		}
	}

	if list := settingSection.Key("extensions").Strings("|"); len(list) > 0 {
		RefreshExtensions(list...)
	}
	if list := settingSection.Key("custom_apps").Strings("|"); len(list) > 0 {
		RefreshApps(list...)
	}
	if len(patchSection.Keys()) > 0 {
		Patch()
	}

	utils.PrintSuccess("Applied customization.")
}

// RefreshTheme reapplies theme CSS, JS, and assets.
func RefreshTheme() {
	refreshThemeCSS()
	refreshThemeJS()
	refreshThemeAssets()
}

func xpuiDir() string {
	dir := filepath.Join(appDestPath, "xpui")
	utils.CheckExistAndCreate(dir)
	return dir
}

// colorValues merges the active scheme over the BaseColorList defaults.
func colorValues() []string {
	out := make([]string, 0, len(utils.BaseColorOrder))
	for _, key := range utils.BaseColorOrder {
		val := utils.BaseColorList[key]
		if colorSection != nil {
			if k, err := colorSection.GetKey(key); err == nil {
				val = k.Value()
			}
		}
		out = append(out, key+" "+val)
	}
	return out
}

func refreshThemeCSS() {
	dir := xpuiDir()
	var sb strings.Builder
	for _, entry := range colorValues() {
		parts := strings.SplitN(entry, " ", 2)
		key, raw := parts[0], parts[1]
		c := utils.ParseColor(raw)
		sb.WriteString("--spice-" + key + ": #" + c.Hex() + ";\n")
		sb.WriteString("--spice-rgb-" + key + ": " + c.TerminalRGB() + ";\n")
	}
	utils.CheckExistAndCreate(dir)
	if err := os.WriteFile(filepath.Join(dir, "colors.css"), []byte(sb.String()), 0644); err != nil {
		utils.PrintWarning("Failed to write colors.css: " + err.Error())
	}

	// user.css
	userCSS := filepath.Join(dir, "user.css")
	if injectCSS {
		if src, err := os.ReadFile(filepath.Join(themeFolder, "user.css")); err == nil {
			os.WriteFile(userCSS, src, 0644)
		}
	} else {
		utils.CheckExistAndDelete(userCSS)
	}

	// spicetify-config.json
	cfg := map[string]any{
		"theme_name":  settingSection.Key("current_theme").String(),
		"scheme_name": settingSection.Key("color_scheme").String(),
	}
	os.WriteFile(filepath.Join(dir, "spicetify-config.json"), mustJSON(cfg), 0644)
}

func refreshThemeJS() {
	dir := filepath.Join(xpuiDir(), "extensions")
	themeJS := filepath.Join(dir, "theme.js")
	if injectJS {
		utils.CheckExistAndCreate(dir)
		if src, err := os.ReadFile(filepath.Join(themeFolder, "theme.js")); err == nil {
			os.WriteFile(themeJS, src, 0644)
		}
	} else {
		utils.CheckExistAndDelete(themeJS)
	}
}

func refreshThemeAssets() {
	if !overwriteAssets {
		return
	}
	assets := filepath.Join(themeFolder, "assets")
	if _, err := os.Stat(assets); err != nil {
		return
	}
	dest := filepath.Join(xpuiDir(), "assets")
	utils.CheckExistAndCreate(dest)
	if err := utils.Copy(assets, dest, true, nil); err != nil {
		utils.PrintWarning("Failed to copy theme assets: " + err.Error())
	}
}

// RefreshExtensions copies configured extensions into xpui/extensions.
func RefreshExtensions(list ...string) {
	dest := filepath.Join(xpuiDir(), "extensions")
	utils.CheckExistAndCreate(dest)
	for _, name := range list {
		name = strings.TrimSuffix(name, ".spa")
		if !strings.HasSuffix(name, ".js") {
			name += ".js"
		}
		src, err := utils.GetExtensionPath(name)
		if err != nil {
			utils.PrintWarning("Extension not found: " + name)
			continue
		}
		if err := utils.Copy(src, filepath.Join(dest, name), false, nil); err != nil {
			utils.PrintWarning("Failed to install extension " + name + ": " + err.Error())
		}
	}
	utils.PrintSuccess("Extensions refreshed.")
}

type appManifest struct {
	Name           string   `json:"name"`
	Icon           string   `json:"icon"`
	ActiveIcon     string   `json:"active-icon"`
	Subfiles       []string `json:"subfiles"`
	ExtensionFiles []string `json:"subfiles_extension"`
	Assets         []string `json:"assets"`
}

// RefreshApps installs configured custom apps into xpui as route JS + manifest.
func RefreshApps(list ...string) {
	base := filepath.Join(xpuiDir(), "custom-apps")
	utils.CheckExistAndCreate(base)
	for _, app := range list {
		dir, err := utils.GetCustomAppPath(app)
		if err != nil {
			utils.PrintWarning("Custom app not found: " + app)
			continue
		}
		manifest := appManifest{Name: app}
		if data, err := os.ReadFile(filepath.Join(dir, "manifest.json")); err == nil {
			_ = json.Unmarshal(data, &manifest)
		}

		// route JS = index.js + subfiles, injected into a webpack chunk
		var js strings.Builder
		if data, err := os.ReadFile(filepath.Join(dir, "index.js")); err == nil {
			js.Write(data)
			js.WriteString("\n")
		}
		for _, sf := range manifest.Subfiles {
			if data, err := os.ReadFile(filepath.Join(dir, sf)); err == nil {
				js.Write(data)
				js.WriteString("\n")
			}
		}
		routeName := "spicetify-routes-" + app
		utils.CheckExistAndCreate(filepath.Join(base, app))
		os.WriteFile(filepath.Join(base, app, routeName+".js"), []byte(js.String()), 0644)

		meta := map[string]any{
			"name":        manifest.Name,
			"icon":        manifest.Icon,
			"active-icon": manifest.ActiveIcon,
		}
		os.WriteFile(filepath.Join(base, app, routeName+".json"), []byte(mustJSON(meta)), 0644)

		if data, err := os.ReadFile(filepath.Join(dir, "style.css")); err == nil {
			os.WriteFile(filepath.Join(base, app, routeName+".css"), data, 0644)
		}

		// extension files loaded alongside the app
		if len(manifest.ExtensionFiles) > 0 {
			var names []string
			for _, ef := range manifest.ExtensionFiles {
				src := filepath.Join(dir, ef)
				if _, err := os.Stat(src); err != nil {
					continue
				}
				names = append(names, filepath.Base(ef))
			}
			RefreshExtensions(names...)
		}
	}
	utils.PrintSuccess("Custom apps refreshed.")
}

func mustJSON(v any) []byte {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return []byte("{}")
	}
	return b
}
