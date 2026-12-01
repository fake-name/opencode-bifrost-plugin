/**
 * Normalizes a Bifrost model id down to its base model name, ignoring which provider serves it,
 * e.g. "openrouter/moonshotai/kimi-k3" and "opencode-go/kimi-k3" both slugify to "kimi-k3".
 * Used to cross-reference the same underlying model across providers/registries.
 *
 * Providers spell the same model differently, so "." and "-" are treated as the same character
 * ("claude-sonnet-5.5" vs "claude-sonnet-5-5") and trailing "*" markers are dropped.
 */
export function slugifyModelId(modelId) {
    const segments = modelId.split("/");
    return segments[segments.length - 1]
        .toLowerCase()
        .replace(/\*+$/, "")
        .replaceAll(".", "-");
}
//# sourceMappingURL=modelSlug.js.map