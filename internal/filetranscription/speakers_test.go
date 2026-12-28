package filetranscription

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/history"
	"github.com/tnware/freehand-stt/internal/settings"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/diarization"
	"go.tnw.sh/freehand/inference"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
)

const speakerResponse = `{
	"text":"Hi, 李! Again?",
	"words":[
		{"word":"Hi","start":0,"end":0.45,"speaker":1},
		{"word":"李","start":0.5,"end":1,"speaker":2},
		{"word":"Again","start":1.2,"end":2,"speaker":1}
	]
}`

func speakerConfig() config.Settings {
	cfg := config.Default()
	cfg.SetupCompleted = true
	cfg.BaseURL = "https://speech.example/v1"
	cfg.Model = "customer-selected"
	cfg.ModelProfile = modelprofile.Nemotron35
	cfg.CompatibilityProfile = compatibility.NeMoSpeechV1
	cfg.AuthenticationMode = config.AuthenticationModeAPIKey
	cfg.Headers = map[string]string{"X-Route": "route-a"}
	cfg.PostProcessing.Enabled = true
	cfg.PostProcessing.BaseURL = "https://cleanup.example/v1"
	cfg.PostProcessing.Model = "cleanup-model"
	return cfg
}

type speakerFixture struct {
	service  *Service
	store    *history.Store
	input    *processingInput
	calls    atomic.Int32
	log      bytes.Buffer
	cfg      config.Settings
	uploaded chan struct{}
	response string
}

func newSpeakerFixture(t *testing.T, enableHistory bool, response string) *speakerFixture {
	t.Helper()
	f := &speakerFixture{input: &processingInput{}, cfg: speakerConfig(), uploaded: make(chan struct{}), response: response}
	f.store = history.NewStore(enableHistory, f.input)
	client := inference.NewWithHTTPClient(&http.Client{Transport: processingTransport(func(r *http.Request) (*http.Response, error) {
		f.calls.Add(1)
		if r.Method != http.MethodPost || r.URL.String() != "https://speech.example/v1/audio/transcriptions" ||
			r.Header.Get("Authorization") != "Bearer stt-canary" || r.Header.Get("X-Route") != "route-a" {
			t.Error("speaker file went to an unexpected route or used a different credential")
		}
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Error(err)
			return nil, err
		}
		defer r.MultipartForm.RemoveAll()
		if r.FormValue("diarization") != "true" || r.FormValue("response_format") != "verbose_json" ||
			r.FormValue("stream") != "" || r.FormValue("model") != "" {
			t.Error("expected one completed, attributed file request")
		}
		if f.response == "refuse" {
			return &http.Response{StatusCode: http.StatusServiceUnavailable, Body: http.NoBody, Request: r}, nil
		}
		if f.response == "wait-for-cancel" {
			close(f.uploaded)
			<-r.Context().Done()
			return nil, r.Context().Err()
		}
		return &http.Response{
			StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(f.response)), Request: r,
		}, nil
	})})
	f.service = NewService(
		func() config.Settings { return f.cfg },
		func(withSpeakers bool) (settings.RequestProfile, error) {
			if !withSpeakers {
				t.Error("speaker file requested the ordinary profile")
			}
			return settings.RequestProfile{Settings: f.cfg, STTCredential: "stt-canary"}, nil
		},
		client, nil, f.store, f.input, nil, nil, nil, nil, nil,
		slog.New(slog.NewTextHandler(&f.log, nil)),
	)
	t.Cleanup(func() { _ = f.service.ServiceShutdown() })
	path := filepath.Join(t.TempDir(), "private-name.wav")
	if err := os.WriteFile(path, []byte("RIFF fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.selectAudioFile(path); err != nil {
		t.Fatal(err)
	}
	return f
}

func awaitFileGroup(t *testing.T, group *sync.WaitGroup) {
	t.Helper()
	done := make(chan struct{})
	go func() {
		group.Wait()
		close(done)
	}()
	awaitFileBoundary(t, done)
}

