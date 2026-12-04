// SPDX-License-Identifier: MIT OR Apache-2.0
/**
 * LSP's base protocol framing (`Content-Length: <bytes>\r\n\r\n<body>`), the
 * way a worker on a remote speaks JSON-RPC on stdin and stdout
 * (docs/protocol.md §3.2). No Node API: a worker in any host can use it.
 */

const encoder = new TextEncoder();
const HEADER_END = [13, 10, 13, 10];
/** A header block longer than this is not a header. */
const MAX_HEADER_BYTES = 1024;

/** Raised for bytes that are not valid framing, or a body over the size limit. */
export class FramingError extends Error {}

/** One message as a frame. */
export function encodeFrame(text: string): Uint8Array {
  const body = encoder.encode(text);
  const header = encoder.encode(`Content-Length: ${body.byteLength}\r\n\r\n`);
  const frame = new Uint8Array(header.byteLength + body.byteLength);
  frame.set(header);
  frame.set(body, header.byteLength);
  return frame;
}

/** Splits a byte stream into messages. Any error ends the stream: the bytes after it mean nothing. */
export class FrameDecoder {
  #buffer: Uint8Array = new Uint8Array(0);
  readonly #maxBytes: number;
  readonly #decoder = new TextDecoder("utf-8", { fatal: true });

  /** `maxBytes` is the largest body accepted. */
  constructor(maxBytes: number) {
    this.#maxBytes = maxBytes;
  }

  /** Bytes held back: the start of a frame that is not complete. */
  get pending(): number {
    return this.#buffer.byteLength;
  }

  /** The messages the chunk completes, in order. */
  push(chunk: Uint8Array): string[] {
    if (this.#buffer.byteLength === 0) this.#buffer = chunk;
    else {
      const joined = new Uint8Array(this.#buffer.byteLength + chunk.byteLength);
      joined.set(this.#buffer);
      joined.set(chunk, this.#buffer.byteLength);
      this.#buffer = joined;
    }
    const messages: string[] = [];
    for (;;) {
      const end = indexOfHeaderEnd(this.#buffer);
      if (end < 0) {
        if (this.#buffer.byteLength > MAX_HEADER_BYTES) throw new FramingError("no header end");
        return messages;
      }
      if (end > MAX_HEADER_BYTES) throw new FramingError("header too long");
      const header = new TextDecoder("latin1").decode(this.#buffer.subarray(0, end));
      const length = contentLength(header);
      if (length > this.#maxBytes) throw new FramingError(`a frame of ${length} bytes`);
      const bodyStart = end + HEADER_END.length;
      if (this.#buffer.byteLength < bodyStart + length) return messages;
      try {
        messages.push(this.#decoder.decode(this.#buffer.subarray(bodyStart, bodyStart + length)));
      } catch {
        throw new FramingError("a body that is not UTF-8");
      }
      this.#buffer = this.#buffer.subarray(bodyStart + length);
    }
  }
}

function indexOfHeaderEnd(bytes: Uint8Array): number {
  const limit = Math.min(bytes.byteLength, MAX_HEADER_BYTES + HEADER_END.length) - 3;
  for (let i = 0; i < limit; i++)
    if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10)
      return i;
  return -1;
}

function contentLength(header: string): number {
  let found: number | undefined;
  for (const line of header.split("\r\n")) {
    const match = /^content-length:[ \t]*(\d{1,12})[ \t]*$/i.exec(line);
    if (match) {
      if (found !== undefined) throw new FramingError("two Content-Length headers");
      found = Number(match[1]);
    } else if (!/^[A-Za-z][A-Za-z0-9-]*:/.test(line)) throw new FramingError("a malformed header");
  }
  if (found === undefined) throw new FramingError("no Content-Length header");
  return found;
}
