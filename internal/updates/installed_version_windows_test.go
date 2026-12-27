//go:build windows

package updates

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows/registry"
)

func TestRecordVersionCorrectsOnlyThisInstallation(t *testing.T) {
	dir := t.TempDir()
	installed, other := filepath.Join(dir, "freehand.exe"), filepath.Join(dir, "other.exe")
	for _, path := range []string{installed, other} {
		if err := os.WriteFile(path, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, test := range []struct {
		name, icon, running, want string
	}{
		{"updated installation", installed, installed, "0.3.0"},
		{"separate copy", installed, other, "0.1.0"},
		{"removed installation", filepath.Join(dir, "missing.exe"), installed, "0.1.0"},
	} {
		t.Run(test.name, func(t *testing.T) {
			path := testKey(t, map[string]string{"DisplayIcon": test.icon, "DisplayVersion": "0.1.0"})
			if err := recordVersion(path, test.running, "0.3.0"); err != nil {
				t.Fatal(err)
			}
			if got := readValue(t, path, "DisplayVersion"); got != test.want {
				t.Errorf("DisplayVersion = %q, want %q", got, test.want)
			}
		})
	}
}

func TestRecordVersionNeverCreatesAnEntry(t *testing.T) {
	path := fmt.Sprintf(`Software\FreehandTest-%d`, time.Now().UnixNano())
	if err := recordVersion(path, os.Args[0], "0.3.0"); err != nil {
		t.Fatal(err)
	}
	if key, err := registry.OpenKey(registry.CURRENT_USER, path, registry.QUERY_VALUE); !errors.Is(err, registry.ErrNotExist) {
		key.Close()
		t.Errorf("opening the entry returned %v, want not found", err)
	}
}

func testKey(t *testing.T, values map[string]string) string {
	t.Helper()
	path := fmt.Sprintf(`Software\FreehandTest-%d`, time.Now().UnixNano())
	key, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.SET_VALUE)
	if err != nil {
		t.Fatal(err)
	}
	defer key.Close()
	t.Cleanup(func() { _ = registry.DeleteKey(registry.CURRENT_USER, path) })
	for name, value := range values {
		if err := key.SetStringValue(name, value); err != nil {
			t.Fatal(err)
		}
	}
	return path
}

func readValue(t *testing.T, path, name string) string {
	t.Helper()
	key, err := registry.OpenKey(registry.CURRENT_USER, path, registry.QUERY_VALUE)
	if err != nil {
		t.Fatal(err)
	}
	defer key.Close()
	value, _, err := key.GetStringValue(name)
	if err != nil {
		t.Fatal(err)
	}
	return value
}
