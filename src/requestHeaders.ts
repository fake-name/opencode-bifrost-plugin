import type { BifrostPluginOptions } from "./types.js";

/**
 * Header sent on requests when ZDR routing is enabled. Bifrost doesn't act on it by itself - it
 * only becomes meaningful once a Bifrost routing rule matches on it and routes the request to
 * providers with a zero-data-retention policy. `x-bf-eh-` is Bifrost's prefix for custom headers.
 */
export const ZDR_HEADER = "x-bf-eh-zdr";

/** The extra headers to send for a given ZDR state. */
export function zdrHeaders(enabled: boolean): Record<string, string> {
  return enabled ? { [ZDR_HEADER]: "true" } : {};
}

/** Whether the `zdr` plugin option is enabled. Only a real `true` counts. */
export function zdrFromOptions(options?: BifrostPluginOptions): boolean {
  return options?.zdr === true;
}

/** Extra headers this plugin attaches to every Bifrost request (discovery and inference alike). */
export function getRequestHeaders(options?: BifrostPluginOptions): Record<string, string> {
  return zdrHeaders(zdrFromOptions(options));
}
