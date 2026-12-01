import type { Plugin } from "@opencode/plugin";
import { ZDR_HEADER } from "./requestHeaders.js";
import { BifrostRpc, type ZdrState } from "./rpc.js";

/** Key under which the saved ZDR choice lives in the plugin's durable storage. */
export const ZDR_STORAGE_KEY = "zdr";

type ZdrStorage = Pick<Plugin.Context["storage"], "get" | "set">;

/**
 * The effective ZDR state: whatever `/zdr` last saved, or the `zdr` plugin option if it has never
 * been used. Read fresh each time rather than cached, so a toggle made through one opencode
 * location is seen by every other location sharing this plugin's storage.
 */
export async function getZdrState(storage: ZdrStorage, configDefault: boolean): Promise<ZdrState> {
  try {
    const stored = await storage.get(ZDR_STORAGE_KEY);
    if (typeof stored === "boolean") {
      return { enabled: stored, source: "saved" };
    }
  } catch (err) {
    console.error(`[bifrost] failed to read ZDR setting, using config default: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { enabled: configDefault, source: "config" };
}

export async function isZdrEnabled(storage: ZdrStorage, configDefault: boolean): Promise<boolean> {
  return (await getZdrState(storage, configDefault)).enabled;
}

/** Saves a ZDR choice; from then on it takes precedence over the `zdr` plugin option. */
export async function setZdrState(storage: ZdrStorage, enabled: boolean): Promise<ZdrState> {
  await storage.set(ZDR_STORAGE_KEY, enabled);
  return { enabled, source: "saved" };
}

/**
 * Wires the server side of ZDR: a per-request hook, scoped to the Bifrost provider, that adds the
 * header while ZDR is enabled, and the RPC methods the TUI's `/zdr` command uses to read and change
 * the setting. The command itself lives in the TUI part, because only the TUI can show its result
 * to the user without also sending it to the model.
 */
export async function registerZdr(ctx: Plugin.Context, providerID: string, configDefault: boolean): Promise<void> {
  await ctx.session.hook(
    "model.request",
    async (event) => {
      if (await isZdrEnabled(ctx.storage, configDefault)) {
        event.headers[ZDR_HEADER] = "true";
      }
    },
    { providerID },
  );

  const registration = await ctx.rpc.register(BifrostRpc, {
    zdrGet: async () => getZdrState(ctx.storage, configDefault),
    zdrSet: async (input) => {
      const { enabled } = input as { enabled: boolean };
      const state = await setZdrState(ctx.storage, enabled);
      // Lets every open TUI update its footer indicator, not just the one that ran `/zdr`.
      await registration.events.emit("zdrChanged", { ...state }).catch((err: unknown) => {
        console.error(`[bifrost] failed to announce ZDR change: ${err instanceof Error ? err.message : String(err)}`);
      });
      return state;
    },
  });
}
