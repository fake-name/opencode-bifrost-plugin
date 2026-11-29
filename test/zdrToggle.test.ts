import { describe, expect, it, vi } from "vitest";
import { isZdrEnabled, parseZdrAction, runZdrCommand } from "../src/zdrToggle.js";

function memoryStorage(initial: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initial));
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) as any),
    set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  };
}

describe("parseZdrAction", () => {
  it.each([
    ["", "toggle"],
    ["   ", "toggle"],
    ["toggle", "toggle"],
    ["on", "on"],
    ["ON", "on"],
    ["enable", "on"],
    ["off", "off"],
    ["disable", "off"],
    ["status", "status"],
    ["/zdr on", "on"],
    ["zdr off", "off"],
    ["/zdr", "toggle"],
  ])("parses %j as %s", (text, expected) => {
    expect(parseZdrAction(text)).toBe(expected);
  });

  it("treats a missing argument as toggle", () => {
    expect(parseZdrAction(undefined)).toBe("toggle");
  });

  it.each(["maybe", "on off", "1"])("rejects %j", (text) => {
    expect(parseZdrAction(text)).toBeUndefined();
  });
});

describe("isZdrEnabled", () => {
  it("falls back to the config default when nothing is saved", async () => {
    expect(await isZdrEnabled(memoryStorage(), true)).toBe(true);
    expect(await isZdrEnabled(memoryStorage(), false)).toBe(false);
  });

  it("prefers a saved choice over the config default", async () => {
    expect(await isZdrEnabled(memoryStorage({ zdr: false }), true)).toBe(false);
  });

  it("ignores a saved value that isn't a boolean", async () => {
    expect(await isZdrEnabled(memoryStorage({ zdr: "yes" }), false)).toBe(false);
  });

  it("falls back to the config default when storage fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage = { get: vi.fn().mockRejectedValue(new Error("disk")), set: vi.fn() };

    expect(await isZdrEnabled(storage, true)).toBe(true);
    errorSpy.mockRestore();
  });
});

describe("runZdrCommand", () => {
  it("reminds that routing rules are needed when turning ZDR on", async () => {
    const text = await runZdrCommand(memoryStorage(), false, "on");
    expect(text).toContain("x-bf-eh-zdr");
    expect(text).toContain("routing rules");
  });
});
