package app

import "golang.org/x/sys/windows"

// documentsFolder follows a Documents folder that was moved, for example to
// another drive or to OneDrive.
func documentsFolder() string {
	path, err := windows.KnownFolderPath(windows.FOLDERID_Documents, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return ""
	}
	return path
}
