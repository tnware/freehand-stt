package app

import (
	"github.com/wailsapp/wails/v3/pkg/w32"
	"golang.org/x/sys/windows"
)

// yieldForeground lets a running Freehand come to the front when someone opens
// it again. Windows gives that right to the process just launched, which is
// about to hand off and exit; without it the running window stays where it is
// and only its taskbar button flashes. Nothing happens on a first launch.
func yieldForeground(productIdentifier string) {
	// Wails names its single-instance window this way. If that ever changes,
	// no window is found and the taskbar button flashes as before.
	id := "wails-app-" + productIdentifier
	class, err := windows.UTF16PtrFromString(id + "-sic")
	if err != nil {
		return
	}
	name, err := windows.UTF16PtrFromString(id + "-siw")
	if err != nil {
		return
	}
	window := w32.FindWindowW(class, name)
	if window == 0 {
		return
	}
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(windows.HWND(window), &pid); err != nil || pid == 0 {
		return
	}
	w32.AllowSetForegroundWindow(pid)
}
