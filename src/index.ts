import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-packagist-versions";
const VERSION = "0.1.0";
const SUBJECT_KIND = "packagist.version";

interface Config {
  apiUrl: string;
  packageName: string;
  version?: string;
  type?: string;
  query?: string;
}

interface PackagistSource {
  type?: string;
  url?: string;
  reference?: string;
}

interface PackagistDist {
  type?: string;
  url?: string;
  reference?: string;
  shasum?: string;
}

interface PackagistAuthor {
  name?: string;
  email?: string;
  homepage?: string;
  role?: string;
}

interface PackagistMaintainer {
  name?: string;
  avatar_url?: string;
}

interface PackagistVersion {
  name: string;
  description?: string;
  version: string;
  version_normalized?: string;
  type?: string;
  time?: string;
  homepage?: string;
  source?: PackagistSource;
  dist?: PackagistDist;
  require?: Record<string, string>;
  "require-dev"?: Record<string, string>;
  suggest?: Record<string, string>;
  provide?: Record<string, string>;
  replace?: Record<string, string>;
  conflict?: Record<string, string>;
  autoload?: unknown;
  license?: string[];
  authors?: PackagistAuthor[];
  keywords?: string[];
  abandoned?: boolean | string;
  extra?: Record<string, unknown>;
}

interface PackagistPackage {
  name: string;
  description?: string;
  time?: string;
  repository?: string;
  type?: string;
  abandoned?: boolean | string;
  maintainers?: PackagistMaintainer[];
  versions: Record<string, PackagistVersion>;
  downloads?: {
    total?: number;
    monthly?: number;
    daily?: number;
  };
  favers?: number;
  dependents?: number;
  suggesters?: number;
  github_stars?: number;
  github_watchers?: number;
  github_forks?: number;
  github_open_issues?: number;
  language?: string;
}

interface PackagistPackageResponse {
  package: PackagistPackage;
}

interface ComposerVersion {
  package: PackagistPackage;
  version: PackagistVersion;
  latest: boolean;
}

interface ListResult {
  versions: ComposerVersion[];
  next_cursor: string | null;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readConfig(): Config {
  const packageName = optionalEnv("PACKAGIST_PACKAGE");
  if (!packageName) throw new Error("PACKAGIST_PACKAGE is required");
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("PACKAGIST_API_URL"), "https://packagist.org"),
    packageName,
    version: optionalEnv("PACKAGIST_VERSION"),
    type: optionalEnv("PACKAGIST_TYPE"),
    query: optionalEnv("PACKAGIST_QUERY"),
  };
}

function packagePath(packageName: string): string {
  const [vendor, pkg] = packageName.split("/");
  if (!vendor || !pkg) throw new Error("PACKAGIST_PACKAGE must be shaped as vendor/package");
  return `/packages/${encodeURIComponent(vendor)}/${encodeURIComponent(pkg)}.json`;
}

function versionSubjectId(packageName: string, version: string): string {
  return `${SUBJECT_KIND}:${packageName}:${version}`;
}

function parseVersionId(id: string, fallbackPackageName: string): { packageName: string; version: string } {
  if (!id.startsWith(`${SUBJECT_KIND}:`)) {
    if (id.trim()) return { packageName: fallbackPackageName, version: id.trim() };
    throw new Error(`expected id '${SUBJECT_KIND}:<vendor/package>:<version>', got '${id}'`);
  }
  const rest = id.slice(`${SUBJECT_KIND}:`.length);
  const split = rest.lastIndexOf(":");
  if (split < 1 || split === rest.length - 1) throw new Error(`expected id '${SUBJECT_KIND}:<vendor/package>:<version>', got '${id}'`);
  return { packageName: rest.slice(0, split), version: rest.slice(split + 1) };
}

function toIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function isDevVersion(version: string): boolean {
  return /^dev-/i.test(version) || /(?:^|[.-])dev$/i.test(version);
}

function isPrerelease(version: string): boolean {
  return /(?:^|[.-])(alpha|beta|preview|rc|dev)\d*$/i.test(version) || /-[0-9A-Za-z.-]+$/.test(version);
}

