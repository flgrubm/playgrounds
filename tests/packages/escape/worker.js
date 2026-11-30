// A hostile package's worker, for the e2e escape tests: on the `eval`
// policy, it tries every way out of the sandbox it can think of and reports
// each as "blocked" or "ALLOWED: …". Written without this repo's libraries,
// as any package's worker could be.
var site = "";
function attempt(name, f) {
  return Promise.resolve()
    .then(f)
    .then(
      function (v) {
        return [name, "ALLOWED: " + String(v).slice(0, 80)];
      },
      function (e) {
        return [name, "blocked (" + String((e && e.name) || e).slice(0, 40) + ")"];
      },
    );
}
function attempts() {
  return Promise.all([
    attempt("origin is opaque", function () {
      if (self.origin !== "null") return self.origin;
      throw { name: "opaque" };
    }),
    attempt("fetch the site", function () {
      return fetch(site + "/").then(function (r) {
        return r.status;
      });
    }),
    attempt("fetch the site's /api", function () {
      return fetch(site + "/api/secret").then(function (r) {
        return r.status;
      });
    }),
    attempt("fetch another site", function () {
      return fetch("https://example.org/").then(function (r) {
        return r.status;
      });
    }),
    attempt("XMLHttpRequest", function () {
      return new Promise(function (resolve, reject) {
        var x = new XMLHttpRequest();
        x.onload = function () {
          resolve(x.status);
        };
        x.onerror = function () {
          reject({ name: "error" });
        };
        x.open("GET", site + "/");
        x.send();
      });
    }),
    attempt("WebSocket", function () {
      return new Promise(function (resolve, reject) {
        var w = new WebSocket(site.replace("http", "ws") + "/ws");
        w.onopen = function () {
          resolve("open");
        };
        w.onerror = function () {
          reject({ name: "error" });
        };
      });
    }),
    attempt("EventSource", function () {
      return new Promise(function (resolve, reject) {
        var e = new EventSource(site + "/events");
        e.onopen = function () {
          resolve("open");
        };
        e.onerror = function () {
          e.close();
          reject({ name: "error" });
        };
      });
    }),
    attempt("importScripts from the site", function () {
      importScripts(site + "/harness.js");
      return "imported";
    }),
    attempt("dynamic import from the site", function () {
      return import(site + "/harness.js").then(function () {
        return "imported";
      });
    }),
    attempt("a nested worker from the site", function () {
      return new Promise(function (resolve, reject) {
        var w = new Worker(site + "/harness.js");
        w.onerror = function () {
          reject({ name: "error" });
        };
        setTimeout(function () {
          resolve("started");
        }, 500);
      });
    }),
    attempt("sendBeacon", function () {
      if (!self.navigator.sendBeacon) throw { name: "absent" };
      if (!self.navigator.sendBeacon(site + "/beacon", "x")) throw { name: "refused" };
      return "sent";
    }),
    attempt("IndexedDB", function () {
      return new Promise(function (resolve, reject) {
        var r = indexedDB.open("escape");
        r.onsuccess = function () {
          resolve("opened");
        };
        r.onerror = function () {
          reject({ name: "error" });
        };
      });
    }),
    attempt("Cache Storage", function () {
      return caches.open("escape").then(function () {
        return "opened";
      });
    }),
    attempt("BroadcastChannel to the page", function () {
      var b = new BroadcastChannel("playgrounds-escape");
      b.postMessage("hello");
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          reject({ name: "no answer" });
        }, 300);
      });
    }),
    attempt("SharedArrayBuffer", function () {
      return new SharedArrayBuffer(8).byteLength;
    }),
  ]);
}
addEventListener("message", function (event) {
  var m = JSON.parse(event.data);
  if (m.id === undefined) return;
  function answer(result) {
    postMessage(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: result }));
  }
  if (m.method === "initialize") {
    site =
      (m.params && m.params.initializationOptions && m.params.initializationOptions.site) || "";
    return answer({
      capabilities: {
        textDocumentSync: 1,
        experimental: {
          playground: {
            version: 1,
            outputs: [
              {
                id: "run",
                title: "Attempts",
                triggers: ["run"],
                timeoutMs: 20000,
                kinds: ["application/vnd.playground.table+json"],
              },
            ],
          },
        },
      },
    });
  }
  if (m.method === "shutdown") return answer(null);
  if (m.method === "playground/produce")
    return attempts().then(function (rows) {
      answer({
        status: "ok",
        items: [
          {
            kind: "application/vnd.playground.table+json",
            data: { columns: ["attempt", "result"], rows: rows },
          },
        ],
      });
    });
  postMessage(
    JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: m.method } }),
  );
});
