package utils

import (
	"io"
	"os"
	"path/filepath"
)

// Copy recursively copies src to dst. If failOnError is false, per-file
// failures are skipped; otherwise the first error is returned.
func Copy(src, dst string, failOnError bool, _ interface{}) error {
	info, err := os.Stat(src)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return copyFile(src, dst, info.Mode())
	}
	return copyTree(src, dst, failOnError)
}

func copyTree(src, dst string, failOnError bool) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		if info.IsDir() {
			if err := os.MkdirAll(target, info.Mode()); err != nil {
				if failOnError {
					return err
				}
			}
			return nil
		}
		if err := copyFile(path, target, info.Mode()); err != nil && failOnError {
			return err
		}
		return nil
	})
}

func copyFile(src, dst string, mode os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}