func (f *speakerFixture) start(t *testing.T) FileTranscriptionStatus {
	t.Helper()
	if !f.service.CurrentFileTranscription().DiarizationAvailable {
		t.Fatal("speaker capability was not offered")
	}
	if err := f.service.StartFileTranscriptionWithSpeakers(); err != nil {
		t.Fatal(err)
	}
	awaitFileGroup(t, &f.service.workers)
	status := f.service.CurrentFileTranscription()
	if f.calls.Load() != 1 || f.input.copies != 0 || f.input.inserts != 0 ||
		status.Streaming || !status.DiarizationRequested {
		t.Fatal("file request retried, streamed or performed automatic delivery")
	}
	return status
}

func TestSpeakerFileCorrectionsAndCopy(t *testing.T) {
	for _, name := range []string{"history-off", "history-on"} {
		t.Run(name, func(t *testing.T) {
			f := newSpeakerFixture(t, name == "history-on", speakerResponse)
			status := f.start(t)
			const raw = "Hi, 李! Again?"
			if status.Phase != FileTranscriptionCompleted || !status.CanCopy ||
				status.SpeakerRevision != 1 || status.Transcript != raw {
				t.Fatalf("speaker status = %+v", status)
			}
			service := f.service
			generation := status.Generation
			view, err := service.CurrentFileSpeakers(generation)
			if err != nil || len(view.Speakers) != 2 || len(view.Turns) != 3 || view.Activity != nil ||
				view.Turns[0].Timing == nil || view.Turns[0].Timing.Start != 0 {
				t.Fatalf("speaker result = %+v, err = %v", view, err)
			}
			view.Turns[0].Timing.Start = 99
			view.Speakers[0].Name = "mutated snapshot"
			var edited FileTranscriptionStatus
			service.fileChanged = func(event FileTranscriptionStatus) { edited = event }
			rename := SpeakerEdit{Generation: generation, Revision: view.Revision, Action: "rename", SpeakerID: "1", Name: " Ζωή "}
			view, err = service.EditFileSpeakers(rename)
			if edited.Transcript != "" || edited.TranscriptRevision != status.TranscriptRevision ||
				edited.Generation != generation || edited.SpeakerRevision != status.SpeakerRevision+1 {
				t.Fatal("speaker edit repeated text or lost its version")
			}
			if err != nil || view.Speakers[0].Label != "Ζωή" || view.Turns[0].Timing.Start != 0 {
				t.Fatalf("renamed result = %+v, err = %v", view, err)
			}
			if _, err := service.EditFileSpeakers(rename); !errors.Is(err, errStaleSpeakers) {
				t.Fatal("duplicate revision edited the file")
			}
			edit := SpeakerEdit{Generation: generation, Revision: view.Revision, Action: "assign", TurnIndex: 2, SpeakerID: "2"}
			view, err = service.EditFileSpeakers(edit)
			if err != nil || view.Turns[2].SpeakerID != "2" || view.Turns[2].OriginalSpeakerID != "1" ||
				view.Turns[0].SpeakerID != "1" {
				t.Fatalf("one correction = %+v, err = %v", view, err)
			}
			const labelled = "Ζωή: Hi,\nSpeaker 2: 李!\nSpeaker 2: Again?"
			for _, tc := range []struct {
				name, view, want string
				timestamps       bool
			}{
				{name: "raw", view: diarization.WordsOnly, want: raw},
				{name: "labels", view: diarization.Combined, want: labelled},
				{name: "timestamps", view: diarization.Combined, timestamps: true,
					want: "[00:00] Ζωή: Hi,\n[00:00.5] Speaker 2: 李!\n[00:01.2] Speaker 2: Again?"},
				{name: "turn timing", view: diarization.WhoSpokeWhen,
					want: "Ζωή  00:00\u201300:00.45\nSpeaker 2  00:00.5\u201300:01\nSpeaker 2  00:01.2\u201300:02"},
			} {
				t.Run(tc.name, func(t *testing.T) {
					format := SpeakerFormat{Generation: generation, Revision: view.Revision, View: tc.view, Timestamps: tc.timestamps}
					before := f.input.copies
					if preview, err := service.PreviewFileSpeakers(format); err != nil || preview != tc.want || f.input.copies != before {
						t.Fatalf("preview = %q, err = %v", preview, err)
					}
					if err := service.CopyFileSpeakers(format); err != nil || f.input.copies != before+1 || f.input.text != tc.want {
						t.Fatalf("copy = %q, err = %v", f.input.text, err)
					}
					saved := filepath.Join(t.TempDir(), "saved.txt")
					service.saveFile = func(_, _ string) (string, error) { return saved, nil }
					if done, err := service.SaveFileSpeakers(format); err != nil || !done {
						t.Fatalf("save = %v, %v", done, err)
					}
					if text, err := os.ReadFile(saved); err != nil || string(text) != tc.want+"\n" {
						t.Fatalf("saved file = %q, %v", text, err)
					}
				})
			}
			offered, offeredFolder := "", ""
			service.saveFile = func(folder, name string) (string, error) { offeredFolder, offered = folder, name; return "", nil }
			if done, err := service.SaveFileTranscript(); err != nil || done || offered != "private-name.txt" || offeredFolder != filepath.Dir(service.fileSelection.path) {
				t.Fatalf("closing the save dialog = %v, %v, offered %q", done, err, offered)
			}
			entries := f.store.Entries()
			if name == "history-on" {
				if len(entries) != 1 || !entries[0].SpeakerLabels || entries[0].Text != labelled || entries[0].RawText != raw ||
					entries[0].Details.Processing.Requested || entries[0].ProcessingStatus != history.HistoryProcessingNotRequested {
					t.Fatalf("retained history = %+v", entries)
				}
				if err := f.store.CopyEntry(entries[0].ID); err != nil || f.input.text != labelled {
					t.Fatal("history did not copy current labels")
				}
				if err := f.store.Delete(entries[0].ID); err != nil {
					t.Fatal(err)
				}
			} else if len(entries) != 0 {
				t.Fatal("history was implicitly enabled")
			}
			view, err = service.EditFileSpeakers(SpeakerEdit{Generation: generation, Revision: view.Revision, Action: "reset"})
			if err != nil || view.Turns[2].SpeakerID != "1" || view.Speakers[0].Label != "Ζωή" {
				t.Fatalf("reset assignments changed names or lost attribution: %+v, %v", view, err)
			}
			rename.Revision, rename.Name = view.Revision, ""
			if result, err := service.EditFileSpeakers(rename); err != nil || result.Speakers[0].Label != "Speaker 1" {
				t.Fatal("clearing the local name did not restore its label")
			}
			if f.calls.Load() != 1 || len(f.store.Entries()) != 0 || service.CurrentFileTranscription().Transcript != raw {
				t.Fatal("editing resubmitted the file, recreated history or changed the source")
			}
			for _, private := range []string{"stt-canary", "route-a", "private-name.wav", "Ζωή", "Again?", "customer-selected"} {
				if strings.Contains(f.log.String(), private) {
					t.Fatal("file diagnostics exposed private content")
				}
			}
			if err := service.ClearAudioFile(); err != nil {
				t.Fatal(err)
			}
			if _, err := service.CurrentFileSpeakers(generation); !errors.Is(err, errStaleSpeakers) {
				t.Fatal("cleared speaker result remained accessible")
			}
		})
	}
}

