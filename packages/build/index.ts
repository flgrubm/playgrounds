/**
 * `code-playgrounds/build`: what a site's own build calls (docs/plan.md D68),
 * Node only. The `playgrounds` command (./cli.ts) runs the same functions.
 *
 *   assemble(dir, source)       a package's manifest from its source spec
 *   assembleSite(options)       a playgrounds directory: blobs, index.json, headers.json
 *   verifySite(site, options)   a site that holds one, as its host serves it
 *   precomputeSite(site, …)     outputs computed at build time (D41)
 */
export { assemble, type ManifestSource } from "./assemble.ts";
export { precomputeSite } from "./precompute.ts";
export { assembleSite, type SiteOptions } from "./site.ts";
export { type Check, type Loaded, verifySite, type VerifyOptions } from "./verify.ts";
