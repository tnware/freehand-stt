import type { ConnectionResult } from "$lib/state";
import { Purpose } from "$bindings/savedconnection";

/** A server's list stays whole; each feature is shown the models it can use. */
export function connectionModelsForPurpose(
  result: ConnectionResult,
  purpose: Purpose,
): ConnectionResult {
  if (!result.models?.length) return result;
  const capability =
    purpose === Purpose.Speech
      ? "speech"
      : purpose === Purpose.Cleanup
        ? "chat"
        : "transcription";
  const advertised = new Map(
    result.models.map((model) => [model.id, model.capability]),
  );
  return {
    ...result,
    modelIDs:
      result.modelIDs?.filter(
        (id) => !advertised.get(id) || advertised.get(id) === capability,
      ) ?? null,
  };
}