function packageAbandoned(pkg: PackagistPackage, version: PackagistVersion): boolean {
  return Boolean(version.abandoned ?? pkg.abandoned);
}

function nativeStatus(item: ComposerVersion): string {
  if (packageAbandoned(item.package, item.version)) return "abandoned";
  if (isDevVersion(item.version.version)) return "dev";
  if (isPrerelease(item.version.version)) return "prerelease";
  if (item.latest) return "latest";
  return "released";
}

function statusFromVersion(item: ComposerVersion): SubjectStatus {
  const status = nativeStatus(item);
  if (status === "abandoned") return "cancelled";
  if (status === "dev" || status === "prerelease") return "in-progress";
  return "done";
}

function priorityFromVersion(item: ComposerVersion): number | undefined {
  const status = nativeStatus(item);
  if (status === "abandoned") return 3;
  if (status === "dev" || status === "prerelease") return 2;
  if (status === "latest") return 5;
  if (status === "released") return 4;
  return undefined;
}

function labelsFromVersion(config: Config, item: ComposerVersion): string[] {
  const version = item.version;
  const labels = new Set<string>([config.packageName, version.version, nativeStatus(item)]);
  for (const value of [
    version.type ?? item.package.type,
    version.source?.type,
    version.dist?.type,
    version.source?.reference,
    version.dist?.reference,
    version.dist?.shasum,
    ...(version.license ?? []),
    ...(version.keywords ?? []),
    ...(version.authors ?? []).map((author) => author.name),
    ...(item.package.maintainers ?? []).map((maintainer) => maintainer.name),
    ...Object.keys(version.require ?? {}),
    ...Object.keys(version["require-dev"] ?? {}),
    ...Object.keys(version.provide ?? {}),
    ...Object.keys(version.replace ?? {}),
    ...Object.keys(version.conflict ?? {}),
  ]) {
    if (value) labels.add(String(value));
  }
  return [...labels];
}

function subjectFromVersion(config: Config, item: ComposerVersion): Subject {
  const version = item.version;
  const created = toIso(version.time) ?? toIso(item.package.time) ?? new Date().toISOString();
  const replacement = typeof (version.abandoned ?? item.package.abandoned) === "string" ? version.abandoned ?? item.package.abandoned : undefined;
  return {
    id: versionSubjectId(config.packageName, version.version),
    kind: SUBJECT_KIND,
    title: `Packagist version ${config.packageName} ${version.version}`,
    description: version.description || item.package.description,
    status: statusFromVersion(item),
    created_at: created,
    updated_at: created,
    labels: labelsFromVersion(config, item),
    assignee: version.authors?.[0]?.name ?? item.package.maintainers?.[0]?.name,
    url: `https://packagist.org/packages/${config.packageName}#${encodeURIComponent(version.version)}`,
    native_status: nativeStatus(item),
    priority: priorityFromVersion(item),
    custom: {
      package: config.packageName,
      version: version.version,
      version_normalized: version.version_normalized,
      latest: item.latest,
      abandoned: packageAbandoned(item.package, version),
      replacement,
      type: version.type ?? item.package.type,
      time: version.time,
      homepage: version.homepage,
      repository: item.package.repository,
      source: version.source,
      dist: version.dist,
      require: version.require,
      require_dev: version["require-dev"],
      suggest: version.suggest,
      provide: version.provide,
      replace: version.replace,
      conflict: version.conflict,
      autoload: version.autoload,
      license: version.license,
      authors: version.authors,
      maintainers: item.package.maintainers,
      keywords: version.keywords,
      downloads: item.package.downloads,
      favers: item.package.favers,
      dependents: item.package.dependents,
      suggesters: item.package.suggesters,
      github_stars: item.package.github_stars,
      github_watchers: item.package.github_watchers,
      github_forks: item.package.github_forks,
      github_open_issues: item.package.github_open_issues,
      language: item.package.language,
    },
  };
}

