import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { afterEach, expect, it, vi } from "vite-plus/test";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({ APP_VARIANT: process.env.APP_VARIANT }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  return (await import("./app.config.ts")).default;
}

it.each(["prod", ""])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

// Arca fork: the identifiers and schemes from ARCA-FORK-MOBILE.md. Only production carries the
// Arca item-link domain; T3's hosted domains are never claimed.
it.each([
  [undefined, "com.thezone.arca.t", "arcat"],
  ["development", "com.thezone.arca.t.dev", "arcat-dev"],
  ["preview", "com.thezone.arca.t.preview", "arcat-preview"],
  ["production", "com.thezone.arca.t", "arcat"],
])("keeps the Arca identifiers for APP_VARIANT=%j", async (value, identifier, scheme) => {
  const config = await loadConfig(value);
  expect(config.ios?.bundleIdentifier).toBe(identifier);
  expect(config.android?.package).toBe(identifier);
  expect(config.scheme).toBe(scheme);
  expect(config.ios?.appleTeamId).toBe("Q85V836Q45");
  const host = new URL(DEFAULT_HOSTED_APP_URL).host;
  expect(config.ios?.associatedDomains ?? []).not.toContain(`applinks:${host}`);
  expect(config.ios?.associatedDomains ?? []).toEqual(
    identifier === "com.thezone.arca.t" ? ["applinks:link.heyarca.app"] : [],
  );
});
