/**
 * The two test servers (playwright.config.ts): full headers and none. Their
 * port comes from E2E_PORT (default 4310, and the next one), so that runs in
 * several checkouts at once do not share servers.
 */
const port = Number(process.env["E2E_PORT"] ?? 4310);

export const FULL = `http://127.0.0.1:${port}`;
export const NONE = `http://127.0.0.1:${port + 1}`;
export const PORTS = { full: port, none: port + 1 };