function matchesFilters(config: Config, item: ComposerVersion, params: SubjectListParams): boolean {
  const subject = subjectFromVersion(config, item);
  if (config.version && item.version.version !== config.version) return false;
  if (config.type && (item.version.type ?? item.package.type) !== config.type) return false;
  if (config.query) {
    const needle = config.query.toLowerCase();
    const haystack = `${subject.title} ${subject.description ?? ""} ${(subject.labels ?? []).join(" ")}`.toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function versionsFromPackage(pkg: PackagistPackage): ComposerVersion[] {
  const versions = Object.values(pkg.versions ?? {});
  const latest = [...versions]
    .filter((version) => !isDevVersion(version.version) && !isPrerelease(version.version))
    .sort((left, right) => Date.parse(right.time ?? "") - Date.parse(left.time ?? ""))[0]
    ?? [...versions].sort((left, right) => Date.parse(right.time ?? "") - Date.parse(left.time ?? ""))[0];
  return versions.map((version) => ({ package: pkg, version, latest: Boolean(latest && version.version === latest.version) }));
}

function versionFromPackage(pkg: PackagistPackage, version: string): ComposerVersion | null {
  return versionsFromPackage(pkg).find((item) => item.version.version === version) ?? null;
}

class PackagistVersionsClient {
  constructor(private readonly config: Config) {}

  async request<T>(path: string): Promise<T> {
    const headers = new Headers();
    headers.set("Accept", "application/json");
    headers.set("User-Agent", `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`);
    const response = await fetch(`${this.config.apiUrl}${path}`, { headers });
    const text = await response.text();
    if (!response.ok) throw new Error(`Packagist API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) as T : undefined as T;
  }

  async packageMetadata(packageName: string): Promise<PackagistPackage> {
    return (await this.request<PackagistPackageResponse>(packagePath(packageName))).package;
  }

  async list(): Promise<ListResult> {
    const pkg = await this.packageMetadata(this.config.packageName);
    return { versions: versionsFromPackage(pkg), next_cursor: null };
  }

  async get(packageName: string, version: string): Promise<ComposerVersion> {
    const pkg = await this.packageMetadata(packageName);
    const result = versionFromPackage(pkg, version);
    if (!result) throw new Error(`Composer package version not found: ${packageName}@${version}`);
    return result;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: PackagistVersionsClient; config: Config } | null = null;
  const runtime = (): { client: PackagistVersionsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new PackagistVersionsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const result = await client.list();
      return {
        subjects: result.versions.filter((version) => matchesFilters(config, version, params)).map((version) => subjectFromVersion(config, version)),
        next_cursor: result.next_cursor,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      const parsed = parseVersionId(params.id, config.packageName);
      return subjectFromVersion(config, await client.get(parsed.packageName, parsed.version));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["released", "latest", "prerelease", "dev", "abandoned"],
        status_dispatch_hints: [
          { native_status: "released", status: "done" },
          { native_status: "latest", status: "done" },
          { native_status: "prerelease", status: "in-progress" },
          { native_status: "dev", status: "in-progress" },
          { native_status: "abandoned", status: "cancelled" },
        ],
        custom_fields: ["package", "version", "version_normalized", "latest", "abandoned", "replacement", "type", "time", "homepage", "repository", "source", "dist", "require", "require_dev", "suggest", "provide", "replace", "conflict", "autoload", "license", "authors", "maintainers", "keywords", "downloads", "favers", "dependents", "suggesters", "github_stars", "github_watchers", "github_forks", "github_open_issues", "language"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export { PackagistVersionsClient, isDevVersion, isPrerelease, labelsFromVersion, matchesFilters, nativeStatus, packagePath, parseVersionId, priorityFromVersion, statusFromVersion, subjectFromVersion, toIso, versionFromPackage, versionSubjectId, versionsFromPackage };

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Packagist package versions subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "PACKAGIST_PACKAGE", description: "Composer package name, shaped as vendor/package.", required: true },
    { name: "PACKAGIST_API_URL", description: "Optional Packagist API base URL. Defaults to https://packagist.org.", required: false },
    { name: "PACKAGIST_VERSION", description: "Optional local package version filter.", required: false },
    { name: "PACKAGIST_TYPE", description: "Optional local Composer package type filter.", required: false },
    { name: "PACKAGIST_QUERY", description: "Optional local text query applied to list calls.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
