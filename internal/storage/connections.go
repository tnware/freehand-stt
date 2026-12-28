package storage

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"reflect"
	"slices"
	"sort"
	"strings"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/credential"
	"github.com/tnware/freehand-stt/internal/modelsettings"
	"github.com/tnware/freehand-stt/internal/savedconnection"
	"github.com/tnware/freehand-stt/internal/storage/dbgen"
	"go.tnw.sh/freehand/compatibility"
	"go.tnw.sh/freehand/managedruntime"
)

type storedConnection struct {
	savedconnection.Connection
	account string
}
type connectionState struct {
	instances []managedruntime.Instance
	models    []modelsettings.Entry
	entries   map[string]storedConnection
	selected  map[savedconnection.Purpose]string
	// interrupted holds features, or live dictation for Voice, that were on when
	// their server or model went away. It lasts until Freehand closes; after that they stay off.
	interrupted map[savedconnection.Purpose]bool
}

// noteInterrupted remembers whether a feature was on before a server change
// clears its model. Without a model its switch says nothing, so an earlier
// answer is kept.
func (state *connectionState) noteInterrupted(v config.Settings, p savedconnection.Purpose) {
	if modelsettings.Model(v, p) == "" {
		return
	}
	on := map[savedconnection.Purpose]bool{}
	for purpose, was := range state.interrupted {
		on[purpose] = was
	}
	switch p {
	case savedconnection.Voice:
		// A model with only one way to work says nothing about what is wanted.
		if !config.VoiceRealtime(v.VoiceTranscription, true) || config.VoiceRealtimeOnly(v.VoiceTranscription) {
			return
		}
		on[p] = v.VoiceTranscription.Realtime
	case savedconnection.Cleanup:
		on[p] = v.PostProcessing.Enabled
	case savedconnection.Speech:
		on[p] = v.TextToSpeech.Enabled
	}
	state.interrupted = on
}

// startsOn reports whether a feature that just got a model runs with it. One
// that losing its server turned off comes back, and one that never had a model
// is being set up. One that was switched off stays off.
func (state connectionState) startsOn(p savedconnection.Purpose) bool {
	if on, known := state.interrupted[p]; known {
		return on
	}
	return !slices.ContainsFunc(state.models, func(e modelsettings.Entry) bool { return e.Purpose == p })
}

