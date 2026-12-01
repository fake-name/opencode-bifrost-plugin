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
  const rpcHandlers: Record<string, (input: any, context?: any) => Promise<any>> = {};
  const emitted: { name: string; data: unknown }[] = [];
  const rpcRegister = vi.fn(async (_definition: unknown, handlers: typeof rpcHandlers) => {
    Object.assign(rpcHandlers, handlers);
    return { dispose: async () => {}, events: { emit: async (name: string, data: unknown) => void emitted.push({ name, data }) } };
  });
  const ctx = {
    options,
    provider: { transform },
    storage,
    session: { hook },
    rpc: { register: rpcRegister },
  } as unknown as Plugin.Context;

  /** Runs the registered `model.request` hooks the way opencode would, returning the headers sent. */
  async function modelRequestHeaders() {
    const event = { headers: {} as Record<string, string> };
    for (const registered of hooks.filter((h) => h.name === "model.request")) {
      await registered.callback(event);
    }
    return event.headers;
  }

  /** Calls one of the plugin's RPC methods the way the TUI part would. */
  async function callRpc(method: string, input: unknown = {}) {
    const handler = rpcHandlers[method];
    if (!handler) throw new Error(`RPC method ${method} was not registered`);
    return handler(input, { signal: new AbortController().signal });
  }

  return { ctx, added, transform, store, hooks, rpcRegister, emitted, modelRequestHeaders, callRpc };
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
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  originalBaseUrl = process.env.BIFROST_BASE_URL;
  originalApiKey = process.env.BIFROST_API_KEY;
});

afterEach(() => {
  for (const method of ["log", "warn", "error"] as const) {
    expect(console[method]).not.toHaveBeenCalled();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalBaseUrl === undefined) delete process.env.BIFROST_BASE_URL;
  else process.env.BIFROST_BASE_URL = originalBaseUrl;
  if (originalApiKey === undefined) delete process.env.BIFROST_API_KEY;
  else process.env.BIFROST_API_KEY = originalApiKey;
});

describe("BifrostPlugin v2 setup", () => {
  it("registers image input and thinking choices for Mantle Claude 5.5 project aliases without a datasheet", async () => {
    delete process.env.BIFROST_BASE_URL;
    delete process.env.BIFROST_API_KEY;
    const ids = ["opus", "sonnet", "haiku"].map((family) =>
      `bedrock_mantle/${family}-project-123-anthropic.claude-${family}-5-5`,
    );
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({
      data: ids.map((id) => ({ id, context_length: 1_000_000, max_output_tokens: 128_000 })),
    })).mockRejectedValue(new Error("datasheet unavailable")));

    const { added } = await runSetup({ baseUrl: "http://localhost:8080", apiKey: "test-virtual-key" });
    expect(added[0].models.map((model) => model.id)).toEqual(ids);
    for (const model of added[0].models) {
      expect(model.modelID).toBe(model.id);
      expect(model.capabilities.input).toEqual(["text", "image"]);
      expect(model.limit).toEqual({ context: 1_000_000, output: 128_000 });
      expect(model.variants).toEqual([
        { id: "adaptive", settings: {} },
        { id: "minimal", settings: { reasoningEffort: "low" } },
        ...["low", "medium", "high", "xhigh", "max"].map((effort) => ({
          id: effort, settings: { reasoningEffort: effort },
        })),
      ]);
    }
  });

  it("reports missing connection settings as a setup error", async () => {
    delete process.env.BIFROST_BASE_URL;
    delete process.env.BIFROST_API_KEY;
    vi.stubGlobal("fetch", vi.fn());

    await expect(runSetup()).rejects.toThrow("[bifrost] not configured:");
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

  it("reports discovery failures to the host as setup errors", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connection refused")));
    await expect(runSetup()).rejects.toThrow("[bifrost] failed to discover models: connection refused");
  });

  it("redacts the virtual key from setup errors", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("rejected virtual-key")));
    await expect(runSetup()).rejects.toThrow("[bifrost] failed to discover models: rejected [redacted]");
  });

  it("does not add a provider when Bifrost reports zero models", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

    await expect(runSetup()).rejects.toThrow("[bifrost] discovery returned no models;");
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

  it("passes visionOverrides from plugin options through to the mapped models", async () => {
    process.env.BIFROST_BASE_URL = "https://bifrost.example.com";
    process.env.BIFROST_API_KEY = "virtual-key";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [{ id: "ollama/gemma4:31b" }] })));

    const { added } = await runSetup({ visionOverrides: { ollama: true } });

    expect(added[0].models[0].capabilities.input).toEqual(["text", "image"]);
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

    it("turns the header on and off over RPC without re-running setup", async () => {
      stubModels();
      const fake = await runSetup();

      expect(await fake.callRpc("zdrSet", { enabled: true })).toEqual({ enabled: true, source: "saved" });
      expect(await fake.modelRequestHeaders()).toEqual({ "x-bf-eh-zdr": "true" });

      expect(await fake.callRpc("zdrSet", { enabled: false })).toEqual({ enabled: false, source: "saved" });
      expect(await fake.modelRequestHeaders()).toEqual({});
    });

    it("reports the config default until a choice is saved", async () => {
      stubModels();
      const fake = await runSetup({ zdr: true });

      expect(await fake.callRpc("zdrGet")).toEqual({ enabled: true, source: "config" });
      expect(fake.store.has("zdr")).toBe(false);
    });

    it("saves the choice so it outlives the config default", async () => {
      stubModels();
      const fake = await runSetup({ zdr: true });

      await fake.callRpc("zdrSet", { enabled: false });

      expect(fake.store.get("zdr")).toBe(false);
      expect(await fake.callRpc("zdrGet")).toEqual({ enabled: false, source: "saved" });
      expect(await fake.modelRequestHeaders()).toEqual({});
    });

    it("announces each change so every open TUI can update its footer", async () => {
      stubModels();
      const fake = await runSetup();

      await fake.callRpc("zdrSet", { enabled: true });

      expect(fake.emitted).toEqual([{ name: "zdrChanged", data: { enabled: true, source: "saved" } }]);
    });

    it("uses a previously saved choice on the next load, including for discovery", async () => {
      const fetchMock = stubModels();

      const fake = await runSetup({ zdr: false }, { zdr: true });

      expect(fetchMock.mock.calls[0][1].headers["x-bf-eh-zdr"]).toBe("true");
      expect(await fake.modelRequestHeaders()).toEqual({ "x-bf-eh-zdr": "true" });
    });

    it("registers neither the hook nor the RPC when the provider isn't registered", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [] })));

      const fake = fakeContext({ zdr: true });
      await expect(createBifrostSetup()(fake.ctx)).rejects.toThrow("discovery returned no models");

      expect(fake.rpcRegister).not.toHaveBeenCalled();
      expect(fake.hooks).toHaveLength(0);
    });
  });
});
