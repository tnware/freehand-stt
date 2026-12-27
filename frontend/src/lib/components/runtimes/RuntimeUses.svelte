<script lang="ts">
  import type { ProviderDescriptor } from "$bindings/managedruntime";
  import CheckIcon from "@lucide/svelte/icons/check";
  import { Button } from "$lib/components/ui/button";
  import type { Session } from "$lib/stores/session.svelte";
  import {
    localSetupPlan,
    runningTasks,
    taskPurposes,
    type LocalSetupTask,
  } from "$lib/utils/localSetupPlan";

  let {
    session,
    entry,
    instanceID,
    disabled = false,
    onOpenTask,
  }: {
    session: Session;
    entry: ProviderDescriptor;
    instanceID: string;
    disabled?: boolean;
    onOpenTask: (task: LocalSetupTask) => void;
  } = $props();

  const labels: Record<LocalSetupTask, string> = {
    voice: "Voice",
    file: "Audio file",
    cleanup: "Cleanup",
    speech: "Text to speech",
  };
  const row = $derived(session.runtime.statusFor(instanceID));
  const catalog = $derived(session.editor.applied?.savedConnections);
  const connection = $derived(
    catalog?.entries?.find(
      (item) =>
        item.builtIn && item.details.managedInstanceID === instanceID,
    ),
  );
  const uses = $derived(
    (row ? runningTasks(entry, row) : []).map(({ task, model }) => ({
      task,
      model,
      active:
        !!connection &&
        catalog?.selected?.[taskPurposes[task]] === connection.id,
    })),
  );
  const unused = $derived(uses.length > 0 && !uses.some((use) => use.active));
  const blocked = $derived(
    disabled || session.localSetup.running || session.editor.saving,
  );
</script>

<section class="uses" aria-label="Used for">
  <p class="content-section-title">
    {unused ? "Running. What should it be used for?" : "Used for"}
  </p>
  <ul>
    {#each uses as use (use.task)}
      <li>
        <div class="min-w-0 flex-1">
          <p class="content-value">{labels[use.task]}</p>
          <p class="content-meta">{use.model.name}</p>
        </div>
        {#if use.active}
          <span
            class="flex items-center gap-1 text-xs text-secondary-foreground"
            ><CheckIcon class="size-3.5" aria-hidden="true" />In use</span
          >
          <Button
            variant="outline"
            size="sm"
            aria-label={`Open ${labels[use.task]}`}
            onclick={() => onOpenTask(use.task)}>Open</Button
          >
        {:else}
          <Button
            variant={unused ? "default" : "outline"}
            size="sm"
            disabled={blocked}
            onclick={() =>
              void session.localSetup.run(
                localSetupPlan(
                  { provider: entry, model: use.model },
                  session.runtime.instances,
                  null,
                  { task: use.task, autoStart: row?.instance.autoStart },
                ),
              )}>Use for {labels[use.task]}</Button
          >
        {/if}
      </li>
    {/each}
  </ul>
</section>

<style>
  .uses {
    margin-block: 16px 8px;
    padding: 16px;
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    background: var(--card);
  }
  .uses li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding-top: 12px;
  }
  .uses li + li {
    margin-top: 12px;
    border-top: 1px solid var(--hairline);
  }
</style>
