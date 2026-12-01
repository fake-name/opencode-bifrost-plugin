import { Rpc } from "@opencode/plugin/rpc";
const ZdrStateSchema = {
    type: "object",
    properties: {
        enabled: { type: "boolean" },
        /** `saved` once `/zdr` has been used; `config` while the `zdr` plugin option still applies. */
        source: { type: "string", enum: ["saved", "config"] },
    },
    required: ["enabled", "source"],
    additionalProperties: false,
};
/**
 * Contract between the server part (which owns the saved ZDR setting and adds the header to
 * requests) and the TUI part (which provides `/zdr`, its toast, and the footer indicator).
 */
export const BifrostRpc = Rpc.define({
    id: "bifrost",
    methods: {
        zdrGet: {
            input: { type: "object", properties: {}, additionalProperties: false },
            output: ZdrStateSchema,
        },
        zdrSet: {
            input: {
                type: "object",
                properties: { enabled: { type: "boolean" } },
                required: ["enabled"],
                additionalProperties: false,
            },
            output: ZdrStateSchema,
        },
    },
    events: {
        zdrChanged: { schema: ZdrStateSchema },
    },
});
//# sourceMappingURL=rpc.js.map