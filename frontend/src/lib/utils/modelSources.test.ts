import { describe, expect, it } from "vitest";
import { modelSources } from "./modelSources";

describe("model provenance labels", () => {
  it("keeps saved settings distinct from current server discovery", () => {
    expect(modelSources("one", ["one"], ["one"])).toBe(
      "Used before · On this server",
    );
    expect(modelSources("one", [], ["one"])).toBe("Used before");
    expect(modelSources("one", ["one"], [])).toBe("On this server");
    expect(modelSources("one", [], [], ["one"])).toBe("Unsaved changes");
  });
  it("does not label an unlisted current or manually entered model as a server result", () => {
    expect(modelSources("private/model", ["other/model"], [])).toBe(
      "Entered by hand",
    );
    expect(modelSources("ONE", ["one"], [])).toBe("Entered by hand");
  });
});
