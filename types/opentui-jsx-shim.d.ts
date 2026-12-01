// Type-check-only stand-in for @opentui/solid's JSX runtime. opencode supplies the real one when it
// compiles src/tui.tsx; this shim only lets `npm run typecheck:tui` check the non-JSX code there
// (the plugin API usage) without installing OpenTUI's native packages as dev dependencies.
declare module "@opentui/solid/jsx-runtime" {
  export namespace JSX {
    type Element = unknown;
    interface IntrinsicElements {
      [name: string]: Record<string, unknown>;
    }
    interface ElementChildrenAttribute {
      children: unknown;
    }
  }
  export function jsx(type: unknown, props: unknown): JSX.Element;
  export const jsxs: typeof jsx;
  export const Fragment: unknown;
}
