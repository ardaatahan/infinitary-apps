// Starts the test harness's Claude stand-in as a native program, since Windows runs no script by its first line.
package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func main() {
	self, _ := os.Executable()
	named, err := os.ReadFile(filepath.Join(filepath.Dir(self), "run.txt"))
	if err != nil {
		os.Stderr.WriteString(err.Error() + "\n")
		os.Exit(2)
	}
	lines := strings.Split(strings.TrimSpace(string(named)), "\n")
	if os.Getenv("HOME") == "" {
		os.Setenv("HOME", os.Getenv("USERPROFILE"))
	}
	run := exec.Command(strings.TrimSpace(lines[0]), append([]string{strings.TrimSpace(lines[1])}, os.Args[1:]...)...)
	run.Stdin, run.Stdout, run.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := run.Run(); err != nil {
		if exit, ok := err.(*exec.ExitError); ok {
			os.Exit(exit.ExitCode())
		}
		os.Stderr.WriteString(err.Error() + "\n")
		os.Exit(1)
	}
}
