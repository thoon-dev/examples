// Command hello-thoon is a small program to release. It prints a greeting or its version.
package main

import (
	"fmt"
	"os"
	"runtime"
)

// Set by build.sh with -ldflags.
var version = "0.0.0-dev"

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--version" {
		fmt.Println(version)
		return
	}
	fmt.Printf("Hello from %s/%s, version %s\n", runtime.GOOS, runtime.GOARCH, version)
}
