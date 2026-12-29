import { describe, expect, it } from "vitest";

import { nextAlphaTag } from "./next-alpha-tag.mjs";

describe("nextAlphaTag", () => {
  it("bumps patch from the highest stable semver tag and starts at alpha.1", () => {
    expect(nextAlphaTag(["v9", "v10.0.0"])).toBe("v10.0.1-alpha.1");
  });

  it("increments the alpha counter numerically rather than lexicographically", () => {
    const tags = [
      "v10.0.0",
      "v10.0.1-alpha.1",
      "v10.0.1-alpha.2",
      "v10.0.1-alpha.9",
      "v10.0.1-alpha.10",
    ];
    expect(nextAlphaTag(tags)).toBe("v10.0.1-alpha.11");
  });

  it("compares stable semver tags numerically across multi-digit components", () => {
    expect(nextAlphaTag(["v9.9.9", "v10.0.0"])).toBe("v10.0.1-alpha.1");
    expect(nextAlphaTag(["v10.2.0", "v10.10.0"])).toBe("v10.10.1-alpha.1");
    expect(nextAlphaTag(["v10.0.2", "v10.0.10"])).toBe("v10.0.11-alpha.1");
  });

  it("resets the alpha counter to 1 after a new stable patch, minor, or major release", () => {
    expect(nextAlphaTag(["v10.0.0", "v10.0.1-alpha.4", "v10.0.1"])).toBe("v10.0.2-alpha.1");
    expect(nextAlphaTag(["v10.0.0", "v10.0.1-alpha.4", "v10.1.0"])).toBe("v10.1.1-alpha.1");
    expect(nextAlphaTag(["v10.0.0", "v10.0.1-alpha.4", "v11.0.0"])).toBe("v11.0.1-alpha.1");
  });

  it("ignores non-semver tags and pre-release tags when picking the stable base", () => {
    expect(
      nextAlphaTag(["v9", "v10.0.0", "v10.1.0-rc.1", "v11.0.0-alpha.1", "beta-2"]),
    ).toBe("v10.0.1-alpha.1");
  });

  it("ignores malformed leading-zero numeric tags", () => {
    expect(nextAlphaTag(["v10.0.0", "v011.0.0", "v10.0.1-alpha.01"])).toBe("v10.0.1-alpha.1");
  });

  it("falls back to v0.0.1-alpha.1 when no stable semver tags exist", () => {
    expect(nextAlphaTag([])).toBe("v0.0.1-alpha.1");
    expect(nextAlphaTag(["v9"])).toBe("v0.0.1-alpha.1");
    expect(nextAlphaTag(["v9", "v0.0.1-alpha.1"])).toBe("v0.0.1-alpha.2");
  });

  it("trims whitespace and skips blank lines", () => {
    expect(nextAlphaTag(["", "  v10.0.0  ", "\r", " v10.0.1-alpha.1\r"])).toBe("v10.0.1-alpha.2");
  });

  it("handles arbitrarily large numeric components without floating-point precision loss", () => {
    expect(
      nextAlphaTag([
        "v1000000000000000000000.0.0",
        "v1000000000000000000000.0.1-alpha.9007199254740993",
      ]),
    ).toBe("v1000000000000000000000.0.1-alpha.9007199254740994");
  });
});
