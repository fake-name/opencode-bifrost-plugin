import type { Datasheet } from "./datasheet.js";
import { slugifyModelId } from "./modelSlug.js";
import type { BifrostModel } from "./types.js";

const DEFAULT_MAX_INPUT_TOKENS = 4096;

type Modality = "text" | "audio" | "image" | "video" | "pdf";

/** The subset of opencode's `provider.<id>.models.<id>` config shape this plugin populates. */
export interface ProviderModelConfig {
  name?: string;
  temperature?: boolean;
  reasoning?: boolean;
  variants?: Record<string, { reasoningEffort?: string; disabled?: boolean }>;
  tool_call?: boolean;
  attachment?: boolean;
  limit?: { context: number; output: number };
  modalities?: { input: Modality[]; output: Modality[] };
}

/**
 * What this plugin knows about one Bifrost model once its context size and capabilities have been
 * resolved, before it is formatted for a particular opencode plugin API. opencode v1 and v2
 * describe models with different shapes, so both formatters start from this.
 */
export interface ResolvedModel {
  id: string;
  name: string;
  maxInputTokens: number;
  maxOutputTokens: number;
  toolCall: boolean;
  imageInput: boolean;
  reasoningEfforts: string[];
}

const KNOWN_EFFORTS = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
const DEFAULT_EFFORTS = ["low", "medium", "high"];
const CLAUDE_55_EFFORTS = [...DEFAULT_EFFORTS, "xhigh", "max"];
const CLAUDE_55 = /(?:^|[./_-])claude-(?:opus|sonnet|haiku)-5[.-]5(?:-\d{8})?(?:-v\d+:\d+)?$/i;

const MANTLE_CLAUDE_ID = /^bedrock_mantle\/(?:[^/]+-)?anthropic\.(claude-[^/]+)$/i;
// Native models confirmed to accept images when discovery and the public registry have no data.
const MANTLE_VISION_MODELS = new Set([
  "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1",
]);

/** Keep the routing id intact; only inspect its underlying model suffix for missing metadata. */
export function reasoningEfforts(model: BifrostModel): string[] {
  const advertised = model.reasoning?.supported_efforts;
  if (Array.isArray(advertised)) {
    // An explicit list, including an empty one, wins over name-based inference.
    return [...new Set(advertised
      .filter((effort): effort is string => typeof effort === "string")
      .map((effort) => effort.trim().toLowerCase())
      .filter((effort) => KNOWN_EFFORTS.has(effort)))];
  }

  // Native ids and generated aliases such as:
  // bedrock_mantle/opus-project-name-anthropic.claude-opus-5-5
  // Limit inference to the known 5.5 triplet, not all Claude or all gateway models.
  if (CLAUDE_55.test(model.id)) return [...CLAUDE_55_EFFORTS];
  return model.supported_parameters?.includes("reasoning_effort") ? [...DEFAULT_EFFORTS] : [];
}

/** UI choices can differ from wire values: adaptive is a mode, not an effort. */
export function reasoningVariants(resolved: ResolvedModel): Record<string, { reasoningEffort?: string }> {
  const variants: Record<string, { reasoningEffort?: string }> = {};
  if (CLAUDE_55.test(resolved.id) && resolved.reasoningEfforts.length > 0) {
    // Claude 5.5 defaults to adaptive thinking. Leave effort to the upstream default.
    variants.adaptive = {};
    // Match Maki's minimal choice without sending an unsupported Claude effort.
    if (resolved.reasoningEfforts.includes("low") && !resolved.reasoningEfforts.includes("minimal")) {
      variants.minimal = { reasoningEffort: "low" };
    }
  }
  for (const effort of resolved.reasoningEfforts) variants[effort] = { reasoningEffort: effort };
  return variants;
}

type ContextSizeSource = "bifrost" | "sibling" | "datasheet" | "override" | "default";
type ResolvedContextSize =
  | { maxInputTokens: number; source: "sibling"; sourceFamily: string }
  | { maxInputTokens: number; source: Exclude<ContextSizeSource, "sibling"> };

interface SiblingContextEntry {
  maxInputTokens: number;
  family: string;
}

export function modelFamily(modelId: string): string {
  return modelId.includes("/") ? modelId.split("/")[0] : modelId;
}

/**
 * Display names for Bifrost's built-in provider prefixes, as listed in its supported-providers docs
 * (https://docs.getbifrost.ai/providers/supported-providers/overview). Unknown prefixes, such as
 * custom providers, are shown as they appear in the id.
 */
