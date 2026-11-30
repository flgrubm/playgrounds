/** The renderer frame document's script: the entry the build bundles and inlines (./build.ts). */
import { serveRenderer } from "./render.ts";

serveRenderer(window);
