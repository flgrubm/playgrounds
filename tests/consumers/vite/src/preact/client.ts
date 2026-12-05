import { h, hydrate } from "preact";
import { App } from "./App.ts";

const root = document.getElementById("root");
if (!root) throw new Error("no #root");
hydrate(h(App, null), root);
document.documentElement.setAttribute("data-hydrated", "");
