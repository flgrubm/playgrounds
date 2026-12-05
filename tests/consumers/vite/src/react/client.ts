import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { App } from "./App.ts";

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
// A mismatch between the server's HTML and the first render is reported here and in the console.
hydrateRoot(root, createElement(App), {
  onRecoverableError: (error) => console.error("recoverable:", error),
});
document.documentElement.setAttribute("data-hydrated", "");
