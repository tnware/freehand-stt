package filetranscription

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/credential"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
)

type availabilityStore struct{}

func (availabilityStore) Save(config.Settings) error { return nil }

// Like the durable store, keep the task's model in step with its runtime.
func (availabilityStore) ApplySelectedConnections(v config.Settings) config.Settings {
	return savedconnection.Apply(v, savedconnection.Transcription, savedconnection.Details{ManagedInstanceID: v.ManagedInstanceID})
}

type availabilityStartup struct{}

func (availabilityStartup) Set(bool) error { return nil }

type availabilityKeys struct{}

func (availabilityKeys) Get() (string, error) { return "", credential.ErrNotFound }
func (availabilityKeys) Set(string) error     { return nil }
func (availabilityKeys) Delete() error        { return nil }
func (availabilityKeys) Configured() bool     { return false }

// availabilityFixture joins the production settings and file services to a real
// runtime inventory. Only the child process is simulated: loaded is the
// selection it was launched with, and checking is the worker's catalog fence.
type availabilityFixture struct {
	manager         *managedruntime.Manager
	settings        *settings.Service
	files           *Service
	loaded          managedruntime.Instance
	running         bool
	checking        bool
	missingSpeakers bool
	reserved        int
	events          []FileTranscriptionStatus
}

func newAvailabilityFixture(t *testing.T) *availabilityFixture {
	t.Helper()
	speech := managedruntime.Instance{
		ID: "speech", Name: "Speech", Provider: managedruntime.NeMoSpeechCPP,
		Model: "nemotron-3.5", DiarizationModel: "sortformer",
	}
	whisper := managedruntime.Instance{ID: "whisper", Name: "Whisper", Provider: managedruntime.WhisperCPP, Model: "base"}
	cfg := config.Default()
	cfg.SetupCompleted = true
	qwen := managedruntime.Instance{ID: "asr", Name: "Speech", Provider: managedruntime.LlamaCPP, Model: "qwen3-asr-0.6b"}
	cfg.ManagedRuntimes = []managedruntime.Instance{speech, whisper, qwen}
	cfg = savedconnection.Apply(cfg, savedconnection.Transcription, savedconnection.Details{ManagedInstanceID: speech.ID})
	f := &availabilityFixture{loaded: speech, running: true}
	f.manager = managedruntime.NewManager(managedruntime.ManagerOptions{
		Directory: t.TempDir(), Instances: cfg.ManagedRuntimes,
		SaveInstances: func(rows []managedruntime.Instance) error {
			err := settings.SaveManagedInstances(f.settings, rows)
			// The manager still holds its reservation, so admission stays shut
			// even though settings have been committed and published.
			if _, captureErr := f.files.captureRequestProfile(true); !errors.Is(captureErr, settings.ErrManagedUnavailable) {
				t.Errorf("request admitted during an inventory save: %v", captureErr)
			}
			f.reserved++
			return err
		},
	})
	t.Cleanup(func() { _ = f.manager.Close() })
	f.settings = settings.NewService(
		availabilityStore{}, cfg, availabilityKeys{}, availabilityKeys{}, availabilityStartup{},
		func() (bool, string) { return true, "" }, nil, nil, nil,
		func(next config.Settings) { ApplySettings(f.files, next) }, nil, nil,
		settings.WithManagedRuntimes(f.resolve, nil),
		settings.WithManagedInventory(func(rows []managedruntime.Instance) (*managedruntime.InventoryReservation, error) {
			return f.manager.ReserveInstances(rows)
		}),
	)
	f.files = NewService(settings.CurrentSource(f.settings), settings.RequestProfiles(f.settings), nil, nil, nil, nil, nil, nil,
		func(status FileTranscriptionStatus) { f.events = append(f.events, status) }, nil, nil, nil)
	path := filepath.Join(t.TempDir(), "selected.wav")
	if err := os.WriteFile(path, []byte("RIFF fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if status, err := f.files.selectAudioFile(path); err != nil || !status.DiarizationAvailable {
		t.Fatalf("running speaker model was not offered: %+v, err = %v", status, err)
	}
	f.events = nil
	return f
}

func (f *availabilityFixture) resolve(i managedruntime.Instance, role compatibility.Role) (managedruntime.ResolvedEndpoint, error) {
	// An unknown ID reports ErrBusy only while the inventory is reserved.
	if errors.Is(f.manager.Start(managedruntime.InstanceRequest{}), managedruntime.ErrBusy) || f.checking || !f.running ||
		i.ID != f.loaded.ID || i.Model != f.loaded.Model || i.DiarizationModel != f.loaded.DiarizationModel {
		return managedruntime.ResolvedEndpoint{}, managedruntime.ErrNotReady
	}
	_, contract, err := config.ManagedContract(config.Settings{ManagedRuntimes: []managedruntime.Instance{i}}, i.ID, role)
	if f.missingSpeakers {
		contract.Behavior.Capabilities.FileDiarization = false
	}
	return managedruntime.ResolvedEndpoint{
		InstanceID: i.ID, Provider: i.Provider, CatalogModel: i.ModelForRole(role), Generation: 1,
		BaseURL: "http://127.0.0.1:43210/v1", Model: "served-model", Contract: contract,
	}, err
}

func (f *availabilityFixture) edit(t *testing.T, id string, change func(*managedruntime.Instance)) {
	t.Helper()
	for _, row := range f.manager.Instances() {
		if row.Instance.ID == id {
			change(&row.Instance)
			if err := f.manager.SetInstance(row.Instance); err != nil {
				t.Fatal(err)
			}
			if f.reserved != 1 {
				t.Fatal("edit did not pass through the reserved save")
			}
			return
		}
	}
	t.Fatalf("no runtime %q", id)
}

func (f *availabilityFixture) save(t *testing.T, change func(*config.Settings)) {
	t.Helper()
	next := f.settings.GetSettings().Settings
	change(&next)
	if _, err := f.settings.SaveSettings(settings.SaveSettingsRequest{Settings: next}); err != nil {
		t.Fatal(err)
	}
}

func TestUnrelatedSavesKeepSpeakerLabelsAvailable(t *testing.T) {
	for name, change := range map[string]func(*testing.T, *availabilityFixture){
		"start with Freehand": func(t *testing.T, f *availabilityFixture) {
			f.edit(t, "speech", func(i *managedruntime.Instance) { i.AutoStart = true })
		},
		"rename": func(t *testing.T, f *availabilityFixture) {
			f.edit(t, "speech", func(i *managedruntime.Instance) { i.Name = "Renamed" })
		},
		"another engine": func(t *testing.T, f *availabilityFixture) {
			f.edit(t, "whisper", func(i *managedruntime.Instance) { i.Model = "small" })
		},
		"settings during a file check": func(t *testing.T, f *availabilityFixture) {
			f.checking = true
			f.save(t, func(v *config.Settings) { v.HistoryEnabled = !v.HistoryEnabled })
			f.checking = false
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newAvailabilityFixture(t)
			change(t, f)
			// No event also means the retained transcript was not sent again.
			if len(f.events) != 0 {
				t.Fatalf("unrelated save published file status: available = %v", f.events[0].DiarizationAvailable)
			}
			if !f.files.CurrentFileTranscription().DiarizationAvailable {
				t.Fatal("speaker labels did not remain available")
			}
			if profile, err := f.files.captureRequestProfile(true); err != nil || !fileDiarizationAvailable(profile.Settings) {
				t.Fatalf("speaker request was not admitted after the save: %v", err)
			}
		})
	}
}