func TestSpeakerFileAdmissionUsesCapturedContract(t *testing.T) {
	f := newSpeakerFixture(t, false, speakerResponse)
	if !f.service.CurrentFileTranscription().DiarizationAvailable {
		t.Fatal("expected self-managed speaker support")
	}
	f.cfg.ModelProfile = modelprofile.Generic
	if err := f.service.StartFileTranscriptionWithSpeakers(); err == nil || f.calls.Load() != 0 {
		t.Fatal("a stale qualified selection allowed upload through a generic model")
	}
	f.cfg = speakerConfig()
	f.cfg.CompatibilityProfile = compatibility.Generic
	if fileDiarizationAvailable(f.cfg) {
		t.Fatal("generic compatibility backend advertised speaker labels")
	}
	f.cfg = speakerConfig()
	f.cfg.ManagedInstanceID = "local"
	f.cfg.BaseURL = "http://127.0.0.1:1234/v1"
	f.cfg.ManagedRuntimes = []managedruntime.Instance{{
		ID: "local", Name: "Local", Provider: managedruntime.NeMoSpeechCPP, Model: "nemotron-3.5",
	}}
	if f.service.CurrentFileTranscription().DiarizationAvailable || f.service.StartFileTranscriptionWithSpeakers() == nil {
		t.Fatal("managed file was admitted without a companion")
	}
	f.cfg.ManagedRuntimes[0].DiarizationModel = "sortformer"
	if f.service.CurrentFileTranscription().DiarizationAvailable {
		t.Fatal("selection alone made speaker labels available")
	}
	f.cfg.ManagedFileCapabilities.FileDiarization = true
	if !f.service.CurrentFileTranscription().DiarizationAvailable {
		t.Fatal("ready managed speech model with a qualified companion was rejected")
	}
	f.cfg.BaseURL = ""
	if f.service.CurrentFileTranscription().DiarizationAvailable || f.calls.Load() != 0 {
		t.Fatal("stopped runtime advertised speaker labels or made a discovery request")
	}
}

