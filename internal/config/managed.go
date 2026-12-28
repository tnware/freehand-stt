package config

import (
	"errors"
	"net/url"
	"strconv"

	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
	"go.tnw.sh/freehand/modelprofile"
)

// MaxManagedRuntimes includes legacy copies that may still need recovery.
const MaxManagedRuntimes = 8

func ValidateManagedRuntimes(instances []managedruntime.Instance) error {
	if len(instances) > MaxManagedRuntimes {
		return errors.New("too many managed runtime instances")
	}
	return managedruntime.ValidateInstances(instances)
}

func ManagedContract(s Settings, id string, role compatibility.Role) (managedruntime.Instance, managedruntime.Contract, error) {
	for _, i := range s.ManagedRuntimes {
		if i.ID == id {
			c, e := managedruntime.QualifyInstance(i, role)
			return i, c, e
		}
	}
	return managedruntime.Instance{}, managedruntime.Contract{}, errors.New("managed runtime reference is unavailable")
}

// ManagedVoiceContract falls back to the live contract of a model that has no
// completed mode.
func ManagedVoiceContract(s Settings, id string) (managedruntime.Instance, managedruntime.Contract, error) {
	i, c, err := ManagedContract(s, id, compatibility.Transcription)
	if err != nil {
		return ManagedContract(s, id, compatibility.Realtime)
	}
	return i, c, nil
}
func validateManagedTransport(url string, insecure bool, auth AuthenticationMode, health string, headers map[string]string) error {
	if url != "" || insecure || auth != AuthenticationModeNone || health != "" || len(headers) != 0 {
		return errors.New("managed runtime cannot contain manual transport or credentials")
	}
	return nil
}
func validateResolvedManagedTransport(baseURL string, auth AuthenticationMode, health string, headers map[string]string) error {
	u, err := url.Parse(baseURL)
	if err != nil || u.Scheme != "http" || u.Hostname() != "127.0.0.1" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Opaque != "" {
		return errors.New("managed recording requires a resolved loopback endpoint")
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port < 1 || port > 65535 {
		return errors.New("managed recording requires a resolved loopback port")
	}
	if auth != AuthenticationModeNone || health != "" || len(headers) != 0 {
		return errors.New("managed recording cannot use manual credentials or headers")
	}
	return nil
}

func validateManagedReferences(s Settings) error {
	check := func(id string, role compatibility.Role, model string, profile modelprofile.ID, backend compatibility.ID) error {
		if id == "" {
			return nil
		}
		i, c, e := ManagedContract(s, id, role)
		if e != nil {
			return e
		}
		if model != i.ModelForRole(role) || profile != c.ModelProfile || backend != c.CompatibilityProfile {
			return errors.New("managed task model and profiles must match its runtime")
		}
		return nil
	}
	if e := check(s.ManagedInstanceID, compatibility.Transcription, s.Model, s.ModelProfile, s.CompatibilityProfile); e != nil {
		return e
	}
	v := s.VoiceTranscription
	voiceRole := compatibility.Transcription
	if VoiceRealtimeOnly(v) {
		voiceRole = compatibility.Realtime
	}
	if e := check(v.ManagedInstanceID, voiceRole, v.Model, v.ModelProfile, v.CompatibilityProfile); e != nil {
		return e
	}
	if v.ManagedInstanceID != "" && v.Realtime {
		if _, _, e := ManagedContract(s, v.ManagedInstanceID, compatibility.Realtime); e != nil {
			return e
		}
	}
	p := s.PostProcessing
	if e := check(p.ManagedInstanceID, compatibility.PostProcessing, p.Model, modelprofile.ID(p.Preset), p.CompatibilityProfile); e != nil {
		return e
	}
	t := s.TextToSpeech
	return check(t.ManagedInstanceID, compatibility.Speech, t.Model, t.ModelProfile, t.CompatibilityProfile)
}
