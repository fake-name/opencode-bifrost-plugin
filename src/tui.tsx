/** @jsxImportSource @opentui/solid */
// opencode v2 TUI part. Shipped as source: opencode compiles `.tsx` plugin parts itself. Kept to
// wiring only; the logic lives in zdrTui.ts, which is compiled and unit-tested like the rest.
import { Plugin } from "@opencode/plugin/tui";
import { BifrostRpc } from "../dist/rpc.js";
import type { ZdrState } from "../dist/rpc.js";
import { runZdrCommand, zdrFooterLabel, ZDR_COMMAND } from "../dist/zdrTui.js";

export default Plugin.define({
  id: "bifrost.tui",
  async setup(context) {
    const rpc = context.client.rpc(BifrostRpc);
    const options = () => (context.location ? { location: { directory: context.location.directory } } : undefined);
    const client = {
      zdrGet: (input: Record<string, never>) => rpc.zdrGet(input, options()) as Promise<ZdrState>,
      zdrSet: (input: { enabled: boolean }) => rpc.zdrSet(input, options()) as Promise<ZdrState>,
    };

    const [zdr, setZdr] = context.storage.memory<{ state?: ZdrState }>("zdr", { initial: {} });
    const show = (state: ZdrState | undefined) => setZdr((draft) => void (draft.state = state));

    // Unknown until the server answers; the footer stays empty when the provider isn't active.
    client.zdrGet({}).then(show, () => show(undefined));
    const unsubscribe = rpc.events.on("zdrChanged", (event) => show(event.data as unknown as ZdrState));

    context.keymap.layer(() => ({
      commands: [
        {
          id: "bifrost.zdr",
          title: "Bifrost: toggle ZDR routing",
          description: "Turn the x-bf-eh-zdr routing header on or off (on | off | status, empty toggles)",
          group: "Bifrost",
          palette: true,
          slash: { name: ZDR_COMMAND, arguments: true },
          run: async (input) => {
            const feedback = await runZdrCommand(client, input);
            if (feedback.state) show(feedback.state);
            context.ui.toast.show({ title: feedback.title, message: feedback.message, variant: feedback.variant });
          },
        },
      ],
    }));

    const removeSlot = context.ui.slot({
      append: "prompt.footer.status",
      render: () => <text>{zdrFooterLabel(zdr.state)}</text>,
    });

    return () => {
      unsubscribe();
      removeSlot();
    };
  },
});
