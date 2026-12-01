import { ZDR_HEADER } from "./requestHeaders.js";
/** The slash command the TUI part registers. */
export const ZDR_COMMAND = "zdr";
/**
 * Parses the `/zdr` command's argument. An empty argument toggles. Accepts the text either with or
 * without the leading command name, since what the TUI passes as "raw input" isn't documented.
 */
export function parseZdrAction(text) {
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
export function zdrFooterLabel(state) {
    if (!state)
        return "";
    return state.enabled ? "ZDR on" : "ZDR off";
}
function describe(state) {
    return state.enabled
        ? {
            title: "Bifrost ZDR on",
            message: `Every Bifrost request now carries ${ZDR_HEADER}: true. ` +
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
function errorMessage(err) {
    if (err && typeof err === "object" && "type" in err && err.type === "rpc.unavailable") {
        return "The Bifrost provider isn't active here (is BIFROST_BASE_URL / BIFROST_API_KEY set?).";
    }
    if (err && typeof err === "object" && "message" in err)
        return String(err.message);
    return String(err);
}
/** Runs one `/zdr` invocation against the server part and returns what to show the user. */
export async function runZdrCommand(client, text) {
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
    }
    catch (err) {
        return { title: "Bifrost ZDR", message: `Couldn't change the ZDR setting: ${errorMessage(err)}`, variant: "error" };
    }
}
//# sourceMappingURL=zdrTui.js.map