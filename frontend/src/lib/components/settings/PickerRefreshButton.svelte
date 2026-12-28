<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";

  let {
    label,
    busy = false,
    disabled = false,
    onclick,
  }: {
    label: string;
    busy?: boolean;
    disabled?: boolean;
    onclick: () => void;
  } = $props();
</script>

<Button
  variant="ghost"
  size="icon-xs"
  aria-label={label}
  title={label}
  aria-busy={busy}
  disabled={disabled || busy}
  {onclick}
>
  <ButtonIcon icon={RefreshCwIcon} {busy} />
</Button>
