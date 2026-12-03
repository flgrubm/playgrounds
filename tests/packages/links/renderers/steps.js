// A renderer that links (docs/plan.md D53), for the browser tests: one row
// per line; hovering a row links its range, and a row the page links or
// marks gets a class. It first sends a malformed link through a patched
// port, as a hostile renderer could: the page must ignore it.
const sends = MessagePort.prototype.postMessage;
let first = true;
MessagePort.prototype.postMessage = function (message, ...rest) {
  if (first && message && message.type === "link") {
    first = false;
    sends.call(this, { type: "link", ranges: "not ranges" });
  }
  return sends.call(this, message, ...rest);
};

const before = (a, b) => a.line < b.line || (a.line === b.line && a.character <= b.character);
const overlaps = (a, b) => !before(b.end, a.start) && !before(a.end, b.start);

export function render(data, element, host) {
  const rows = data.rows.map((row) => {
    const div = document.createElement("div");
    div.className = "row";
    div.textContent = row.label;
    div.addEventListener("mouseenter", () => host.link([row.range]));
    div.addEventListener("mouseleave", () => host.link(null));
    element.append(div);
    return { div, range: row.range };
  });
  host.onLinks(({ linked, marked }) => {
    for (const { div, range } of rows) {
      div.classList.toggle("linked", linked.some((r) => overlaps(r, range)));
      div.classList.toggle("marked", marked.some((r) => overlaps(r, range)));
    }
  });
}
