import { describe, expect, it } from "vitest";
import { searchEntries } from "$lib/utils/commandSearch";

const quit = { label: "Quit Freehand", keywords: "exit close" };
const history = {
  label: "History",
  keywords: "retention",
  description: "Kept in memory until you quit.",
};
const servers = {
  label: "Servers",
  keywords: "backend provider endpoint url api key headers",
};
const entries = [history, servers, quit];

describe("palette search", () => {
  it("puts a name before a passing mention", () => {
    expect(searchEntries(entries, "quit")).toEqual([quit, history]);
  });
  it("matches words in any order and needs all of them", () => {
    expect(searchEntries(entries, "key api")).toEqual([servers]);
    expect(searchEntries(entries, "api quit")).toEqual([]);
  });
  it("keeps the given order when nothing is typed", () => {
    expect(searchEntries(entries, "  ")).toEqual(entries);
  });
});
