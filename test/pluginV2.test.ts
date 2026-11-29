import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Plugin } from "@opencode/plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Datasheet } from "../src/datasheet.js";
import { createBifrostSetup } from "../src/pluginV2.js";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

type Added = Parameters<Parameters<Plugin.Context["provider"]["transform"]>[0]>[0] extends {
  add: (input: infer T) => void;
}
  ? T
  : never;

/**
 * Stands in for the v2 plugin context, recording what the setup contributes. Only the members the
 * setup actually touches are implemented; everything else would fail loudly if it were used.
 */
function fakeContext(options: Record<string, unknown> = {}, initialStorage: Record<string, unknown> = {}) {
  const added: Added[] = [];
  const transform = vi.fn(async (callback: (editor: any) => void) => {
    callback({
      add: (input: Added) => added.push(input),
      list: () => [],
      get: () => undefined,
      update: () => {},
      remove: () => {},
      models: { set: () => {}, update: () => {}, remove: () => {} },
    });
    return { dispose: async () => {} };
  });
  const store = new Map<string, unknown>(Object.entries(initialStorage));
  const storage = {
    get: vi.fn(async (key: string) => store.get(key)),
    set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  };
  const hooks: { name: string; callback: (event: any) => Promise<void> | void; options?: unknown }[] = [];
  const hook = vi.fn(async (name: string, callback: (event: any) => Promise<void> | void, hookOptions?: unknown) => {
    hooks.push({ name, callback, options: hookOptions });
    return { dispose: async () => {} };
  });
  const commands: { name: string; execute: (input: any) => Promise<void> }[] = [];
  const commandTransform = vi.fn(async (callback: (editor: any) => void) => {
    callback({ add: (definition: (typeof commands)[number]) => commands.push(definition) });
    return { dispose: async () => {} };
  });
  const synthetic = vi.fn(async (_input: { sessionID: string; text: string; resume?: boolean }) => ({}));
  const ctx = {
    options,
    provider: { transform },
    storage,
    session: { hook, synthetic },
    command: { transform: commandTransform },
  } as unknown as Plugin.Context;

  /** Runs the registered `model.request` hooks the way opencode would, returning the headers sent. */
  async function modelRequestHeaders() {
    const event = { headers: {} as Record<string, string> };
    for (const registered of hooks.filter((h) => h.name === "model.request")) {
      await registered.callback(event);
    }
    return event.headers;
  }

  /** Runs `/zdr <args>` and returns the message it posted back to the session. */
  async function runZdr(args: string) {
    const command = commands.find((c) => c.name === "zdr");
    if (!command) throw new Error("/zdr was not registered");
    synthetic.mockClear();
    await command.execute({ sessionID: "ses_1", prompt: { text: args }, delivery: "steer" });
    return synthetic.mock.calls[0][0];
  }

  return { ctx, added, transform, store, hooks, commands, modelRequestHeaders, runZdr };
}

async function runSetup(options?: Record<string, unknown>, initialStorage?: Record<string, unknown>) {
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), "bifrost-plugin-v2-test-"));
  const fake = fakeContext(options, initialStorage);
  await createBifrostSetup(new Datasheet(cacheDir))(fake.ctx);
  return fake;
}

let originalBaseUrl: string | undefined;
let originalApiKey: string | undefined;

beforeEach(() => {
  originalBaseUrl = process.env.BIFROST_BASE_URL;
  originalApiKey = process.env.BIFROST_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalBaseUrl === undefined) delete process.env.BIFROST_BASE_URL;
  else process.env.BIFROST_BASE_URL = originalBaseUrl;
  if (originalApiKey === undefined) delete process.env.BIFROST_API_KEY;
  else process.env.BIFROST_API_KEY = originalApiKey;
});

