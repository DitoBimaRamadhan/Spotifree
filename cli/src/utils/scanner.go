package utils

import (
	"bufio"
	"os/exec"
)

// CmdScanner runs a command and streams its stdout to our colored writer.
func CmdScanner(cmd *exec.Cmd) {
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return
	}
	cmd.Stderr = cmd.Stdout
	if err := cmd.Start(); err != nil {
		return
	}
	scanner := bufio.NewScanner(stdout)
	for scanner.Scan() {
		emit(scanner.Text())
	}
	_ = cmd.Wait()
}
