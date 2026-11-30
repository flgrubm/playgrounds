// A check-only language for the browser tests: diagnostics, no outputs. Any
// line with "TODO" is flagged. Written without this repo's libraries.
function send(m) {
  postMessage(JSON.stringify(m));
}
function check(uri, text) {
  var lines = text.split("\n");
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    var at = lines[i].indexOf("TODO");
    if (at >= 0)
      out.push({ range: { start: { line: i, character: at }, end: { line: i, character: at + 4 } }, severity: 2, message: "unfinished" });
  }
  send({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri: uri, diagnostics: out } });
}
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.method === "textDocument/didOpen") return check(m.params.textDocument.uri, m.params.textDocument.text);
  if (m.method === "textDocument/didChange") return check(m.params.textDocument.uri, m.params.contentChanges[0].text);
  if (m.id === undefined) return;
  if (m.method === "initialize")
    return send({ jsonrpc: "2.0", id: m.id, result: { capabilities: { textDocumentSync: 1 }, serverInfo: { name: "checker" } } });
  if (m.method === "shutdown") return send({ jsonrpc: "2.0", id: m.id, result: null });
  send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } });
});