describe("BifrostPlugin v2 setup", () => {
  it("contributes nothing when the connection env vars are missing", async () => {
    delete process.env.BIFROST_BASE_URL;
    delete process.env.BIFROST_API_KEY;
    vi.stubGlobal("fetch", vi.fn());

    const { transform } = await runSetup();

    expect(transform).not.toHaveBeenCalled();
  });

  it("adds a bifrost provider with discovered models when configured", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com/";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          data: [{ id: "openai/gpt-4o", name: "GPT-4o", max_input_tokens: 128000, max_output_tokens: 16384 }],
        }),
      ),
    );

    const { added } = await runSetup();

    expect(added).toHaveLength(1);
    expect(added[0].info).toMatchObject({
      id: "bifrost",
      name: "Bifrost",
      activation: "enabled",
      package: "@opencode/ai/providers/openai-compatible",
      settings: { baseURL: "https://bifrost.example.com/v1", apiKey: "virtual-key" },
    });
    expect(added[0].models).toHaveLength(1);
    expect(added[0].models[0]).toMatchObject({
      id: "openai/gpt-4o",
      modelID: "openai/gpt-4o",
      providerID: "bifrost",
      name: "OpenAI: gpt-4o",
      limit: { context: 128000, output: 16384 },
    });
  });

  it("maps Bifrost capabilities onto the v2 capabilities shape", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          data: [
            {
              id: "openrouter/vision",
              max_input_tokens: 1000,
              supported_parameters: ["tools"],
              architecture: { input_modalities: ["text", "image"] },
            },
            { id: "openrouter/no-tools", max_input_tokens: 1000, supported_parameters: ["temperature"] },
          ],
        }),
      ),
    );

    const { added } = await runSetup();
    const [vision, noTools] = added[0].models;

    expect(vision.capabilities).toEqual({ tools: true, input: ["text", "image"], output: ["text"] });
    expect(noTools.capabilities).toEqual({ tools: false, input: ["text"], output: ["text"] });
  });

  it("does not throw and contributes nothing when discovery fails", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connection refused")));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { transform } = await runSetup();

    expect(transform).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });

  it("does not add a provider when Bifrost reports zero models", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

    const { transform } = await runSetup();

    expect(transform).not.toHaveBeenCalled();
  });

  it("falls back to baseUrl/apiKey plugin options when env vars are unset", async () => {
    delete process.env.BIFROST_BASE_URL;
    delete process.env.BIFROST_API_KEY;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [{ id: "openai/gpt-4o" }] })));

    const { added } = await runSetup({ baseUrl: "https://bifrost.example.com", apiKey: "virtual-key" });

    expect(added[0].info.settings).toEqual({
      baseURL: "https://bifrost.example.com/v1",
      apiKey: "virtual-key",
    });
  });

  it("passes contextSizeOverrides from plugin options through to the mapped models", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [{ id: "ollama/llama3.1" }] })));

    const { added } = await runSetup({ contextSizeOverrides: { ollama: 16384 } });

    expect(added[0].models[0].limit.context).toBe(16384);
  });

  describe("ZDR", () => {
    beforeEach(() => {
      process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
      process.env.BIFROST_API_KEY = "virtual-key";
    });

    function stubModels() {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [{ id: "openai/gpt-4o" }] }));
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    it("sends the header on discovery and inference when the zdr option is enabled", async () => {
      const fetchMock = stubModels();

      const fake = await runSetup({ zdr: true });

      expect(fetchMock.mock.calls[0][1].headers["x-bf-eh-zdr"]).toBe("true");
      expect(await fake.modelRequestHeaders()).toEqual({ "x-bf-eh-zdr": "true" });
    });

    it("sends no header by default", async () => {
      const fetchMock = stubModels();

      const fake = await runSetup();

      expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty("x-bf-eh-zdr");
      expect(await fake.modelRequestHeaders()).toEqual({});
    });

    it("adds the header per request rather than as a static provider setting", async () => {
      stubModels();

      const fake = await runSetup({ zdr: true });

      expect(fake.added[0].info.settings).not.toHaveProperty("headers");
    });

    it("scopes the request hook to the bifrost provider", async () => {
      stubModels();

      const fake = await runSetup();

      expect(fake.hooks).toHaveLength(1);
      expect(fake.hooks[0]).toMatchObject({ name: "model.request", options: { providerID: "bifrost" } });
    });

    it("turns the header on and off with /zdr without re-running setup", async () => {
      stubModels();
      const fake = await runSetup();

      const on = await fake.runZdr("on");
      expect(on).toMatchObject({ sessionID: "ses_1", resume: false });
      expect(on.text).toContain("ON");
      expect(await fake.modelRequestHeaders()).toEqual({ "x-bf-eh-zdr": "true" });

      const off = await fake.runZdr("off");
      expect(off.text).toContain("OFF");
      expect(await fake.modelRequestHeaders()).toEqual({});
    });

    it("toggles with a bare /zdr", async () => {
      stubModels();
      const fake = await runSetup();

      await fake.runZdr("");
      expect(await fake.modelRequestHeaders()).toEqual({ "x-bf-eh-zdr": "true" });
      await fake.runZdr("");
      expect(await fake.modelRequestHeaders()).toEqual({});
    });

    it("saves the /zdr choice so it outlives the config default", async () => {
      stubModels();
      const fake = await runSetup({ zdr: true });

      await fake.runZdr("off");

      expect(fake.store.get("zdr")).toBe(false);
      expect(await fake.modelRequestHeaders()).toEqual({});
    });

    it("uses a previously saved /zdr choice on the next load, including for discovery", async () => {
      const fetchMock = stubModels();

      const fake = await runSetup({ zdr: false }, { zdr: true });

      expect(fetchMock.mock.calls[0][1].headers["x-bf-eh-zdr"]).toBe("true");
      expect(await fake.modelRequestHeaders()).toEqual({ "x-bf-eh-zdr": "true" });
    });

    it("reports status without changing the setting", async () => {
      stubModels();
      const fake = await runSetup({ zdr: true });

      const status = await fake.runZdr("status");

      expect(status.text).toContain("ON");
      expect(fake.store.has("zdr")).toBe(false);
    });

    it("rejects an unknown argument without changing the setting", async () => {
      stubModels();
      const fake = await runSetup();

      const reply = await fake.runZdr("maybe");

      expect(reply.text).toContain("Usage");
      expect(fake.store.has("zdr")).toBe(false);
    });

    it("does not register /zdr when the provider isn't registered", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

      const fake = await runSetup({ zdr: true });

      expect(fake.commands).toHaveLength(0);
      expect(fake.hooks).toHaveLength(0);
    });
  });
});
