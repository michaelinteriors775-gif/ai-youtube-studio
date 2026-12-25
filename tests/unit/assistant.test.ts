import { describe, expect, it } from "vitest";
import { parseAction, splitMessage } from "@/lib/assistant/actions";

describe("assistant actions", () => {
  it("accepts known actions and trims their values", () => {
    expect(parseAction('{"type":"rename_project","name":"  New name "}')).toEqual({ type: "rename_project", name: "New name" });
    expect(parseAction('{"type":"set_target_date","date":"2027-01-05"}')).toEqual({ type: "set_target_date", date: "2027-01-05" });
    expect(parseAction('{"type":"set_target_date","date":null}')).toEqual({ type: "set_target_date", date: null });
  });

  it("rejects unknown types, bad values and non-objects", () => {
    expect(parseAction('{"type":"delete_everything"}')).toBeNull();
    expect(parseAction('{"type":"set_status","status":"hacked"}')).toBeNull();
    expect(parseAction('{"type":"set_target_date","date":"tomorrow"}')).toBeNull();
    expect(parseAction("[1]")).toBeNull();
    expect(parseAction("not json")).toBeNull();
  });

  it("caps long text", () => {
    const a = parseAction(JSON.stringify({ type: "rename_project", name: "x".repeat(500) }));
    expect(a && a.type === "rename_project" && a.name.length).toBe(200);
  });

  it("splits prose from action blocks and hides an unfinished block while streaming", () => {
    const msg = 'Sure.\n```kiln-action\n{"type":"set_niche","niche":"history"}\n```\nDone.';
    expect(splitMessage(msg).map((s) => s.kind)).toEqual(["text", "action", "text"]);
    const partial = 'Working\n```kiln-action\n{"type":"set_ni';
    expect(splitMessage(partial, true).map((s) => s.kind)).toEqual(["text", "pending"]);
  });
});
