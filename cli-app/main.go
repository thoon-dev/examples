// Command hello-thoon is a small program to release.
// It prints a greeting or its version, checks generic.json for updates (with SHA-256 verification),
// and reports a healthy start to Thoon Crash Guard.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"runtime"
	"strings"
	"time"
)

// Set by build.sh with -ldflags.
var version = "0.0.0-dev"

type genericRelease struct {
	Version string         `json:"version"`
	Assets  []genericAsset `json:"assets"`
}

type genericAsset struct {
	FileName string `json:"fileName"`
	URL      string `json:"url"`
	Platform string `json:"platform"`
	Arch     string `json:"arch"`
	SHA256   string `json:"sha256"`
}

func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "--version":
			fmt.Println(version)
			return
		case "--check-update":
			if err := checkUpdate(); err != nil {
				fmt.Fprintf(os.Stderr, "update check failed: %v\n", err)
				os.Exit(1)
			}
			return
		case "--report-start":
			if err := reportStart(); err != nil {
				fmt.Fprintf(os.Stderr, "boot-ok report failed: %v\n", err)
				os.Exit(1)
			}
			return
		}
	}
	fmt.Printf("Hello from %s/%s, version %s\n", runtime.GOOS, runtime.GOARCH, version)
}

func envOr(name, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(name)); v != "" {
		return v
	}
	return fallback
}

func validateURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return nil, fmt.Errorf("invalid URL %q", raw)
	}
	host := u.Hostname()
	isLoopback := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		isLoopback = true
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && isLoopback) {
		return nil, fmt.Errorf("refusing insecure URL %q: must use https://", raw)
	}
	return u, nil
}

func safeHTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout: timeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("stopped after 10 redirects")
			}
			_, err := validateURL(req.URL.String())
			return err
		},
	}
}

func thoonArch() string {
	switch runtime.GOARCH {
	case "arm64":
		return "aarch64"
	case "amd64":
		return "x86_64"
	default:
		return runtime.GOARCH
	}
}

func checkUpdate() error {
	baseURL := strings.TrimRight(envOr("THOON_API_URL", "https://api.thoon.dev"), "/")
	if _, err := validateURL(baseURL); err != nil {
		return err
	}
	workspace := envOr("THOON_WORKSPACE", "acme")
	project := envOr("THOON_PROJECT", "my-app")
	channel := envOr("THOON_CHANNEL", "stable")

	channelPath := fmt.Sprintf("/u/%s/%s", url.PathEscape(workspace), url.PathEscape(project))
	if channel != "stable" {
		channelPath += "/ch/" + url.PathEscape(channel)
	}
	feedURL := baseURL + channelPath + "/generic.json"

	client := safeHTTPClient(15 * time.Second)
	resp, err := client.Get(feedURL)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("feed %s returned %s", feedURL, resp.Status)
	}

	var rel genericRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&rel); err != nil {
		return fmt.Errorf("decode feed: %w", err)
	}
	if rel.Version == "" {
		return errors.New("feed is missing version")
	}
	if rel.Version == version {
		fmt.Printf("Up to date (%s)\n", version)
		return nil
	}

	wantArch := thoonArch()
	var match *genericAsset
	for i := range rel.Assets {
		a := &rel.Assets[i]
		if a.Platform == runtime.GOOS && a.Arch == wantArch {
			match = a
			break
		}
	}
	if match == nil {
		return fmt.Errorf("version %s has no asset for %s/%s", rel.Version, runtime.GOOS, wantArch)
	}
	if _, err := validateURL(match.URL); err != nil {
		return err
	}
	if match.SHA256 == "" {
		return fmt.Errorf("asset %s is missing sha256", match.FileName)
	}

	dlResp, err := client.Get(match.URL)
	if err != nil {
		return err
	}
	defer dlResp.Body.Close()
	if dlResp.StatusCode != http.StatusOK {
		return fmt.Errorf("download %s returned %s", match.URL, dlResp.Status)
	}

	h := sha256.New()
	n, err := io.Copy(h, dlResp.Body)
	if err != nil {
		return err
	}
	got := hex.EncodeToString(h.Sum(nil))
	if !strings.EqualFold(got, match.SHA256) {
		return fmt.Errorf("sha256 mismatch for %s: got %s, want %s", match.FileName, got, match.SHA256)
	}

	fmt.Printf("Update available: %s -> %s (%s, %d bytes, sha256 verified)\n", version, rel.Version, match.FileName, n)
	return nil
}

func deviceID() string {
	if id := strings.TrimSpace(os.Getenv("THOON_DEVICE_ID")); id != "" {
		return id
	}
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "hello-thoon-ephemeral"
	}
	return hex.EncodeToString(b[:])
}

func reportStart() error {
	baseURL := strings.TrimRight(envOr("THOON_API_URL", "https://api.thoon.dev"), "/")
	if _, err := validateURL(baseURL); err != nil {
		return err
	}
	workspace := envOr("THOON_WORKSPACE", "acme")
	project := envOr("THOON_PROJECT", "my-app")
	channel := envOr("THOON_CHANNEL", "stable")

	endpoint := fmt.Sprintf("%s/c/%s/boot-ok?org=%s", baseURL, url.PathEscape(project), url.QueryEscape(workspace))
	payload, err := json.Marshal(map[string]string{
		"version":  version,
		"channel":  channel,
		"platform": runtime.GOOS,
		"arch":     thoonArch(),
	})
	if err != nil {
		return err
	}

	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Device-Id", deviceID())

	client := safeHTTPClient(5 * time.Second)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("POST %s returned %s", endpoint, resp.Status)
	}
	fmt.Printf("Reported healthy start for %s (%s)\n", version, channel)
	return nil
}