func (state connectionState) clone() connectionState {
	next := connectionState{entries: map[string]storedConnection{}, selected: map[savedconnection.Purpose]string{}}
	next.instances = append([]managedruntime.Instance{}, state.instances...)
	next.models = append([]modelsettings.Entry{}, state.models...)
	for id, c := range state.entries {
		c.Uses = append([]savedconnection.Purpose{}, c.Uses...)
		c.Details = savedconnection.CloneDetails(c.Details)
		next.entries[id] = c
	}
	for p, id := range state.selected {
		next.selected[p] = id
	}
	next.interrupted = state.interrupted
	return next
}
func (s *Store) ConnectionCatalog() savedconnection.Catalog {
	s.mu.Lock()
	defer s.mu.Unlock()
	catalog := savedconnection.Catalog{Entries: []savedconnection.Connection{}, Selected: map[savedconnection.Purpose]string{}}
	for _, stored := range s.connections.entries {
		c := stored.Connection
		c.Uses = append([]savedconnection.Purpose{}, c.Uses...)
		c.Details = savedconnection.CloneDetails(c.Details)
		c.HasCredential = stored.account != ""
		catalog.Entries = append(catalog.Entries, c)
	}
	sort.Slice(catalog.Entries, func(i, j int) bool {
		a, b := catalog.Entries[i], catalog.Entries[j]
		return strings.ToLower(a.Name) < strings.ToLower(b.Name)
	})
	for p, id := range s.connections.selected {
		catalog.Selected[p] = id
	}
	return catalog
}
func readConnections(ctx context.Context, q *dbgen.Queries, v config.Settings, refs map[string]string) (connectionState, error) {
	state := connectionState{entries: map[string]storedConnection{}, selected: map[savedconnection.Purpose]string{}}
	state.instances = append([]managedruntime.Instance{}, v.ManagedRuntimes...)
	rows, err := q.ListSavedConnections(ctx)
	if err != nil {
		return state, err
	}
	if len(rows) > savedconnection.MaxPerPurpose*4+managedruntime.MaxInstances {
		return state, errors.New("too many saved servers")
	}
	for _, row := range rows {
		if savedconnection.ValidateName(row.Name) != nil || (row.CredentialAccount != "" && !connectionAccount(row.CredentialAccount)) {
			return state, errors.New("invalid saved server")
		}
		builtIn := row.ManagedInstanceID.String != "" && row.ID == savedconnection.BuiltInID(row.ManagedInstanceID.String)
		state.entries[row.ID] = storedConnection{Connection: savedconnection.Connection{BuiltIn: builtIn, ID: row.ID, Name: row.Name, Uses: []savedconnection.Purpose{}, Details: savedconnection.Details{ManagedInstanceID: row.ManagedInstanceID.String, CompatibilityProfile: compatibility.ID(row.CompatibilityProfile), BaseURL: row.BaseUrl, AllowInsecureHTTP: row.AllowInsecureHttp != 0, AuthenticationMode: config.AuthenticationMode(row.AuthenticationMode), HealthPath: row.HealthPath, Headers: map[string]string{}}}, account: row.CredentialAccount}
	}
	if state.manualCount() > savedconnection.MaxPerPurpose*4 {
		return state, errors.New("too many saved servers")
	}
	uses, err := q.ListConnectionUses(ctx)
	if err != nil {
		return state, err
	}
	counts := map[savedconnection.Purpose]int{}
	for _, use := range uses {
		p := savedconnection.Purpose(use.Purpose)
		c, ok := state.entries[use.ConnectionID]
		if !c.BuiltIn {
			counts[p]++
		}
		if !ok || !savedconnection.ValidPurpose(p) || counts[p] > savedconnection.Limit(p) {
			return state, errors.New("invalid connection uses")
		}
		c.Uses = append(c.Uses, p)
		state.entries[c.ID] = c
	}
	headers, err := q.ListConnectionHeaders(ctx)
	if err != nil {
		return state, err
	}
	if len(headers) > savedconnection.MaxPerPurpose*4*config.MaxHeaderCount {
		return state, errors.New("too many saved headers")
	}
	for _, h := range headers {
		c, ok := state.entries[h.ConnectionID]
		if !ok || !c.Supports(savedconnection.Transcription) && !c.Supports(savedconnection.Voice) {
			return state, errors.New("invalid saved headers")
		}
		if config.RequestOwnedHeader(h.Name) {
			continue
		}
		c.Details.Headers[h.Name] = h.Value
		if len(c.Details.Headers) > config.MaxHeaderCount {
			return state, errors.New("too many saved headers")
		}
		state.entries[h.ConnectionID] = c
	}
	if err := state.projectBuiltIns(v); err != nil {
		return state, err
	}
	for _, c := range state.entries {
		if savedconnection.ValidateUsesForSettings(v, c.Uses, c.Details) != nil {
			return state, errors.New("connection has no supported uses")
		}
	}
	selected, err := q.ListSelectedConnections(ctx)
	if err != nil {
		return state, err
	}
	if len(selected) > 4 {
		return state, errors.New("missing connection selections")
	}
	for _, row := range selected {
		p := savedconnection.Purpose(row.Purpose)
		c, ok := state.entries[row.ConnectionID]
		if !ok || !c.Supports(p) || c.account != refs[row.Purpose] {
			return state, errors.New("connection selection does not match committed settings")
		}
		state.selected[p] = row.ConnectionID
	}
	if err := readRememberedModels(ctx, q, &state); err != nil {
		return state, err
	}

	return state, nil
}

