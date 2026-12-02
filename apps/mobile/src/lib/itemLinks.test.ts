import { describe, expect, it } from "vite-plus/test";

import {
  isItemLinkRoute,
  isValidItemLinkId,
  itemLinkAppPath,
  itemLinkURL,
  parseItemLink,
} from "./itemLinks";

// Synthetic ids; this repository is public.
const ENV = "11111111-2222-4333-8444-555555555555";
const THREAD = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const link = { kind: "thread" as const, environmentId: ENV, threadId: THREAD };

describe("item links", () => {
  it.each(["https", "arcat", "arcat-preview", "arcat-dev"] as const)("round-trips %s", (scheme) => {
    expect(parseItemLink(itemLinkURL(link, scheme))).toEqual(link);
  });

  it("builds the documented forms", () => {
    expect(itemLinkURL(link)).toBe(`https://link.heyarca.app/t/thread/${ENV}/${THREAD}`);
    expect(itemLinkURL(link, "arcat")).toBe(`arcat://t/thread/${ENV}/${THREAD}`);
  });

  it("accepts imported-thread ids", () => {
    const imported = "thread:import:0123456789abcdef0123456789abcdef";
    expect(parseItemLink(`arcat://t/thread/${ENV}/${imported}`)?.threadId).toBe(imported);
  });

  it.each([
    `http://link.heyarca.app/t/thread/${ENV}/${THREAD}`,
    `https://link.heyarca.app.evil.com/t/thread/${ENV}/${THREAD}`,
    `https://evil.com/t/thread/${ENV}/${THREAD}`,
    `https://LINK.heyarca.app/t/thread/${ENV}/${THREAD}`,
    `https://link.heyarca.app:443/t/thread/${ENV}/${THREAD}`,
    `https://user@link.heyarca.app/t/thread/${ENV}/${THREAD}`,
    `arca://t/thread/${THREAD}`,
    `arca://t/thread/${ENV}/${THREAD}`,
    `arca-test://t/thread/${ENV}/${THREAD}`,
    `t3code://t/thread/${ENV}/${THREAD}`,
    `https://link.heyarca.app/t/thread/${THREAD}`,
    `https://link.heyarca.app/t/thread/${ENV}/${THREAD}/extra`,
    `https://link.heyarca.app/t/thread/${ENV}/${THREAD}/`,
    `https://link.heyarca.app/t/task/${ENV}/${THREAD}`,
    `https://link.heyarca.app/x/thread/${ENV}/${THREAD}`,
    `https://link.heyarca.app//t/thread/${ENV}/${THREAD}`,
    `https://link.heyarca.app/t/thread//${THREAD}`,
    `https://link.heyarca.app/t/thread/${ENV}/${THREAD}?x=1`,
    `https://link.heyarca.app/t/thread/${ENV}/${THREAD}#x`,
    `https://link.heyarca.app/t/thread/${ENV}/a%2Fb`,
    `https://link.heyarca.app/t/thread/${ENV}/..`,
    `https://link.heyarca.app/t/thread/${ENV}/.`,
    `https://link.heyarca.app/t/thread/${ENV}/a..b`,
    `https://link.heyarca.app/t/thread/${ENV}/a b`,
    `https://link.heyarca.app/t/thread/${ENV}/a\\b`,
    `https://link.heyarca.app/t/thread/${ENV}/스레드`,
    `https://link.heyarca.app/t/thread/${ENV}/${"a".repeat(129)}`,
    `arcat://T/thread/${ENV}/${THREAD}`,
    "arcat://pair?pairingUrl=http%3A%2F%2Fhost%3A1%2Fpair",
    `arcat://threads/${ENV}/${THREAD}`,
    "arcat://settings/usage",
    "",
    "not a url",
  ])("refuses %s", (url) => {
    expect(parseItemLink(url)).toBeNull();
  });

  it("validates ids", () => {
    expect(isValidItemLinkId("a".repeat(128))).toBe(true);
    expect(isValidItemLinkId("a".repeat(129))).toBe(false);
    expect(isValidItemLinkId("")).toBe(false);
    expect(isValidItemLinkId("-a")).toBe(false);
    expect(() => itemLinkURL({ ...link, threadId: "a/b" })).toThrow();
  });

  it("maps link paths to the existing Thread route", () => {
    expect(itemLinkAppPath(`t/thread/${ENV}/${THREAD}`)).toBe(`threads/${ENV}/${THREAD}?via=link`);
    expect(itemLinkAppPath(`/t/thread/${ENV}/${THREAD}`)).toBe(`threads/${ENV}/${THREAD}?via=link`);
    expect(itemLinkAppPath(`threads/${ENV}/${THREAD}`)).toBeNull();
    expect(itemLinkAppPath(`t/thread/${ENV}/a%2Fb`)).toBeNull();
    expect(itemLinkAppPath("pair?pairingUrl=x")).toBeNull();
    expect(itemLinkAppPath("settings/usage")).toBeNull();
  });

  it("marks only link-opened routes", () => {
    expect(isItemLinkRoute({ via: "link" })).toBe(true);
    expect(isItemLinkRoute({ via: "other" })).toBe(false);
    expect(isItemLinkRoute(undefined)).toBe(false);
  });
});
