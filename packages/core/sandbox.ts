/**
 * The page's side of the sandbox frame (docs/plan.md D5): opens a hidden
 * `<iframe sandbox="allow-scripts">` on a frame document, connects to it
 * over a MessagePort, and starts a package's workers in it. Every message
 * from the frame is checked (../frame/messages.ts) before anything reads it.
 *
 * `Launcher` is what the engine needs of it, so that the engine can be
 * tested without a browser.
 */
import { type FromFrame, fromFrame, listening } from "../frame/messages.ts";
import { is } from "../protocol/schema.ts";
import { type Channel, Listeners } from "./channel.ts";

export interface Launched {
  channel: Channel;
  /** Resolves when the worker's entry ran; rejects if it could not start (the variant is unavailable). */
  ready: Promise<void>;
  /** Called when the worker fails after it started. */
  onFailed(handler: (message: string) => void): void;
  /** What the worker tried to reach outside its files. */
  refused: readonly string[];
  stop(): void;
}

export interface Launcher {
  start(id: string, entry: string, module: boolean, files: Record<string, Blob>): Launched;
  close(): void;
}

export class FrameError extends Error {}

/** Opens a frame document and waits until it listens. */
export async function openFrame(
  url: string,
  options: { parent?: HTMLElement; timeoutMs?: number; loadGraceMs?: number } = {},
): Promise<Launcher> {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("title", "Playground sandbox");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.hidden = true;
  iframe.src = url;
  const parent = options.parent ?? document.body;

  const port = await new Promise<MessagePort>((resolve, reject) => {
    let grace: ReturnType<typeof setTimeout> | undefined;
    let answered = false;
    const fail = (message: string) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      clearTimeout(grace);
      iframe.remove();
      reject(new FrameError(message));
    };
    const timer = setTimeout(
      () => fail(`the sandbox frame did not answer (${url})`),
      options.timeoutMs ?? 30_000,
    );
    // A frame document says it listens while it loads. One that has loaded and
    // not said so was refused, most often by headers that forbid framing it (a
    // site's `frame-ancestors 'none'` reaching it): fail now, not after the
    // timeout, and say where to look.
    // Chromium fires `load` after the frame's message, Firefox and WebKit
    // before it: only a frame that has not answered by then is suspect.
    iframe.addEventListener("load", () => {
      if (answered) return;
      grace = setTimeout(
        () =>
          fail(
            `the sandbox frame was refused (${url}); its response must carry its own policy with frame-ancestors 'self', not the site's`,
          ),
        options.loadGraceMs ?? 3_000,
      );
    });
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow || !is(listening, event.data)) return;
      answered = true;
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      clearTimeout(grace);
      const channel = new MessageChannel();
      // The frame's origin is opaque, so "*" is the only target that reaches it.
      iframe.contentWindow?.postMessage({ type: "connect", protocol: 1 }, "*", [channel.port2]);
      resolve(channel.port1);
    };
    window.addEventListener("message", onMessage);
    parent.append(iframe);
  });

  const workers = new Map<
    string,
    {
      listeners: Listeners;
      started(): void;
      unavailable(message: string): void;
      failed(message: string): void;
      refused: string[];
    }
  >();

  port.onmessage = (event: MessageEvent) => {
    const data: unknown = event.data;
    if (!is(fromFrame, data)) return;
    const message = data as FromFrame;
    const worker = workers.get(message.worker);
    if (!worker) return;
    switch (message.type) {
      case "started":
        worker.started();
        break;
      case "unavailable":
        worker.unavailable(message.message);
        break;
      case "failed":
        worker.failed(message.message);
        break;
      case "message":
        worker.listeners.emit(message.message);
        break;
      case "refused":
        worker.refused.push(message.what);
        break;
    }
  };

  return {
    start(id, entry, module, files) {
      const listeners = new Listeners();
      const refused: string[] = [];
      const failedHandlers: ((message: string) => void)[] = [];
      let settle!: { resolve(): void; reject(e: Error): void };
      const ready = new Promise<void>((resolve, reject) => {
        settle = { resolve, reject };
      });
      ready.catch(() => {});
      workers.set(id, {
        listeners,
        refused,
        started: () => settle.resolve(),
        unavailable: (m) => settle.reject(new FrameError(m)),
        failed: (m) => {
          for (const h of failedHandlers) h(m);
        },
      });
      port.postMessage({ type: "start", worker: id, entry, module, files });
      return {
        channel: {
          send: (message) => port.postMessage({ type: "send", worker: id, message }),
          subscribe: listeners.add,
          unsubscribe: listeners.delete,
        },
        ready,
        refused,
        onFailed: (handler) => failedHandlers.push(handler),
        stop: () => {
          workers.delete(id);
          port.postMessage({ type: "stop", worker: id });
        },
      };
    },
    close() {
      workers.clear();
      port.close();
      iframe.remove();
    },
  };
}
