package cicontract

import (
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

type job struct {
	Env   map[string]string `yaml:"env"`
	Name  string            `yaml:"name"`
	If    string            `yaml:"if"`
	Needs yaml.Node         `yaml:"needs"`
	Uses  string            `yaml:"uses"`
	With  map[string]any    `yaml:"with"`
	Steps []struct {
		Run  string            `yaml:"run"`
		Uses string            `yaml:"uses"`
		With map[string]any    `yaml:"with"`
		Env  map[string]string `yaml:"env"`
	} `yaml:"steps"`
}

type workflow struct {
	On   map[string]map[string]any `yaml:"on"`
	Jobs map[string]job            `yaml:"jobs"`
}

func load(t *testing.T, name string) workflow {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", ".github", "workflows", name+".yml"))
	if err != nil {
		t.Fatal(err)
	}
	var result workflow
	if err := yaml.Unmarshal(data, &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func TestValidationAlwaysReportsAndIncludesSelectedWorkloads(t *testing.T) {
	ci := load(t, "ci")
	for _, event := range []string{"pull_request", "workflow_dispatch", "workflow_call"} {
		config, ok := ci.On[event]
		if !ok {
			t.Errorf("missing %s trigger", event)
		}
		if config["paths"] != nil || config["paths-ignore"] != nil {
			t.Errorf("%s can skip required check", event)
		}
	}
	for _, event := range []string{"push", "schedule"} {
		if _, ok := ci.On[event]; ok {
			t.Errorf("unexpected %s trigger duplicates protected PR validation", event)
		}
	}
	gate := ci.Jobs["validation"]
	if gate.Name != "Validation" || gate.If != "always()" {
		t.Fatal("missing unconditional stable Validation gate")
	}
	var needs []string
	if err := gate.Needs.Decode(&needs); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"changes", "storage", "go", "frontend", "windows", "macos", "site"} {
		if !slices.Contains(needs, name) {
			t.Errorf("gate does not depend on %s", name)
		}
	}
}

func TestOnlyMainSavesSharedCaches(t *testing.T) {
	const setup = "./.github/actions/setup-go"
	for name, job := range load(t, "ci").Jobs {
		for _, step := range job.Steps {
			if step.Uses == setup && step.With["save"] != nil {
				t.Errorf("CI job %s saves caches other PRs cannot read", name)
			}
		}
	}
	cache := load(t, "cache")
	for event := range cache.On {
		if event != "push" && event != "workflow_dispatch" {
			t.Errorf("unexpected %s trigger fills shared caches", event)
		}
	}
	if cache.On["push"]["paths"] == nil {
		t.Error("caches must not be rebuilt on every merge")
	}
	fill := cache.Jobs["fill"]
	if fill.If != "github.ref == 'refs/heads/main'" {
		t.Error("caches can be filled outside main")
	}
	saves := false
	var macEnv map[string]string
	for _, step := range fill.Steps {
		saves = saves || step.Uses == setup && step.With["save"] == "true"
		if step.Env["MACOSX_DEPLOYMENT_TARGET"] != "" {
			macEnv = step.Env
		}
	}
	if !saves {
		t.Error("the Cache workflow does not save")
	}
	// Different compiler settings would leave the macOS job recompiling everything.
	if !maps.Equal(macEnv, load(t, "ci").Jobs["macos"].Env) {
		t.Errorf("macOS cache settings differ from CI: %v", macEnv)
	}
}

func TestReleasePublishesOnlyArtifactsFromItsOwnValidatedTag(t *testing.T) {
	release := load(t, "release")
	validation := release.Jobs["validation"]
	if validation.Uses != "./.github/workflows/ci.yml" {
		t.Fatal("release does not reuse complete validation")
	}
	if validation.With["ref"] != "${{ needs.release-please.outputs.tag-name }}" {
		t.Fatal("validation does not check release tag")
	}
	var needs []string
	publication := release.Jobs["publish"]
	if err := publication.Needs.Decode(&needs); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(needs, "validation") {
		t.Fatal("publication can bypass validation")
	}
	found := false
	for _, step := range release.Jobs["publish"].Steps {
		if strings.HasPrefix(step.Uses, "actions/download-artifact@") {
			found = true
			if step.With["run-id"] != nil || step.With["repository"] != nil {
				t.Fatal("publication must not fetch cross-run artifacts")
			}
		}
		if strings.Contains(step.Run, "task package") {
			t.Fatal("release rebuilds instead of publishing its validated artifacts")
		}
	}
	if !found {
		t.Fatal("release does not consume validated artifacts")
	}
}

func TestReleaseAssemblesAndAttestsCompleteAssetsBeforePublication(t *testing.T) {
	publication := load(t, "release").Jobs["publish"]
	downloads := map[string]bool{}
	var commands, subjects string
	assembly, attestation, publish := -1, -1, -1
	for i, step := range publication.Steps {
		commands += step.Run + "\n"
		if strings.HasPrefix(step.Uses, "actions/download-artifact@") {
			downloads[step.With["name"].(string)] = true
		}
		if strings.Contains(step.Run, "node build/scripts/releaseassembly/assemble.mjs bin dist") {
			assembly = i
		}
		if strings.HasPrefix(step.Uses, "actions/attest@") {
			attestation = i
			subjects = step.With["subject-path"].(string)
		}
		if strings.Contains(step.Run, "gh release edit") {
			publish = i
		}
	}
	if len(downloads) != 3 || !downloads["freehand-windows-amd64"] || !downloads["freehand-windows-arm64"] || !downloads["freehand-darwin"] {
		t.Fatal("release must consume all validated platform architectures")
	}
	if assembly < 0 || attestation <= assembly || publish <= attestation {
		t.Fatal("publication must follow complete assembly and attestations")
	}
	for _, asset := range []string{"freehand-windows-amd64.exe", "freehand-windows-amd64-installer.exe", "freehand-windows-arm64.exe", "freehand-windows-arm64-installer.exe", "freehand-darwin-arm64.zip", "freehand-darwin-amd64.zip", "SHA256SUMS"} {
		if !slices.Contains(strings.Fields(subjects), "dist/"+asset) {
			t.Errorf("missing attestation: %s", asset)
		}
	}
	guard := `gh release view "$RELEASE_TAG" --json assets | node build/scripts/releaseassembly/check.mjs`
	upload := strings.Index(commands, "gh release upload")
	check := strings.Index(commands, guard)
	readback := strings.Index(commands, "gh release download")
	edit := strings.Index(commands, "gh release edit")
	draft := strings.Index(commands, `test "$(gh release view "$RELEASE_TAG" --json isDraft --jq .isDraft)" = true`)
	if draft < 0 || upload <= draft || check <= upload || readback <= check || edit <= readback {
		t.Fatal("exact remote asset validation and checksum readback must occur while draft, before publication")
	}
	if strings.Contains(commands, "gh release delete-asset") {
		t.Fatal("unexpected remote assets must block publication, not be deleted")
	}
	for _, command := range []string{"sha256sum --check --strict SHA256SUMS", "gh release download", "cmp dist/SHA256SUMS uploaded/SHA256SUMS", "--draft=false --prerelease=false --latest=true"} {
		if !strings.Contains(commands, command) {
			t.Errorf("missing publication guard: %s", command)
		}
	}
}
