package windowing

import (
	"reflect"
	"testing"
)

func TestTrayPopoverNavigation(t *testing.T) {
	s := NewService(nil, nil, nil, nil, nil)
	if s.OpenMain() == nil {
		t.Fatal("unconfigured main must report unavailable")
	}
	s.HideTrayPopover()
	calls := []string{}
	ConfigureTrayPopover(s, TrayPopoverNavigation{
		OpenMain: func() { calls = append(calls, "main") },
		Hide:     func() { calls = append(calls, "hide") },
	})
	if err := s.OpenMain(); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(calls, []string{"hide", "main"}) {
		t.Fatalf("calls = %v", calls)
	}
}