// BeginConnectionChange stages one action under the settings service's save lock.
// No native credential or SQL state changes until the enclosing settings save.
func (s *Store) BeginConnectionChange(change savedconnection.Change, v config.Settings) (config.Settings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.db == nil || s.uncertain || s.pending != nil {
		return v, failure("unavailable", nil)
	}
	if change.Action == savedconnection.Select && !savedconnection.ValidPurpose(change.Purpose) {
		return v, errors.New("invalid connection purpose")
	}
	if change.ActivateFor != "" && (change.Action != savedconnection.Create || !savedconnection.ValidPurpose(change.ActivateFor)) {
		return v, errors.New("only a new server can be put to use while it is added")
	}
	state := s.connections.clone()
	state.instances = append([]managedruntime.Instance{}, v.ManagedRuntimes...)
	p := change.Purpose
	current, ok := state.entries[change.ID]
	if current.BuiltIn && change.Action != savedconnection.Select {
		return v, errors.New("this server belongs to a local engine; change the engine instead")
	}
	if change.Action != savedconnection.Create && !(change.Action == savedconnection.Select && change.ID == "") && (!ok || (change.Action == savedconnection.Select && !current.Supports(p))) {
		return v, errors.New("that server is no longer available; choose another")
	}
	name := strings.TrimSpace(change.Name)
	if change.Action == savedconnection.Create || change.Action == savedconnection.Duplicate || change.Action == savedconnection.Rename || change.Action == savedconnection.Update {
		if err := savedconnection.ValidateName(name); err != nil {
			return v, err
		}
		for id, c := range state.entries {
			if !c.BuiltIn && strings.EqualFold(c.Name, name) && ((change.Action != savedconnection.Rename && change.Action != savedconnection.Update) || id != change.ID) {
				return v, errors.New("a server with that name already exists")
			}
		}
	}

	target := ""
	switch change.Action {
	case savedconnection.Create, savedconnection.Duplicate:
		if state.manualCount() >= savedconnection.MaxPerPurpose*4 {
			return v, errors.New("you have reached the limit of saved servers")
		}
		var id [16]byte
		if _, err := rand.Read(id[:]); err != nil {
			return v, failure("unavailable", err)
		}
		c := storedConnection{Connection: savedconnection.Connection{ID: "connection-" + hex.EncodeToString(id[:]), Uses: append([]savedconnection.Purpose{}, change.Uses...), Name: name}}
		if change.Action == savedconnection.Duplicate {
			c.Details = savedconnection.CloneDetails(current.Details)
			c.Uses = append([]savedconnection.Purpose{}, current.Uses...)
			c.account = current.account
		} else {
			if change.Details == nil {
				return v, errors.New("server details are required")
			}
			c.Details = savedconnection.CloneDetails(*change.Details)
			if err := savedconnection.ValidateUsesForSettings(v, c.Uses, c.Details); err != nil {
				return v, err
			}
			target = c.ID
		}
		state.entries[c.ID] = c
		if role := change.ActivateFor; role != "" {
			if !c.Supports(role) {
				return v, errors.New("this server cannot do everything it is used for")
			}
			state.selected[role] = c.ID
			state.noteInterrupted(v, role)
			v = savedconnection.Apply(savedconnection.ClearModel(v, role), role, c.Details)
			v = state.restoreModel(v, role, c.ID)
		}
	case savedconnection.Update:
		if change.Details == nil {
			return v, errors.New("server details are required")
		}
		if err := savedconnection.ValidateUsesForSettings(v, change.Uses, *change.Details); err != nil {
			return v, err
		}
		modelIdentityChanged := current.Details.ManagedInstanceID != change.Details.ManagedInstanceID || current.Details.BaseURL != change.Details.BaseURL || current.Details.CompatibilityProfile != change.Details.CompatibilityProfile
		if modelIdentityChanged {
			state.forgetModels(current.ID)
		}
		current.Name = name
		current.Uses = append([]savedconnection.Purpose{}, change.Uses...)
		current.Details = savedconnection.CloneDetails(*change.Details)
		state.entries[current.ID] = current
		target = current.ID
		for role, id := range state.selected {
			if id == current.ID {
				if modelIdentityChanged {
					state.noteInterrupted(v, role)
				}
				if !current.Supports(role) {
					if !modelIdentityChanged {
						return v, errors.New("choose another server for this feature before turning it off here")
					}
					// The server became something that cannot do this task, so
					// the task is left without a server instead of with one
					// that would fail. The editor says so before saving.
					delete(state.selected, role)
					v = savedconnection.Apply(savedconnection.ClearModel(v, role), role, savedconnection.Extract(config.Default(), role))
					continue
				}
				v = savedconnection.Apply(v, role, current.Details)
				if modelIdentityChanged {
					v = state.restoreModel(savedconnection.ClearModel(v, role), role, current.ID)
				}
			}
		}
	case savedconnection.Select:
		previous := v
		selectionChanged := state.selected[p] != change.ID
		if selectionChanged {
			state.noteInterrupted(v, p)
			v = savedconnection.ClearModel(v, p)
		}
		if change.ID == "" {
			delete(state.selected, p)
			v = savedconnection.Apply(v, p, savedconnection.Extract(config.Default(), p))
		} else {
			state.selected[p] = current.ID
			v = savedconnection.Apply(v, p, current.Details)
		}
		if selectionChanged {
			v = modelsettings.FitLanguage(state.restoreModel(v, p, change.ID), p)
			if modelsettings.Model(v, p) != "" {
				switch p {
				case savedconnection.Transcription:
					v.SetupCompleted = previous.SetupCompleted
				case savedconnection.Cleanup:
					v.PostProcessing.Enabled = state.startsOn(p)
				case savedconnection.Voice:
					wanted, known := state.interrupted[p]
					if !known {
						wanted = previous.VoiceTranscription.Realtime
					}
					v.VoiceTranscription.Realtime = config.VoiceRealtime(v.VoiceTranscription, wanted)
				case savedconnection.Speech:
					v.TextToSpeech.Enabled = state.startsOn(p)
				}
			}
		}
	case savedconnection.Rename:
		current.Name = name
		state.entries[current.ID] = current
	case savedconnection.Delete:
		for _, id := range state.selected {
			if id == current.ID {
				return v, errors.New("choose another server, or none, everywhere this one is used before deleting it")
			}
		}
		delete(state.entries, current.ID)
	default:
		return v, errors.New("invalid connection action")
	}
	counts := map[savedconnection.Purpose]int{}
	for _, c := range state.entries {
		if c.BuiltIn {
			continue
		}
		for _, role := range c.Uses {
			counts[role]++
			if counts[role] > savedconnection.Limit(role) {
				return v, errors.New("connection use limit reached")
			}
		}
	}
	pending := map[string]string{}
	for _, purpose := range purposes {
		pending[purpose] = state.entries[state.selected[savedconnection.Purpose(purpose)]].account
	}
	s.pending = pending
	s.pendingConnections = &state
	s.pendingConnectionTarget = target
	return v, nil
}

