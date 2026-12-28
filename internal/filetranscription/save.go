package filetranscription

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/tnware/freehand-stt/internal/diagnostics"
)

// SaveFileTranscript writes the finished transcript to a text file the user
// picks in a native dialog. It reports false when they close that dialog.
func (s *Service) SaveFileTranscript() (bool, error) {
	return s.saveTranscript(s.finishedTranscript)
}

// SaveFileSpeakers saves exactly what Copy would put on the clipboard.
func (s *Service) SaveFileSpeakers(format SpeakerFormat) (bool, error) {
	return s.saveTranscript(func() (string, error) { return s.PreviewFileSpeakers(format) })
}

// saveTranscript fixes the text before the dialog opens, so the file holds what
// was on screen when Save was chosen.
func (s *Service) saveTranscript(read func() (string, error)) (bool, error) {
	if s.closed.Load() {
		return false, errors.New("application is shutting down")
	}
	if !s.saving.CompareAndSwap(false, true) {
		return false, errors.New("the save dialog is already open")
	}
	defer s.saving.Store(false)
	text, err := read()
	if err != nil {
		return false, err
	}
	if text == "" || s.saveFile == nil {
		return false, errors.New("there is no transcript to save")
	}
	s.fileMu.Lock()
	name, folder := transcriptFileName(s.fileStatus.FileName), ""
	if s.fileSelection != nil {
		folder = filepath.Dir(s.fileSelection.path)
	}
	s.fileMu.Unlock()
	path, err := s.saveFile(folder, name)
	if err != nil {
		return false, errors.New("the save dialog could not be opened")
	}
	if path == "" {
		return false, nil
	}
	if s.closed.Load() {
		return false, errors.New("application is shutting down")
	}
	if err := os.WriteFile(path, []byte(strings.TrimRight(text, "\n")+"\n"), 0o666); err != nil {
		s.log().Warn("transcript save failed", "error_kind", diagnostics.ErrorKind(err))
		return false, errors.New("the transcript could not be saved there. Choose another folder")
	}
	s.log().Info("transcript saved")
	return true, nil
}

// transcriptFileName suggests the audio file's own name.
func transcriptFileName(audio string) string {
	name := strings.TrimSpace(strings.TrimSuffix(audio, filepath.Ext(audio)))
	if name == "" {
		name = "transcript"
	}
	return name + ".txt"
}
