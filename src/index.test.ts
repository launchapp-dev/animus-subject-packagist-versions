import { describe, expect, it } from "vitest";
import {
  isDevVersion,
  isPrerelease,
  labelsFromVersion,
  matchesFilters,
  nativeStatus,
  packagePath,
  parseVersionId,
  statusFromVersion,
  subjectFromVersion,
  toIso,
  versionFromPackage,
  versionSubjectId,
  versionsFromPackage,
} from "./index";

const config = {
  apiUrl: "https://packagist.org",
  packageName: "demo/package",
};

const pkg = {
  name: "demo/package",
  description: "Demo Composer package",
  time: "2025-01-01T00:00:00+00:00",
  repository: "https://github.com/demo/package",
  type: "library",
  maintainers: [{ name: "samishukri" }],
  downloads: { total: 100, monthly: 10, daily: 1 },
  favers: 7,
  dependents: 3,
  suggesters: 2,
  github_stars: 42,
  github_watchers: 5,
  github_forks: 4,
  github_open_issues: 1,
  language: "PHP",
  versions: {
    "dev-main": {
      name: "demo/package",
      description: "Dev branch",
      version: "dev-main",
      type: "library",
      time: "2026-05-29T08:00:00+00:00",
      source: { type: "git", url: "https://github.com/demo/package", reference: "abc123" },
      require: { php: "^8.2" },
      license: ["MIT"],
      authors: [{ name: "LaunchApp" }],
      keywords: ["composer", "demo"],
    },
    "1.1.0-beta": {
      name: "demo/package",
      version: "1.1.0-beta",
      type: "library",
      time: "2026-05-28T08:00:00+00:00",
      require: { php: "^8.2" },
      license: ["MIT"],
    },
    "1.0.1": {
      name: "demo/package",
      description: "Stable release",
      version: "1.0.1",
      version_normalized: "1.0.1.0",
      type: "library",
      time: "2026-05-27T08:00:00+00:00",
      homepage: "https://example.test/package",
      source: { type: "git", url: "https://github.com/demo/package", reference: "def456" },
      dist: { type: "zip", url: "https://api.github.com/repos/demo/package/zipball/def456", reference: "def456", shasum: "sha1" },
      require: { php: "^8.2", "psr/log": "^3" },
      "require-dev": { phpunit: "^11" },
      suggest: { "ext-json": "For JSON support" },
      provide: { "demo/contracts": "1.0" },
      replace: {},
      conflict: { "demo/old": "<1.0" },
      license: ["MIT"],
      authors: [{ name: "LaunchApp" }],
      keywords: ["composer", "demo"],
    },
    "0.9.0": {
      name: "demo/package",
      version: "0.9.0",
      time: "2026-05-26T08:00:00+00:00",
      abandoned: "demo/new-package",
      require: { php: "^8.1" },
    },
  },
};

describe("Packagist helpers", () => {
  it("builds package API paths and version ids", () => {
    expect(packagePath("demo/package")).toBe("/packages/demo/package.json");
    expect(versionSubjectId("demo/package", "1.0.1")).toBe("packagist.version:demo/package:1.0.1");
    expect(parseVersionId("packagist.version:demo/package:1.0.1", "fallback/package")).toEqual({ packageName: "demo/package", version: "1.0.1" });
    expect(parseVersionId("1.0.1", "demo/package")).toEqual({ packageName: "demo/package", version: "1.0.1" });
    expect(toIso("2026-05-27T08:00:00+00:00")).toBe("2026-05-27T08:00:00.000Z");
  });
});

describe("Packagist version mapping", () => {
  it("maps versions to subjects", () => {
    const versions = versionsFromPackage(pkg);
    const stable = versions.find((item) => item.version.version === "1.0.1")!;

    expect(stable.latest).toBe(true);
    expect(nativeStatus(stable)).toBe("latest");
    expect(statusFromVersion(stable)).toBe("done");

    const subject = subjectFromVersion(config, stable);
    expect(subject.id).toBe("packagist.version:demo/package:1.0.1");
    expect(subject.kind).toBe("packagist.version");
    expect(subject.title).toBe("Packagist version demo/package 1.0.1");
    expect(subject.created_at).toBe("2026-05-27T08:00:00.000Z");
    expect(subject.assignee).toBe("LaunchApp");
    expect(subject.custom?.downloads).toEqual({ total: 100, monthly: 10, daily: 1 });
    expect(subject.custom?.replacement).toBeUndefined();
  });

  it("maps dev, prerelease, and abandoned statuses", () => {
    const versions = versionsFromPackage(pkg);
    const dev = versions.find((item) => item.version.version === "dev-main")!;
    const pre = versions.find((item) => item.version.version === "1.1.0-beta")!;
    const abandoned = versions.find((item) => item.version.version === "0.9.0")!;

    expect(isDevVersion("dev-main")).toBe(true);
    expect(isPrerelease("1.1.0-beta")).toBe(true);
    expect(nativeStatus(dev)).toBe("dev");
    expect(statusFromVersion(dev)).toBe("in-progress");
    expect(nativeStatus(pre)).toBe("prerelease");
    expect(statusFromVersion(pre)).toBe("in-progress");
    expect(nativeStatus(abandoned)).toBe("abandoned");
    expect(statusFromVersion(abandoned)).toBe("cancelled");
  });

  it("filters by local and list parameters", () => {
    const versions = versionsFromPackage(pkg);
    expect(versions.filter((version) => matchesFilters({ ...config, version: "1.0.1" }, version, {}))).toHaveLength(1);
    expect(versions.filter((version) => matchesFilters({ ...config, type: "library" }, version, {}))).toHaveLength(4);
    expect(versions.filter((version) => matchesFilters({ ...config, query: "psr/log" }, version, {}))).toHaveLength(1);
    expect(versions.filter((version) => matchesFilters(config, version, { status: ["cancelled"] }))).toHaveLength(1);
    expect(versions.filter((version) => matchesFilters(config, version, { labels_all: ["MIT", "psr/log"] }))).toHaveLength(1);
  });

  it("finds versions and labels dependency metadata", () => {
    const version = versionFromPackage(pkg, "1.0.1")!;
    expect(labelsFromVersion(config, version)).toEqual([
      "demo/package",
      "1.0.1",
      "latest",
      "library",
      "git",
      "zip",
      "def456",
      "sha1",
      "MIT",
      "composer",
      "demo",
      "LaunchApp",
      "samishukri",
      "php",
      "psr/log",
      "phpunit",
      "demo/contracts",
      "demo/old",
    ]);
  });
});