// reconcileTransport commits runtime transport edits to their selected owner.
// A shared connection must have coherent projections in every selected task;
// transport without an owner is rejected rather than silently lost on reload.
func (state *connectionState) reconcileTransport(v config.Settings) error {
	updated := state.clone()
	updated.instances = append([]managedruntime.Instance{}, v.ManagedRuntimes...)
	for _, purpose := range purposes {
		p := savedconnection.Purpose(purpose)
		d := savedconnection.Extract(v, p)
		id := state.selected[p]
		c, ok := state.entries[id]
		if !ok {
			if !reflect.DeepEqual(d, savedconnection.Extract(config.Default(), p)) {
				return errors.New("transport requires a selected connection")
			}
			continue
		}
		if reflect.DeepEqual(d, savedconnection.Project(c.Details, p)) {
			continue
		}
		if c.Details.ManagedInstanceID != "" || d.ManagedInstanceID != "" {
			return errors.New("managed connection identity requires an explicit connection edit")
		}
		next := updated.entries[id]
		next.Details.CompatibilityProfile = d.CompatibilityProfile
		next.Details.BaseURL = d.BaseURL
		next.Details.AllowInsecureHTTP = d.AllowInsecureHTTP
		if p != savedconnection.Cleanup {
			next.Details.AuthenticationMode = d.AuthenticationMode
		}
		if p == savedconnection.Transcription || p == savedconnection.Voice {
			next.Details.HealthPath = d.HealthPath
			next.Details.Headers = d.Headers
		}
		updated.entries[id] = next
	}
	for _, purpose := range purposes {
		p := savedconnection.Purpose(purpose)
		if c, ok := updated.entries[state.selected[p]]; ok {
			if !reflect.DeepEqual(savedconnection.Extract(v, p), savedconnection.Project(c.Details, p)) {
				return errors.New("shared connection transport projections conflict")
			}
		}
	}
	for id, c := range updated.entries {
		if err := savedconnection.ValidateUsesForSettings(v, c.Uses, c.Details); err != nil {
			return err
		}
		old := state.entries[id]
		if old.Details.BaseURL != c.Details.BaseURL || old.Details.CompatibilityProfile != c.Details.CompatibilityProfile {
			updated.forgetModels(id)
		}
	}
	*state = updated
	return nil
}

