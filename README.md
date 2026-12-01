# Bifrost opencode Plugin

An [opencode](https://opencode.ai) plugin that registers a self-hosted [Bifrost](https://github.com/maximhq/bifrost) gateway as an LLM provider, with automatic model and context-window discovery from Bifrost's `/v1/models` endpoint — no per-model configuration required.

Works with both opencode v2 and opencode v1 from the same package.

## Setup

### Install this fork directly from Git

For OpenCode v1, replace the old model-discovery plugin with this entry in
`opencode.jsonc` (keep any other plugins you use):

```json
{
  "plugin": [
    [
      "opencode-bifrost-plugin@git+https://github.com/fake-name/opencode-bifrost-plugin.git",
      {
        "baseUrl": "http://localhost:8080",
        "apiKey": "your-bifrost-virtual-key"
      }
    ]
  ],
  "enabled_providers": ["bifrost"]
}
```

Use the gateway root for `baseUrl`, without `/v1`; the plugin appends that path.
The provider-style spelling `baseURL` and a trailing `/v1` are also accepted.
The plugin creates `provider.bifrost` itself, so remove the previous manual
Bifrost provider block. Connection values belong in the plugin options above
unless you use the environment variables described below.

This fork includes `dist` so Git installs work without lifecycle scripts or a
local TypeScript compiler. After editing source, run `npm run compile` and commit
the updated `dist` files along with the source changes.

The command is deliberately named `compile`: npm treats a script named `build`
as a reason to prepare Git dependencies, even with install scripts disabled.
That preparation step fails inside OpenCode 1.19.6 (`git dep preparation failed`).
Keeping the compiled files in Git and avoiding those preparation hooks lets
OpenCode install the plugin directly.

### Published package

1. Add the plugin to your `opencode.json`:

   ```json
   {
     "plugins": ["opencode-bifrost-plugin"]
   }
   ```

   On opencode v1 the key is `plugin` (singular) instead. opencode v2 normalizes a v1 `plugin` key for you, so an existing config keeps working.

2. Set your Bifrost connection via environment variables:

   ```sh
   export BIFROST_BASE_URL=https://bifrost.example.com
   export BIFROST_API_KEY=your-virtual-key
   ```

3. Start (or restart) opencode. Bifrost's models will appear under the `bifrost` provider.

### Why environment variables instead of `opencode auth login`?

Discovery has to run before opencode presents a model list, which is earlier than any credential the interactive auth flow stores becomes readable back to the plugin. On v1 the only hook early enough (`config`) could call `auth.set` but never `auth.get`; on v2 the provider inventory is contributed during plugin `setup`, before any integration connection for this gateway exists. Environment variables are therefore the recommended way for this plugin to discover models automatically. If neither `BIFROST_BASE_URL` nor `BIFROST_API_KEY` is set, the plugin does nothing and leaves your providers untouched.

### Alternative: `baseUrl`/`apiKey` plugin options

If you can't set environment variables for your opencode setup, you can instead pass `baseUrl` and `apiKey` as plugin options in `opencode.json`:

```json
{
  "plugins": [
    { "package": "opencode-bifrost-plugin", "options": { "baseUrl": "https://bifrost.example.com", "apiKey": "your-virtual-key" } }
  ]
}
```

On opencode v1, options use the array form instead:

```json
{
  "plugin": [
    ["opencode-bifrost-plugin", { "baseUrl": "https://bifrost.example.com", "apiKey": "your-virtual-key" }]
  ]
}
```

These are only used as a fallback for whichever of `BIFROST_BASE_URL`/`BIFROST_API_KEY` isn't set — env vars always take precedence. Prefer env vars when you can, since `opencode.json` is often committed to source control and a virtual key checked in there will end up in your repo's history.

### Discovery cadence

This plugin discovers models **once per plugin load** — v2 `setup`, v1 `config`. Restart opencode (or reload its config) to pick up newly added or removed Bifrost models.

Successful discovery is silent, including on repeated config loads. The plugin
does not write directly to stdout/stderr, which would disrupt OpenCode's terminal UI.
On v1, configuration and discovery failures go to OpenCode's logger under the
`bifrost` service; use `opencode models bifrost --print-logs` to inspect them.
On v2, these failures are reported to the host as plugin setup errors.

## Reasoning effort

Discovered models expose effort choices in both OpenCode v1 and v2. The plugin uses
Bifrost's `reasoning.supported_efforts` when provided, preserving its supported set
(including an explicit empty list).

When that metadata is missing, Claude Opus, Sonnet, and Haiku **5.5** expose
`low`, `medium`, `high`, `xhigh`, and `max`. Recognition uses the underlying model
suffix, so project aliases such as
`bedrock_mantle/opus-project-name-anthropic.claude-opus-5-5` work without per-alias
configuration. The full discovered ID remains the routing ID. Other models that
advertise `reasoning_effort` in `supported_parameters` get `low`, `medium`, and
`high`; otherwise reasoning is left disabled.

For these Claude 5.5 models, the picker also includes two convenience choices:

| Choice | Request behavior |
| --- | --- |
| `adaptive` | Adds no effort override; uses adaptive thinking at the upstream's default effort. |
| `minimal` | Sends `low`, Claude's lowest supported effort, matching Maki's mapping. |

`minimal` is added only when `low` is supported (unless the gateway explicitly
advertises native `minimal`). An explicit empty effort list adds no variants.
All five named Claude efforts still use adaptive thinking: effort guides how
often and how deeply the model thinks; it does not impose a fixed token budget.
`adaptive` does not remove effort overrides you configure elsewhere in OpenCode.

Effort choices send `reasoningEffort` through OpenCode's OpenAI-compatible adapter
(the HTTP field is `reasoning_effort`). The gateway still translates it for the
upstream provider. The plugin never sends `reasoning_effort: "adaptive"` or
legacy `thinking.type: "enabled"`/`budget_tokens` for these models.
See [Anthropic's effort documentation](https://platform.claude.com/docs/en/build-with-claude/effort)
and [Bedrock's adaptive thinking documentation](https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-adaptive-thinking.html).

## Context size resolution

Not every Bifrost provider reports `context_length`/`max_input_tokens` (its OpenRouter passthrough does; providers like Ollama, Cloudflare Workers AI, or custom OpenAI-compatible ones typically don't). When Bifrost doesn't know, the plugin tries, in order:

1. **Bifrost's own metadata** — used as-is when present.
2. **Cross-referencing other providers in the same Bifrost instance** — if the exact same model is also served by another configured provider that *does* report metadata (e.g. Moonshot's Kimi K3 via both OpenRouter and a second passthrough provider), that value is reused.
3. **Bifrost's public model registry** (`getbifrost.ai/datasheet`) — a best-effort lookup by base model name, cached locally on disk (location follows OS convention) and refreshed every 24h. For locally-hosted models it reports the model's architectural max, not necessarily what your server is actually configured to allow.
4. **A `contextSizeOverrides` plugin option** — your own correction, keyed by exact model id (e.g. `"ollama/llama3.1"`) or provider prefix (e.g. `"ollama"`), value in tokens.
5. **A conservative default** (4096) if none of the above resolve.

To set overrides, pass them as plugin options in `opencode.json`:

```json
{
  "plugins": [
    { "package": "opencode-bifrost-plugin", "options": { "contextSizeOverrides": { "ollama": 8192, "ollama/llama3.1": 16384 } } }
  ]
}
```

On opencode v1, use the array form (`["opencode-bifrost-plugin", { "contextSizeOverrides": { ... } }]`).

## Image input (vision)

opencode only sends image attachments to models it believes accept them, so the plugin has to say which do. Like context size, Bifrost only reports this (`architecture.input_modalities`) for some providers, so the plugin resolves it in this order:

1. **A `visionOverrides` plugin option**: `true` or `false`, keyed by exact model id (e.g. `"ollama/gemma4:31b"`) or provider prefix (e.g. `"ollama"`). An exact id wins over its prefix. Unlike `contextSizeOverrides`, this wins over everything below, so it can also turn vision off for a deployment that can't take images.
2. **Bifrost's own metadata**.
3. **Another provider in the same Bifrost instance** serving the same base model, e.g. `anthropic/claude-sonnet-5` borrows what `openrouter/anthropic/claude-sonnet-5` reports.
4. **Bifrost's public model registry**, via its `supports_vision` flag.
5. Bedrock Mantle's Claude Opus, Sonnet and Haiku 5.5 and Fable 5.1 accept images even when the registry is unavailable.
6. **Text-only** for other models when no source reports image support.

For a Mantle project alias such as `bedrock_mantle/opus-project-name-anthropic.claude-opus-5-5`, the plugin checks the alias, then `anthropic.claude-opus-5-5` and `claude-opus-5-5` when looking up image support. Requests to Bifrost use the full project alias.

Model names are matched case-insensitively, with `.` and `-` treated as the same and a trailing `*` ignored, so `claude-sonnet-5.5` and `claude-sonnet-5-5*` count as the same model. Names that differ in other ways, such as `gemma4:31b` versus `gemma-4-31b`, don't match; use `visionOverrides` for those:

```json
{
  "plugins": [
    { "package": "opencode-bifrost-plugin", "options": { "visionOverrides": { "ollama/gemma4:31b": true } } }
  ]
}
```

## Zero data retention (ZDR) routing

The plugin can send an `x-bf-eh-zdr: true` header with every request it makes to Bifrost. That covers both model discovery and every chat/inference request opencode sends through the `bifrost` provider. It's off by default.

> [!WARNING]
> **Enabling ZDR here does not guarantee zero data retention on its own.** The header is only a signal. Bifrost does nothing with it by default and will keep routing requests the way it always has. To get the guarantee, add routing rules in your Bifrost instance that match on the `x-bf-eh-zdr` header and send those requests only to providers or models with a ZDR policy that covers your use case. Decide what those rules should do when no ZDR-capable provider is available, such as rejecting the request instead of falling back. Check that the rules work before you rely on them.

### Turning it on in config

Set the `zdr` plugin option to `true`:

```json
{
  "plugins": [
    { "package": "opencode-bifrost-plugin", "options": { "zdr": true } }
  ]
}
```

On opencode v1, use the array form (`["opencode-bifrost-plugin", { "zdr": true }]`). On v1 this is the only way to change it, and a change needs a restart.

### Switching it at runtime with `/zdr` (opencode v2 terminal UI)

On opencode v2 the plugin adds a `/zdr` command to the terminal UI, so you can switch without editing config or restarting:

| Command | Effect |
| --- | --- |
| `/zdr` | Toggle |
| `/zdr on` | Send the header |
| `/zdr off` | Stop sending the header |
| `/zdr status` | Show the current state without changing it |

The change takes effect from the next request. Each command shows its result as a toast, and the prompt footer shows `ZDR on` or `ZDR off` at all times, so you can see the state at a glance. None of this is sent to the model. It's also in the command palette as "Bifrost: toggle ZDR routing".

The setting is **global, not per session**. It applies to every session and project using this plugin, and it is saved, so it survives restarts. Once you have used `/zdr`, its saved choice takes precedence over the `zdr` config option. The config option only sets the starting value until then.

Check the footer before relying on ZDR in a session. A `/zdr off` from earlier stays in effect until you turn it back on.

`/zdr` and the footer only exist in the terminal UI. Web and desktop clients still send the header according to the saved setting or the `zdr` config option, but can't change it.

## Development

```sh
npm install
npm run compile   # or: npm run watch
npm test
npm run typecheck:tui
```

`src/tui.tsx` is the opencode v2 terminal UI part. It's excluded from the main build and shipped as source, because opencode compiles a plugin's `.tsx` with its own Solid/OpenTUI toolchain. `npm run typecheck:tui` checks its plugin-API usage against a small JSX shim (`types/opentui-jsx-shim.d.ts`) rather than installing OpenTUI. The logic it calls lives in `src/zdrTui.ts`, which is built and unit-tested like the rest.

To try local changes against a real opencode install before publishing, run `npm run compile` and point `opencode.json` at this directory instead of the npm package name — `{ "plugins": ["/path/to/opencode-bifrost-plugin"] }` on v2, `{ "plugin": ["/path/to/opencode-bifrost-plugin"] }` on v1. See opencode's plugin docs ([v2](https://opencode.ai/v2/docs/plugins/), [v1](https://opencode.ai/docs/plugins/)).

### Supporting two opencode versions

`src/index.ts` default-exports one object carrying both server APIs: `setup()` (v2) and `server()` (v1). opencode v2 reads `id` + `setup` and ignores `server`; opencode v1 calls `server()` and uses the hooks it returns. The two share connection handling (`connection.ts`), discovery (`bifrostClient.ts`), and context-size resolution (`modelMapping.ts`), then diverge only in how a provider is described:

| | opencode v1 | opencode v2 |
| --- | --- | --- |
| Entry | `server()` → `config` hook | `setup(ctx)` |
| Registration | mutate `cfg.provider.bifrost` | `ctx.provider.transform(editor => editor.add(...))` |
| Provider package | `npm: "@ai-sdk/openai-compatible"` | `package: "@opencode/ai/providers/openai-compatible"` |
| Connection | `options: { baseURL, apiKey }` | `settings: { baseURL, apiKey }` |
| ZDR header | static `options.headers` | per request, via a `model.request` hook (so `/zdr` applies immediately) |
| UI | none | TUI part (`src/tui.tsx`, shipped as source) talks to the server part over RPC (`src/rpc.ts`) |
| Model shape | `tool_call` / `attachment` / `modalities` | `capabilities: { tools, input, output }` |

Releases are published to npm automatically on version tags — see [.github/PUBLISHING.md](.github/PUBLISHING.md) for the release process and one-time trusted-publishing bootstrap.

## See also

[vs-code-bifrost-provider](https://github.com/Yeti47/vs-code-bifrost-provider) — the same idea for VS Code Copilot Chat, if you use that instead of (or alongside) opencode.
