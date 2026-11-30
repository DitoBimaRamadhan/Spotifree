package cmd

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/go-ini/ini"
	"github.com/spotifree/cli/src/utils"
)

// loadThemeColors loads the active theme's color.ini and the resolved scheme
// section. It returns the file handle (for saving) and the active section.
func loadThemeColors() (*ini.File, *ini.Section) {
	themeName := settingSection.Key("current_theme").String()
	if themeName == "" {
		utils.PrintError("No current theme set. Use: spotifree config current_theme <theme>")
		os.Exit(1)
	}
	colorPath := filepath.Join(getThemeFolder(themeName), "color.ini")
	ccfg, err := ini.InsensitiveLoad(colorPath)
	if err != nil {
		utils.Fatal(err)
	}
	sections := ccfg.Sections()
	if len(sections) < 2 {
		utils.PrintError("No section found in " + colorPath)
		os.Exit(1)
	}
	scheme := settingSection.Key("color_scheme").String()
	if scheme == "" {
		return ccfg, sections[1]
	}
	if s, err := ccfg.GetSection(scheme); err == nil {
		return ccfg, s
	}
	utils.PrintWarning("Color scheme '" + scheme + "' not found; using first scheme")
	return ccfg, sections[1]
}

func printColor(name, value string) {
	c := utils.ParseColor(value)
	utils.PrintBold(name)
	box := "\x1B[48;2;" + c.TerminalRGB() + "m     \x1B[0m "
	utils.Out.Write([]byte(box))
	utils.Out.Write([]byte("#" + c.Hex() + " (" + c.RGB() + ")\n"))
}

// DisplayColors prints all colors in the active theme scheme.
func DisplayColors() {
	_, section := loadThemeColors()
	for _, key := range section.Keys() {
		printColor(key.Name(), key.Value())
	}
}

// EditColor sets one or more colors in the active theme scheme.
func EditColor(args []string) {
	if len(args)%2 != 0 {
		utils.PrintError("Invalid number of arguments. Usage: spotifree color <field> <value> [<field> <value> ...]")
		os.Exit(1)
	}

	ccfg, section := loadThemeColors()
	themeName := settingSection.Key("current_theme").String()
	colorPath := filepath.Join(getThemeFolder(themeName), "color.ini")

	changed := false
	for len(args) >= 2 {
		field, value := args[0], args[1]
		args = args[2:]

		if _, err := section.GetKey(field); err != nil {
			utils.PrintWarning(`Color "` + field + `" unchanged: not a valid color field.`)
			continue
		}
		c := utils.ParseColor(value)
		section.Key(field).SetValue(c.Hex())
		utils.PrintSuccess(`Color changed: ` + field + ` = ` + c.Hex())
		changed = true
	}

	if changed {
		if err := ccfg.SaveTo(colorPath); err != nil {
			utils.PrintWarning("Failed to save color file: " + err.Error())
		} else {
			utils.PrintInfo(`Run "spotifree apply" to apply new colors`)
		}
	}
}

// ---------------------------------------------------------------------
// path helpers used by the "path" command

func themeAssetPath(themeName, asset string) string {
	return filepath.Join(getThemeFolder(themeName), asset)
}

func listDir(path string) []string {
	entries, err := os.ReadDir(path)
	if err != nil {
		return nil
	}
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return names
}

func joinPaths(paths []string) string { return strings.Join(paths, "\n") }
