package shortcut

import (
	"errors"
	"fmt"
	"slices"
	"sync"

	"github.com/tnware/freehand-stt/internal/config"
	"github.com/tnware/freehand-stt/internal/hotkey"
)

type Global interface {
	Register(string, func()) error
	Unregister(string) error
}

type Hold interface {
	Start(string) error
	Configure(string) error
}

// Actions holds what each global shortcut does when it is pressed.
type Actions struct {
	Toggle, Show, CopyLast func()
}

// binding is one shortcut registered with the operating system.
type binding struct {
	action hotkey.ShortcutAction
	value  string
	run    func()
}

// bindings are the shortcuts in effect. They are separate from the saved
// preferences because one can be unavailable at startup.
type bindings struct {
	global [globalCount]string
	hold   string
}

// globalCount is the number of shortcuts registered with the operating system.
// Hold-to-talk uses its own keyboard hook.
const globalCount = 3

type Controller struct {
	mu        sync.Mutex
	global    Global
	hold      Hold
	active    config.Settings
	bound     bindings
	actions   [globalCount]binding // values are unset
	hasState  bool
	suspended bool
}

func New(global Global, hold Hold, actions Actions) *Controller {
	return &Controller{global: global, hold: hold, actions: [globalCount]binding{
		{action: hotkey.ToggleRecording, run: actions.Toggle},
		{action: hotkey.ShowFreehand, run: actions.Show},
		{action: hotkey.CopyLast, run: actions.CopyLast},
	}}
}

func normalize(settings config.Settings) (config.Settings, error) {
	next := settings.Shortcuts()
	for action, value := range map[hotkey.ShortcutAction]*string{
		hotkey.ToggleRecording: &next.ToggleRecording,
		hotkey.ShowFreehand:    &next.ShowFreehand,
		hotkey.HoldToTalk:      &next.HoldToTalk,
		hotkey.CopyLast:        &next.CopyLast,
	} {
		normalized, err := hotkey.NormalizeFor(action, *value)
		if err != nil {
			return config.Settings{}, err
		}
		*value = normalized
	}
	return settings.WithShortcuts(next), nil
}

// boundGlobals lists the global shortcuts that are registered right now.
func (c *Controller) boundGlobals() []binding {
	var list []binding
	for i, item := range c.actions {
		if item.value = c.bound.global[i]; item.value != "" {
			list = append(list, item)
		}
	}
	return list
}

// registerAll registers every binding, or none of them.
func (c *Controller) registerAll(list []binding) (binding, error) {
	for i, item := range list {
		if err := c.global.Register(item.value, item.run); err != nil {
			return item, errors.Join(err, c.unregister(list[:i]))
		}
	}
	return binding{}, nil
}

// unregister releases the bindings in reverse order, continuing past failures.
func (c *Controller) unregister(list []binding) error {
	var failures error
	for _, item := range slices.Backward(list) {
		failures = errors.Join(failures, c.global.Unregister(item.value))
	}
	return failures
}

// Start tolerates unavailable bindings without dropping independent shortcuts
// or forgetting saved preferences. Explicit changes stay atomic.
func (c *Controller) Start(next config.Settings) error     { return c.configure(next, true) }
func (c *Controller) Configure(next config.Settings) error { return c.configure(next, false) }
func (c *Controller) configure(next config.Settings, startup bool) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.configureLocked(next, startup)
}

// ConfigureWithRollback captures preferences and effective bindings atomically
// with applying a change. The settings transaction owns the returned rollback;
// restoring it never retries an unavailable saved startup chord.
func (c *Controller) ConfigureWithRollback(next config.Settings) (func() error, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.hasState {
		return nil, errors.New("shortcuts are not configured yet")
	}
	previous, effective := c.active, c.bound
	if err := c.configureLocked(next, false); err != nil {
		return nil, err
	}
	return func() error {
		c.mu.Lock()
		defer c.mu.Unlock()
		return c.applyLocked(previous, effective, false)
	}, nil
}

func (c *Controller) configureLocked(next config.Settings, startup bool) error {
	var err error
	next, err = normalize(next)
	if err != nil {
		return fmt.Errorf("shortcut configuration is invalid: %w", err)
	}
	// An unchanged preference must not retry an unavailable startup binding.
	target := c.bound
	saved, wanted := c.active.Shortcuts(), next.Shortcuts()
	for i, item := range c.actions {
		if value := wanted.Value(item.action); !c.hasState || value != saved.Value(item.action) {
			target.global[i] = value
		}
	}
	if !c.hasState || wanted.HoldToTalk != saved.HoldToTalk {
		target.hold = wanted.HoldToTalk
	}
	return c.applyLocked(next, target, startup)
}

