/// <reference types="astro/client" />

// What the playgrounds integration registers for `Playground.astro`.
declare module "virtual:paidia" {
  const config: { dir: string; base: string };
  export default config;
}