func TestSpeakerFileKeepsEightSpeakers(t *testing.T) {
	words := make([]string, 8)
	for n := range words {
		words[n] = fmt.Sprintf(`{"word":"w%d","start":%d,"end":%d,"speaker":%d}`, n+1, n, n+1, n+1)
	}
	f := newSpeakerFixture(t, true, `{"text":"w1 w2 w3 w4 w5 w6 w7 w8","words":[`+strings.Join(words, ",")+`]}`)
	status := f.start(t)
	view, err := f.service.CurrentFileSpeakers(status.Generation)
	if err != nil || len(view.Speakers) != 8 || len(view.Turns) != 8 {
		t.Fatalf("speakers = %+v, %v", view, err)
	}
	for _, edit := range []SpeakerEdit{
		{Action: "rename", SpeakerID: "8", Name: "Zoë"},
		{Action: "assign", SpeakerID: "7", TurnIndex: 0},
	} {
		edit.Generation, edit.Revision = status.Generation, view.Revision
		if view, err = f.service.EditFileSpeakers(edit); err != nil {
			t.Fatal(err)
		}
	}
	format := SpeakerFormat{Generation: status.Generation, Revision: view.Revision, View: diarization.Combined}
	if err := f.service.CopyFileSpeakers(format); err != nil ||
		!strings.HasPrefix(f.input.text, "Speaker 7: w1\n") || !strings.HasSuffix(f.input.text, "\nZoë: w8") {
		t.Fatalf("export = %q, %v", f.input.text, err)
	}
	if entries := f.store.Entries(); len(entries) != 1 || entries[0].Text != f.input.text {
		t.Fatal("history lost a high-numbered speaker")
	}
}

func TestSpeakerFileMissingAttributionAndMalformedResponse(t *testing.T) {
	for _, tc := range []struct {
		name, response string
		phase          FileTranscriptionPhase
	}{
		{name: "no labels", response: `{"text":"Hi","words":[{"word":"Hi"}]}`, phase: FileTranscriptionCompleted},
		{name: "invalid times", response: `{"text":"Hi","words":[{"word":"Hi","start":4,"end":1,"speaker":1}]}`, phase: FileTranscriptionCompleted},
		{name: "no words", response: `{"text":"Hi","words":null}`, phase: FileTranscriptionCompleted},
		{name: "malformed", response: `{"text":"Hi","words":[`, phase: FileTranscriptionFailed},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newSpeakerFixture(t, true, tc.response)
			status := f.start(t)
			if status.Phase != tc.phase || status.SpeakerRevision != 0 {
				t.Fatalf("unexpected response = %+v", status)
			}
			if tc.phase == FileTranscriptionCompleted {
				if !status.CanCopy || status.Transcript != "Hi" || status.Message == "" {
					t.Fatal("missing raw transcript, copy action or fallback notice")
				}
				if _, err := f.service.CurrentFileSpeakers(status.Generation); !errors.Is(err, errStaleSpeakers) {
					t.Fatalf("unexpected speaker result for unattributed text: %v", err)
				}
			} else if status.CanCopy || len(f.store.Entries()) != 0 {
				t.Fatal("malformed result was delivered")
			}
		})
	}
}

