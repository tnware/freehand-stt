package app

import (
	"path/filepath"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/tnware/freehand-stt/internal/dictation"
	"github.com/tnware/freehand-stt/internal/windowing"
)

func TestShellNavigationStartupCloseSurvivesNavigation(t *testing.T) {
	var navigation shellNavigation
	var got []string
	emit := func(event, value string) { got = append(got, event+":"+value) }
	navigation.request("shell:close-requested", "", emit)
	navigation.request("settings:open", "speech", emit)
	navigation.request("settings:open", "audio", emit)
	if len(got) != 0 {
		t.Fatal("delivered before listeners")
	}
	navigation.ready(emit)
	navigation.ready(emit)
	navigation.request("connections:open", "", emit)
	if !reflect.DeepEqual(got, []string{"settings:open:audio", "shell:close-requested:", "connections:open:"}) {
		t.Fatalf("delivery = %v", got)
	}
}

func TestSettingsRequestBeforeTheWindowIsReadyArrivesOnce(t *testing.T) {
	var navigation shellNavigation
	var events []string
	emit := func(event, value string) { events = append(events, event+":"+value) }
	service := windowing.NewService(func(section string) { navigation.request("settings:open", section, emit) }, func() { navigation.ready(emit) }, nil, nil, nil)
	for _, section := range []string{"audio", "speech"} {
		if err := service.OpenSettings(section); err != nil {
			t.Fatal(err)
		}
	}
	service.ShellReady()
	if section := service.TakeSettingsRequest(); section != "speech" {
		t.Fatalf("section = %q, want the latest request", section)
	}
	if section := service.TakeSettingsRequest(); section != "" {
		t.Fatalf("request replayed: %q", section)
	}
	if !reflect.DeepEqual(events, []string{"settings:open:speech"}) {
		t.Fatalf("events: %v", events)
	}
}

func TestShellNavigationFreshDispatchCannotOvertakeReplay(t *testing.T) {
	var navigation shellNavigation
	entered, release, freshDone := make(chan struct{}), make(chan struct{}), make(chan struct{})
	var mu sync.Mutex
	var got []string
	emit := func(event, value string) {
		if value == "pending" {
			close(entered)
			<-release
		}
		mu.Lock()
		got = append(got, value)
		mu.Unlock()
	}
	navigation.request("settings:open", "pending", emit)
	readyDone := make(chan struct{})
	go func() { navigation.ready(emit); close(readyDone) }()
	<-entered
	go func() { navigation.request("settings:open", "fresh", emit); close(freshDone) }()
	select {
	case <-freshDone:
		t.Error("fresh dispatch overtook blocked replay")
	case <-time.After(20 * time.Millisecond):
	}
	close(release)
	<-readyDone
	<-freshDone
	if !reflect.DeepEqual(got, []string{"pending", "fresh"}) {
		t.Fatalf("dispatch order = %v", got)
	}
}

func TestStartupCloseDoesNotRevealMain(t *testing.T) {
	a := &App{shell: &shellNavigation{}, mainWindow: &windowController{}}
	a.requestShellClose()
	if a.mainWindow.pending {
		t.Fatal("close revealed main")
	}
	if !a.shell.pendingClose {
		t.Fatal("startup close dropped")
	}
}

func TestHiddenWindowTurnsToAFailedDictation(t *testing.T) {
	failed := dictation.Status{State: dictation.Failed}
	for _, tc := range []struct {
		name    string
		visible bool
		status  dictation.Status
		want    string
	}{
		{"hidden", false, failed, voiceOpenEvent},
		{"on screen", true, failed, ""},
		{"nothing to explain", false, dictation.Status{State: dictation.Idle}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := &App{shell: &shellNavigation{}, mainWindow: &windowController{}}
			a.mainVisible.Store(tc.visible)
			a.turnToDictation(tc.status)
			if a.shell.event != tc.want || a.mainWindow.pending {
				t.Fatalf("navigation = %q, revealed = %t", a.shell.event, a.mainWindow.pending)
			}
		})
	}
}

func TestSaveDialogStartsInAFolderThatExists(t *testing.T) {
	a := &App{}
	source, chosen := t.TempDir(), t.TempDir()
	if got := a.saveFolder(source); got != source {
		t.Fatalf("first save starts in %q, want the source folder", got)
	}
	if got := a.saveFolder(filepath.Join(source, "gone")); got == filepath.Join(source, "gone") {
		t.Fatal("offered a folder that does not exist")
	}
	if _, err := a.rememberSaveFolder("", nil); err != nil {
		t.Fatal(err)
	}
	if got := a.saveFolder(source); got != source {
		t.Fatalf("closing the dialog moved the start folder to %q", got)
	}
	if _, err := a.rememberSaveFolder(filepath.Join(chosen, "saved.txt"), nil); err != nil {
		t.Fatal(err)
	}
	if got := a.saveFolder(source); got != chosen {
		t.Fatalf("second save starts in %q, want the last one used", got)
	}
}
