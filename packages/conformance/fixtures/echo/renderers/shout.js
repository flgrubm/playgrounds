// SPDX-License-Identifier: 0BSD
// The echo language's renderer for its own kind: the text, shouted. It runs
// in the renderer frame (docs/protocol.md §5.4), never on the page.
export function render(data, element, host) {
  const p = document.createElement("p");
  p.className = "shout";
  p.textContent = `${String(data.text).toUpperCase()}!`;
  p.style.color = host.tokens["--pg-accent"] ?? "inherit";
  element.append(p);
  host.resize();
}
