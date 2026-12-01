package utils

import (
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/mattn/go-colorable"
)

// Out is the output writer; on Windows it strips/emulates ANSI colors.
var Out io.Writer = colorable.NewColorableStdout()

// Quiet suppresses non-error informational output when true.
var Quiet bool

const (
	ansiReset = "\x1B[0m"
	ansiRed   = "\x1B[31m"
	ansiGrn   = "\x1B[32m"
	ansiYel   = "\x1B[33m"
	ansiBlu   = "\x1B[34m"
	ansiCyn   = "\x1B[36m"
	ansiBold  = "\x1B[1m"
)

func emit(s string) {
	fmt.Fprintln(Out, s)
}

func paint(s, code string) string {
	return code + s + ansiReset
}

// Bold returns s wrapped in ANSI bold.
func Bold(s string) string { return paint(s, ansiBold) }

func printColored(s, code string) {
	if Quiet {
		return
	}
	emit(paint(s, code))
}

// PrintError prints a red error message.
func PrintError(s string) { emit(paint(s, ansiRed)) }

// PrintWarning prints a yellow warning message.
func PrintWarning(s string) { printColored(s, ansiYel) }

// PrintSuccess prints a green success message.
func PrintSuccess(s string) { printColored(s, ansiGrn) }

// PrintInfo prints a blue informational message.
func PrintInfo(s string) { printColored(s, ansiBlu) }

// PrintNote prints a cyan note.
func PrintNote(s string) { printColored(s, ansiCyn) }

// PrintBold prints a bold message.
func PrintBold(s string) { printColored(s, ansiBold) }

// Fatal prints an error and exits 1.
func Fatal(err error) {
	PrintError(err.Error())
	os.Exit(1)
}

// CheckExistAndCreate creates dir if missing.
func CheckExistAndCreate(path string) {
	if _, err := os.Stat(path); os.IsNotExist(err) {
		if err := os.MkdirAll(path, 0755); err != nil {
			PrintError("Failed to create directory: " + path)
		}
	}
}

// CheckExistAndDelete deletes path (file or dir) if it exists.
func CheckExistAndDelete(path string) {
	if _, err := os.Stat(path); err == nil {
		if err := os.RemoveAll(path); err != nil {
			PrintWarning("Gagal menghapus: " + path)
		}
	}
}

// Spinner is a minimal no-op spinner; real progress UI is out of scope.
type SpinnerType struct{}

var Spinner SpinnerType

func (SpinnerType) Start(msg string) (*SpinnerType, error) {
	if !Quiet {
		PrintInfo(msg + "...")
	}
	return &SpinnerType{}, nil
}
func (s *SpinnerType) Success(msg string) { PrintSuccess(msg) }
func (s *SpinnerType) Fail(msg string)     { PrintError(msg) }

// GetExecutableDir returns the directory of the running executable.
func GetExecutableDir() string {
	ex, err := os.Executable()
	if err != nil {
		return "."
	}
	return filepath_Dir(ex)
}

// filepath_Dir avoids importing filepath here just for one call.
func filepath_Dir(p string) string {
	i := strings.LastIndexAny(p, "/\\")
	if i < 0 {
		return "."
	}
	return p[:i]
}

// ToLower is a convenience not exported; kept for parity with original.
