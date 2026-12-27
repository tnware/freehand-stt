package storage

import (
	"errors"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/modelsettings"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"go.tnw.sh/freehand/managedruntime"
)

func validateRememberedModel(e modelsettings.Entry, d savedconnection.Details, instances []managedruntime.Instance) error {
	if d.ManagedInstanceID == "" {
		return modelsettings.Validate(e, d)
	}
	v := config.Default()
	v.ManagedRuntimes = append([]managedruntime.Instance{}, instances...)
	found := false
	for n := range v.ManagedRuntimes {
		if v.ManagedRuntimes[n].ID == d.ManagedInstanceID {
			if e.Purpose == savedconnection.Speech && v.ManagedRuntimes[n].Provider == managedruntime.NeMoSpeechCPP {
				v.ManagedRuntimes[n].SpeechModel = e.Model
			} else {
				v.ManagedRuntimes[n].Model = e.Model
				if e.Purpose == savedconnection.Cleanup {
					v.ManagedRuntimes[n].CleanupModel = ""
				}
			}
			found = true
		}
	}
	if !found {
		return errors.New("remembered runtime is unavailable")
	}
	_, c, err := savedconnection.ManagedContract(v, d.ManagedInstanceID, e.Purpose)
	if err != nil {
		return err
	}
	if e.Options.Profile != c.ModelProfile {
		return errors.New("remembered managed profile does not match catalog model")
	}
	v = modelsettings.Apply(savedconnection.Apply(v, e.Purpose, d), e.Purpose, e.Model, e.Options)
	if modelsettings.Extract(v, e.Purpose) != e.Options {
		return errors.New("remembered options belong to another task")
	}
	v.VoiceTranscription.Realtime = config.VoiceRealtime(v.VoiceTranscription, false)
	return config.Validate(v)
}
