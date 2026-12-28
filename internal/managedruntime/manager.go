// Package managedruntime exposes the library's runtime operations to the desktop renderer.
package managedruntime

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"
	core "go.tnw.sh/freehand/managedruntime"
)

// Manager is a renderer boundary. The library owns runtime state and process lifetime.
type Manager struct{ core *core.Manager }

func NewManager(manager *core.Manager) *Manager { return &Manager{core: manager} }
func (m *Manager) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	return m.core.Initialize(ctx)
}
func (m *Manager) ServiceShutdown() error                  { return m.core.Close() }
func (m *Manager) GetProviders() []core.ProviderDescriptor { return m.core.Providers() }
func (m *Manager) GetInstances() []core.InstanceStatus     { return m.core.Instances() }
func (m *Manager) GetBinaryOptions(request core.ProviderRequest) (core.BinaryOptions, error) {
	return m.core.BinaryOptions(request)
}
func (m *Manager) SetInstance(instance core.Instance) error { return m.core.SetInstance(instance) }
func (m *Manager) DeleteInstance(request core.InstanceRequest) error {
	return m.core.DeleteInstance(request)
}

// Provisioning returns the terminal record of the operation this call started.
// The renderer can still receive progress and call Cancel while the binding waits.
// Admission and interrupted waits have no terminal record. Failed operations
// carry safe display text in Operation.Error, never the unwrapped cause.
func completed(ctx context.Context, handle *core.OperationHandle, err error) (core.Operation, error) {
	if err != nil {
		return core.Operation{}, err
	}
	op, err := handle.Wait(ctx)
	if op.ID == 0 {
		return core.Operation{}, err
	}
	return op, nil
}

func (m *Manager) Install(ctx context.Context, request core.InstanceRequest) (core.Operation, error) {
	h, err := m.core.BeginInstall(request)
	return completed(ctx, h, err)
}
func (m *Manager) RefreshCatalog(request core.InstanceRequest) error {
	return m.core.RefreshCatalog(request)
}
func (m *Manager) Start(request core.InstanceRequest) error   { return m.core.Start(request) }
func (m *Manager) Stop(request core.InstanceRequest) error    { return m.core.Stop(request) }
func (m *Manager) Restart(request core.InstanceRequest) error { return m.core.Restart(request) }
func (m *Manager) Cancel(request core.InstanceRequest) error  { return m.core.Cancel(request) }
func (m *Manager) Remove(request core.InstanceRequest) error  { return m.core.Remove(request) }
func (m *Manager) EnableProcessOutput(request core.InstanceRequest) error {
	return m.core.EnableProcessOutput(request)
}
func (m *Manager) DisableProcessOutput(request core.InstanceRequest) error {
	return m.core.DisableProcessOutput(request)
}
func (m *Manager) ClearProcessOutput(request core.InstanceRequest) error {
	return m.core.ClearProcessOutput(request)
}
func (m *Manager) InstallBackend(ctx context.Context, request core.BackendRequest) (core.Operation, error) {
	h, err := m.core.BeginInstallBackend(request)
	return completed(ctx, h, err)
}
func (m *Manager) DownloadModel(ctx context.Context, request core.ModelRequest) (core.Operation, error) {
	h, err := m.core.BeginDownloadModel(request)
	return completed(ctx, h, err)
}
func (m *Manager) RemoveModel(request core.ModelRequest) error { return m.core.RemoveModel(request) }
func (m *Manager) ReadProcessOutput(request core.OutputRequest) (core.OutputSnapshot, error) {
	return m.core.ReadProcessOutput(request)
}
