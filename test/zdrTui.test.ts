import { describe, expect, it, vi } from "vitest";
import type { ZdrState } from "../src/rpc.js";
import { parseZdrAction, runZdrCommand, zdrFooterLabel, type ZdrClient } from "../src/zdrTui.js";

/** A stand-in for the server part, holding the ZDR state the RPC methods read and change. */
function fakeClient(initial: ZdrState = { enabled: false, source: "config" }) {
  let state = initial;
  const client = {
    zdrGet: vi.fn(async () => state),
    zdrSet: vi.fn(async ({ enabled }: { enabled: boolean }) => (state = { enabled, source: "saved" })),
  } satisfies ZdrClient;
  return { client, state: () => state };
}

describe("parseZdrAction", () => {
  it.each([
    ["", "toggle"],
    ["   ", "toggle"],
    ["toggle", "toggle"],
    ["on", "on"],
    ["ON", "on"],
    ["enable", "on"],
    ["off", "off"],
    ["disable", "off"],
    ["status", "status"],
    ["/zdr on", "on"],
    ["zdr off", "off"],
    ["/zdr", "toggle"],
  ])("parses %j as %s", (text, expected) => {
    expect(parseZdrAction(text)).toBe(expected);
  });

  it("treats a missing argument as toggle", () => {
    expect(parseZdrAction(undefined)).toBe("toggle");
  });

  it.each(["maybe", "on off", "1"])("rejects %j", (text) => {
    expect(parseZdrAction(text)).toBeUndefined();
  });
});

describe("runZdrCommand", () => {
  it("turns ZDR on and reminds that Bifrost routing rules are needed", async () => {
    const fake = fakeClient();

    const feedback = await runZdrCommand(fake.client, "on");

    expect(fake.state().enabled).toBe(true);
    expect(feedback).toMatchObject({ title: "Bifrost ZDR on", variant: "success", state: { enabled: true } });
    expect(feedback.message).toContain("x-bf-eh-zdr");
    expect(feedback.message).toContain("routing rules");
  });

  it("turns ZDR off", async () => {
    const fake = fakeClient({ enabled: true, source: "saved" });

    const feedback = await runZdrCommand(fake.client, "off");

    expect(fake.state().enabled).toBe(false);
    expect(feedback).toMatchObject({ title: "Bifrost ZDR off", state: { enabled: false } });
  });

  it("toggles with no argument", async () => {
    const fake = fakeClient();

    await runZdrCommand(fake.client, "");
    expect(fake.state().enabled).toBe(true);
    await runZdrCommand(fake.client, undefined);
    expect(fake.state().enabled).toBe(false);
  });

  it("reports status without changing anything", async () => {
    const fake = fakeClient({ enabled: true, source: "config" });

    const feedback = await runZdrCommand(fake.client, "status");

    expect(fake.client.zdrSet).not.toHaveBeenCalled();
    expect(feedback).toMatchObject({ title: "Bifrost ZDR on", variant: "info" });
  });

  it("shows usage for an unknown argument without calling the server", async () => {
    const fake = fakeClient();

    const feedback = await runZdrCommand(fake.client, "maybe");

    expect(fake.client.zdrGet).not.toHaveBeenCalled();
    expect(feedback).toMatchObject({ variant: "warning" });
    expect(feedback.message).toContain("Usage");
    expect(feedback.state).toBeUndefined();
  });

  it("explains when the Bifrost provider isn't active", async () => {
    const client: ZdrClient = {
      zdrGet: vi.fn().mockRejectedValue({ type: "rpc.unavailable", message: "unavailable" }),
      zdrSet: vi.fn(),
    };

    const feedback = await runZdrCommand(client, "on");

    expect(feedback.variant).toBe("error");
    expect(feedback.message).toContain("isn't active");
    expect(client.zdrSet).not.toHaveBeenCalled();
  });

  it("reports other failures with their message", async () => {
    const client: ZdrClient = {
      zdrGet: vi.fn().mockResolvedValue({ enabled: false, source: "config" }),
      zdrSet: vi.fn().mockRejectedValue(new Error("disk full")),
    };

    const feedback = await runZdrCommand(client, "on");

    expect(feedback).toMatchObject({ variant: "error" });
    expect(feedback.message).toContain("disk full");
  });
});

describe("zdrFooterLabel", () => {
  it("is empty until the state is known", () => {
    expect(zdrFooterLabel(undefined)).toBe("");
  });

  it("shows the current state", () => {
    expect(zdrFooterLabel({ enabled: true, source: "saved" })).toBe("ZDR on");
    expect(zdrFooterLabel({ enabled: false, source: "config" })).toBe("ZDR off");
  });
});
