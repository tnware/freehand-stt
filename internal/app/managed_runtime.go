package app

import (
	"errors"

	"github.com/tnware/freehand-stt/internal/activity"
	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/dictation"
	settingsservice "github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/managedruntime"
)

const managedRuntimeStatusEvent = "managed-runtime:status"

// Composition only: constructors do not install, inspect or start processes.
func (a *App) managedRuntimeOptions(directory string, admission *activity.Coordinator) managedruntime.ManagerOptions {
	return managedruntime.ManagerOptions{
		Directory:                 directory,
		MaxInstances:              config.MaxManagedRuntimes,
		SingleInstancePerProvider: true,
		Instances:                 a.settings.ManagedRuntimes,
		Logger:                    a.logger,
		SaveInstances: func(instances []managedruntime.Instance) error {
			if a.settingsService == nil {
				return errors.New("settings are not ready")
			}
			return settingsservice.SaveManagedInstances(a.settingsService, instances)
		},
		CheckIdle: func() error {
			if err := admission.CheckShortcutCapture(); err != nil {
				return errors.New("finish active transcription before changing managed speech")
			}
			return nil
		},
		Changed: func(status managedruntime.InstanceStatus) {
			if status.Status.State == "running" {
				dictation.ForgetRejection(a.dictation, settingsservice.ErrManagedUnavailable)
			}
			if a.wails != nil {
				a.wails.Event.Emit(managedRuntimeStatusEvent, status)
			}
		},
	}
}