func TestSpeakerFileStaleAndInvalidEdits(t *testing.T) {
	f := newSpeakerFixture(t, false, speakerResponse)
	status := f.start(t)
	for _, edit := range []SpeakerEdit{
		{Action: "rename", SpeakerID: "", Name: "Unknown"},
		{Action: "rename", SpeakerID: "1", Name: strings.Repeat("界", 49)},
		{Action: "rename", SpeakerID: "1", Name: "fake\nline"},
		{Action: "assign", SpeakerID: "2", TurnIndex: -1},
		{Action: "assign", SpeakerID: "3", TurnIndex: 0},
		{Action: "reset", Name: "unexpected"},
		{Action: "unknown"},
	} {
		edit.Generation, edit.Revision = status.Generation, status.SpeakerRevision
		if _, err := f.service.EditFileSpeakers(edit); err == nil {
			t.Fatalf("invalid edit accepted: %+v", edit)
		}
	}
	format := SpeakerFormat{Generation: status.Generation, Revision: status.SpeakerRevision, View: "bogus"}
	if err := f.service.CopyFileSpeakers(format); err == nil {
		t.Fatal("unknown format copied")
	}
	format.View = diarization.Combined
	var edits sync.WaitGroup
	var success atomic.Int32
	for _, id := range []string{"1", "2"} {
		edits.Go(func() {
			_, err := f.service.EditFileSpeakers(SpeakerEdit{
				Generation: status.Generation, Revision: status.SpeakerRevision,
				Action: "rename", SpeakerID: id, Name: "Simultaneous",
			})
			if err == nil {
				success.Add(1)
			} else if !errors.Is(err, errStaleSpeakers) {
				t.Errorf("unexpected conflict: %v", err)
			}
		})
	}
	awaitFileGroup(t, &edits)
	if success.Load() != 1 || f.service.CopyFileSpeakers(format) == nil || f.input.copies != 0 {
		t.Fatal("stale edit or stale copy was admitted")
	}
	next := f.startFreshGeneration(t)
	if result, err := f.service.CurrentFileSpeakers(next.Generation); err != nil || result.Revision != 1 ||
		result.Speakers[0].Name != "" || result.Speakers[1].Name != "" {
		t.Fatal("speaker identity or correction leaked across runs")
	}
	if _, err := f.service.CurrentFileSpeakers(status.Generation); !errors.Is(err, errStaleSpeakers) {
		t.Fatal("old generation exposed the replacement result")
	}
}

func (f *speakerFixture) startFreshGeneration(t *testing.T) FileTranscriptionStatus {
	t.Helper()
	if err := f.service.StartFileTranscriptionWithSpeakers(); err != nil {
		t.Fatal(err)
	}
	awaitFileGroup(t, &f.service.workers)
	return f.service.CurrentFileTranscription()
}

func TestSpeakerFileCancellation(t *testing.T) {
	f := newSpeakerFixture(t, true, "wait-for-cancel")
	if err := f.service.StartFileTranscriptionWithSpeakers(); err != nil {
		t.Fatal(err)
	}
	awaitFileBoundary(t, f.uploaded)
	if err := f.service.CancelFileTranscription(); err != nil {
		t.Fatal(err)
	}
	awaitFileGroup(t, &f.service.workers)
	status := f.service.CurrentFileTranscription()
	if status.Phase != FileTranscriptionSelected || status.SpeakerRevision != 0 || status.CanCopy ||
		len(f.store.Entries()) != 0 || f.calls.Load() > 1 {
		t.Fatal("cancelled result leaked, retried or failed to settle")
	}
}

