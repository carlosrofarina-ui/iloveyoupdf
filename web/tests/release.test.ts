import { describe, it, expect } from "vitest";
import { pickApk } from "@/lib/release";

const rel = (tag: string, names: string[], draft = false) => ({
  tag_name: tag, draft, assets: names.map((name) => ({ name, browser_download_url: `https://x/${tag}/${name}` })),
});

describe("pickApk", () => {
  it("takes the newest release with an APK", () => {
    expect(pickApk([rel("v2", ["notes.txt"]), rel("v1", ["app-release.APK"]), rel("v0", ["old.apk"])]))
      .toEqual({ url: "https://x/v1/app-release.APK", tag: "v1" });
  });
  it("ignores drafts", () => expect(pickApk([rel("v3", ["a.apk"], true)])).toBeNull());
  it("returns null with nothing to download", () => expect(pickApk([])).toBeNull());
});
