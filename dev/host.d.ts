// The tools app owns the preset transport. The SDK only passes it through.
// Do not include this development-only declaration in the SDK distribution.
declare module "*/toolCenter/tool-filter-presets" {
  export type FilterPresetTransport = (...args: never[]) => Promise<unknown>;
}
