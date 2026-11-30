import { describe, expect, it } from "vitest";
import { slugifyModelId } from "../src/modelSlug.js";

describe("slugifyModelId", () => {
  it("returns the last path segment, lowercased", () => {
    expect(slugifyModelId("openrouter/moonshotai/kimi-k3")).toBe("kimi-k3");
    expect(slugifyModelId("opencode-go/kimi-k3")).toBe("kimi-k3");
  });

  it("passes through ids with no provider prefix", () => {
    expect(slugifyModelId("gpt-4o")).toBe("gpt-4o");
  });

  it("lowercases mixed-case ids", () => {
    expect(slugifyModelId("ollama/Llama3")).toBe("llama3");
  });

  it("treats dots and dashes as the same", () => {
    expect(slugifyModelId("openrouter/anthropic/claude-sonnet-5.5")).toBe(slugifyModelId("anthropic/claude-sonnet-5-5"));
  });

  it("drops trailing asterisks", () => {
    expect(slugifyModelId("adesso ai hub/claude-opus-5-5*")).toBe("claude-opus-5-5");
    expect(slugifyModelId("a/model**")).toBe("model");
  });
});
