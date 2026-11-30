package cmd

import (
	"fmt"
	"log"
	"os"
	"sort"
	"strings"

	"github.com/go-ini/ini"
	"github.com/spotifast/cli/src/utils"
)

// EditConfig changes one or more config values.
func EditConfig(args []string) {
	for len(args) >= 2 {
		field, value := args[0], args[1]
		switch field {
		case "extensions", "custom_apps":
			arrayType(featureSection, field, value)
		case "prefs_path", "spotify_path", "current_theme", "color_scheme", "spotify_launch_flags":
			stringType(settingSection, field, value)
		default:
			toggleType(field, value)
		}
		args = args[2:]
	}
	if err := cfg.Write(); err != nil {
		utils.PrintWarning(fmt.Sprintf("Failed to save config: %s", err.Error()))
	}
}

// DisplayAllConfig prints all config sections.
func DisplayAllConfig() {
	maxLen := 30
	utils.PrintBold("Settings")
	for _, key := range settingSection.Keys() {
		name := key.Name()
		log.Println(name + strings.Repeat(" ", maxLen-len(name)) + key.Value())
	}
	log.Println()
	utils.PrintBold("Preprocesses")
	for _, key := range preprocSection.Keys() {
		name := key.Name()
		log.Println(name + strings.Repeat(" ", maxLen-len(name)) + key.Value())
	}
	log.Println()
	utils.PrintBold("AdditionalFeatures")
	for _, key := range featureSection.Keys() {
		name := key.Name()
		if name == "extensions" || name == "custom_apps" || name == "spotify_launch_flags" {
			list := key.Strings("|")
			if len(list) == 0 {
				log.Println(name)
			} else {
				log.Println(name + strings.Repeat(" ", maxLen-len(name)) + strings.Join(list, " | "))
			}
		} else {
			log.Println(name + strings.Repeat(" ", maxLen-len(name)) + key.Value())
		}
	}
	log.Println()
	utils.PrintBold("Backup")
	for _, key := range backupSection.Keys() {
		name := key.Name()
		log.Println(name + strings.Repeat(" ", maxLen-len(name)) + key.Value())
	}
}

// DisplayConfig prints the value of one field.
func DisplayConfig(field string) {
	key := searchField(field)
	if name := key.Name(); name == "extensions" || name == "custom_apps" {
		for _, ext := range key.Strings("|") {
			log.Println(ext)
		}
		return
	}
	log.Println(key.Value())
}

func searchField(field string) *ini.Key {
	for _, sec := range []*ini.Section{settingSection, preprocSection, featureSection} {
		if key, err := sec.GetKey(field); err == nil {
			return key
		}
	}
	unchangeWarning(field, `Not a valid field.`)
	os.Exit(1)
	return nil
}

func changeSuccess(key, value string) {
	utils.PrintSuccess(`Config changed: ` + key + ` = ` + value)
	utils.PrintInfo(`Run "spotifast apply" to apply new config`)
}

func unchangeWarning(field, reason string) {
	utils.PrintWarning(`Config "` + field + `" unchanged: ` + reason)
}

func arrayType(section *ini.Section, field, value string) {
	key, err := section.GetKey(field)
	if err != nil {
		utils.Fatal(err)
	}
	if strings.TrimSpace(value) == "" {
		key.SetValue("")
		changeSuccess(field, "")
		return
	}

	allExts := map[string]bool{}
	for _, v := range key.Strings("|") {
		allExts[v] = true
	}

	duplicates := []string{}
	inputValues := map[string]bool{}
	modifiedValues := 0

	for _, value := range strings.Split(value, "|") {
		isSubstract := strings.HasSuffix(value, "-")
		if isSubstract {
			value = value[:len(value)-1]
		}
		if isSubstract {
			if _, found := allExts[value]; !found {
				unchangeWarning(field, fmt.Sprintf("%s is not on the list.", value))
				return
			}
			modifiedValues++
			delete(allExts, value)
		} else {
			if _, found := allExts[value]; found && !inputValues[value] {
				duplicates = append(duplicates, value)
			} else if _, found := allExts[value]; !found {
				allExts[value] = true
				modifiedValues++
			}
			inputValues[value] = true
		}
	}

	if len(duplicates) > 0 {
		unchangeWarning(field, fmt.Sprintf("%s %s already in the list.",
			strings.Join(duplicates, ", "), pluralize(len(duplicates), "is", "are")))
	}
	if modifiedValues == 0 {
		return
	}

	newList := make([]string, 0, len(allExts))
	for k := range allExts {
		newList = append(newList, k)
	}
	sort.Strings(newList)
	key.SetValue(strings.Join(newList, "|"))
	changeSuccess(field, strings.Join(newList, "|"))
}

func pluralize(count int, singular, plural string) string {
	if count == 1 {
		return singular
	}
	return plural
}

func stringType(section *ini.Section, field, value string) {
	key, err := section.GetKey(field)
	if err != nil {
		utils.Fatal(err)
	}
	if len(strings.TrimSpace(value)) == 0 || value[len(value)-1] == '-' {
		value = ""
	}
	key.SetValue(value)
	changeSuccess(field, value)
}

func toggleType(field, value string) {
	key := searchField(field)
	if value != "0" && value != "1" {
		unchangeWarning(field, `"`+value+`" is not valid value. Only "0" or "1" are valid.`)
		return
	}
	key.SetValue(value)
	changeSuccess(field, value)
}