func TestFileSelectionDuringLocalStartupOrInspectionKeepsStreaming(t *testing.T) {
	for _, state := range []string{"stopped", "checking"} {
		t.Run(state, func(t *testing.T) {
			f := newAvailabilityFixture(t)
			f.running, f.checking = state != "stopped", state == "checking"
			f.save(t, func(cfg *config.Settings) {
				*cfg = savedconnection.Apply(*cfg, savedconnection.Transcription, savedconnection.Details{ManagedInstanceID: "asr"})
				f.loaded, _, _ = config.ManagedContract(*cfg, cfg.ManagedInstanceID, compatibility.Transcription)
			})
			path := filepath.Join(t.TempDir(), "chosen.wav")
			if err := os.WriteFile(path, []byte("RIFF fixture"), 0600); err != nil {
				t.Fatal(err)
			}
			if status, err := f.files.selectAudioFile(path); err != nil || status.StreamingUnavailable {
				t.Fatal("picker lost the selected model's streaming support", err)
			}
			if _, err := f.files.captureRequestProfile(false); !errors.Is(err, settings.ErrManagedUnavailable) {
				t.Fatal("admitted the file while the runtime was unavailable", err)
			}
			f.running, f.checking = true, false
			profile, err := f.files.captureRequestProfile(false)
			if err != nil || !fileStreamingAvailable(profile.Settings) || f.files.CurrentFileTranscription().StreamingUnavailable {
				t.Fatal("streaming did not recover", err)
			}
		})
	}
}

