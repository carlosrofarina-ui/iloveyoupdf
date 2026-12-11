import { describe, it, expect } from "vitest";
import { pickApk } from "@/lib/release";

const rel = (tag: string, names: string[], draft = false) => ({
  tag_name: tag, draft, assets: names.map((name) => ({ name, browser_download_url: `https://x/${tag}/${name}` })),
});

describe("pickApk", () => {
  it("takes the newest release with an APK", () => {
    expect(pickApk([rel("v0.3.0-android", ["notes.txt"]), rel("v0.2.0-android", ["app.APK"]), rel("v0.1.0-android", ["old.apk"])]))
      .toEqual({ url: "https://x/v0.2.0-android/app.APK", tag: "v0.2.0-android" });
  });
  it("ignores drafts", () => expect(pickApk([rel("v3-android", ["a.apk"], true)])).toBeNull());
  it("ignores non-Android releases", () => expect(pickApk([rel("v1.0.0-web", ["x.apk"]), rel("v0.2.0-android", ["b.apk"])])?.tag).toBe("v0.2.0-android"));
  it("returns null with nothing to download", () => expect(pickApk([])).toBeNull());
});