// Transcribing a file again must not cost the result it already has.
func TestFileRunWithoutTextKeepsEarlierTranscript(t *testing.T) {
	f := newSpeakerFixture(t, false, speakerResponse)
	first := f.start(t)
	if _, err := f.service.EditFileSpeakers(SpeakerEdit{
		Generation: first.Generation, Revision: first.SpeakerRevision,
		Action: "rename", SpeakerID: "1", Name: "Ada",
	}); err != nil {
		t.Fatal(err)
	}
	keepsFirst := func(status FileTranscriptionStatus, phase FileTranscriptionPhase) {
		t.Helper()
		if status.Phase != phase || !status.TranscriptKept || !status.CanCopy || status.Transcript != first.Transcript {
			t.Fatalf("earlier transcript was not kept: phase %q, kept %v", status.Phase, status.TranscriptKept)
		}
		speakers, err := f.service.CurrentFileSpeakers(status.Generation)
		if err != nil || speakers.Speakers[0].Name != "Ada" {
			t.Fatalf("speaker names were lost: %v", err)
		}
		if _, err := PlaybackTranscript(f.service); err != nil {
			t.Fatal(err)
		}
	}
	f.response = "refuse"
	keepsFirst(f.startFreshGeneration(t), FileTranscriptionFailed)

	f.response = "wait-for-cancel"
	if err := f.service.StartFileTranscriptionWithSpeakers(); err != nil {
		t.Fatal(err)
	}
	awaitFileBoundary(t, f.uploaded)
	if running := f.service.CurrentFileTranscription(); running.Transcript != "" || running.CanCopy {
		t.Fatal("the earlier transcript was presented as this run's")
	}
	if err := f.service.CancelFileTranscription(); err != nil {
		t.Fatal(err)
	}
	awaitFileGroup(t, &f.service.workers)
	keepsFirst(f.service.CurrentFileTranscription(), FileTranscriptionCompleted)

	if err := f.service.ClearAudioFile(); err != nil {
		t.Fatal(err)
	}
	if cleared := f.service.CurrentFileTranscription(); cleared.Transcript != "" || cleared.TranscriptKept {
		t.Fatal("clearing the file left its transcript")
	}
}

func TestSpeakerSnapshotDistinguishesMeasuredSilence(t *testing.T) {
	source := &diarization.Result{Activity: []diarization.Interval{}}
	if got := speakerSnapshot(source, 1, 1); got.Activity == nil || len(got.Activity) != 0 {
		t.Fatal("measured silence was lost")
	}
}

func TestSpeakerFileIndependentActivitySurvivesTurnCorrection(t *testing.T) {
	// A second source need not expose ASR words. Simultaneous activity leaves
	// this segment unknown until the operator corrects the transcript.
	result, err := diarization.Align(diarization.Transcript{
		RecordingID: "fixture", Text: "Hello",
		Segments: []diarization.Unit{{Text: "Hello", Timing: &diarization.Span{Start: 1, End: 2}}},
	}, diarization.Activity{
		RecordingID: "fixture",
		Intervals: []diarization.Interval{
			{SpeakerID: "one", Span: diarization.Span{Start: 0, End: 2}},
			{SpeakerID: "two", Span: diarization.Span{Start: 1, End: 3}},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	service := &Service{fileStatus: FileTranscriptionStatus{
		Generation: 5, SpeakerRevision: 1, Phase: FileTranscriptionCompleted,
	}}
	service.fileSpeakers, _ = speakerPresentation(&result)
	activity := SpeakerFormat{Generation: 5, Revision: 1, View: diarization.WhoSpokeWhen}
	before, err := service.PreviewFileSpeakers(activity)
	if err != nil || before != "Speaker 1  00:00\u201300:02\nSpeaker 2  00:01\u201300:03" {
		t.Fatalf("activity before edit = %q, %v", before, err)
	}
	edited, err := service.EditFileSpeakers(SpeakerEdit{
		Generation: 5, Revision: 1, Action: "assign", TurnIndex: 0, SpeakerID: "one",
	})
	if err != nil || len(edited.Activity) != 2 || edited.Turns[0].SpeakerID != "one" ||
		edited.Turns[0].OriginalSpeakerID != "" {
		t.Fatalf("unknown turn was not corrected: %+v, %v", edited, err)
	}
	edited.Activity[0].Start = 100
	activity.Revision = edited.Revision
	if after, err := service.PreviewFileSpeakers(activity); err != nil || after != before {
		t.Fatalf("correction overwrote measured activity: %q, %v", after, err)
	}
}
