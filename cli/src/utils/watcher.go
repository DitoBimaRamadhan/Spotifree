package utils

import (
	"os"
	"path/filepath"
	"time"
)

// WatchFunc is called whenever a watched path changes.
type WatchFunc func()

// PollWatcher polls a set of paths every interval and fires fn on change.
func PollWatcher(paths []string, interval time.Duration, fn WatchFunc) {
	last := map[string]os.FileInfo{}
	for _, p := range paths {
		if info, err := os.Stat(p); err == nil {
			last[p] = info
		}
	}

	// scan a directory recursively for changes
	var walk func(string, map[string]os.FileInfo)
	walk = func(dir string, m map[string]os.FileInfo) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, e := range entries {
			full := filepath.Join(dir, e.Name())
			if e.IsDir() {
				walk(full, m)
				continue
			}
			if info, err := e.Info(); err == nil {
				m[full] = info
			}
		}
	}

	collect := func() map[string]os.FileInfo {
		m := map[string]os.FileInfo{}
		for _, p := range paths {
			info, err := os.Stat(p)
			if err != nil {
				continue
			}
			if info.IsDir() {
				walk(p, m)
			} else {
				m[p] = info
			}
		}
		return m
	}

	for {
		time.Sleep(interval)
		now := collect()
		changed := len(now) != len(last)
		if !changed {
			for p, n := range now {
				if o, ok := last[p]; !ok || o.ModTime() != n.ModTime() || o.Size() != n.Size() {
					changed = true
					break
				}
			}
		}
		last = now
		if changed {
			fn()
		}
	}
}
