package app

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/tnware/freehand-stt/internal/activity"
	"github.com/tnware/freehand-stt/internal/config"
	"go.tnw.sh/freehand/managedruntime"
)

func TestDesktopRestrictsNewInstallations(t *testing.T) {
	a := &App{settings: config.Default()}
	gate := activity.New(activity.Sources{})
	defer gate.Close()
	m := managedruntime.NewManager(a.managedRuntimeOptions(t.TempDir(), gate))
	defer m.Close()
	first := managedruntime.Instance{ID: "one", Name: "Speech", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5"}
	if err := m.ApplyInstances([]managedruntime.Instance{first}); err != nil {
		t.Fatal(err)
	}
	second := first
	second.ID = "two"
	if err := m.ApplyInstances([]managedruntime.Instance{first, second}); err == nil {
		t.Fatal("desktop admitted two installations for one provider")
	}
}

func TestManagedRuntimeOptionsRemainInertAndGuardActiveWork(t *testing.T) {
	for _, active := range []bool{false, true} {
		a := &App{settings: config.Default()}
		gate := activity.New(activity.Sources{DictationActive: func() bool { return active }})
		root := filepath.Join(t.TempDir(), "Freehand")
		options := a.managedRuntimeOptions(root, gate)
		if options.Directory != root {
			t.Fatal("managed runtime escaped app data root")
		}
		if _, err := os.Stat(root); !os.IsNotExist(err) {
			t.Fatal("composition created runtime files")
		}
		if err := options.CheckIdle(); (err != nil) != active {
			t.Fatalf("activity guard: %v", err)
		}
		gate.Close()
		if err := options.CheckIdle(); err == nil {
			t.Fatal("closed admission accepted runtime mutation")
		}
	}
}