func (c *Controller) applyLocked(next config.Settings, target bindings, startup bool) error {
	if c.suspended {
		return errors.New("shortcuts cannot be changed while shortcut capture is active")
	}
	starting := !c.hasState
	bound := c.bound
	var added, removed, moved []binding
	for i, item := range c.actions {
		value, current := target.global[i], c.bound.global[i]
		if value == current {
			continue
		}
		if value != "" {
			added = append(added, binding{item.action, value, item.run})
		}
		// New shortcuts are registered before old ones are released. One that
		// moves to another action has to be released first.
		if old := (binding{item.action, current, item.run}); slices.Contains(target.global[:], current) && current != "" {
			moved = append(moved, old)
		} else if current != "" {
			removed = append(removed, old)
		}
		bound.global[i] = value
	}
	for i, item := range moved {
		if err := c.global.Unregister(item.value); err != nil {
			_, _ = c.registerAll(moved[:i])
			return fmt.Errorf("old shortcut could not be released; previous bindings were restored: %w", err)
		}
	}
	var startupErr error
	registered := make([]binding, 0, len(added))
	restore := func() {
		_ = c.unregister(registered)
		_, _ = c.registerAll(moved)
	}
	for _, item := range added {
		err := c.global.Register(item.value, item.run)
		if err == nil {
			registered = append(registered, item)
			continue
		}
		if startup && starting {
			startupErr = errors.Join(startupErr, fmt.Errorf("%s shortcut %q was rejected by the operating system; it may be reserved or already used by another application. Record a different shortcut or clear it in Settings > Shortcuts: %w", hotkey.ActionLabel(item.action), item.value, err))
			for i := range c.actions {
				if c.actions[i].action == item.action {
					bound.global[i] = ""
				}
			}
			continue
		}
		restore()
		return config.ShortcutFieldError(item.action, item.value+" is reserved or used by another app. Record a different shortcut.", err)
	}
	var holdErr error
	bound.hold = c.bound.hold
	if c.hold != nil && (starting || target.hold != c.bound.hold || next.HoldShortcut != c.active.HoldShortcut) {
		apply := c.hold.Configure
		if starting {
			apply = c.hold.Start
		}
		if err := apply(target.hold); err != nil {
			holdErr = fmt.Errorf("hold-to-talk is unavailable: %w", err)
			if !startup || !starting {
				restore()
				return holdErr
			}
		} else {
			bound.hold = target.hold
		}
	}
	for _, item := range removed {
		if err := c.global.Unregister(item.value); err != nil {
			for _, prior := range removed {
				_ = c.global.Register(prior.value, prior.run)
			}
			restore()
			if c.hold != nil {
				_ = c.hold.Configure(c.bound.hold)
			}
			return fmt.Errorf("old shortcut could not be released; previous bindings were restored: %w", err)
		}
	}
	c.active, c.bound, c.hasState = next, bound, true
	return errors.Join(startupErr, holdErr)
}

// RetryHold is explicit, serialized with capture/settings, and never changes
// preferences or global registrations. Native Configure performs a bounded rearm.
func (c *Controller) RetryHold() error {
	if !c.mu.TryLock() {
		return errors.New("shortcuts are busy; try again")
	}
	defer c.mu.Unlock()
	if !c.hasState || c.suspended {
		return errors.New("hold-to-talk cannot be retried during startup or shortcut capture")
	}
	if c.hold == nil {
		return errors.New("hold-to-talk is unavailable")
	}
	if err := c.hold.Configure(c.active.HoldShortcut); err != nil {
		return err
	}
	c.bound.hold = c.active.HoldShortcut
	return nil
}

func (c *Controller) Suspend() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.suspended {
		return nil
	}
	if !c.hasState {
		return errors.New("shortcuts are not configured yet")
	}
	globals := c.boundGlobals()
	for i, item := range globals {
		if err := c.global.Unregister(item.value); err != nil {
			_, rollback := c.registerAll(globals[:i])
			return errors.Join(fmt.Errorf("shortcut capture could not suspend %q: %w", item.value, err), rollback)
		}
	}
	if c.hold != nil {
		if err := c.hold.Configure(""); err != nil {
			_, rollback := c.registerAll(globals)
			return errors.Join(fmt.Errorf("hold-to-talk could not be suspended for shortcut capture: %w", err), rollback)
		}
	}
	c.suspended = true
	return nil
}

func (c *Controller) Resume() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.suspended {
		return nil
	}
	// Capture has ended even if held keys or lost permission prevent the optional
	// hook from rearming. Restore the independent globals before reporting that.
	var holdErr error
	if c.hold != nil {
		if err := c.hold.Configure(c.bound.hold); err != nil {
			holdErr = fmt.Errorf("hold-to-talk could not be restored after shortcut capture: %w", err)
		}
	}
	if failed, err := c.registerAll(c.boundGlobals()); err != nil {
		var rollback error
		if c.hold != nil {
			rollback = c.hold.Configure("")
		}
		return errors.Join(fmt.Errorf("shortcut capture ended but the %s shortcut %q could not be restored: %w", hotkey.ActionLabel(failed.action), failed.value, err), holdErr, rollback)
	}
	c.suspended = false
	if holdErr != nil {
		c.bound.hold = ""
	}
	return holdErr
}
