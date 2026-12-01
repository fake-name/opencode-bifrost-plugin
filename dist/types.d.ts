export interface BifrostConnection {
    baseUrl: string;
    apiKey: string;
}
export interface BifrostModelArchitecture {
    modality?: string;
    tokenizer?: string;
    instruct_type?: string;
    input_modalities?: string[];
    output_modalities?: string[];
}
export interface BifrostModel {
    id: string;
    name?: string;
    context_length?: number;
    max_input_tokens?: number;
    max_output_tokens?: number;
    architecture?: BifrostModelArchitecture;
    supported_parameters?: string[];
    reasoning?: {
        supported_efforts?: string[];
    };
}
export interface BifrostModelsResponse {
    data: BifrostModel[];
    next_page_token?: string;
}
/**
 * Options accepted via opencode.json's plugin array, e.g.
 * `"plugin": [["opencode-bifrost-plugin", { "contextSizeOverrides": { "ollama": 8192 } }]]`
 */
export interface BifrostPluginOptions {
    /**
     * Corrects context size when Bifrost (and the public datasheet fallback) don't report one.
     * Keys can be an exact model id (e.g. "ollama/llama3.1") or a provider prefix (e.g. "ollama").
     * Values are the model's max input tokens.
     */
    contextSizeOverrides?: Record<string, number>;
    /**
     * Sets whether a model accepts image input, overriding everything the plugin would otherwise
     * work out from Bifrost and the public datasheet. Keys can be an exact model id (e.g.
     * "ollama/gemma4:31b") or a provider prefix (e.g. "ollama"); an exact id wins over its prefix.
     * `true` lets opencode send images to the model, `false` stops it.
     */
    visionOverrides?: Record<string, boolean>;
    /**
     * Fallback for the Bifrost gateway's base URL, used only when `BIFROST_BASE_URL` isn't set.
     * Env vars remain the recommended way to configure this, since `opencode.json` is often
     * committed to source control.
     */
    baseUrl?: string;
    /** Also accept the spelling used by OpenCode's provider options. */
    baseURL?: string;
    /**
     * Fallback for the Bifrost virtual key, used only when `BIFROST_API_KEY` isn't set. Env vars
     * remain the recommended way to configure this, since `opencode.json` is often committed to
     * source control.
     */
    apiKey?: string;
    /**
     * When `true`, sends an `x-bf-eh-zdr: true` header with every request to Bifrost. This is only a
     * routing hint: it does not by itself guarantee zero data retention. Bifrost must have a routing
     * rule that matches on this header and sends the request to providers with a ZDR policy.
     *
     * On opencode v2 this is only the starting value: the `/zdr` command changes it at runtime, and
     * its choice is saved and takes precedence from then on.
     */
    zdr?: boolean;
}
