---
audience: sites
kind: feature
---

A fenced block can carry marked lines and words (`{2} ins={3} "name"`), and `code-playgrounds/remark`, `/rehype` and `/markdown-it` turn `playground` fences into playgrounds with one notation (`docs/fences.md`); `/vite` serves and copies the built directory, `code-playgrounds/static` renders a playground and its outputs as HTML on any server, and `astro/Playground.astro` does it in an Astro page. A fence's `label` is now trimmed, and only `id`, `depends-on`, `argv`, `title`, `label` and `tabs` reach the element.
