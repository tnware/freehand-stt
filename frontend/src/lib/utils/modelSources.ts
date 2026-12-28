/** Where a model name comes from. Being listed does not mean it suits the task. */
export function modelSources(
  model: string,
  server: readonly string[],
  saved: readonly string[],
): string {
  const sources = [];
  if (saved.includes(model)) sources.push("Used before");
  if (server.includes(model)) sources.push("On this server");
  return sources.join(" · ") || "Entered by hand";
}
