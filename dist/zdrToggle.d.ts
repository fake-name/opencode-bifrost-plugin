import type { Plugin } from "@opencode/plugin";
import { type ZdrState } from "./rpc.js";
/** Key under which the saved ZDR choice lives in the plugin's durable storage. */
export declare const ZDR_STORAGE_KEY = "zdr";
type ZdrStorage = Pick<Plugin.Context["storage"], "get" | "set">;
/**
 * The effective ZDR state: whatever `/zdr` last saved, or the `zdr` plugin option if it has never
 * been used. Read fresh each time rather than cached, so a toggle made through one opencode
 * location is seen by every other location sharing this plugin's storage.
 */
export declare function getZdrState(storage: ZdrStorage, configDefault: boolean): Promise<ZdrState>;
export declare function isZdrEnabled(storage: ZdrStorage, configDefault: boolean): Promise<boolean>;
/** Saves a ZDR choice; from then on it takes precedence over the `zdr` plugin option. */
export declare function setZdrState(storage: ZdrStorage, enabled: boolean): Promise<ZdrState>;
/**
 * Wires the server side of ZDR: a per-request hook, scoped to the Bifrost provider, that adds the
 * header while ZDR is enabled, and the RPC methods the TUI's `/zdr` command uses to read and change
 * the setting. The command itself lives in the TUI part, because only the TUI can show its result
 * to the user without also sending it to the model.
 */
export declare function registerZdr(ctx: Plugin.Context, providerID: string, configDefault: boolean): Promise<void>;
export {};
