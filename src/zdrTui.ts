import { ZDR_HEADER } from "./requestHeaders.js";
import type { ZdrState } from "./rpc.js";

/** The slash command the TUI part registers. */
export const ZDR_COMMAND = "zdr";

export type ZdrAction = "on" | "off" | "toggle" | "status";

/** The two RPC calls `/zdr` needs, so its logic can run (and be tested) without a real TUI. */
export interface ZdrClient {
  zdrGet(input: Record<string, never>): Promise<ZdrState>;
  zdrSet(input: { enabled: boolean }): Promise<ZdrState>;
}

export interface ZdrFeedback {
  readonly title: string;
  readonly message: string;
  readonly variant: "info" | "success" | "warning" | "error";
  /** The resulting state, when it is known. */
  readonly state?: ZdrState;
}

/**
 * Parses the `/zdr` command's argument. An empty argument toggles. Accepts the text either with or
 * without the leading command name, since what the TUI passes as "raw input" isn't documented.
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

/** Short label for the footer indicator. */
export function zdrFooterLabel(state: ZdrState | undefined): string {
  if (!state) return "";
  return state.enabled ? "ZDR on" : "ZDR off";
}

function describe(state: ZdrState): ZdrFeedback {
  return state.enabled
    ? {
        title: "Bifrost ZDR on",
        message:
          `Every Bifrost request now carries ${ZDR_HEADER}: true. ` +
          "This only has an effect if your Bifrost routing rules match on it.",
        variant: "success",
        state,
      }
    : {
        title: "Bifrost ZDR off",
        message: `${ZDR_HEADER} is not sent; Bifrost routes requests with its normal rules.`,
        variant: "info",
        state,
      };
}

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "type" in err && (err as { type: unknown }).type === "rpc.unavailable") {
    return "The Bifrost provider isn't active here (is BIFROST_BASE_URL / BIFROST_API_KEY set?).";
  }
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

/** Runs one `/zdr` invocation against the server part and returns what to show the user. */
export async function runZdrCommand(client: ZdrClient, text: string | undefined): Promise<ZdrFeedback> {
  const action = parseZdrAction(text);
  if (!action) {
    return {
      title: "Bifrost ZDR",
      message: "Usage: /zdr (toggle), /zdr on, /zdr off, /zdr status",
      variant: "warning",
    };
  }

  try {
    const current = await client.zdrGet({});
    if (action === "status") {
      return { ...describe(current), variant: "info" };
    }
    const enabled = action === "toggle" ? !current.enabled : action === "on";
    return describe(await client.zdrSet({ enabled }));
  } catch (err) {
    return { title: "Bifrost ZDR", message: `Couldn't change the ZDR setting: ${errorMessage(err)}`, variant: "error" };
  }
}