func TestPickerCancellationDuringCatalogCheckPreservesSpeakerAvailability(t *testing.T) {
	f := newAvailabilityFixture(t)
	before := f.files.CurrentFileTranscription()
	f.files.pickAudioFile = func() (string, error) {
		f.checking = true
		return "", nil
	}
	after, err := f.files.ChooseAudioFile()
	if err != nil || after != before || len(f.events) != 0 {
		t.Fatalf("cancelled picker changed the selected file or speaker availability: %+v, %v", after, err)
	}
	if _, err := f.files.captureRequestProfile(true); !errors.Is(err, settings.ErrManagedUnavailable) {
		t.Fatalf("speaker request admitted during the check: %v", err)
	}
	f.checking = false
	if !f.files.CurrentFileTranscription().DiarizationAvailable {
		t.Fatal("speaker labels unavailable after catalog check")
	}
}

func TestSpeakerLabelsFollowTheSelectedRuntime(t *testing.T) {
	for name, change := range map[string]func(*testing.T, *availabilityFixture){
		"speaker model removed": func(t *testing.T, f *availabilityFixture) {
			f.edit(t, "speech", func(i *managedruntime.Instance) { i.DiarizationModel = "" })
		},
		"speaker model replaced": func(t *testing.T, f *availabilityFixture) {
			f.edit(t, "speech", func(i *managedruntime.Instance) { i.DiarizationModel = "nemotron-3-diarization" })
		},
		"speech model changed": func(t *testing.T, f *availabilityFixture) {
			f.edit(t, "speech", func(i *managedruntime.Instance) { i.Model = "parakeet-tdt" })
		},
		"another runtime selected": func(t *testing.T, f *availabilityFixture) {
			f.save(t, func(v *config.Settings) {
				*v = savedconnection.Apply(*v, savedconnection.Transcription, savedconnection.Details{ManagedInstanceID: "whisper"})
			})
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newAvailabilityFixture(t)
			change(t, f)
			if len(f.events) != 1 || f.events[0].DiarizationAvailable {
				t.Fatalf("lost capability was not published once: %+v", f.events)
			}
			if f.files.CurrentFileTranscription().DiarizationAvailable {
				t.Fatal("snapshot offered a model that is not loaded")
			}
		})
	}
	t.Run("replacement loaded", func(t *testing.T) {
		f := newAvailabilityFixture(t)
		f.edit(t, "speech", func(i *managedruntime.Instance) { i.DiarizationModel = "nemotron-3-diarization" })
		f.loaded.DiarizationModel = "nemotron-3-diarization"
		if !f.files.CurrentFileTranscription().DiarizationAvailable {
			t.Fatal("replacement speaker model was not offered once loaded")
		}
	})
	t.Run("selected but missing from the running server", func(t *testing.T) {
		f := newAvailabilityFixture(t)
		f.missingSpeakers = true
		if f.files.CurrentFileTranscription().DiarizationAvailable {
			t.Fatal("offered unavailable labels")
		}
		if err := f.files.StartFileTranscriptionWithSpeakers(); !errors.Is(err, settings.ErrManagedUnavailable) {
			t.Fatal("admitted a speaker upload", err)
		}
		if _, err := f.files.captureRequestProfile(false); err != nil {
			t.Fatal("ordinary transcription blocked", err)
		}
		f.missingSpeakers = false
		if !f.files.CurrentFileTranscription().DiarizationAvailable {
			t.Fatal("live restriction changed the saved selection")
		}
	})
	t.Run("stopped", func(t *testing.T) {
		f := newAvailabilityFixture(t)
		f.running = false
		if f.files.CurrentFileTranscription().DiarizationAvailable {
			t.Fatal("stopped runtime still offered speaker labels")
		}
		if _, err := f.files.captureRequestProfile(true); !errors.Is(err, settings.ErrManagedUnavailable) {
			t.Fatalf("stopped runtime admitted a request: %v", err)
		}
	})
}
