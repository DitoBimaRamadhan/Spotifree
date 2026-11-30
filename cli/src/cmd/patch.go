package cmd

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/spotifree/cli/src/utils"
)

type compiledPatch struct {
	key  string
	file string
	re   *regexp.Regexp
	repl string
	all  bool
}

// Patch applies user-defined regex patches (config [Patch] section) to files
// under xpui. Key naming: <file>_find_<n> with <file>_repl_<n> (first match)
// or <file>_repl_all_<n> (all matches).
func Patch() {
	byFile := map[string][]compiledPatch{}

	for _, key := range patchSection.Keys() {
		name := key.Name()
		compiled, err := parsePatchKey(name)
		if err != nil {
			utils.PrintWarning("Ignored patch key " + name + ": " + err.Error())
			continue
		}
		byFile[compiled.file] = append(byFile[compiled.file], compiled)
	}

	for file, patches := range byFile {
		path := filepath.Join(xpuiDir(), file)
		data, err := os.ReadFile(path)
		if err != nil {
			utils.PrintWarning("Patch target not found: " + file)
			continue
		}
		content := string(data)
		changed := false
		for _, p := range patches {
			if p.all {
				content = p.re.ReplaceAllString(content, p.repl)
				changed = true
			} else if p.re.MatchString(content) {
				loc := p.re.FindStringIndex(content)
				if loc != nil {
					content = content[:loc[0]] + p.re.ReplaceAllString(content[loc[0]:loc[1]], p.repl) + content[loc[1]:]
					changed = true
				}
			}
		}
		if changed {
			if err := os.WriteFile(path, []byte(content), 0644); err != nil {
				utils.PrintWarning("Failed to write patched " + file + ": " + err.Error())
			} else {
				utils.PrintSuccess("Patched " + file)
			}
		}
	}
}

func parsePatchKey(name string) (compiledPatch, error) {
	// <file>_find_<n>
	if strings.Contains(name, "_find_") {
		parts := strings.SplitN(name, "_find_", 2)
		file := parts[0]
		re, err := regexp.Compile(patchSection.Key(name).String())
		if err != nil {
			return compiledPatch{}, err
		}
		// pair with _repl_ or _repl_all_
		replKey := file + "_repl_" + parts[1]
		all := false
		if _, err := patchSection.GetKey(replKey); err != nil {
			replKey = file + "_repl_all_" + parts[1]
			all = true
		}
		repl := patchSection.Key(replKey).String()
		return compiledPatch{key: name, file: file, re: re, repl: repl, all: all}, nil
	}
	return compiledPatch{}, nil
}