const PROVIDER_LABELS = new Map<string, string>([
  ["anthropic", "Anthropic"],
  ["azure", "Azure"],
  ["bedrock", "Bedrock"],
  ["bedrock_mantle", "Bedrock Mantle"],
  ["byteplus", "BytePlus"],
  ["cerebras", "Cerebras"],
  ["cloudflare", "Cloudflare"],
  ["cohere", "Cohere"],
  ["databricks", "Databricks"],
  ["deepseek", "DeepSeek"],
  ["elevenlabs", "Elevenlabs"],
  ["fireworks", "Fireworks"],
  ["gemini", "Gemini"],
  ["github-copilot", "GitHub Copilot"],
  ["groq", "Groq"],
  ["huggingface", "Hugging Face"],
  ["minimax", "MiniMax"],
  ["mistral", "Mistral"],
  ["nebius", "Nebius"],
  ["ollama", "Ollama"],
  ["openai", "OpenAI"],
  ["opencode-go", "OpenCode Go"],
  ["openrouter", "OpenRouter"],
  ["parasail", "Parasail"],
  ["perplexity", "Perplexity"],
  ["replicate", "Replicate"],
  ["runware", "Runware"],
  ["runway", "Runway"],
  ["sagemaker", "SageMaker"],
  ["sarvam", "Sarvam AI"],
  ["sgl", "SGL"],
  ["typesafe", "TypeSafe"],
  ["vertex", "Vertex AI"],
  ["vllm", "vLLM"],
  ["wafer", "Wafer"],
  ["xai", "xAI"],
]);

/**
 * Builds the picker label `{ProviderName}: {ModelName}` from a Bifrost id, so the same model served
 * by different providers can be told apart, e.g. "openrouter/anthropic/claude-haiku-5.5" becomes
 * "OpenRouter: claude-haiku-5.5". The model name is the id's last segment, with its case kept.
 */
export function modelDisplayName(modelId: string): string {
  const slash = modelId.indexOf("/");
  if (slash === -1) {
    return modelId;
  }
  const provider = modelId.slice(0, slash);
  const modelName = modelId.slice(modelId.lastIndexOf("/") + 1);
  return `${PROVIDER_LABELS.get(provider) ?? provider}: ${modelName}`;
}

/** Maps each base model name to the best context size any provider in this fetch reported directly. */
export function buildSiblingContextIndex(models: readonly BifrostModel[]): Map<string, SiblingContextEntry> {
  const index = new Map<string, SiblingContextEntry>();
  for (const model of models) {
    const maxInputTokens = model.max_input_tokens ?? model.context_length;
    if (!maxInputTokens) {
      continue;
    }
    const slug = slugifyModelId(model.id);
    const existing = index.get(slug);
    if (!existing || maxInputTokens > existing.maxInputTokens) {
      index.set(slug, { maxInputTokens, family: modelFamily(model.id) });
    }
  }
  return index;
}

/**
 * Maps each base model name to whether a provider in this fetch says it accepts images. Bifrost
 * only reports `architecture.input_modalities` for some providers (e.g. its OpenRouter
 * passthrough), so this lets e.g. "anthropic/claude-sonnet-5" borrow what
 * "openrouter/anthropic/claude-sonnet-5" reports. Models without that metadata aren't indexed.
 */
export function buildSiblingVisionIndex(models: readonly BifrostModel[]): Map<string, boolean> {
  const index = new Map<string, boolean>();
  for (const model of models) {
    const inputModalities = model.architecture?.input_modalities;
    if (!inputModalities) {
      continue;
    }
    const slug = slugifyModelId(model.id);
    index.set(slug, (index.get(slug) ?? false) || inputModalities.includes("image"));
  }
  return index;
}

/** What `resolveModel` can draw on, besides the model itself and the datasheet, to decide on image input. */
export interface VisionSources {
  /** From `buildSiblingVisionIndex` over the same fetch. */
  sibling?: Map<string, boolean>;
  /** The `visionOverrides` plugin option, keyed by exact model id or provider prefix. */
  overrides?: Record<string, boolean>;
}

/**
 * Whether a model accepts image input: the user's override, else Bifrost's own metadata, else a
 * sibling provider's, else the public datasheet. Known Mantle models have an offline fallback.
 */
async function resolveImageInput(
  model: BifrostModel,
  family: string,
  vision: VisionSources,
  datasheet: Datasheet,
): Promise<boolean> {
  // Unlike context size, an override wins outright: it is also how a user turns vision *off* for a
  // model whose deployment can't take images even though the metadata says the model can.
  const override = vision.overrides?.[model.id] ?? vision.overrides?.[family];
  if (typeof override === "boolean") {
    return override;
  }
  const own = model.architecture?.input_modalities;
  if (own) {
    return own.includes("image");
  }
  // Mantle project aliases end in their native ID. Consult both catalog spellings
  // (anthropic.claude-… and claude-…) while keeping the full alias for requests.
  const nativeName = MANTLE_CLAUDE_ID.exec(model.id)?.[1];
  const nativeIds = nativeName ? [`anthropic.${nativeName}`, nativeName] : [];
  for (const id of [model.id, ...nativeIds]) {
    const sibling = vision.sibling?.get(slugifyModelId(id));
    if (sibling !== undefined) return sibling;
  }
  const registered = await datasheet.lookupVision(model.id, ...nativeIds);
  return registered ?? (nativeName !== undefined && MANTLE_VISION_MODELS.has(slugifyModelId(nativeName)));
}

