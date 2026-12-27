import type { ProviderDescriptor } from "$bindings/managedruntime";
import { Role } from "$bindings/compatibility";

/** What an engine is for, in the words the workflows use. */
export function runtimePurpose(entry: ProviderDescriptor): string {
  const roles = new Set(
    entry.models?.flatMap(
      (model) => model.contracts?.map((contract) => contract.role) ?? [],
    ),
  );
  return [
    (roles.has(Role.Transcription) || roles.has(Role.Realtime)) && "Speech to text",
    roles.has(Role.PostProcessing) && "Cleanup",
    roles.has(Role.Speech) && "Text to speech",
  ]
    .filter(Boolean)
    .join(" · ");
}
