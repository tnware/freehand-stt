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
func (m *Manager) GetProviders() []core.ProviderDescriptor { return m.core.GetProviders() }
func (m *Manager) GetInstances() []core.InstanceStatus     { return m.core.GetInstances() }
func (m *Manager) GetBinaryOptions(request core.ProviderRequest) (core.BinaryOptions, error) {
	return m.core.GetBinaryOptions(request)
}
func (m *Manager) SetInstance(instance core.Instance) error { return m.core.SetInstance(instance) }
func (m *Manager) DeleteInstance(request core.InstanceRequest) error {
	return m.core.DeleteInstance(request)
}
func (m *Manager) Install(request core.InstanceRequest) error { return m.core.Install(request) }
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
func (m *Manager) InstallBackend(request core.BackendRequest) error {
	return m.core.InstallBackend(request)
}
func (m *Manager) DownloadModel(request core.ModelRequest) error {
	return m.core.DownloadModel(request)
}
func (m *Manager) RemoveModel(request core.ModelRequest) error { return m.core.RemoveModel(request) }
func (m *Manager) ReadProcessOutput(request core.OutputRequest) (core.OutputSnapshot, error) {
	return m.core.ReadProcessOutput(request)
}
