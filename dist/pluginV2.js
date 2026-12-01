import { Provider } from "@opencode/plugin";
import { fetchModels } from "./bifrostClient.js";
import { getConnection } from "./connection.js";
import { Datasheet } from "./datasheet.js";
import { resolveModels } from "./modelMapping.js";
import { toModelInfo } from "./modelMappingV2.js";
import { zdrFromOptions, zdrHeaders } from "./requestHeaders.js";
import { isZdrEnabled, registerZdr } from "./zdrToggle.js";
const DISCOVERY_TIMEOUT_MS = 30_000;
export const PROVIDER_ID = "bifrost";
/**
 * opencode v2 ships its own OpenAI-compatible provider package rather than resolving `npm` entries
 * from config the way v1 did, so v2 registers the same gateway under this built-in id.
 */
export const PROVIDER_PACKAGE = "@opencode/ai/providers/openai-compatible";
/**
 * Registers Bifrost as an opencode v2 provider. v2 has no mutable global config object, so instead
 * of v1's `config` hook this contributes the provider and its models through `ctx.provider`.
 * Connection and options are read exactly as in v1 — `BIFROST_BASE_URL` / `BIFROST_API_KEY`,
 * falling back to the `baseUrl`/`apiKey` plugin options.
 *
 * Discovery runs once per plugin load. `ctx.provider.reload()` would replay the transform, but the
 * inventory it captured wouldn't change without re-fetching, so there is nothing to reload against.
 */
export function createBifrostSetup(datasheet = new Datasheet()) {
    return async (ctx) => {
        const options = ctx.options;
        const connection = getConnection(process.env, options);
        if (!connection) {
            // v2 has no context logger: let the host report setup errors without raw terminal output.
            throw new Error("[bifrost] not configured: set a valid HTTP(S) baseUrl (or baseURL) and apiKey in plugin options, or BIFROST_BASE_URL and BIFROST_API_KEY.");
        }
        // The `zdr` option is only the starting value; the TUI's `/zdr` can change it at runtime.
        const zdrDefault = zdrFromOptions(options);
        const headers = zdrHeaders(await isZdrEnabled(ctx.storage, zdrDefault));
        let models;
        try {
            models = await fetchModels(connection, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS), headers);
        }
        catch (err) {
            const message = (err instanceof Error ? err.message : String(err)).replaceAll(connection.apiKey, "[redacted]");
            throw new Error(`[bifrost] failed to discover models: ${message}`);
        }
        if (models.length === 0) {
            throw new Error("[bifrost] discovery returned no models; check the virtual key's model access in Bifrost.");
        }
        const resolved = await resolveModels(models, options?.contextSizeOverrides ?? {}, datasheet, options?.visionOverrides ?? {});
        const providerID = Provider.ID.make(PROVIDER_ID);
        const mapped = resolved.map((model) => toModelInfo(providerID, model));
        await ctx.provider.transform((editor) => {
            editor.add({
                info: {
                    ...Provider.Info.empty(providerID),
                    name: "Bifrost",
                    activation: "enabled",
                    package: PROVIDER_PACKAGE,
                    settings: {
                        baseURL: `${connection.baseUrl}/v1`,
                        apiKey: connection.apiKey,
                        // No static ZDR header here: it's added per request by the `model.request` hook so
                        // that `/zdr` takes effect immediately.
                    },
                },
                models: mapped,
            });
        });
        await registerZdr(ctx, PROVIDER_ID, zdrDefault);
    };
}
//# sourceMappingURL=pluginV2.js.map