/** Discovery is metadata, not proof that a model can perform this workflow. */
export function modelSources(
  model: string,
  server: readonly string[],
  saved: readonly string[],
  edited: readonly string[] = [],
): string {
  const sources = [];
  if (edited.includes(model)) sources.push("Unsaved changes");
  else if (saved.includes(model)) sources.push("Used before");
  if (server.includes(model)) sources.push("On this server");
  return sources.join(" · ") || "Entered by hand";
}
