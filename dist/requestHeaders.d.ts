import type { BifrostPluginOptions } from "./types.js";
/**
 * Header sent on requests when ZDR routing is enabled. Bifrost doesn't act on it by itself - it
 * only becomes meaningful once a Bifrost routing rule matches on it and routes the request to
 * providers with a zero-data-retention policy. `x-bf-eh-` is Bifrost's prefix for custom headers.
 */
export declare const ZDR_HEADER = "x-bf-eh-zdr";
/** The extra headers to send for a given ZDR state. */
export declare function zdrHeaders(enabled: boolean): Record<string, string>;
/** Whether the `zdr` plugin option is enabled. Only a real `true` counts. */
export declare function zdrFromOptions(options?: BifrostPluginOptions): boolean;
/** Extra headers this plugin attaches to every Bifrost request (discovery and inference alike). */
export declare function getRequestHeaders(options?: BifrostPluginOptions): Record<string, string>;
