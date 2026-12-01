/**
 * The test servers (playwright.config.ts): full headers, none, and the
 * consuming site (E2E_CONSUMER, when set). Their ports come from E2E_PORT
 * (default 4310, and the next two), so that runs in several checkouts at
 * once do not share servers.
 */
const port = Number(process.env["E2E_PORT"] ?? 4310);

export const FULL = `http://127.0.0.1:${port}`;
export const NONE = `http://127.0.0.1:${port + 1}`;
export const SITE = `http://127.0.0.1:${port + 2}`;
export const PORTS = { full: port, none: port + 1, site: port + 2 };
