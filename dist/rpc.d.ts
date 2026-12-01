export interface ZdrState {
    readonly enabled: boolean;
    readonly source: "saved" | "config";
}
/**
 * Contract between the server part (which owns the saved ZDR setting and adds the header to
 * requests) and the TUI part (which provides `/zdr`, its toast, and the footer indicator).
 */
export declare const BifrostRpc: {
    readonly id: "bifrost";
    readonly methods: {
        readonly zdrGet: {
            readonly input: {
                readonly type: "object";
                readonly properties: {};
                readonly additionalProperties: false;
            };
            readonly output: {
                readonly type: "object";
                readonly properties: {
                    readonly enabled: {
                        readonly type: "boolean";
                    };
                    /** `saved` once `/zdr` has been used; `config` while the `zdr` plugin option still applies. */
                    readonly source: {
                        readonly type: "string";
                        readonly enum: readonly ["saved", "config"];
                    };
                };
                readonly required: readonly ["enabled", "source"];
                readonly additionalProperties: false;
            };
        };
        readonly zdrSet: {
            readonly input: {
                readonly type: "object";
                readonly properties: {
                    readonly enabled: {
                        readonly type: "boolean";
                    };
                };
                readonly required: readonly ["enabled"];
                readonly additionalProperties: false;
            };
            readonly output: {
                readonly type: "object";
                readonly properties: {
                    readonly enabled: {
                        readonly type: "boolean";
                    };
                    /** `saved` once `/zdr` has been used; `config` while the `zdr` plugin option still applies. */
                    readonly source: {
                        readonly type: "string";
                        readonly enum: readonly ["saved", "config"];
                    };
                };
                readonly required: readonly ["enabled", "source"];
                readonly additionalProperties: false;
            };
        };
    };
    readonly events: {
        readonly zdrChanged: {
            readonly schema: {
                readonly type: "object";
                readonly properties: {
                    readonly enabled: {
                        readonly type: "boolean";
                    };
                    /** `saved` once `/zdr` has been used; `config` while the `zdr` plugin option still applies. */
                    readonly source: {
                        readonly type: "string";
                        readonly enum: readonly ["saved", "config"];
                    };
                };
                readonly required: readonly ["enabled", "source"];
                readonly additionalProperties: false;
            };
        };
    };
};
