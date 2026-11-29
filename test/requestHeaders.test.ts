import { describe, expect, it } from "vitest";
import { getRequestHeaders, ZDR_HEADER } from "../src/requestHeaders.js";

describe("getRequestHeaders", () => {
  it("sends no extra headers by default", () => {
    expect(getRequestHeaders()).toEqual({});
    expect(getRequestHeaders({})).toEqual({});
  });

  it("sends no extra headers when zdr is false", () => {
    expect(getRequestHeaders({ zdr: false })).toEqual({});
  });

  it("sends the ZDR header when zdr is true", () => {
    expect(ZDR_HEADER).toBe("x-bf-eh-zdr");
    expect(getRequestHeaders({ zdr: true })).toEqual({ "x-bf-eh-zdr": "true" });
  });

  it("ignores non-boolean zdr values from loosely typed config", () => {
    expect(getRequestHeaders({ zdr: "true" as unknown as boolean })).toEqual({});
  });
});
