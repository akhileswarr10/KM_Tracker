import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { colors } from "@vkm/tokens";
import manifest from "@/app/manifest";

describe("PWA manifest, icons, and static-shell service worker", () => {
  it("manifest uses brand tokens, standalone display, /driver start_url, and existing PNG icons", () => {
    const m = manifest();
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/driver");
    expect(m.theme_color).toBe(colors.signboard);
    expect(m.background_color).toBe(colors.chalk);

    const icons = m.icons ?? [];
    expect(icons.length).toBeGreaterThanOrEqual(3);
    for (const icon of icons) {
      const rel = icon.src.replace(/^\//, "");
      const abs = resolve(__dirname, "../../public", rel);
      expect(existsSync(abs), `Missing icon ${abs}`).toBe(true);
      const bytes = readFileSync(abs);
      // PNG magic header: 89 50 4E 47
      expect(bytes.subarray(0, 4).toString("hex")).toBe("89504e47");
    }
  });

  it("service worker never caches API responses or non-GET requests and falls back to /offline on navigate", () => {
    const swPath = resolve(__dirname, "../../public/sw.js");
    const sw = readFileSync(swPath, "utf8");
    expect(sw).toContain('request.method !== "GET"');
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('request.mode === "navigate"');
    expect(sw).toContain('caches.match("/offline")');
  });
});