func (s *Store) writeConnections(ctx context.Context, q *dbgen.Queries, v config.Settings) (connectionState, error) {
	state := s.connections.clone()
	if s.pendingConnections != nil {
		state = s.pendingConnections.clone()
	}
	if err := state.projectBuiltIns(v); err != nil {
		return state, err
	}
	if err := state.reconcileTransport(v); err != nil {
		return state, err
	}
	for _, purpose := range purposes {
		p := savedconnection.Purpose(purpose)
		id := state.selected[p]
		c, ok := state.entries[id]
		if !ok {
			continue
		}
		c.account = s.refs[purpose]
		if s.pending != nil {
			c.account = s.pending[purpose]
		}
		state.entries[id] = c
	}
	if err := q.ClearSelectedConnections(ctx); err != nil {
		return state, err
	}
	if err := q.ClearConnectionUses(ctx); err != nil {
		return state, err
	}
	ids := make([]string, 0, len(state.entries))
	for id := range state.entries {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		c := state.entries[id]
		d := c.Details
		// Clear the old manual headers before changing transport identity. The
		// transaction restores them if the update or any later write fails.
		if err := q.ClearConnectionHeaders(ctx, id); err != nil {
			return state, err
		}
		if err := q.PutSavedConnection(ctx, dbgen.PutSavedConnectionParams{ID: c.ID, Name: c.Name, CompatibilityProfile: string(d.CompatibilityProfile), BaseUrl: d.BaseURL, AllowInsecureHttp: boolean(d.AllowInsecureHTTP), AuthenticationMode: string(d.AuthenticationMode), HealthPath: d.HealthPath, CredentialAccount: c.account, ManagedInstanceID: sql.NullString{String: d.ManagedInstanceID, Valid: d.ManagedInstanceID != ""}}); err != nil {
			return state, err
		}
		for _, p := range c.Uses {
			if err := q.PutConnectionUse(ctx, dbgen.PutConnectionUseParams{ConnectionID: id, Purpose: string(p)}); err != nil {
				return state, err
			}
		}
		names := make([]string, 0, len(d.Headers))
		for name := range d.Headers {
			names = append(names, name)
		}
		sort.Strings(names)
		for _, name := range names {
			if err := q.PutConnectionHeader(ctx, dbgen.PutConnectionHeaderParams{ConnectionID: id, Name: name, Value: d.Headers[name]}); err != nil {
				return state, err
			}
		}
	}
	for _, purpose := range purposes {
		p := savedconnection.Purpose(purpose)
		if state.selected[p] == "" {
			continue
		}
		if err := q.SelectSavedConnection(ctx, dbgen.SelectSavedConnectionParams{Purpose: purpose, ConnectionID: state.selected[p]}); err != nil {
			return state, err
		}
	}
	for id, old := range s.connections.entries {
		next, exists := state.entries[id]
		if !exists {
			if err := q.DeleteSavedConnection(ctx, id); err != nil {
				return state, err
			}
		}
		if old.account != "" && (!exists || old.account != next.account) {
			if err := q.QueueCredentialGC(ctx, old.account); err != nil {
				return state, err
			}
		}
	}
	return state, nil
}

// ApplySelectedConnections keeps connection-owned fields out of ordinary runtime saves.
func (s *Store) ApplySelectedConnections(v config.Settings) config.Settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range []savedconnection.Purpose{savedconnection.Transcription, savedconnection.Cleanup, savedconnection.Speech, savedconnection.Voice} {
		if c, ok := s.connections.entries[s.connections.selected[p]]; ok {
			previousModel := modelsettings.Model(v, p)
			v = savedconnection.Apply(v, p, c.Details)
			if c.Details.ManagedInstanceID != "" && previousModel != modelsettings.Model(v, p) {
				v = s.connections.restoreModel(v, p, c.ID)
			}
		} else {
			v = savedconnection.Apply(v, p, savedconnection.Extract(config.Default(), p))
			v = savedconnection.ClearModel(v, p)
		}
	}
	return v
}

// StageConnectionCredential changes only the explicit connection edit's native reference.
func (s *Store) StageConnectionCredential(value string, clear bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pendingConnections == nil || s.pendingConnectionTarget == "" {
		return errors.New("change the key by editing its server")
	}
	c := s.pendingConnections.entries[s.pendingConnectionTarget]
	if c.Details.ManagedInstanceID != "" && value != "" {
		return errors.New("managed connections reject credential drafts")
	}
	if clear {
		c.account = ""
	} else if strings.TrimSpace(value) != "" {
		account, err := s.stageCredential("connection", value)
		if err != nil {
			return err
		}
		c.account = account
	}
	if c.Details.AuthenticationMode == config.AuthenticationModeNone {
		c.account = ""
	}
	s.pendingConnections.entries[c.ID] = c
	for p, id := range s.pendingConnections.selected {
		if id == c.ID {
			s.pending[string(p)] = c.account
		}
	}
	return nil
}

// ResolveSavedConnection captures metadata-test details and credentials for an internal caller.
// Store is not registered with Wails; stored keys never become binding results.
func (s *Store) ResolveSavedConnection(id string) (savedconnection.Connection, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.connections.entries[id]
	if !ok || s.closed || s.uncertain {
		return savedconnection.Connection{}, "", errors.New("that server is no longer available")
	}
	c.Details = savedconnection.CloneDetails(c.Details)
	if c.Details.ManagedInstanceID != "" {
		return c.Connection, "", nil
	}
	key := ""
	if c.account != "" && c.Details.AuthenticationMode == config.AuthenticationModeAPIKey {
		var err error
		key, err = s.vault.Get(c.account)
		if err != nil {
			return savedconnection.Connection{}, "", err
		}
	} else if c.Details.AuthenticationMode == config.AuthenticationModeAPIKey {
		return savedconnection.Connection{}, "", credential.ErrNotFound
	}
	return c.Connection, key, nil
}
