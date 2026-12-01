import { describe, expect, it, vi } from "vitest";
import { getZdrState, isZdrEnabled, setZdrState } from "../src/zdrToggle.js";

function memoryStorage(initial: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initial));
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) as any),
    set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  };
}

describe("getZdrState", () => {
  it("falls back to the config default when nothing is saved", async () => {
    expect(await getZdrState(memoryStorage(), true)).toEqual({ enabled: true, source: "config" });
    expect(await getZdrState(memoryStorage(), false)).toEqual({ enabled: false, source: "config" });
  });

  it("prefers a saved choice over the config default", async () => {
    expect(await getZdrState(memoryStorage({ zdr: false }), true)).toEqual({ enabled: false, source: "saved" });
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

describe("setZdrState", () => {
  it("saves the choice and reports it as saved", async () => {
    const storage = memoryStorage();

    expect(await setZdrState(storage, true)).toEqual({ enabled: true, source: "saved" });
    expect(storage.store.get("zdr")).toBe(true);
  });
});
