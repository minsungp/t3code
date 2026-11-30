import { describe, expect, it } from "vite-plus/test";

import { arcaRequestUrl } from "./arcaRoutes.ts";

const base = "https://arca-the-zone-bio.vercel.app";

describe("arcaRequestUrl", () => {
  it("allows the routes the app uses, by method", () => {
    expect(arcaRequestUrl(base, "GET", "/api/arca/team")?.href).toBe(`${base}/api/arca/team`);
    expect(arcaRequestUrl(base, "PATCH", "/api/arca/team/tasks/abc-123")).not.toBeNull();
    expect(arcaRequestUrl(base, "POST", "/api/arca/chat")).not.toBeNull();
  });

  it("refuses anything that would carry the token elsewhere", () => {
    expect(arcaRequestUrl(base, "DELETE", "/api/arca/team/tasks/abc")).toBeNull();
    expect(arcaRequestUrl(base, "GET", "/api/arca/team/%2e%2e/admin")).toBeNull();
    expect(arcaRequestUrl(base, "GET", "/api/arca/../brain/entries")).toBeNull();
    expect(arcaRequestUrl(base, "GET", "//evil.example/api/arca/team")).toBeNull();
    expect(arcaRequestUrl(base, "GET", "/api/arca/team?x=1")).toBeNull();
    expect(arcaRequestUrl(base, "POST", "/api/arca/team")).toBeNull();
  });
});
