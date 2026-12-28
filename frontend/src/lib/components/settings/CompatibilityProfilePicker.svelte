<script lang="ts">
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import * as Select from "$lib/components/ui/select";
  import ValueRow from "$lib/components/settings/ValueRow.svelte";
  import { ID, type Profile } from "$bindings/compatibility";

  let {
    id,
    value = $bindable(),
    profiles,
    disabled = false,
  }: {
    id: string;
    value: ID;
    profiles: Profile[];
    disabled?: boolean;
  } = $props();
  const selected = $derived(
    profiles.find((profile) => profile.id === (value || ID.Generic)),
  );
  const available = $derived(profiles.filter((profile) => profile.available));
  function choose(next: string) {
    if (disabled) return;
    const profile = available.find((profile) => profile.id === next);
    if (profile) value = profile.id;
  }
</script>

<ValueRow
  {id}
  label="Server type"
  hint={selected && !selected.available
    ? selected.description
    : "Not sure? Generic works with most servers, without live dictation."}
>
  {#snippet control()}
    <Select.Root
      type="single"
      value={value || ID.Generic}
      onValueChange={choose}
      {disabled}
    >
      <Select.Trigger {id} class="w-full"
        ><span class="flex min-w-0 items-center gap-2"
          ><ProviderIcon profile={selected?.id} size={22} /><span
            class="truncate">{selected?.label ?? "Choose a server type"}</span
          ></span
        ></Select.Trigger
      >
      <Select.Content class="max-h-80">
        <Select.Group>
          <Select.Label>Server types</Select.Label>
          {#each available as profile (profile.id)}
            <Select.Item value={profile.id} label={profile.label}
              ><ProviderIcon
                profile={profile.id}
                size={22}
              />{profile.label}</Select.Item
            >
          {/each}
        </Select.Group>
      </Select.Content>
    </Select.Root>
  {/snippet}
</ValueRow>
{#if selected && !selected.available}
  <p class="form-note">
    This saved server type is unavailable; your selection has not changed.
    Choose an available one to use this server. Generic may work if your server
    supports its API.
  </p>
{/if}
