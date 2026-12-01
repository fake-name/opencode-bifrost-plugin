import type { ZdrState } from "./rpc.js";
/** The slash command the TUI part registers. */
export declare const ZDR_COMMAND = "zdr";
export type ZdrAction = "on" | "off" | "toggle" | "status";
/** The two RPC calls `/zdr` needs, so its logic can run (and be tested) without a real TUI. */
export interface ZdrClient {
    zdrGet(input: Record<string, never>): Promise<ZdrState>;
    zdrSet(input: {
        enabled: boolean;
    }): Promise<ZdrState>;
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
export declare function parseZdrAction(text: string | undefined): ZdrAction | undefined;
/** Short label for the footer indicator. */
export declare function zdrFooterLabel(state: ZdrState | undefined): string;
/** Runs one `/zdr` invocation against the server part and returns what to show the user. */
export declare function runZdrCommand(client: ZdrClient, text: string | undefined): Promise<ZdrFeedback>;
