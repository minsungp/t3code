// Arca T: the only Arca routes the device token may be sent to.

/** The routes the app calls, by method. Checked on the final URL, after the network layer would
 *  normalise it, so an encoded `..` can't reach anything else with the device token. */
const ALLOWED: ReadonlyArray<readonly [string, RegExp]> = [
  ["GET", /^\/api\/arca\/(me|now|team|team\/meetings|team\/meetings\/[A-Za-z0-9-]+)$/],
  ["POST", /^\/api\/arca\/(chat|team\/tasks|team\/meetings)$/],
  ["PATCH", /^\/api\/arca\/team\/tasks\/[A-Za-z0-9-]+$/],
];

export function arcaRequestUrl(base: string, method: string, path: string): URL | null {
  let url: URL;
  try {
    url = new URL(path, base);
  } catch {
    return null;
  }
  if (url.origin !== new URL(base).origin || url.search !== "" || url.hash !== "") return null;
  return ALLOWED.some(([m, pattern]) => m === method && pattern.test(url.pathname)) ? url : null;
}
