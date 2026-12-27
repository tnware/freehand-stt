//go:build windows

package updates

import (
	"errors"
	"os"

	"golang.org/x/sys/windows/registry"
)

// The installer writes this per-user entry; see UNINST_KEY_NAME in project.nsi.
const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.tnware.freehand`

// recordInstalledVersion corrects the version Windows lists under installed
// apps. An in-app update replaces only the executable, so the entry would keep
// the version of the last installer.
func recordInstalledVersion(version string) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	return recordVersion(uninstallKey, executable, version)
}

// recordVersion changes nothing unless the entry describes this executable, so
// a second copy never relabels the installed one.
func recordVersion(path, executable, version string) error {
	key, err := registry.OpenKey(registry.CURRENT_USER, path, registry.QUERY_VALUE|registry.SET_VALUE)
	if errors.Is(err, registry.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer key.Close()
	installed, _, err := key.GetStringValue("DisplayIcon")
	if errors.Is(err, registry.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	installedFile, err := os.Stat(installed)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	runningFile, err := os.Stat(executable)
	if err != nil {
		return err
	}
	if !os.SameFile(installedFile, runningFile) {
		return nil
	}
	if listed, _, err := key.GetStringValue("DisplayVersion"); err == nil && listed == version {
		return nil
	}
	return key.SetStringValue("DisplayVersion", version)
}
