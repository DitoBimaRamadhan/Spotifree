package utils

import "testing"

func TestParseColorHex(t *testing.T) {
	cases := map[string]string{
		"ffffff":  "ffffff",
		"#1db954": "1db954",
		"fff":     "ffffff",
		"121":     "112211",
	}
	for in, want := range cases {
		if got := ParseColor(in).Hex(); got != want {
			t.Errorf("ParseColor(%q).Hex() = %q, want %q", in, got, want)
		}
	}
}

func TestParseColorRGB(t *testing.T) {
	c := ParseColor("30,200,100")
	if c.Hex() != "1ec864" {
		t.Errorf("RGB parse hex = %s, want 1ec864", c.Hex())
	}
	if c.RGB() != "30,200,100" {
		t.Errorf("RGB() = %s", c.RGB())
	}
}

func TestParseColorClamp(t *testing.T) {
	c := ParseColor("999,0,-5")
	if c.RGB() != "255,0,0" {
		t.Errorf("clamp failed: %s", c.RGB())
	}
}

func TestBaseColorListComplete(t *testing.T) {
	if len(BaseColorList) != len(BaseColorOrder) {
		t.Errorf("BaseColorList has %d entries but BaseColorOrder has %d", len(BaseColorList), len(BaseColorOrder))
	}
	for _, k := range BaseColorOrder {
		if _, ok := BaseColorList[k]; !ok {
			t.Errorf("BaseColorOrder key %q missing from BaseColorList", k)
		}
	}
}
