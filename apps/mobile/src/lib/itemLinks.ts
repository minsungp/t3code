/**
 * Arca item links: `https://link.heyarca.app/t/thread/<env>/<thread>` and `arcat://t/thread/...`.
 * Only ids travel. Companion's `arca://t/<kind>/<id>` is another app's; anything not exactly this
 * shape is refused and left to the app's existing link handling (pairing, threads, settings).
 */

export const ITEM_LINK_HOST = "link.heyarca.app";
export const ITEM_LINK_ORIGIN = `https://${ITEM_LINK_HOST}`;
export const ITEM_LINK_KINDS = ["thread"] as const;
export type ItemLinkKind = (typeof ITEM_LINK_KINDS)[number];

export interface ItemLink {
  readonly kind: ItemLinkKind;
  readonly environmentId: string;
  readonly threadId: string;
}

/** Custom schemes the production, preview and development builds register. */
export const ITEM_LINK_APP_SCHEMES = ["arcat", "arcat-preview", "arcat-dev"] as const;
export type ItemLinkScheme = (typeof ITEM_LINK_APP_SCHEMES)[number];

const MAX_ID_LENGTH = 128;
/**
 * Ids this app's server mints: UUIDs and imported-thread ids (`thread:import:<hex>`).
 * Letters, digits, `.`, `_`, `:` and `-`; never `/`, `%`, `?`, `#`, spaces or non-ASCII.
 */
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export function isValidItemLinkId(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    ID_PATTERN.test(value) &&
    !value.includes("..")
  );
}

function fromSegments(segments: ReadonlyArray<string>): ItemLink | null {
  if (segments.length !== 4 || segments[0] !== "t") return null;
  const [, kind, environmentId, threadId] = segments as [string, string, string, string];
  if (!(ITEM_LINK_KINDS as ReadonlyArray<string>).includes(kind)) return null;
  if (!isValidItemLinkId(environmentId) || !isValidItemLinkId(threadId)) return null;
  return { kind: kind as ItemLinkKind, environmentId, threadId };
}

/** Splits `scheme://authority/path`; no query, fragment, user info, escapes or backslashes. */
function splitURL(url: string) {
  if (typeof url !== "string" || url.length > 512) return null;
  // Raw checks first: a URL parser would quietly normalise `..`, `%2F`, `\` and case.
  if (/[\s\\%?#@]/.test(url)) return null;
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)?$/.exec(url);
  if (!match) return null;
  return { scheme: match[1]!, authority: match[2]!, path: match[3] ?? "" };
}

/**
 * The item a URL points at, or null when it is not a well-formed item link. Never throws.
 * Accepts `https://link.heyarca.app/t/thread/<env>/<thread>` (no port, user info, query or
 * fragment) and `arcat://t/thread/<env>/<thread>` (and the preview/dev schemes).
 */
export function parseItemLink(url: string): ItemLink | null {
  const parts = splitURL(url);
  if (!parts) return null;
  if (parts.scheme === "https") {
    if (parts.authority !== ITEM_LINK_HOST) return null;
    return fromSegments(parts.path.split("/").slice(1));
  }
  if ((ITEM_LINK_APP_SCHEMES as ReadonlyArray<string>).includes(parts.scheme)) {
    // In `arcat://t/thread/e/x` the URL authority is the first path segment.
    return fromSegments([parts.authority, ...parts.path.split("/").slice(1)]);
  }
  return null;
}

export function itemLinkURL(link: ItemLink, scheme: ItemLinkScheme | "https" = "https"): string {
  if (!isValidItemLinkId(link.environmentId) || !isValidItemLinkId(link.threadId)) {
    throw new Error("Item link ids must be plain ids.");
  }
  const path = `t/${link.kind}/${link.environmentId}/${link.threadId}`;
  return scheme === "https" ? `${ITEM_LINK_ORIGIN}/${path}` : `${scheme}://${path}`;
}

/** Route param that marks a Thread route opened from an item link. */
export const ITEM_LINK_ROUTE_PARAM = "via";
export const ITEM_LINK_ROUTE_VALUE = "link";

/**
 * React Navigation hands `getStateFromPath` the path after a matched prefix (`t/thread/e/x`,
 * with or without a leading slash). Returns the app's own Thread path for a valid item link,
 * marked so a missing thread shows "unavailable" instead of opening a new draft; null otherwise.
 * An invalid `t/...` path is left alone and lands on the existing NotFound route.
 */
export function itemLinkAppPath(path: string): string | null {
  if (/[\s\\%?#@]/.test(path)) return null;
  const link = fromSegments(path.replace(/^\/+/, "").split("/"));
  if (!link) return null;
  return `threads/${link.environmentId}/${link.threadId}?${ITEM_LINK_ROUTE_PARAM}=${ITEM_LINK_ROUTE_VALUE}`;
}

export function isItemLinkRoute(params: object | undefined): boolean {
  return (
    (params as Readonly<Record<string, unknown>> | undefined)?.[ITEM_LINK_ROUTE_PARAM] ===
    ITEM_LINK_ROUTE_VALUE
  );
}
