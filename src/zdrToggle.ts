import type { Plugin } from "@opencode/plugin";
import { ZDR_HEADER } from "./requestHeaders.js";

/** Key under which the `/zdr` command saves its choice in the plugin's durable storage. */
export const ZDR_STORAGE_KEY = "zdr";

export const ZDR_COMMAND = "zdr";

type ZdrStorage = Pick<Plugin.Context["storage"], "get" | "set">;

export type ZdrAction = "on" | "off" | "toggle" | "status";

/**
 * Parses the `/zdr` command's argument. An empty argument toggles. Accepts the text either with or
 * without the leading command name, since opencode's exact argument encoding isn't documented.
 */
export function parseZdrAction(text: string | undefined): ZdrAction | undefined {
  const words = (text ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words[0] === `/${ZDR_COMMAND}` || words[0] === ZDR_COMMAND) {
    words.shift();
  }
  if (words.length > 1) {
    return undefined;
  }
  switch (words[0]) {
    case undefined:
    case "toggle":
      return "toggle";
    case "on":
    case "enable":
    case "true":
      return "on";
    case "off":
    case "disable":
    case "false":
      return "off";
    case "status":
      return "status";
    default:
      return undefined;
  }
}

/**
 * The effective ZDR state: whatever `/zdr` last saved, or the `zdr` plugin option if it has never
 * been used. Read fresh each time rather than cached, so a toggle in one opencode location is seen
 * by every other location sharing this plugin's storage.
 */
export async function isZdrEnabled(storage: ZdrStorage, configDefault: boolean): Promise<boolean> {
  try {
    const stored = await storage.get(ZDR_STORAGE_KEY);
    return typeof stored === "boolean" ? stored : configDefault;
  } catch (err) {
    console.error(`[bifrost] failed to read ZDR setting, using config default: ${err instanceof Error ? err.message : String(err)}`);
    return configDefault;
  }
}

function describeState(enabled: boolean): string {
  return enabled
    ? `Bifrost ZDR routing is ON: every Bifrost request now carries \`${ZDR_HEADER}: true\`. ` +
        "This only has an effect if your Bifrost instance has routing rules that match on this header and route to providers with a ZDR policy."
    : `Bifrost ZDR routing is OFF: \`${ZDR_HEADER}\` is not sent, and Bifrost routes requests with its normal rules.`;
}

const USAGE = "Usage: `/zdr` (toggle), `/zdr on`, `/zdr off`, `/zdr status`.";

/**
 * Runs one `/zdr` invocation: applies the action, saves the result, and returns the message to show.
 * The setting is saved globally for this plugin (not per session) and survives restarts.
 */
export async function runZdrCommand(
  storage: ZdrStorage,
  configDefault: boolean,
  text: string | undefined,
): Promise<string> {
  const action = parseZdrAction(text);
  if (!action) {
    return `Unrecognised argument. ${USAGE}`;
  }

  const current = await isZdrEnabled(storage, configDefault);
  if (action === "status") {
    return describeState(current);
  }

  const next = action === "toggle" ? !current : action === "on";
  await storage.set(ZDR_STORAGE_KEY, next);
  return describeState(next);
}

/**
 * Adds the `/zdr` command and the per-request hook that sends the ZDR header to Bifrost while it is
 * enabled. The hook is scoped to the Bifrost provider so no other provider ever sees the header.
 */
export async function registerZdrToggle(ctx: Plugin.Context, providerID: string, configDefault: boolean): Promise<void> {
  await ctx.session.hook(
    "model.request",
    async (event) => {
      if (await isZdrEnabled(ctx.storage, configDefault)) {
        event.headers[ZDR_HEADER] = "true";
      }
    },
    { providerID },
  );

  await ctx.command.transform((editor) => {
    editor.add({
      name: ZDR_COMMAND,
      description: "Turn the Bifrost ZDR routing header on or off (on | off | status, empty toggles)",
      execute: async ({ sessionID, prompt }) => {
        let text: string;
        try {
          text = await runZdrCommand(ctx.storage, configDefault, prompt.text);
        } catch (err) {
          text = `Failed to change the Bifrost ZDR setting: ${err instanceof Error ? err.message : String(err)}`;
        }
        // `resume: false` posts the message without starting a model turn.
        await ctx.session.synthetic({ sessionID, text, resume: false });
      },
    });
  });
}
