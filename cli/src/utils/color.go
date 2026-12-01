package utils

import (
	"bufio"
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
)

var xrdb map[string]string

// BaseColorList maps color names to their defaults.
var BaseColorList = map[string]string{
	"text":               "ffffff",
	"subtext":            "b3b3b3",
	"main":               "121212",
	"main-elevated":      "242424",
	"highlight":          "1a1a1a",
	"highlight-elevated": "2a2a2a",
	"sidebar":            "000000",
	"player":             "181818",
	"card":               "282828",
	"shadow":             "000000",
	"selected-row":       "ffffff",
	"button":             "1db954",
	"button-active":      "1ed760",
	"button-disabled":    "535353",
	"tab-active":         "333333",
	"notification":       "4687d6",
	"notification-error": "e22134",
	"misc":               "7f7f7f",
}

// BaseColorOrder is the canonical display order of color names.
var BaseColorOrder = []string{
	"text", "subtext", "main", "main-elevated",
	"highlight", "highlight-elevated", "sidebar", "player",
	"card", "shadow", "selected-row", "button",
	"button-active", "button-disabled", "tab-active",
	"notification", "notification-error", "misc",
}

type color struct{ red, green, blue int64 }

// Color stores both hex and rgb representations.
type Color interface {
	Hex() string
	RGB() string
	TerminalRGB() string
}

// ParseColor parses hex or rgb ("r,g,b" or "rrr,ggg,bbb") strings,
// also resolving ${VAR}, ${xrdb:name}, and 3-digit hex forms.
func ParseColor(raw string) Color {
	var red, green, blue int64

	if strings.HasPrefix(raw, "${") && len(raw) > 2 {
		raw = raw[2 : len(raw)-1]
		if strings.HasPrefix(raw, "xrdb:") {
			raw = fromXResources(raw)
		} else if env := os.Getenv(raw); len(env) > 0 {
			raw = env
		}
	}

	if strings.Contains(raw, ",") {
		list := strings.SplitN(raw, ",", 3)
		list = append(list, "255", "255")
		red = stringToInt(list[0], 10)
		green = stringToInt(list[1], 10)
		blue = stringToInt(list[2], 10)
	} else {
		hex := regexp.MustCompile("[a-fA-F0-9]+").FindString(raw)
		if len(hex) == 3 {
			hex = string([]byte{hex[0], hex[0], hex[1], hex[1], hex[2], hex[2]})
		}
		hex += "ffffff"
		red = stringToInt(hex[:2], 16)
		green = stringToInt(hex[2:4], 16)
		blue = stringToInt(hex[4:6], 16)
	}
	return color{red, green, blue}
}

func (c color) Hex() string        { return fmt.Sprintf("%02x%02x%02x", c.red, c.green, c.blue) }
func (c color) RGB() string        { return fmt.Sprintf("%d,%d,%d", c.red, c.green, c.blue) }
func (c color) TerminalRGB() string { return fmt.Sprintf("%d;%d;%d", c.red, c.green, c.blue) }

func stringToInt(raw string, base int) int64 {
	value, err := strconv.ParseInt(raw, base, 0)
	if err != nil {
		value = 255
	}
	if value < 0 {
		value = 0
	}
	if value > 255 {
		value = 255
	}
	return value
}

func getXRDB() error {
	if len(xrdb) > 0 {
		return nil
	}
	output, err := exec.Command("xrdb", "-query").Output()
	if err != nil {
		return err
	}
	db := map[string]string{}
	scanner := bufio.NewScanner(bytes.NewReader(output))
	re := regexp.MustCompile(`^\*\.?(\w+?):\s*?#([A-Za-z0-9]+)`)
	for scanner.Scan() {
		for _, m := range re.FindAllStringSubmatch(scanner.Text(), -1) {
			if m != nil {
				db[m[1]] = m[2]
			}
		}
	}
	xrdb = db
	return nil
}

func fromXResources(input string) string {
	queries := strings.Split(input, ":")
	if len(queries) < 2 || len(queries[1]) == 0 {
		PrintError(`"` + input + `": Wrong XResources lookup syntax`)
		os.Exit(0)
	}
	if err := getXRDB(); err != nil {
		Fatal(err)
	}
	if len(xrdb) < 1 {
		PrintError("XResources is not available")
		os.Exit(0)
	}
	value, ok := xrdb[queries[1]]
	if !ok || len(value) == 0 {
		if len(queries) > 2 {
			value = queries[2]
		} else {
			PrintError("Variable is not available in XResources")
			os.Exit(0)
		}
	}
	return value
}