async function resolveMaxInputTokens(
  model: BifrostModel,
  family: string,
  overrides: Record<string, number>,
  siblingContext: Map<string, SiblingContextEntry>,
  datasheet: Datasheet,
): Promise<ResolvedContextSize> {
  if (model.max_input_tokens) {
    return { maxInputTokens: model.max_input_tokens, source: "bifrost" };
  }
  if (model.context_length) {
    return { maxInputTokens: model.context_length, source: "bifrost" };
  }

  const sibling = siblingContext.get(slugifyModelId(model.id));
  if (sibling) {
    return { maxInputTokens: sibling.maxInputTokens, source: "sibling", sourceFamily: sibling.family };
  }

  const fromDatasheet = await datasheet.lookup(model.id);
  if (fromDatasheet) {
    return { maxInputTokens: fromDatasheet, source: "datasheet" };
  }

  const override = overrides[model.id] ?? overrides[family];
  if (override !== undefined) {
    return { maxInputTokens: override, source: "override" };
  }

  return { maxInputTokens: DEFAULT_MAX_INPUT_TOKENS, source: "default" };
}

/** Resolves one Bifrost model's context size and capabilities, independent of opencode's API version. */
export async function resolveModel(
  model: BifrostModel,
  overrides: Record<string, number>,
  siblingContext: Map<string, SiblingContextEntry>,
  datasheet: Datasheet,
  vision: VisionSources = {},
): Promise<ResolvedModel> {
  const family = modelFamily(model.id);
  const resolved = await resolveMaxInputTokens(model, family, overrides, siblingContext, datasheet);
  const maxInputTokens = resolved.maxInputTokens;

  // Bifrost only carries rich catalog metadata (supported_parameters, etc.) for some providers
  // (e.g. its OpenRouter passthrough). When it's simply absent, assume tool calling works rather
  // than hiding the model, since opencode's agent/edit tooling filters on this capability.
  const toolCall = model.supported_parameters
    ? model.supported_parameters.some((p) => p === "tools" || p === "tool_choice")
    : true;

  return {
    id: model.id,
    name: modelDisplayName(model.id),
    maxInputTokens,
    maxOutputTokens: model.max_output_tokens ?? Math.min(maxInputTokens, 4096),
    toolCall,
    imageInput: await resolveImageInput(model, family, vision, datasheet),
    reasoningEfforts: reasoningEfforts(model),
  };
}

/** Resolves every discovered Bifrost model, cross-referencing context sizes across providers. */
export async function resolveModels(
  models: readonly BifrostModel[],
  overrides: Record<string, number>,
  datasheet: Datasheet,
  visionOverrides: Record<string, boolean> = {},
): Promise<ResolvedModel[]> {
  const siblingContext = buildSiblingContextIndex(models);
  const vision: VisionSources = { sibling: buildSiblingVisionIndex(models), overrides: visionOverrides };
  return Promise.all(models.map((model) => resolveModel(model, overrides, siblingContext, datasheet, vision)));
}

/** Converts a single Bifrost model into opencode v1's provider-config model shape. */
export async function toProviderModel(
  model: BifrostModel,
  overrides: Record<string, number>,
  siblingContext: Map<string, SiblingContextEntry>,
  datasheet: Datasheet,
  vision: VisionSources = {},
): Promise<ProviderModelConfig> {
  return toProviderModelConfig(await resolveModel(model, overrides, siblingContext, datasheet, vision));
}

/** Formats a resolved model for opencode v1's `provider.<id>.models.<id>` config. */
export function toProviderModelConfig(resolved: ResolvedModel): ProviderModelConfig {
  const variants: NonNullable<ProviderModelConfig["variants"]> = reasoningVariants(resolved);
  // v1 merges these with its own low/medium/high variants. Disable any that
  // Bifrost explicitly omitted, so unsupported choices cannot reappear in the UI.
  if (resolved.reasoningEfforts.length > 0) {
    for (const effort of DEFAULT_EFFORTS) {
      if (!(effort in variants)) variants[effort] = { disabled: true };
    }
  }
  return {
    name: resolved.name,
    temperature: true,
    reasoning: resolved.reasoningEfforts.length > 0,
    variants,
    tool_call: resolved.toolCall,
    attachment: resolved.imageInput,
    limit: { context: resolved.maxInputTokens, output: resolved.maxOutputTokens },
    modalities: {
      input: resolved.imageInput ? ["text", "image"] : ["text"],
      output: ["text"] as Modality[],
    },
  };
}

/** Converts every discovered Bifrost model into opencode v1's `provider.bifrost.models` map. */
export async function toProviderModels(
  models: readonly BifrostModel[],
  overrides: Record<string, number>,
  datasheet: Datasheet,
  visionOverrides: Record<string, boolean> = {},
): Promise<Record<string, ProviderModelConfig>> {
  const resolved = await resolveModels(models, overrides, datasheet, visionOverrides);
  return Object.fromEntries(resolved.map((model) => [model.id, toProviderModelConfig(model)]));
}
