package storage

import "testing"

func TestLiveInsertDefaultsOnAndPersistsUnavailablePreference(t *testing.T) {
	s := testStore(t)
	v := loadStore(t, s)
	if !v.LiveInsert || v.VoiceTranscription.Realtime {
		t.Fatal("new settings must type live without selecting a realtime transport")
	}
	// No realtime profile is selected. Saving a preference must not enable a
	// transport or erase the preference merely because it is unavailable now.
	v.AutoInsert = false
	if err := s.Save(v); err != nil {
		t.Fatal(err)
	}
	s = reopen(t, s)
	got := loadStore(t, s)
	if !got.LiveInsert || got.AutoInsert || got.VoiceTranscription.Realtime {
		t.Fatal("saved unavailable preference changed delivery or transport settings")
	}
	got.LiveInsert = false
	if err := s.Save(got); err != nil {
		t.Fatal(err)
	}
	if loadStore(t, reopen(t, s)).LiveInsert {
		t.Fatal("turning live insertion off was not kept")
	}
}
