#!/usr/bin/env node

// scripts/action.mjs
import { appendFileSync as appendFileSync2, readFileSync as readFileSync9, realpathSync, writeFileSync as writeFileSync5 } from "node:fs";
import { isAbsolute, join as join10, resolve as resolve3 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// scripts/artifacts.mjs
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
var UsageError = class extends Error {
};
var RefusedError = class extends Error {
};
var refuse = (message) => {
  throw new RefusedError(message);
};
var SAFE = /^[A-Za-z0-9._+-]+$/;
var SAFE_PATH = /^[A-Za-z0-9._+-]+(\/[A-Za-z0-9._+-]+)*$/;
var FORMATS = ["tar.gz", "tgz", "tar.xz", "txz", "tar.zst", "tzst", "tar", "zip", "gz", "binary"];
var ALGORITHMS = ["sha256", "sha512"];
var VARIANTS = ["goamd64", "goarm64", "go386", "gomips", "goppc64", "goriscv64"];
var SOFT_FIRST = { softfloat: "0", hardfloat: "1", sse2: "1" };
var FORMAT_ORDER = ["tar.gz", "tgz", "tar", "tar.xz", "txz", "zip", "tar.zst", "tzst", "gz", "binary"];
function variantKey(a) {
  return VARIANTS.map((k) => {
    const v = String(a[k] || "");
    return `${SOFT_FIRST[v] ?? ""}${v.replace(/\d+/g, (d) => d.padStart(8, "0"))}\0`;
  }).join("");
}
var expand = (tpl, tag, version) => tpl.split("${TAG}").join(tag).split("${VERSION}").join(version);
function platformKey(a) {
  if (a.goarch === "arm") return `${a.goos}/armv${a.goarm || "6"}`;
  return `${a.goos}/${a.goarch}`;
}
var formatOf = (a) => isUploaded(a) ? "binary" : a.extra?.Format;
var isUploaded = (a) => a.type === "UploadableBinary" || a.type === "Binary" && a.extra?.Format === "binary";
function readJSON(file2) {
  let text2;
  try {
    text2 = readFileSync(file2, "utf8");
  } catch (err) {
    throw new UsageError(`${file2}: ${err.code === "ENOENT" ? "not found" : err.message}`);
  }
  try {
    return JSON.parse(text2);
  } catch (err) {
    refuse(`${file2}: not JSON: ${err.message}`);
  }
}
function readDist(dir) {
  for (const f of ["metadata.json", "artifacts.json"]) {
    if (!existsSync(join(dir, f))) throw new UsageError(`${join(dir, f)}: not found; is ${dir} the dist directory of a GoReleaser run?`);
  }
  const file2 = join(dir, "config.yaml");
  return {
    metadata: readJSON(join(dir, "metadata.json")),
    artifacts: readJSON(join(dir, "artifacts.json")),
    config: existsSync(file2) ? { text: readFileSync(file2, "utf8"), file: file2, resolved: true } : null
  };
}
function releaseOf(metadata, opts = {}) {
  if (!metadata || typeof metadata !== "object") refuse("metadata.json: not an object");
  const { project_name: project, tag, version } = metadata;
  if (typeof project !== "string" || !SAFE.test(project)) refuse(`metadata.json: project_name ${JSON.stringify(project)} is not a plain name`);
  if (typeof tag !== "string" || !SAFE.test(tag)) refuse(`metadata.json: tag ${JSON.stringify(tag)} is not a plain tag`);
  if (typeof version !== "string" || !SAFE.test(version)) refuse(`metadata.json: version ${JSON.stringify(version)} is not a plain version`);
  const snapshot = version !== tag.replace(/^v/, "");
  if (snapshot && !opts.allowSnapshot) {
    refuse(`metadata.json: version ${version} is not the version of ${tag}: a snapshot run, a prefixed tag or a version template, not a release whose installer computes its version from its tag`);
  }
  return { project, tag, version, snapshot, commit: /^[0-9a-f]{7,64}$/.test(metadata.commit || "") ? metadata.commit : "" };
}
var plainPath = (p) => SAFE_PATH.test(p) && !p.split("/").some((s) => s === ".." || s === ".");
function choose(artifacts, { ids: wanted, src, tag, version }) {
  if (!Array.isArray(artifacts)) refuse(`${src}: not a list`);
  const ids = wanted?.length ? new Set(wanted) : null;
  const inIds = (a) => !ids || ids.has(a.extra?.ID);
  if (ids) {
    const known = new Set(artifacts.filter((a) => a.type === "Archive" || isUploaded(a)).map((a) => a.extra?.ID).filter(Boolean));
    const unknown = [...ids].filter((id) => !known.has(id));
    if (unknown.length) refuse(`${src}: no archive with the id(s) ${unknown.join(", ")}; the ids are ${[...known].sort().join(", ")}`);
  }
  const meta = (a) => a.type === "Archive" && !a.goos && !a.extra?.Binaries?.length;
  const installable = artifacts.filter((a) => (a.type === "Archive" || isUploaded(a)) && !meta(a) && inIds(a));
  if (!installable.length) {
    refuse(`${src}: no archive or uploaded binary${ids ? ` with the id(s) ${[...ids].join(", ")}` : ""}; GoReleaser builds nothing to install`);
  }
  const plain2 = (name) => expand(name, tag, version);
  const byPlatform = /* @__PURE__ */ new Map();
  for (const a of installable) {
    if (typeof a.goos !== "string" || typeof a.goarch !== "string") refuse(`${src}: ${a.name} has no goos or goarch; leave it out with the ids input`);
    const key = platformKey(a);
    if (!/^[a-z0-9]+\/[a-z0-9]+$/.test(key)) refuse(`${src}: ${a.name}: platform ${key} is not a plain os/arch`);
    if (!byPlatform.has(key)) byPlatform.set(key, []);
    const list2 = byPlatform.get(key);
    if (list2.length && (list2[0].extra?.ID || "") !== (a.extra?.ID || "")) {
      refuse(`${src}: ${key} has the archives ${list2[0].name} (id ${list2[0].extra?.ID}) and ${a.name} (id ${a.extra?.ID}); choose one with the ids input`);
    }
    list2.push(a);
  }
  const chosen = /* @__PURE__ */ new Map();
  for (const [key, all] of byPlatform) {
    const uploaded = all.filter(isUploaded);
    const builds = new Set(uploaded.map((a) => a.extra?.Binary));
    if (builds.size > 1) {
      refuse(`${src}: ${key} has ${builds.size} uploaded binaries (${uploaded.map((a) => a.name).join(", ")}); the installer downloads one file per platform, put the binaries in an archive`);
    }
    const usable = all.filter((a) => FORMATS.includes(formatOf(a)));
    const list2 = usable.length ? usable : all;
    const best = list2.map(variantKey).sort()[0];
    const level = list2.filter((a) => variantKey(a) === best);
    const uploads = level.filter(isUploaded);
    if (uploads.length > 1) {
      refuse(`${src}: ${key} has ${uploads.length} uploaded binaries (${uploads.map((a) => a.name).join(", ")}); the installer downloads one file per platform, put the binaries in an archive`);
    }
    level.sort((x, y) => FORMAT_ORDER.indexOf(formatOf(x)) - FORMAT_ORDER.indexOf(formatOf(y)));
    chosen.set(key, level[0]);
  }
  const platforms = [];
  for (const [key, a] of [...chosen].sort(([x], [y]) => x < y ? -1 : x > y ? 1 : 0)) {
    if (typeof a.name !== "string" || !SAFE.test(plain2(a.name))) refuse(`${src}: ${JSON.stringify(a.name)} is not a plain file name`);
    let format;
    let binaries;
    let wrap = "";
    if (isUploaded(a)) {
      format = "binary";
      let bin = a.extra?.Binary || "";
      if (a.extra?.Ext && !bin.endsWith(a.extra.Ext)) bin += a.extra.Ext;
      binaries = [bin.split("/").pop()];
    } else {
      format = a.extra?.Format;
      binaries = a.extra?.Binaries;
      wrap = a.extra?.WrappedIn || "";
      if (format === "gz" && binaries?.length) {
        if (binaries.length !== 1) refuse(`${src}: ${a.name}: a gz holds one binary, not ${binaries.length}`);
        binaries = [binaries[0].split("/").pop()];
        wrap = "";
      }
    }
    if (!FORMATS.includes(format)) refuse(`${src}: ${a.name}: format ${JSON.stringify(format)} is not one the installer unpacks (${FORMATS.join(", ")})`);
    if (!Array.isArray(binaries) || !binaries.length) refuse(`${src}: ${a.name} holds no binary; an archive of files only is nothing to install`);
    for (const b of binaries) {
      if (typeof b !== "string" || !plainPath(plain2(b))) refuse(`${src}: ${a.name}: binary ${JSON.stringify(b)} is not a plain path`);
    }
    if (wrap && !plainPath(plain2(wrap))) refuse(`${src}: ${a.name}: wrap_in_directory ${JSON.stringify(wrap)} is not a plain path`);
    const byBase = /* @__PURE__ */ new Map();
    for (const b of new Set(binaries)) {
      const base2 = b.split("/").pop();
      if (byBase.has(base2)) {
        refuse(`${src}: ${a.name}: the binaries ${byBase.get(base2)} and ${b} both install as ${base2}, one over the other; give the builds different binary names`);
      }
      byBase.set(base2, b);
    }
    const sum = a.extra?.Checksum;
    platforms.push({
      platform: key,
      file: a.name,
      format,
      // GoReleaser lists the binaries of an archive in no fixed order
      binaries: [...new Set(binaries)].sort(),
      wrap,
      id: a.extra?.ID || "",
      sum: typeof sum === "string" && /^[a-z0-9-]+:[0-9a-f]+$/.test(sum) ? sum.split(":")[0] : null
    });
  }
  if (new Set(platforms.map((p) => p.file)).size !== platforms.length) refuse(`${src}: two platforms share a file name`);
  const checksums = artifacts.filter((a) => a.type === "Checksum");
  const split = checksums.some((c) => c.extra?.ChecksumOf);
  return { platforms, checksums: checksums.map((c) => c.name), split };
}
function finish({ platforms, checksums, split }, { src, tag, version }) {
  if (!checksums.length) refuse(`${src}: no checksum file; the installer verifies every download, keep checksum enabled`);
  if (split) refuse(`${src}: split checksum files (checksum.split); the installer reads one combined file`);
  if (checksums.length > 1) refuse(`${src}: ${checksums.length} checksum files (checksum.split); the installer reads one combined file`);
  const [checksum] = checksums;
  if (typeof checksum !== "string" || !SAFE.test(expand(checksum, tag, version))) refuse(`${src}: checksum file ${JSON.stringify(checksum)} is not a plain file name`);
  for (const p of platforms) if (!p.sum) refuse(`${src}: ${p.file} is not in the checksums file; add its id to checksum.ids, or leave it out with the ids input`);
  const algorithms = new Set(platforms.map((p) => p.sum));
  if (algorithms.size > 1) refuse(`${src}: archives checksummed with ${[...algorithms].join(" and ")}`);
  const [algorithm] = algorithms;
  if (!ALGORITHMS.includes(algorithm)) refuse(`${src}: checksum algorithm ${algorithm} is not one the installer verifies (${ALGORITHMS.join(", ")})`);
  return { checksum, algorithm, platforms: platforms.map(({ sum: _, ...p }) => p) };
}
function assetsOf(model) {
  const names2 = model.platforms.map((p) => expand(p.file, model.tag, model.version));
  names2.push(expand(model.checksum, model.tag, model.version));
  return names2;
}
function canonicalJSON(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJSON).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJSON(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
function layoutOf(model) {
  const layout = {
    algorithm: model.algorithm,
    checksum: model.checksum,
    platforms: [...model.platforms].map((p) => ({ platform: p.platform, file: p.file, format: p.format, binaries: [...p.binaries], wrap: p.wrap })).sort((x, y) => x.platform < y.platform ? -1 : x.platform > y.platform ? 1 : 0)
  };
  return createHash("sha256").update(canonicalJSON(layout)).digest("hex");
}

// scripts/attention.mjs
var TITLE = "install-action";
var escapeData = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
var escapeProperty = (s) => escapeData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
var annotation = (kind, message, title) => `::${kind}${title ? ` title=${escapeProperty(title)}` : ""}::${escapeData(message)}`;
var text = (s) => String(s).replace(/[\r\n]+/g, " ").replace(/[\\`*[\]<>]/g, "\\$&");
var codeSpan = (s) => {
  const line2 = String(s).replace(/[\r\n]+/g, " ");
  const fence = "`".repeat(Math.max(0, ...(line2.match(/`+/g) || []).map((r) => r.length)) + 1);
  const pad = line2.startsWith("`") || line2.endsWith("`") ? " " : "";
  return `${fence}${pad}${line2}${pad}${fence}`;
};
var bullet = ({ title, message, command }) => {
  const at = command ? message.indexOf(command) : -1;
  const body = !command ? text(message) : at < 0 ? `${text(message)} ${codeSpan(command)}` : `${text(message.slice(0, at))}${codeSpan(command)}${text(message.slice(at + command.length))}`;
  return `- **${text(title)}**: ${body}`;
};
var attentionBlock = (warnings) => warnings.length ? `### Needs attention

${warnings.map(bullet).join("\n")}

` : "";
function collector({ title, log = console.log, warn } = {}) {
  const warnings = [];
  return {
    warn(message, o = {}) {
      const w = { title: o.title || title, message: String(message), ...o.command ? { command: o.command } : {} };
      warnings.push(w);
      if (warn) warn(message, o);
      else log(annotation("warning", w.message, w.title));
    },
    take: () => attentionBlock(warnings.splice(0))
  };
}

// scripts/check.mjs
import { existsSync as existsSync4, lstatSync as lstatSync3, readdirSync as readdirSync4, readFileSync as readFileSync5 } from "node:fs";
import { join as join8 } from "node:path";

// node_modules/@octolab/hugs/record-core/cue.mjs
import { execFileSync } from "node:child_process";
import { createHash as createHash2 } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join as join2 } from "node:path";
import { fileURLToPath } from "node:url";
var CUE_VERSION = "v0.18.0";
var CUE_SHA256 = {
  "darwin-amd64": "d122cb6717bc6b80240882a3a85ae5d364e5483e57829c185d58214bd93206e9",
  "darwin-arm64": "9f8959a8a8bee82db08facd890b138f285c0b850b8b18125086761c0fded58a5",
  "linux-amd64": "6f763cc20c42174344fbead70737714d63a50c3fa7ec71179e67974c4f9c5f81",
  "linux-arm64": "20b99a70821f358413318d80c956d36214aa98f61307af19130d31c3490b8451"
};
var CueError = class extends Error {
};
function cuePlatform(platform = process.platform, arch = process.arch) {
  const os = { darwin: "darwin", linux: "linux" }[platform];
  const cpu = { x64: "amd64", arm64: "arm64" }[arch];
  return os && cpu ? `${os}-${cpu}` : null;
}
function onPath(env) {
  try {
    const out = execFileSync("cue", ["version"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n")[0].trim() === `cue version ${CUE_VERSION}` ? "cue" : null;
  } catch {
    return null;
  }
}
function trusted(path2, kind) {
  let st;
  try {
    st = lstatSync(path2);
  } catch {
    return false;
  }
  if (kind === "dir" ? !st.isDirectory() : !st.isFile()) return false;
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) return false;
  return (st.mode & 18) === 0;
}
async function step(what, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CueError) throw err;
    throw new CueError(`${what}: ${String(err.stderr || err.message).trim()}`);
  }
}
async function ensureCue({ env = process.env, fetcher = fetch, platform = process.platform, arch = process.arch } = {}) {
  if (env.CUE_BIN) return env.CUE_BIN;
  const local2 = onPath(env);
  if (local2) return local2;
  const p = cuePlatform(platform, arch);
  if (!p) throw new CueError(`cue ${CUE_VERSION} has no pinned build for ${platform}/${arch}; run the job on Linux or macOS`);
  const base2 = env.RUNNER_TEMP || tmpdir();
  const cache = join2(base2, `octolab-cue-${CUE_VERSION}-${p}`);
  const bin = join2(cache, "cue");
  try {
    mkdirSync(cache, { recursive: true, mode: 448 });
  } catch {
  }
  const ours = trusted(cache, "dir");
  if (ours && trusted(bin, "file")) return bin;
  const [os, cpu] = p.split("-");
  const name = `cue_${CUE_VERSION}_${os}_${cpu}.tar.gz`;
  const res = await step(`downloading ${name}`, () => fetcher(`https://github.com/cue-lang/cue/releases/download/${CUE_VERSION}/${name}`, { signal: AbortSignal.timeout(12e4) }));
  if (!res.ok) throw new CueError(`downloading ${name}: ${res.status}`);
  const bytes2 = await step(`downloading ${name}`, async () => Buffer.from(await res.arrayBuffer()));
  const sum = createHash2("sha256").update(bytes2).digest("hex");
  if (sum !== CUE_SHA256[p]) throw new CueError(`${name}: sha256 ${sum} is not the pinned ${CUE_SHA256[p]}`);
  const own = await step(`unpacking ${name}`, () => mkdtempSync(join2(ours ? cache : base2, "octolab-cue-")));
  let keep = false;
  try {
    await step(`unpacking ${name}`, () => {
      const archive = join2(own, name);
      writeFileSync(archive, bytes2);
      execFileSync("tar", ["-xzf", archive, "-C", own, "cue"], { stdio: ["ignore", "ignore", "pipe"] });
      rmSync(archive, { force: true });
    });
    if (!ours) {
      keep = true;
      return join2(own, "cue");
    }
    await step(`caching ${name}`, () => renameSync(join2(own, "cue"), bin));
  } finally {
    if (!keep) rmSync(own, { recursive: true, force: true });
  }
  return bin;
}
function cueVet(cue, args, { cwd, maxBuffer = 64 << 20 } = {}) {
  try {
    execFileSync(cue, ["vet", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer });
    return [];
  } catch (err) {
    if (err.status === void 0 || err.status === null) throw new CueError(`running ${cue} vet: ${err.message}`);
    const text2 = `${err.stderr || ""}${err.stdout || ""}`.trim();
    return text2 ? text2.split("\n") : [`cue vet exited with ${err.status}`];
  }
}
function schemaDirectory(caller = import.meta.url) {
  const url = true ? new URL("../schema/hugs/", caller) : new URL("../schema/", import.meta.url);
  return dirname(fileURLToPath(new URL("core.cue", url)));
}
function schemaFiles(directory2) {
  return readdirSync(directory2).filter((name) => name.endsWith(".cue")).sort().map((name) => join2(directory2, name));
}
function vetFiles(cue, definition, schemas, files, options) {
  if (files.length === 0) return [];
  const positional = [...schemas, ...files].map((file2) => file2.startsWith("-") ? `./${file2}` : file2);
  return cueVet(cue, ["-c", "-d", definition, ...positional], options);
}

// scripts/schema.mjs
import { mkdtempSync as mkdtempSync2, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join3 } from "node:path";

// node_modules/@octolab/hugs/record-core/contract.mjs
var CONTRACT = 1;

// scripts/schema.mjs
var PACKAGE = schemaDirectory(import.meta.url);
var SCHEMAS = schemaFiles(PACKAGE);
var RECORD = "#InstallRecord";
var VERSION = "#InstallVersion";
var REF = "#InstallRef";
var NEIGHBOR = "#Neighbor";
function vet(cue, record, definition = RECORD) {
  const dir = mkdtempSync2(join3(tmpdir2(), "install-record-"));
  try {
    const file2 = join3(dir, "index.json");
    writeFileSync2(file2, record);
    return vetFiles(cue, definition, SCHEMAS, [file2]).map((line2) => line2.replaceAll(dir, ".").replaceAll(PACKAGE, "schema/hugs"));
  } finally {
    rmSync2(dir, { recursive: true, force: true });
  }
}

// scripts/installer.mjs
import { readFileSync as readFileSync2 } from "node:fs";
var NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
var TEMPLATE = new URL("../scripts/installer.sh", import.meta.url);
function checkName(name) {
  if (typeof name !== "string" || !NAME.test(name) || name.length > 64) {
    throw new UsageError(`name ${JSON.stringify(name)}: kebab-case, at most 64 characters, e.g. maintainer`);
  }
  return name;
}
function defaultName(repo) {
  return repo.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
var q = (s) => `"${s}"`;
function platformCase(p) {
  return [
    `  ${p.platform})`,
    `    FILE=${q(p.file)}`,
    `    FORMAT='${p.format}'`,
    `    BINARIES=${q(p.binaries.join(" "))}`,
    `    WRAP=${q(p.wrap)}`,
    "    ;;"
  ].join("\n");
}
function render(model, opts) {
  if (!REPOSITORY.test(opts.repository || "")) throw new UsageError(`repository ${JSON.stringify(opts.repository)} is not owner/name`);
  const name = checkName(opts.name);
  const since = opts.since || model.tag;
  if (!SAFE.test(since)) throw new UsageError(`since ${JSON.stringify(since)} is not a plain tag`);
  const generator = opts.generator || "octomation/install-action";
  if (!/^[A-Za-z0-9._@/+-]+$/.test(generator)) throw new UsageError(`generator ${JSON.stringify(generator)} is not a plain name`);
  const [owner, repo] = opts.repository.split("/");
  for (const s of [owner, repo, model.project, model.tag]) if (!SAFE.test(s)) throw new RefusedError(`${s}: not a plain name`);
  const binaries = [...new Set(model.platforms.flatMap((p) => p.binaries.map((b) => b.split("/").pop().replace(/\.exe$/, ""))))];
  const values = {
    __NAME__: name,
    __SINCE__: since,
    __BINARIES__: binaries.join(", "),
    __REPOSITORY__: opts.repository,
    __TAG__: model.tag,
    __GENERATOR__: generator,
    __OWNER__: owner,
    __REPO__: repo,
    __PROJECT__: model.project,
    __ALGORITHM__: model.algorithm,
    __CHECKSUM__: model.checksum,
    __PLATFORM_LIST__: model.platforms.map((p) => p.platform).join(" ")
  };
  let text2 = readFileSync2(TEMPLATE, "utf8").replace(/__[A-Z_]+__/g, (k) => {
    if (k === "__PLATFORMS__") return k;
    if (!(k in values)) throw new Error(`installer.sh: unknown placeholder ${k}`);
    return values[k];
  });
  text2 = text2.replace("  # __PLATFORMS__", () => model.platforms.map(platformCase).join("\n"));
  return text2;
}
function readInstaller(text2) {
  if (typeof text2 !== "string" || !text2.startsWith("#!/bin/sh\n")) return null;
  const head = text2.split("\n").slice(0, 20);
  const comment = (k) => head.map((l) => l.match(new RegExp(`^# ${k}: (\\S+)$`))?.[1]).find(Boolean) || null;
  const constant = (k, quote = "'") => text2.match(new RegExp(`^ *${k}=${quote}([^${quote}\\n]*)${quote}$`, "m"))?.[1] ?? null;
  const fields = {
    source: comment("source"),
    version: comment("version"),
    generator: comment("generator"),
    name: constant("NAME"),
    owner: constant("OWNER"),
    repo: constant("REPO"),
    project: constant("PROJECT"),
    algorithm: constant("CHECKSUM_ALGORITHM"),
    since: constant("SINCE"),
    checksum: constant("CHECKSUM", '"')
  };
  if (Object.values(fields).some((v) => v === null)) return null;
  const body = /^platform\(\) \{\n {2}case "\$1" in\n([\s\S]*?)\n {2}\*\) return 1 ;;\n {2}esac\n\}$/m.exec(text2)?.[1];
  if (body === void 0) return null;
  const arm = /^ {2}([a-z0-9]+\/[a-z0-9]+)\)\n {4}FILE="([^"\n]*)"\n {4}FORMAT='([^'\n]*)'\n {4}BINARIES="([^"\n]*)"\n {4}WRAP="([^"\n]*)"\n {4};;$/;
  const lines = body.split("\n");
  if (lines.length % 6) return null;
  const platforms = [];
  for (let i = 0; i < lines.length; i += 6) {
    const m = arm.exec(lines.slice(i, i + 6).join("\n"));
    if (!m) return null;
    platforms.push({ platform: m[1], file: m[2], format: m[3], binaries: m[4].split(" ").filter(Boolean), wrap: m[5] });
  }
  if (!platforms.length) return null;
  return { ...fields, platforms };
}

// scripts/svg.mjs
var MAX_BYTES = 65536;
var asciiLower = (text2) => text2.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
var NAME_START = ":A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
var NAME_CHAR = `${NAME_START}\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
var RE_NAME = new RegExp(`[${NAME_START}][${NAME_CHAR}]*`, "uy");
var RE_NOT_CHAR = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u;
var isChar = (n) => n === 9 || n === 10 || n === 13 || n >= 32 && n <= 55295 || n >= 57344 && n <= 65533 || n >= 65536 && n <= 1114111;
var RE_S = /[ \t\n]+/y;
var SPACE = "[ \\t\\n]";
var quoted = (body) => `(?:"(${body})"|'(${body})')`;
var RE_DECL = new RegExp(
  `^<\\?xml${SPACE}+version${SPACE}*=${SPACE}*${quoted(`[^"'<>]*`)}(?:${SPACE}+encoding${SPACE}*=${SPACE}*${quoted("[A-Za-z][A-Za-z0-9._-]*")})?(?:${SPACE}+standalone${SPACE}*=${SPACE}*${quoted("yes|no")})?${SPACE}*\\?>`
);
var PREDEFINED = { lt: "<", gt: ">", amp: "&", apos: "'", quot: '"' };
var RE_REFERENCE = /&(?:#([0-9]+)|#x([0-9a-fA-F]+)|([^;&<\s]*));/y;
var RE_CSS_URL = /url\((?! *["']? *#)/;
var Unfit = class extends Error {
  constructor(code, detail) {
    super(detail === void 0 ? code : `${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
};
function cssProblem(text2, backslash) {
  if (backslash && text2.includes("\\")) return "backslash";
  const low = asciiLower(text2);
  if (low.includes("@import")) return "css-import";
  if (low.includes("image-set(")) return "image-set";
  if (RE_CSS_URL.test(low)) return "external-reference";
  return null;
}
var local = (name) => asciiLower(name.slice(name.lastIndexOf(":") + 1));
var Parser = class {
  constructor(text2) {
    this.text = text2;
    this.pos = 0;
    this.root = false;
    this.prefixes = [/* @__PURE__ */ new Set(["xml", "xmlns"])];
    this.names = [];
    this.style = 0;
    this.styleText = "";
  }
  fail(why) {
    throw new Unfit("not-xml", why);
  }
  at(literal) {
    return this.text.startsWith(literal, this.pos);
  }
  sticky(re) {
    re.lastIndex = this.pos;
    const match = re.exec(this.text);
    if (match) this.pos = re.lastIndex;
    return match;
  }
  space() {
    return this.sticky(RE_S) !== null;
  }
  name() {
    const match = this.sticky(RE_NAME);
    if (!match) this.fail(`a name expected at ${this.pos}`);
    return match[0];
  }
  // A reference in content or in an attribute value, at `&`.
  reference() {
    const match = this.sticky(RE_REFERENCE);
    if (!match) this.fail(`a bad reference at ${this.pos}`);
    if (match[3] !== void 0) {
      if (Object.hasOwn(PREDEFINED, match[3])) return PREDEFINED[match[3]];
      this.fail(`an undefined entity ${match[3]}`);
    }
    const n = match[1] !== void 0 ? Number(match[1]) : parseInt(match[2], 16);
    if (!isChar(n)) this.fail(`a reference to a character that is not a Char: ${match[0]}`);
    return String.fromCodePoint(n);
  }
  comment() {
    const end = this.text.indexOf("--", this.pos + 4);
    if (end < 0 || this.text[end + 2] !== ">") this.fail("a bad comment");
    this.pos = end + 3;
  }
  // Misc*: comments and white space. A processing instruction or a document
  // type declaration is unfit by itself.
  misc() {
    for (; ; ) {
      if (this.space()) continue;
      if (this.at("<!--")) this.comment();
      else if (this.at("<?")) throw new Unfit("processing-instruction");
      else if (this.at("<!DOCTYPE")) throw new Unfit("doctype");
      else return;
    }
  }
  parse() {
    const decl = RE_DECL.exec(this.text);
    if (decl) {
      const version = decl[1] ?? decl[2];
      if (version !== "1.0") throw new Unfit("xml-version", version);
      const encoding = decl[3] ?? decl[4];
      if (encoding !== void 0 && asciiLower(encoding) !== "utf-8") throw new Unfit("not-utf-8", `encoding ${encoding}`);
      this.pos = decl[0].length;
    } else if (/^<\?xml[ \t\n?]/.test(this.text)) {
      this.fail("a bad XML declaration");
    }
    this.misc();
    if (!this.at("<") || this.at("<!")) this.fail("no root element");
    this.element();
    this.misc();
    if (this.pos !== this.text.length) this.fail(`content after the root element at ${this.pos}`);
  }
  // The root element and everything in it, without recursion.
  element() {
    this.startTag();
    while (this.names.length) {
      if (this.pos >= this.text.length) this.fail("the document ends inside an element");
      if (this.at("</")) {
        this.pos += 2;
        const name = this.name();
        this.space();
        if (!this.at(">")) this.fail("a bad end tag");
        this.pos++;
        if (name !== this.names[this.names.length - 1]) this.fail(`the end tag ${name} does not match`);
        this.end();
      } else if (this.at("<!--")) {
        this.comment();
      } else if (this.at("<![CDATA[")) {
        const end = this.text.indexOf("]]>", this.pos + 9);
        if (end < 0) this.fail("an unclosed CDATA section");
        this.characters(this.text.slice(this.pos + 9, end));
        this.pos = end + 3;
      } else if (this.at("<?")) {
        throw new Unfit("processing-instruction");
      } else if (this.at("<!")) {
        this.fail("a declaration inside an element");
      } else if (this.at("<")) {
        this.startTag();
      } else if (this.at("&")) {
        this.characters(this.reference());
      } else {
        let end = this.text.length;
        for (const stop of ["<", "&"]) {
          const i = this.text.indexOf(stop, this.pos);
          if (i >= 0 && i < end) end = i;
        }
        const data = this.text.slice(this.pos, end);
        if (data.includes("]]>")) this.fail("]]> in character data");
        this.characters(data);
        this.pos = end;
      }
    }
  }
  startTag() {
    this.pos++;
    const name = this.name();
    const attributes = /* @__PURE__ */ new Map();
    for (; ; ) {
      const spaced = this.space();
      if (this.at("/>") || this.at(">")) break;
      if (!spaced) this.fail(`white space expected before an attribute at ${this.pos}`);
      const attribute = this.name();
      this.space();
      if (!this.at("=")) this.fail("= expected");
      this.pos++;
      this.space();
      if (attributes.has(attribute)) this.fail(`a duplicate attribute ${attribute}`);
      attributes.set(attribute, this.attributeValue());
    }
    const empty = this.at("/>");
    this.pos += empty ? 2 : 1;
    this.start(name, attributes);
    if (empty) this.end();
  }
  // A quoted value, normalized as for CDATA attributes: each literal white
  // space character becomes a space; references are expanded.
  attributeValue() {
    const quote = this.text[this.pos];
    if (quote !== '"' && quote !== "'") this.fail("a quoted value expected");
    this.pos++;
    let value = "";
    for (; ; ) {
      const ch = this.text[this.pos];
      if (ch === void 0) this.fail("an unclosed attribute value");
      if (ch === quote) {
        this.pos++;
        return value;
      }
      if (ch === "<") this.fail("< in an attribute value");
      if (ch === "&") {
        value += this.reference();
        continue;
      }
      value += ch === "	" || ch === "\n" ? " " : ch;
      this.pos++;
    }
  }
  start(name, attributes) {
    const declared = new Set(this.prefixes[this.prefixes.length - 1]);
    for (const attribute of attributes.keys()) if (attribute.startsWith("xmlns:")) declared.add(attribute.slice(6));
    this.prefixes.push(declared);
    this.names.push(name);
    for (const qualified of [name, ...attributes.keys()]) {
      const colon = qualified.indexOf(":");
      if (colon >= 0 && !declared.has(qualified.slice(0, colon))) throw new Unfit("undeclared-prefix", qualified.slice(0, colon));
    }
    const element = local(name);
    if (!this.root) {
      this.root = true;
      if (element !== "svg") throw new Unfit("root-not-svg", element);
    }
    if (element === "script" || element === "foreignobject") throw new Unfit("forbidden-element", element);
    for (const [attribute, value] of attributes) {
      const attr = local(attribute);
      if (attr.startsWith("on")) throw new Unfit("event-attribute", attr);
      if ((attr === "href" || attr === "src") && !value.startsWith("#")) throw new Unfit("external-reference", attr);
      if (attr === "attributename" && (value === "href" || value.endsWith(":href"))) throw new Unfit("animated-href", value);
      const problem = cssProblem(value, !attribute.includes(":"));
      if (problem !== null) throw new Unfit(problem, `attribute ${attr}`);
    }
    if (element === "style") this.style++;
  }
  end() {
    this.prefixes.pop();
    const name = this.names.pop();
    if (local(name) === "style") {
      this.style--;
      if (this.style === 0) {
        const problem = cssProblem(this.styleText, true);
        this.styleText = "";
        if (problem !== null) throw new Unfit(problem, "style element");
      }
    }
  }
  characters(text2) {
    if (this.style) this.styleText += text2;
  }
};
function iconProblem(data) {
  if (data.length > MAX_BYTES) return { code: "too-large", detail: `${data.length} bytes` };
  let text2;
  try {
    text2 = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return { code: "not-utf-8", detail: "bytes" };
  }
  text2 = text2.replace(/\r\n?/g, "\n");
  try {
    if (RE_NOT_CHAR.test(text2)) throw new Unfit("not-xml", "a character that is not a Char");
    new Parser(text2).parse();
  } catch (error) {
    if (error instanceof Unfit) return { code: error.code, detail: error.detail };
    throw error;
  }
  return null;
}
function icon(data) {
  if (data === null || data === void 0) return { icon: null, diagnostics: [{ field: "icon", class: "warning", code: "no-file" }] };
  const problem = iconProblem(data);
  if (problem === null) return { icon: "icon.svg", diagnostics: [] };
  const item = { field: "icon", class: "form-error", code: problem.code };
  if (problem.detail !== void 0) item.detail = problem.detail;
  return { icon: null, diagnostics: [item] };
}

// scripts/record.mjs
var ROOT = "catalog";
var RECORD_FILE = "index.json";
var SCRIPT_FILE = "install.sh";
var ICON_FILE = "icon.svg";
var FILES = [RECORD_FILE, SCRIPT_FILE, ICON_FILE];
var SCHEMA_VERSION = 1;
var TYPE = "install";
var PROFILE = "published";
var nameOf = (record) => record?.project?.name;
var PREVIOUS = "data of the previous contract: publish it again with an action of the new contract (install-action v0.3.4 or later), once the showcase has moved to it";
var previousForm = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v) && (v.publisher !== void 0 || v.link !== void 0 || v.install !== void 0 || v.schema === 2));
var recordDir = (name) => `${ROOT}/${name}`;
var scriptPath = (name) => `${recordDir(name)}/${SCRIPT_FILE}`;
function parseVersion(tag) {
  const m = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag || "");
  return m ? m.slice(1).map(BigInt) : null;
}
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
var versionOf = (publisher) => /@(v\d+\.\d+\.\d+)$/.exec(publisher || "")?.[1] ?? null;
function toSecond(timestamp) {
  const t = new Date(timestamp);
  if (Number.isNaN(t.getTime())) throw new Error(`not a timestamp: ${timestamp}`);
  return t.toISOString().replace(/\.\d{3}Z$/, "Z");
}
var commands = (model) => [...new Set(model.platforms.flatMap((p) => p.binaries.map((b) => b.split("/").pop().replace(/\.exe$/, ""))))].sort();
var sorted = (xs) => [...xs].sort();
function installRecord(r) {
  const c = r.core;
  const p = c.project;
  return {
    schema: SCHEMA_VERSION,
    type: TYPE,
    profile: PROFILE,
    repository_id: c.repository_id,
    repository: c.repository,
    tag: c.tag,
    sha: c.sha,
    published_at: c.published_at,
    slogan: c.slogan,
    links: { release: c.links.release },
    written_by: r.writtenBy,
    project: {
      name: r.name,
      title: p.title,
      about: p.about,
      description: p.description,
      emoji: p.emoji,
      url: p.url,
      kind: p.kind,
      theme: p.theme,
      family: p.family,
      status: p.status,
      archived: p.archived,
      fork: p.fork,
      upstream: p.upstream,
      license: p.license,
      ...p.series ? { series: p.series } : {},
      ...p.guides ? { guides: p.guides } : {}
    },
    neighbors: r.neighbors ?? [],
    icon: c.icon ?? null,
    since: r.since,
    platforms: sorted(new Set(r.platforms)),
    binaries: sorted(new Set(r.binaries)),
    checksum: r.checksum,
    layout: r.layout,
    script: SCRIPT_FILE,
    version_command: r.versionCommand ?? null,
    notice: r.notice ?? null
  };
}
var canonical = (record) => JSON.stringify(record, null, 2).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) + "\n";
async function compareInstaller(record, text2, { resolveId = null } = {}) {
  const i = readInstaller(text2);
  if (!i) return { problem: `${SCRIPT_FILE} is not an installer of install-action`, warning: null };
  const same2 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const diffs = [];
  const pair = (key, theirs, ours) => same2(theirs, ours) || diffs.push(`${key} is ${JSON.stringify(theirs)} in ${RECORD_FILE}, ${JSON.stringify(ours)} in ${SCRIPT_FILE}`);
  const from = `${i.owner}/${i.repo}`;
  pair("name", nameOf(record), i.name);
  pair("tag", record.tag, i.version);
  pair("since", record.since, i.since);
  pair("checksum", record.checksum, i.algorithm);
  pair("platforms", record.platforms, i.platforms.map((p) => p.platform).sort());
  pair("binaries", record.binaries, commands(i));
  pair("layout", record.layout, layoutOf(i));
  pair("written_by", record.written_by, i.generator);
  let warning2 = null;
  if (from.toLowerCase() !== String(record.repository).toLowerCase()) {
    const unconfirmed = (why) => diffs.push(`${SCRIPT_FILE} downloads from ${from}, ${RECORD_FILE} is of ${record.repository} (repository ${record.repository_id}), and ${why}`);
    if (!resolveId) unconfirmed("nothing here can confirm they are one repository");
    else {
      let id;
      try {
        id = await resolveId(from);
      } catch (err) {
        id = void 0;
        unconfirmed(`GitHub could not confirm they are one repository: ${err.message}`);
      }
      if (id === null) unconfirmed(`GitHub has no repository ${from}`);
      else if (id !== void 0 && id !== record.repository_id) unconfirmed(`${from} is another repository on GitHub`);
      else if (id === record.repository_id) {
        warning2 = `${SCRIPT_FILE} downloads from ${from}, the name of repository ${record.repository_id} at its publication, now ${record.repository}; GitHub confirms they are one repository, and the next publication writes the new name`;
      }
    }
  }
  const problem = diffs.length ? `${SCRIPT_FILE} does not agree with ${RECORD_FILE}: ${[...new Set(diffs)].join("; ")}` : null;
  return { problem, warning: warning2 };
}
function resolverOf(rest) {
  const seen = /* @__PURE__ */ new Map();
  return (fullName) => {
    if (!seen.has(fullName)) {
      seen.set(
        fullName,
        (async () => {
          const [owner, name] = fullName.split("/");
          const r = await rest("GET", `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
          if (r === null) return null;
          if (!Number.isSafeInteger(r?.id)) throw new Error(`GitHub gave no id for ${fullName}`);
          return r.id;
        })()
      );
    }
    return seen.get(fullName);
  };
}
function formProblem(record, name) {
  const at = `${recordDir(name)}/${RECORD_FILE}`;
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  if (record.schema === SCHEMA_VERSION && typeof record.name === "string" && record.profile === void 0) {
    return `${at}: a record of the form install-action v0.1.0 to v0.3.0 wrote, which no version reads any more: publish ${name} again, or remove ${recordDir(name)}/ (revoke)`;
  }
  if (previousForm(record)) return `${at}: ${PREVIOUS}`;
  return null;
}
async function inspectPair({ name, files, vet: vet2, resolveId = null }) {
  const dir = recordDir(name);
  const problems = [];
  const warnings = [];
  const result = (record2 = null) => ({ problems, warnings, record: record2 });
  const bytes2 = files.get(RECORD_FILE);
  const script = files.get(SCRIPT_FILE);
  let record = null;
  let parsed = false;
  if (bytes2) {
    try {
      record = JSON.parse(bytes2.toString("utf8"));
      parsed = true;
    } catch {
    }
  }
  const iconNamed = parsed && record?.icon === ICON_FILE;
  const named = iconNamed ? FILES : [RECORD_FILE, SCRIPT_FILE];
  for (const f of [...files.keys()].sort()) if (!named.includes(f)) problems.push(`${dir}/${f}: a file the contract does not name; the directory holds ${RECORD_FILE} and ${SCRIPT_FILE}, and ${ICON_FILE} when the record names it`);
  if (!files.has(SCRIPT_FILE)) problems.push(`${dir}: no ${SCRIPT_FILE}`);
  if (!files.has(RECORD_FILE)) {
    problems.push(`${dir}: no ${RECORD_FILE}`);
    return result();
  }
  if (!bytes2) {
    problems.push(`${dir}/${RECORD_FILE}: not readable`);
    return result();
  }
  if (!parsed) {
    problems.push(`${dir}/${RECORD_FILE}: not JSON`);
    return result();
  }
  const form = formProblem(record, name);
  if (form) {
    problems.push(form);
    return result();
  }
  const refused = await vet2(bytes2);
  if (refused.length) {
    problems.push(`${dir}/${RECORD_FILE} does not pass #InstallRecord of schema/hugs: ${refused.join(" ")}`);
    return result();
  }
  const own = nameOf(record);
  if (own !== name) problems.push(`${dir}/${RECORD_FILE}: the record of ${own} in the directory of ${name}`);
  if (compareVersions(record.since, record.tag) > 0) problems.push(`${dir}/${RECORD_FILE}: since ${record.since} is later than tag ${record.tag}`);
  if (iconNamed) {
    if (!files.has(ICON_FILE)) problems.push(`${dir}: no ${ICON_FILE}, which ${RECORD_FILE} names`);
    else {
      const icon2 = files.get(ICON_FILE);
      const why = icon2 ? iconProblem(icon2) : { code: "not readable" };
      if (why) problems.push(`${dir}/${ICON_FILE}: not an icon a hub takes (https://install-action.octolab.org/hubs/): ${why.code}${why.detail === void 0 ? "" : ` (${why.detail})`}`);
    }
  }
  if (files.has(SCRIPT_FILE)) {
    const c = script ? await compareInstaller(record, script.toString("utf8"), { resolveId }) : { problem: `${SCRIPT_FILE} is not readable`, warning: null };
    if (c.problem) problems.push(`${dir}/${c.problem}`);
    if (c.warning) warnings.push(`${dir}/${c.warning}`);
  }
  return result(record);
}
var pairProblems = async (opts) => (await inspectPair(opts)).problems;

// scripts/history.mjs
var HISTORY = "history";
var VERSION_SCHEMA = SCHEMA_VERSION;
var historyDir = (name) => `${HISTORY}/${name}`;
var versionFile = (tag) => `${tag}.json`;
var layoutFile = (layout) => `install.${layout}.sh`;
var VERSION_NAME = /^(v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*))\.json$/;
var LAYOUT_NAME = /^install\.([0-9a-f]{64})\.sh$/;
var refuse2 = (message) => {
  throw new RefusedError(message);
};
async function neighborsOf(input2, { showcase, vetLink, note: note2 = () => {
} }) {
  if (input2 === void 0 || input2 === null || input2 === "") return [];
  let links = input2;
  if (typeof input2 === "string") {
    try {
      links = JSON.parse(input2);
    } catch (err) {
      refuse2(`links: not JSON (${err.message}); links is the JSON array of the link steps of the release, jq -s '.' .hub-links/*.json`);
    }
  }
  if (!Array.isArray(links)) refuse2(`links: not a JSON array; links is the JSON array of the link steps of the release, jq -s '.' .hub-links/*.json`);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const [i, l] of links.entries()) {
    const refused = await vetLink(Buffer.from(JSON.stringify(l)));
    if (refused.length) refuse2(`links[${i}]: not a link of the contract (#Neighbor of schema/hugs): ${refused.join(" ")}`);
    if (String(l.showcase).toLowerCase() === String(showcase).toLowerCase()) {
      note2(`links[${i}]: the link to ${l.showcase}, the showcase of this run; dropped`);
      continue;
    }
    const pair = `${l.type} ${l.showcase.toLowerCase()}`;
    if (seen.has(pair)) refuse2(`links[${i}]: a second link of type ${l.type} into ${l.showcase}; one channel of a type per showcase`);
    seen.add(pair);
    out.push(l);
  }
  return out;
}
function notesOf(neighbors) {
  const c = (neighbors || []).find((n) => n?.type === "changelog" && n.notes);
  return c ? { url: c.notes, slogan: c.slogan ?? null } : null;
}
function versionRecord(v) {
  return {
    schema: VERSION_SCHEMA,
    type: TYPE,
    profile: v.profile || "published",
    repository_id: v.repositoryId,
    tag: v.tag,
    sha: v.sha,
    published_at: v.publishedAt,
    listed_at: v.listedAt ?? null,
    slogan: v.slogan ?? null,
    links: { release: v.release },
    notes: v.notes ?? null,
    written_by: v.writtenBy,
    platforms: [...new Set(v.platforms)].sort(),
    layout: v.layout,
    installer: v.installer
  };
}
var parse = (bytes2) => {
  try {
    const v = JSON.parse(bytes2.toString("utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};
function coverage(bytes2) {
  const i = bytes2 ? readInstaller(bytes2.toString("utf8")) : null;
  return i ? { layout: layoutOf(i), since: i.since, name: i.name } : null;
}
var covers = (c, layout, tag) => Boolean(c && c.layout === layout && parseVersion(c.since) && compareVersions(c.since, tag) <= 0);
function planHistory(opts) {
  const { name, tag, layout, record, now } = opts;
  const current = opts.current || /* @__PURE__ */ new Map();
  const files = /* @__PURE__ */ new Map();
  const versions = /* @__PURE__ */ new Map();
  for (const [f, bytes2] of current) {
    const m = VERSION_NAME.exec(f);
    if (m && bytes2) {
      const v = parse(bytes2);
      if (v && !(Number.isSafeInteger(v.repository_id) && v.repository_id > 0)) continue;
      if (v && v.repository_id !== opts.fields.repositoryId) refuse2(collision(name, `${historyDir(name)}/${f}`, v.repository_id, opts.fields.repositoryId));
      if (v) versions.set(m[1], v);
    } else if (LAYOUT_NAME.test(f) && bytes2) files.set(f, bytes2);
  }
  const currentPath = scriptPath(name);
  const isCurrent = (v) => v.layout === record.layout && compareVersions(record.since, v.tag) <= 0;
  const before2 = versions.get(tag);
  if (before2 && before2.sha !== opts.sha) refuse2(`${historyDir(name)}/${versionFile(tag)} is of the commit ${before2.sha}, and ${tag} points at ${opts.sha} now: a tag is never moved; delete the file only if the release is really another one`);
  if (before2) {
    const was = [...new Set(before2.platforms || [])].sort().join(" ");
    const now2 = [...new Set(opts.fields.platforms)].sort().join(" ");
    if (before2.layout !== layout || was !== now2) refuse2(`${historyDir(name)}/${versionFile(tag)}: ${tag} was published with layout ${before2.layout} for ${was}, and this run makes layout ${layout} for ${now2}: the artifact of a version never changes; publish it with the inputs of its first publication (ids, config)`);
  }
  const mine = { tag, layout, platforms: opts.fields.platforms };
  let installer = currentPath;
  if (!isCurrent(mine)) {
    const lf = layoutFile(layout);
    if (!covers(coverage(files.get(lf)), layout, tag)) {
      if (!covers(coverage(opts.script), layout, tag)) refuse2(`the installer rendered for ${tag} does not install ${tag}: a bug of the action`);
      files.set(lf, opts.script);
    }
    installer = `${historyDir(name)}/${lf}`;
  }
  versions.set(
    tag,
    versionRecord({
      ...opts.fields,
      tag,
      sha: opts.sha,
      layout,
      // listed_at is when the version came into the hub: never changed
      listedAt: before2 ? before2.listed_at ?? null : now,
      profile: "published",
      installer
    })
  );
  const prior = coverage(opts.priorScript);
  for (const [t, v] of versions) {
    if (t === tag || v.installer !== currentPath || isCurrent(v)) continue;
    const lf = layoutFile(v.layout);
    if (!covers(coverage(files.get(lf)), v.layout, t)) {
      if (!covers(prior, v.layout, t)) refuse2(`${historyDir(name)}/${versionFile(t)} is installed by ${currentPath}, which this run replaces, and no installer of its layout is left to install it; publish ${t} again first`);
      files.set(lf, opts.priorScript);
    }
    versions.set(t, { ...v, installer: `${historyDir(name)}/${lf}` });
  }
  const used = new Set([...versions.values()].map((v) => v.installer));
  for (const f of [...files.keys()]) if (!used.has(`${historyDir(name)}/${f}`)) files.delete(f);
  const changed = [];
  for (const [t, v] of [...versions].sort((a, b) => compareVersions(a[0], b[0]))) {
    const bytes2 = Buffer.from(canonical(v));
    if (!current.get(versionFile(t))?.equals(bytes2)) changed.push(t);
    files.set(versionFile(t), bytes2);
  }
  return { files, changed };
}
var collision = (name, path2, theirs, ours) => `${path2}: the file is of repository ${theirs}, and this publication of ${name} of repository ${ours}; a publication never replaces another repository's file`;
var same = (get) => [get, get];
var COMMON = [
  ["repository_id", ...same((r) => r.repository_id)],
  ["tag", ...same((r) => r.tag)],
  ["sha", ...same((r) => r.sha)],
  ["published_at", ...same((r) => r.published_at)],
  ["slogan", ...same((r) => r.slogan ?? null)],
  ["links.release", ...same((r) => r.links?.release)],
  ["notes", (v) => v.notes ?? null, (r) => notesOf(r.neighbors)],
  ["profile", ...same((r) => r.profile)],
  ["written_by", ...same((r) => r.written_by)],
  ["platforms", ...same((r) => r.platforms)],
  ["layout", ...same((r) => r.layout)]
];
async function inspectHistory({ name, files, record, script, vet: vet2, resolveId = null }) {
  const checked = /* @__PURE__ */ new Map();
  const dir = historyDir(name);
  const problems = [];
  const warnings = [];
  const versions = /* @__PURE__ */ new Map();
  for (const f of [...files.keys()].sort()) {
    const m = VERSION_NAME.exec(f);
    if (m) versions.set(m[1], f);
    else if (!LAYOUT_NAME.test(f)) problems.push(`${dir}/${f}: a file the contract does not name; ${dir}/ holds <tag>.json and install.<layout>.sh`);
  }
  const used = /* @__PURE__ */ new Set();
  for (const [tag, f] of versions) {
    const bytes2 = files.get(f);
    const v = bytes2 ? parse(bytes2) : null;
    if (!v) {
      problems.push(`${dir}/${f}: not JSON`);
      continue;
    }
    if (previousForm(v)) {
      problems.push(`${dir}/${f}: ${PREVIOUS}`);
      continue;
    }
    const refused = await vet2(bytes2);
    if (refused.length) {
      problems.push(`${dir}/${f} does not pass #InstallVersion of schema/hugs: ${refused.join(" ")}`);
      continue;
    }
    if (v.tag !== tag) problems.push(`${dir}/${f}: the file of ${v.tag}`);
    if (record && v.repository_id !== record.repository_id) continue;
    const own = v.installer === scriptPath(name);
    if (!own && !v.installer.startsWith(`${dir}/`)) {
      problems.push(`${dir}/${f}: installer ${v.installer} is neither ${scriptPath(name)} nor a file of ${dir}/`);
      continue;
    }
    used.add(v.installer);
    const bytesOf = own ? script : files.get(v.installer.slice(dir.length + 1));
    if (!bytesOf) {
      if (!own) problems.push(`${dir}/${f}: installer ${v.installer} does not exist`);
      continue;
    }
    const c = coverage(bytesOf);
    if (own && record && c && (c.name !== name || c.layout !== record.layout || c.since !== record.since || compareVersions(record.since, record.tag) > 0)) continue;
    if (!c) problems.push(`${dir}/${f}: ${v.installer} is not an installer of install-action`);
    else if (c.name !== name) problems.push(`${dir}/${f}: ${v.installer} is the installer of ${c.name}`);
    else if (!own && record && !await sameSource(bytesOf, record, resolveId, checked)) problems.push(`${dir}/${f}: ${v.installer} downloads from ${readInstaller(bytesOf.toString("utf8")).owner}/${readInstaller(bytesOf.toString("utf8")).repo}, which GitHub does not confirm as repository ${record.repository_id}`);
    else if (!covers(c, v.layout, v.tag)) problems.push(`${dir}/${f}: ${v.installer} does not install ${v.tag}: ${c.layout !== v.layout ? `layout ${c.layout}, the version has ${v.layout}` : `it installs from ${c.since}`}`);
  }
  for (const f of files.keys()) if (LAYOUT_NAME.test(f) && !used.has(`${dir}/${f}`)) warnings.push(`${dir}/${f}: no version uses it`);
  if (record) {
    const f = versions.get(record.tag);
    if (!f) {
      if (record.project?.name === name) problems.push(`${dir}: no file of ${record.tag}, the version of the record; publish ${record.tag} again`);
    } else {
      const v = parse(files.get(f));
      if (v && !previousForm(v) && v.repository_id === record.repository_id) {
        const differ = COMMON.filter(([, ofFile, ofRecord]) => JSON.stringify(ofFile(v)) !== JSON.stringify(ofRecord(record))).map(([k]) => k);
        if (differ.length) problems.push(`${dir}/${f} does not agree with the record: ${differ.join(", ")}`);
      }
    }
  }
  return { problems, warnings };
}
async function sameSource(bytes2, record, resolveId, cache) {
  const i = readInstaller(bytes2.toString("utf8"));
  const from = `${i.owner}/${i.repo}`;
  if (from.toLowerCase() === String(record.repository).toLowerCase()) return true;
  if (!resolveId) return false;
  if (!cache.has(from)) {
    let id;
    try {
      id = await resolveId(from);
    } catch {
      id = void 0;
    }
    cache.set(from, id === record.repository_id);
  }
  return cache.get(from);
}

// scripts/github.mjs
var APIError = class extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
};
var TRANSIENT = /* @__PURE__ */ new Set([500, 502, 503, 504]);
var sleep = (ms) => new Promise((resolve4) => setTimeout(resolve4, ms));
var encodePath = (p) => p.split("/").map(encodeURIComponent).join("/");
function client(token, { env = process.env, wait = sleep } = {}) {
  const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const graphqlURL = env.GITHUB_GRAPHQL_URL || `${api}/graphql`;
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "octomation-install-action",
    ...token ? { Authorization: `Bearer ${token}` } : {}
  };
  const send = async (url, init) => {
    const retry = init.method === "GET";
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetch(url, { ...init, signal: AbortSignal.timeout(6e4) });
      } catch (err) {
        if (!retry || attempt >= 3) throw new APIError(`${init.method} ${url}: ${err.message}`, 0);
        await wait(1e3 * attempt);
        continue;
      }
      if (retry && TRANSIENT.has(res.status) && attempt < 3) {
        await wait(1e3 * attempt);
        continue;
      }
      return res;
    }
  };
  const rest = async (method, path2, body) => {
    const res = await send(`${api}${path2}`, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : void 0
    });
    if (res.status === 404 && method === "GET") return null;
    const text2 = await res.text();
    if (!res.ok) throw new APIError(`${method} ${path2}: ${res.status} ${text2.slice(0, 500)}`, res.status, text2);
    return text2 ? JSON.parse(text2) : null;
  };
  const graphql = async (query, variables) => {
    const res = await send(graphqlURL, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables })
    });
    const text2 = await res.text();
    let json3;
    try {
      json3 = JSON.parse(text2);
    } catch {
      throw new APIError(`graphql: ${res.status} ${text2.slice(0, 500)}`, res.status, text2);
    }
    if (!res.ok || json3.errors) {
      const err = new APIError(`graphql: ${res.status} ${JSON.stringify(json3.errors || json3).slice(0, 1e3)}`, res.status, text2);
      err.graphql = json3.errors || [];
      throw err;
    }
    return json3.data;
  };
  const asset = async (path2) => {
    const res = await send(`${api}${path2}`, { method: "GET", headers: { ...headers, Accept: "application/octet-stream" }, redirect: "manual" });
    if (res.status === 404) return null;
    let body = res;
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new APIError(`GET ${path2}: ${res.status} without a location`, res.status);
      const { Authorization: _, ...anonymous } = headers;
      body = await send(new URL(location, `${api}/`).href, { method: "GET", headers: { ...anonymous, Accept: "application/octet-stream" } });
    }
    if (!body.ok) throw new APIError(`GET ${path2}: ${body.status} ${(await body.text()).slice(0, 500)}`, body.status);
    return Buffer.from(await body.arrayBuffer());
  };
  return { rest, graphql, asset };
}

// scripts/offline.mjs
import { createHash as createHash3 } from "node:crypto";
import { appendFileSync, cpSync, existsSync as existsSync3, mkdirSync as mkdirSync2, readdirSync as readdirSync3, readFileSync as readFileSync4, rmSync as rmSync4, statSync as statSync2, writeFileSync as writeFileSync4 } from "node:fs";
import { dirname as dirname2, join as join7, resolve } from "node:path";

// scripts/config.mjs
import { execFileSync as execFileSync2 } from "node:child_process";
import { mkdtempSync as mkdtempSync3, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { tmpdir as tmpdir3 } from "node:os";
import { join as join4, posix } from "node:path";

// scripts/template.mjs
var FIELDS = ["ProjectName", "Binary", "Os", "Arch", "Arm", "Arm64", "Amd64", "I386", "Mips", "Ppc64", "Riscv64", "Version", "Tag"];
var RUST_FIELDS = ["Vendor", "Libc"];
var FUNCTIONS = ["eq", "ne", "and", "or", "not", "title", "tolower", "toupper", "replace", "trimprefix", "trimsuffix", "trim"];
var PLACEHOLDER = { Version: "${VERSION}", Tag: "${TAG}" };
var SPACE2 = /[ \t\r\n]/;
var Refusal = class extends RefusedError {
};
function lexAction(text2, start, fail2) {
  const tokens = [];
  let p = start;
  for (; ; ) {
    while (p < text2.length && SPACE2.test(text2[p])) p++;
    if (p >= text2.length) fail2("an action without its closing }}");
    if (text2.startsWith("-}}", p) && p > start && SPACE2.test(text2[p - 1])) return { tokens, end: p + 3, trimRight: true };
    if (text2.startsWith("}}", p)) return { tokens, end: p + 2, trimRight: false };
    const c = text2[p];
    if (c === '"') {
      let q2 = p + 1;
      while (q2 < text2.length && text2[q2] !== '"') {
        if (text2[q2] === "\n") fail2("a string across lines");
        q2 += text2[q2] === "\\" ? 2 : 1;
      }
      if (q2 >= text2.length) fail2("a string without its closing quote");
      let s;
      try {
        s = JSON.parse(text2.slice(p, q2 + 1));
      } catch {
        fail2(`the string ${text2.slice(p, q2 + 1)}, with an escape the action does not read`);
      }
      tokens.push({ t: "string", v: s });
      p = q2 + 1;
    } else if (c === "`") {
      const q2 = text2.indexOf("`", p + 1);
      if (q2 < 0) fail2("a raw string without its closing `");
      tokens.push({ t: "string", v: text2.slice(p + 1, q2) });
      p = q2 + 1;
    } else if ("()|,".includes(c)) {
      tokens.push({ t: c });
      p++;
    } else if (c === ":" && text2[p + 1] === "=") {
      tokens.push({ t: ":=" });
      p += 2;
    } else if (c === "=") {
      tokens.push({ t: "=" });
      p++;
    } else if (c === "." || c === "$" || /[A-Za-z_]/.test(c)) {
      const m = /^(\$[A-Za-z0-9_]*|\.?[A-Za-z_][A-Za-z0-9_]*|\.)((\.[A-Za-z_][A-Za-z0-9_]*)*)/.exec(text2.slice(p));
      const [word, head, chain] = m;
      if (head.startsWith("$")) tokens.push({ t: "variable", v: word });
      else if (head === ".") tokens.push(chain ? { t: "field", v: chain, chain: chain.slice(1).split(".") } : { t: "dot" });
      else if (head.startsWith(".")) tokens.push({ t: "field", v: word, chain: word.slice(1).split(".") });
      else if (chain) fail2(`${word}, a call the action does not read`);
      else tokens.push({ t: "word", v: word });
      p += word.length;
    } else if (/[0-9+-]/.test(c)) {
      const m = /^[+-]?[0-9][0-9A-Za-z_.+-]*/.exec(text2.slice(p));
      fail2(`the number ${m ? m[0] : c}; compare with strings`);
    } else if (c === "'") {
      fail2("a character constant");
    } else {
      fail2(`the character ${JSON.stringify(c)}`);
    }
  }
}
function parse2(text2, fail2) {
  const root = { body: [] };
  const stack = [{ node: root, into: root.body }];
  const top = () => stack.at(-1);
  let pos = 0;
  let trimNext = false;
  while (pos < text2.length) {
    const i = text2.indexOf("{{", pos);
    let chunk = text2.slice(pos, i < 0 ? text2.length : i);
    if (trimNext) chunk = chunk.replace(/^[ \t\r\n]+/, "");
    trimNext = false;
    if (i < 0) {
      if (chunk) top().into.push({ t: "text", v: chunk });
      break;
    }
    let j = i + 2;
    if (text2[j] === "-" && SPACE2.test(text2[j + 1] || "")) {
      chunk = chunk.replace(/[ \t\r\n]+$/, "");
      j += 2;
    }
    if (chunk) top().into.push({ t: "text", v: chunk });
    if (text2.startsWith("/*", j)) {
      const k = text2.indexOf("*/", j + 2);
      if (k < 0) fail2("a comment without its closing */");
      if (text2.startsWith(" -}}", k + 2)) {
        pos = k + 6;
        trimNext = true;
      } else if (text2.startsWith("}}", k + 2)) pos = k + 4;
      else fail2("a comment that does not close its action");
      continue;
    }
    const { tokens, end, trimRight } = lexAction(text2, j, fail2);
    const source = text2.slice(i, end);
    pos = end;
    trimNext = trimRight;
    const failAt = (what) => fail2(what, source);
    if (!tokens.length) failAt("an empty action");
    const [first, second] = tokens;
    const keyword = first.t === "word" ? first.v : null;
    if (keyword === "if" || keyword === "with") {
      const node = keyword === "if" ? { t: "if", branches: [{ cond: pipeline(tokens.slice(1), failAt), body: [], source }], otherwise: null } : { t: "with", pipe: pipeline(tokens.slice(1), failAt), body: [], otherwise: null, source };
      top().into.push(node);
      stack.push({ node, into: keyword === "if" ? node.branches[0].body : node.body });
    } else if (keyword === "else") {
      const { node } = top();
      if (node === root || node.otherwise) failAt("an else outside if or with");
      if (second?.t === "word" && second.v === "if" && node.t === "if") {
        const branch = { cond: pipeline(tokens.slice(2), failAt), body: [], source };
        node.branches.push(branch);
        top().into = branch.body;
      } else if (tokens.length === 1) {
        node.otherwise = [];
        top().into = node.otherwise;
      } else failAt(`else ${second.v ?? second.t}`);
    } else if (keyword === "end") {
      if (tokens.length !== 1) failAt("end with arguments");
      if (stack.length === 1) failAt("an end without if or with");
      stack.pop();
    } else if (["range", "define", "template", "block", "break", "continue"].includes(keyword)) {
      failAt(keyword);
    } else {
      top().into.push({ t: "action", pipe: pipeline(tokens, failAt), source });
    }
  }
  if (stack.length > 1) fail2(`an ${stack.at(-1).node.t} without its end`);
  return root.body;
}
function pipeline(tokens, fail2) {
  if (!tokens.length) fail2("an empty pipeline");
  const variable = tokens.find((t) => t.t === "variable");
  if (variable) fail2(`the variable ${variable.v}`);
  if (tokens.some((t) => t.t === ":=" || t.t === "=")) fail2("an assignment");
  if (tokens.some((t) => t.t === ",")) fail2("a range declaration");
  const commands2 = [];
  let p = 0;
  const operand = () => {
    const t = tokens[p++];
    if (!t) fail2("a pipeline that ends early");
    if (t.t === "(") {
      let depth = 1;
      const start = p;
      while (p < tokens.length && depth) {
        if (tokens[p].t === "(") depth++;
        if (tokens[p].t === ")") depth--;
        p++;
      }
      if (depth) fail2("a ( without its )");
      return { t: "paren", pipe: pipeline(tokens.slice(start, p - 1), fail2) };
    }
    if (t.t === ")" || t.t === "|") fail2(`an unexpected ${t.t}`);
    if (t.t === "word") {
      if (t.v === "true" || t.v === "false") return { t: "bool", v: t.v === "true" };
      if (t.v === "nil") fail2("nil");
      return { t: "function", v: t.v };
    }
    return t;
  };
  let command = [];
  while (p < tokens.length) {
    if (tokens[p].t === "|") {
      if (!command.length) fail2("an empty command in a pipeline");
      commands2.push(command);
      command = [];
      p++;
      continue;
    }
    command.push(operand());
  }
  if (!command.length) fail2("an empty command in a pipeline");
  commands2.push(command);
  return commands2;
}
var str = (s, dep = []) => ({ s, dep });
var truth = (v) => "b" in v ? v.b : v.s !== "";
var show = (v) => "b" in v ? String(v.b) : JSON.stringify(v.s);
function evaluate(text2, fields, where) {
  if (typeof text2 !== "string") throw new Refusal(`${where}: ${JSON.stringify(text2)} is not a string`);
  const fail2 = (what, source) => {
    throw new Refusal(`${where} ${JSON.stringify(text2)}: ${source ? `${source}: ` : ""}${what}, which the action does not read: the templates of an installer use ${FIELDS.map((f) => `.${f}`).join(" ")} and ${FUNCTIONS.join(" ")}`);
  };
  const refuse8 = (source, what) => {
    throw new Refusal(`${where} ${JSON.stringify(text2)}: ${source}: ${what}`);
  };
  const tree = parse2(text2, fail2);
  const out = [];
  const dep = /* @__PURE__ */ new Set();
  const write = (v, source) => {
    if ("b" in v) return out.push(String(v.b));
    if (!v.dep.length && v.s.includes("$")) refuse8(source, `${JSON.stringify(v.s)} holds $, which an installer cannot write`);
    for (const d of v.dep) dep.add(d);
    out.push(v.s);
  };
  const independent = (v, source, role) => {
    if (v.dep.length) refuse8(source, `${role} ${v.dep.join(", ")}, which differs per release; a release must not decide a name, so ${v.dep.length > 1 ? "they" : "it"} may only be written out`);
    return v;
  };
  const field = (op, dot, source) => {
    const [name, ...rest] = op.chain;
    if (rest.length) fail2(`.${op.chain.join(".")}`, source);
    if (!FIELDS.includes(name)) fail2(RUST_FIELDS.includes(name) ? `.${name}, a field of the builds of Rust` : `.${name}`, source);
    if (!(name in fields)) refuse8(source, `.${name} is not set in ${where.replace(/\[\d+\]/g, "[]")}`);
    return fields[name];
  };
  const call = (name, args, source) => {
    if (!FUNCTIONS.includes(name)) fail2(`the function ${name}`, source);
    for (const a of args) independent(a, source, `${name} takes`);
    const arity = { eq: [2, Infinity], ne: [2, 2], and: [1, Infinity], or: [1, Infinity], not: [1, 1], title: [1, 1], tolower: [1, 1], toupper: [1, 1], trim: [1, 1], replace: [3, 3], trimprefix: [2, 2], trimsuffix: [2, 2] }[name];
    if (args.length < arity[0] || args.length > arity[1]) refuse8(source, `${name} takes ${arity[0] === arity[1] ? arity[0] : `at least ${arity[0]}`} argument(s), not ${args.length}`);
    const strings = () => {
      for (const a of args) if (!("s" in a)) refuse8(source, `${name} takes strings, not ${show(a)}`);
      return args.map((a) => a.s);
    };
    const comparable = (a, b) => {
      if ("b" in a !== "b" in b) refuse8(source, `${name} compares ${show(a)} with ${show(b)}, values of different types`);
      return "b" in a ? a.b === b.b : a.s === b.s;
    };
    switch (name) {
      case "eq":
        return { b: args.slice(1).some((b) => comparable(args[0], b)), dep: [] };
      case "ne":
        return { b: !comparable(args[0], args[1]), dep: [] };
      case "and":
        return args.find((a) => !truth(a)) || args.at(-1);
      case "or":
        return args.find((a) => truth(a)) || args.at(-1);
      case "not":
        return { b: !truth(args[0]), dep: [] };
      case "title": {
        const [w] = strings();
        if (!/^[A-Za-z0-9]+$/.test(w)) refuse8(source, `title takes ${JSON.stringify(w)}; the action title-cases a single word of ASCII letters and digits`);
        return str(w.toLowerCase().replace(/[a-z]/, (c) => c.toUpperCase()));
      }
      case "tolower":
        return str(strings()[0].toLowerCase());
      case "toupper":
        return str(strings()[0].toUpperCase());
      case "trim":
        return str(strings()[0].trim());
      case "replace": {
        const [s, from, to] = strings();
        return str(from === "" ? [...s].join(to).replace(/^/, to) + (s ? to : "") : s.split(from).join(to));
      }
      case "trimprefix": {
        const [s, x] = strings();
        return str(s.startsWith(x) ? s.slice(x.length) : s);
      }
      case "trimsuffix": {
        const [s, x] = strings();
        return str(x && s.endsWith(x) ? s.slice(0, -x.length) : s);
      }
    }
  };
  const operand = (op, dot, source) => {
    switch (op.t) {
      case "string":
        return str(op.v);
      case "bool":
        return { b: op.v, dep: [] };
      case "field":
        return field(op, dot, source);
      case "dot":
        if (!dot) refuse8(source, "the dot outside with names the fields of GoReleaser, not a value");
        return dot;
      case "paren":
        return run(op.pipe, dot, source);
      case "function":
        return call(op.v, [], source);
      default:
        fail2(op.t, source);
    }
  };
  const run = (commands2, dot, source) => {
    let piped = null;
    for (const command of commands2) {
      const [head, ...rest] = command;
      if (head.t === "function") {
        const args = rest.map((a) => operand(a, dot, source));
        if (piped) args.push(piped);
        piped = call(head.v, args, source);
      } else {
        if (rest.length) fail2(`${head.v ?? head.t} with arguments`, source);
        if (piped) fail2(`a value piped into ${head.v ?? head.t}`, source);
        piped = operand(head, dot, source);
      }
    }
    return piped;
  };
  const walk = (nodes, dot, emit) => {
    for (const n of nodes) {
      if (n.t === "text") {
        if (emit) out.push(n.v);
        if (n.v.includes("$")) refuse8(JSON.stringify(n.v), "text with $, which an installer cannot write");
      } else if (n.t === "action") {
        const v = run(n.pipe, dot, n.source);
        if (emit) write(v, n.source);
        else if ("s" in v && !v.dep.length && v.s.includes("$")) refuse8(n.source, `${JSON.stringify(v.s)} holds $, which an installer cannot write`);
      } else if (n.t === "if") {
        let taken = false;
        for (const b of n.branches) {
          const c = independent(run(b.cond, dot, b.source), b.source, "a condition over");
          const now = !taken && truth(c);
          walk(b.body, dot, emit && now);
          taken ||= now;
        }
        if (n.otherwise) walk(n.otherwise, dot, emit && !taken);
      } else if (n.t === "with") {
        const v = independent(run(n.pipe, dot, n.source), n.source, "a condition over");
        walk(n.body, v, emit && truth(v));
        if (n.otherwise) walk(n.otherwise, dot, emit && !truth(v));
      }
    }
  };
  walk(tree, null, true);
  return { s: out.join(""), dep: [...dep] };
}
var releaseFields = (project) => ({
  ProjectName: str(project),
  Version: str(PLACEHOLDER.Version, [".Version"]),
  Tag: str(PLACEHOLDER.Tag, [".Tag"])
});

// scripts/yaml.mjs
var YamlError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "YamlError";
  }
};
var isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var DEFAULT_MAX_DEPTH = 64;
var DEFAULT_MAX_NODES = 1e4;
function setOwn(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}
function fail(line2, msg) {
  throw new YamlError(`line ${line2 + 1}: ${msg}`);
}
function checkDepth(depth, budget, lineNum) {
  if (depth > budget.maxDepth) {
    const msg = `maximum nesting depth (${budget.maxDepth}) exceeded`;
    if (lineNum !== void 0) fail(lineNum, msg);
    throw new YamlError(msg);
  }
}
function consumeNode(budget, lineNum) {
  budget.nodes++;
  if (budget.nodes > budget.maxNodes) {
    const msg = `maximum YAML node limit (${budget.maxNodes}) exceeded`;
    if (lineNum !== void 0) fail(lineNum, msg);
    throw new YamlError(msg);
  }
}
function deepClone(v, budget, depth, lineNum) {
  checkDepth(depth, budget, lineNum);
  consumeNode(budget, lineNum);
  if (Array.isArray(v)) {
    const out = [];
    for (let i = 0; i < v.length; i++) {
      out.push(deepClone(v[i], budget, depth + 1, lineNum));
    }
    return out;
  }
  if (isPlainObject(v)) {
    const out = /* @__PURE__ */ Object.create(null);
    for (const [k, val] of Object.entries(v)) {
      setOwn(out, k, deepClone(val, budget, depth + 1, lineNum));
    }
    return out;
  }
  return v;
}
function stripComment(s) {
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote === '"') {
      if (ch === "\\") i++;
      else if (ch === '"') quote = null;
    } else if (quote === "'") {
      if (ch === "'" && s[i + 1] === "'") i++;
      else if (ch === "'") quote = null;
    } else {
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === "#" && (i === 0 || s[i - 1] === " " || s[i - 1] === "	")) return s.slice(0, i);
    }
  }
  return s;
}
function indentOf(line2, lineNum) {
  let i = 0;
  while (i < line2.length && line2[i] === " ") i++;
  if (line2[i] === "	") {
    const rest = line2.slice(i).trim();
    if (rest && !rest.startsWith("#")) fail(lineNum, "tabs are not allowed for indentation");
  }
  return i;
}
function isBlankOrComment(line2) {
  const t = line2.trim();
  return t === "" || t.startsWith("#");
}
function isDocStart(line2) {
  return line2 === "---" || /^---[ \t]+(?:#.*)?$/.test(line2);
}
function isDocEnd(line2) {
  return line2 === "..." || /^\.\.\.[ \t]+(?:#.*)?$/.test(line2);
}
function isSeqEntry(content) {
  return content === "-" || content.startsWith("- ") || content.startsWith("-	");
}
function parsePlainScalar(raw) {
  const s = raw.trim();
  if (s === "" || s === "null" || s === "Null" || s === "NULL" || s === "~") return null;
  if (s === "true" || s === "True" || s === "TRUE") return true;
  if (s === "false" || s === "False" || s === "FALSE") return false;
  if (/^[+-]?(?:0|[1-9](?:_?[0-9])*)$/.test(s)) {
    const n = Number(s.replaceAll("_", ""));
    if (Number.isSafeInteger(n)) return n;
  }
  let m;
  if (m = /^([+-]?)0[xX]_?([0-9a-fA-F](?:_?[0-9a-fA-F])*)$/.exec(s)) {
    const abs = parseInt(m[2].replaceAll("_", ""), 16);
    const n = m[1] === "-" && abs !== 0 ? -abs : abs;
    if (Number.isSafeInteger(n)) return n;
  }
  if (m = /^([+-]?)0o_?([0-7](?:_?[0-7])*)$/.exec(s)) {
    const abs = parseInt(m[2].replaceAll("_", ""), 8);
    const n = m[1] === "-" && abs !== 0 ? -abs : abs;
    if (Number.isSafeInteger(n)) return n;
  }
  if (m = /^([+-]?)0b_?([01](?:_?[01])*)$/.exec(s)) {
    const abs = parseInt(m[2].replaceAll("_", ""), 2);
    const n = m[1] === "-" && abs !== 0 ? -abs : abs;
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^[+-]?0B_?[01](?:_?[01])*$/.test(s)) {
    throw new YamlError(`cannot decode ${JSON.stringify(s)} as !!int: illegal number ${JSON.stringify(s)}`);
  }
  if (m = /^([+-]?)0_?([0-7](?:_?[0-7])*)$/.exec(s)) {
    const abs = parseInt(m[2].replaceAll("_", ""), 8);
    const n = m[1] === "-" && abs !== 0 ? -abs : abs;
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^[+-]?(?:[0-9](?:_?[0-9])*\.(?:[0-9](?:_?[0-9])*)?|\.[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/.test(s) || /^[+-]?[0-9](?:_?[0-9])*[eE][+-]?[0-9](?:_?[0-9])*$/.test(s)) {
    const n = Number(s.replaceAll("_", ""));
    if (Number.isFinite(n)) return n;
  }
  return s;
}
function applyTag(tag, value, raw, lineNum) {
  if (!tag) return value;
  switch (tag) {
    case "!!str":
      return value === null ? "" : String(raw !== void 0 ? raw : value);
    case "!!null":
      return null;
    case "!!bool":
      if (typeof value === "boolean") return value;
      if (String(value).toLowerCase() === "true") return true;
      if (String(value).toLowerCase() === "false") return false;
      fail(lineNum, `invalid !!bool value ${JSON.stringify(value)}`);
    case "!!int": {
      const n = Number(value);
      if (!Number.isSafeInteger(n)) fail(lineNum, `invalid !!int value ${JSON.stringify(value)}`);
      return n;
    }
    case "!!float": {
      const n = Number(value);
      if (Number.isNaN(n)) fail(lineNum, `invalid !!float value ${JSON.stringify(value)}`);
      return n;
    }
    default:
      return value;
  }
}
function decodeDoubleQuoted(src, pos, lineNum) {
  let out = "";
  let i = pos + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"') return { value: out, end: i + 1 };
    if (ch === "\\") {
      i++;
      if (i >= src.length) fail(lineNum, "unterminated escape in double-quoted string");
      const esc = src[i];
      switch (esc) {
        case "0":
          out += "\0";
          i++;
          break;
        case "a":
          out += "\x07";
          i++;
          break;
        case "b":
          out += "\b";
          i++;
          break;
        case "t":
        case "	":
          out += "	";
          i++;
          break;
        case "n":
          out += "\n";
          i++;
          break;
        case "v":
          out += "\v";
          i++;
          break;
        case "f":
          out += "\f";
          i++;
          break;
        case "r":
          out += "\r";
          i++;
          break;
        case "e":
          out += "\x1B";
          i++;
          break;
        case " ":
          out += " ";
          i++;
          break;
        case '"':
          out += '"';
          i++;
          break;
        case "/":
          out += "/";
          i++;
          break;
        case "\\":
          out += "\\";
          i++;
          break;
        case "N":
          out += "\x85";
          i++;
          break;
        case "_":
          out += "\xA0";
          i++;
          break;
        case "L":
          out += "\u2028";
          i++;
          break;
        case "P":
          out += "\u2029";
          i++;
          break;
        case "x": {
          const hex = src.slice(i + 1, i + 3);
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail(lineNum, `invalid \\x escape`);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 3;
          break;
        }
        case "u": {
          const hex = src.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail(lineNum, `invalid \\u escape`);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 5;
          break;
        }
        case "U": {
          const hex = src.slice(i + 1, i + 9);
          if (!/^[0-9a-fA-F]{8}$/.test(hex)) fail(lineNum, `invalid \\U escape`);
          out += String.fromCodePoint(parseInt(hex, 16));
          i += 9;
          break;
        }
        case "\n": {
          i++;
          while (i < src.length && (src[i] === " " || src[i] === "	")) i++;
          break;
        }
        default:
          fail(lineNum, `unknown escape \\${esc} in double-quoted string`);
      }
    } else if (ch === "\n") {
      out = out.replace(/[ \t]+$/, "");
      let blanks = 0;
      while (i < src.length && src[i] === "\n") {
        blanks++;
        i++;
        while (i < src.length && (src[i] === " " || src[i] === "	")) i++;
      }
      out += blanks === 1 ? " " : "\n".repeat(blanks - 1);
    } else {
      out += ch;
      i++;
    }
  }
  fail(lineNum, "unterminated double-quoted string");
}
function decodeSingleQuoted(src, pos, lineNum) {
  let out = "";
  let i = pos + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "'") {
      if (src[i + 1] === "'") {
        out += "'";
        i += 2;
      } else {
        return { value: out, end: i + 1 };
      }
    } else if (ch === "\n") {
      out = out.replace(/[ \t]+$/, "");
      let blanks = 0;
      while (i < src.length && src[i] === "\n") {
        blanks++;
        i++;
        while (i < src.length && (src[i] === " " || src[i] === "	")) i++;
      }
      out += blanks === 1 ? " " : "\n".repeat(blanks - 1);
    } else {
      out += ch;
      i++;
    }
  }
  fail(lineNum, "unterminated single-quoted string");
}
function findMappingColon(content, lineNum) {
  if (!content) return -1;
  if (content[0] === '"') {
    let q2;
    try {
      q2 = decodeDoubleQuoted(content, 0, lineNum);
    } catch {
      return -1;
    }
    let j = q2.end;
    while (j < content.length && content[j] === " ") j++;
    if (content[j] === ":" && (j + 1 === content.length || content[j + 1] === " " || content[j + 1] === "	")) {
      return j;
    }
    return -1;
  }
  if (content[0] === "'") {
    let q2;
    try {
      q2 = decodeSingleQuoted(content, 0, lineNum);
    } catch {
      return -1;
    }
    let j = q2.end;
    while (j < content.length && content[j] === " ") j++;
    if (content[j] === ":" && (j + 1 === content.length || content[j + 1] === " " || content[j + 1] === "	")) {
      return j;
    }
    return -1;
  }
  if (content[0] === "[" || content[0] === "{" || content[0] === "*" || content[0] === "&") return -1;
  let quote = null;
  let depth = 0;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (quote === '"') {
      if (ch === "\\") i++;
      else if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'" && content[i + 1] === "'") i++;
      else if (ch === "'") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[" || ch === "{") {
      depth++;
      continue;
    }
    if (ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0) {
      if (ch === "#" && (i === 0 || content[i - 1] === " " || content[i - 1] === "	")) return -1;
      if (ch === ":" && (i + 1 === content.length || content[i + 1] === " " || content[i + 1] === "	")) {
        return i;
      }
    }
  }
  return -1;
}
function parseKey(raw, lineNum) {
  const s = raw.trim();
  if (s === "") return { key: "", quoted: false };
  if (s[0] === '"') {
    const q2 = decodeDoubleQuoted(s, 0, lineNum);
    if (q2.end !== s.length) fail(lineNum, `unexpected text after double-quoted key`);
    return { key: q2.value, quoted: true };
  }
  if (s[0] === "'") {
    const q2 = decodeSingleQuoted(s, 0, lineNum);
    if (q2.end !== s.length) fail(lineNum, `unexpected text after single-quoted key`);
    return { key: q2.value, quoted: true };
  }
  return { key: s, quoted: false };
}
function parseNodeProps(s) {
  let rest = s.trimStart();
  let anchor = null;
  let tag = null;
  for (let pass = 0; pass < 2; pass++) {
    if (rest.startsWith("&") && !anchor) {
      const m = /^&([^\s,[\]{}]+)(?:[ \t]+(.*))?$/.exec(rest);
      if (!m) break;
      anchor = m[1];
      rest = (m[2] || "").trimStart();
    } else if (rest.startsWith("!") && !tag) {
      const m = /^(!\S*)(?:[ \t]+(.*))?$/.exec(rest);
      if (!m) break;
      tag = m[1];
      rest = (m[2] || "").trimStart();
    }
  }
  return { anchor, tag, rest };
}
function parseBlockScalarHeader(s, lineNum) {
  const clean2 = stripComment(s).trim();
  const m = /^([|>])([+-]?[1-9]?|[1-9]?[+-]?)$/.exec(clean2);
  if (!m) fail(lineNum, `invalid block scalar header ${JSON.stringify(s)}`);
  const style = m[1];
  const mods = m[2];
  let chomp = "clip";
  let explicitIndent = null;
  for (const c of mods) {
    if (c === "-") chomp = "strip";
    else if (c === "+") chomp = "keep";
    else explicitIndent = Number(c);
  }
  return { style, chomp, explicitIndent };
}
function applyMerge(target, explicitKeys, merged, budget, depth, lineNum) {
  const sources = Array.isArray(merged) ? merged : [merged];
  for (const src of sources) {
    if (!isPlainObject(src)) fail(lineNum, "merge key << expects a mapping or sequence of mappings");
    for (const [k, v] of Object.entries(src)) {
      if (!explicitKeys.has(k) && !Object.hasOwn(target, k)) {
        setOwn(target, k, deepClone(v, budget, depth + 1, lineNum));
      }
    }
  }
}
function parseYaml(text2, { maxDepth = DEFAULT_MAX_DEPTH, maxNodes = DEFAULT_MAX_NODES } = {}) {
  if (typeof text2 !== "string") throw new YamlError("input must be a string");
  if (!Number.isInteger(maxDepth) || maxDepth < 1) throw new YamlError("maxDepth must be a positive integer");
  if (!Number.isInteger(maxNodes) || maxNodes < 1) throw new YamlError("maxNodes must be a positive integer");
  const normalized = text2.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const budget = { maxDepth, maxNodes, nodes: 0 };
  const state = { lines, idx: 0, anchors: /* @__PURE__ */ new Map() };
  function skipIgnorable() {
    while (state.idx < state.lines.length && isBlankOrComment(state.lines[state.idx])) {
      state.idx++;
    }
  }
  function peekNextContentLine() {
    let i = state.idx;
    while (i < state.lines.length && isBlankOrComment(state.lines[i])) i++;
    if (i >= state.lines.length || isDocEnd(state.lines[i]) || isDocStart(state.lines[i])) return null;
    return { idx: i, indent: indentOf(state.lines[i], i), content: state.lines[i].slice(indentOf(state.lines[i], i)) };
  }
  function parseBlockScalar(headerText, parentIndent, headerLine) {
    const { style, chomp, explicitIndent } = parseBlockScalarHeader(headerText, headerLine);
    const rawLines = [];
    let baseIndent = explicitIndent !== null ? parentIndent + explicitIndent : null;
    while (state.idx < state.lines.length) {
      const line2 = state.lines[state.idx];
      if (isDocEnd(line2) || isDocStart(line2)) break;
      if (line2.trim() === "") {
        rawLines.push(line2);
        state.idx++;
        continue;
      }
      let spaces = 0;
      while (spaces < line2.length && line2[spaces] === " ") spaces++;
      if (baseIndent === null) {
        if (spaces <= parentIndent) break;
        baseIndent = spaces;
      }
      if (spaces < baseIndent) break;
      rawLines.push(line2);
      state.idx++;
    }
    if (baseIndent === null) baseIndent = parentIndent + 1;
    const contentLines = rawLines.map((l) => {
      if (l.trim() === "" && l.length <= baseIndent) return "";
      return l.slice(baseIndent);
    });
    let trailingEmpty = 0;
    while (contentLines.length > 0 && contentLines[contentLines.length - 1] === "") {
      contentLines.pop();
      trailingEmpty++;
    }
    let body = "";
    if (contentLines.length > 0) {
      if (style === "|") {
        body = contentLines.join("\n");
      } else {
        const isMoreIndented = (l) => l.length > 0 && (l[0] === " " || l[0] === "	");
        let res = contentLines[0];
        let prevMore = isMoreIndented(contentLines[0]);
        let emptyCount = 0;
        for (let i = 1; i < contentLines.length; i++) {
          const cur = contentLines[i];
          if (cur === "") {
            emptyCount++;
            continue;
          }
          const curMore = isMoreIndented(cur);
          if (emptyCount > 0) {
            res += "\n".repeat(prevMore || curMore ? emptyCount + 1 : emptyCount);
            emptyCount = 0;
          } else if (prevMore || curMore) {
            res += "\n";
          } else {
            res += " ";
          }
          res += cur;
          prevMore = curMore;
        }
        body = res;
      }
    }
    if (chomp === "strip") return body;
    if (chomp === "keep") {
      if (contentLines.length === 0) return "\n".repeat(trailingEmpty);
      return body + "\n" + "\n".repeat(trailingEmpty);
    }
    return contentLines.length === 0 ? "" : body + "\n";
  }
  function parseFlowFrom(firstLineText, startLineNum, startDepth) {
    const cursor = {
      lineIdx: startLineNum,
      text: firstLineText,
      pos: 0
    };
    function advanceLine() {
      state.idx++;
      if (state.idx >= state.lines.length) return false;
      cursor.lineIdx = state.idx;
      cursor.text = state.lines[state.idx];
      cursor.pos = 0;
      return true;
    }
    function skipWS() {
      while (true) {
        while (cursor.pos < cursor.text.length && (cursor.text[cursor.pos] === " " || cursor.text[cursor.pos] === "	")) {
          cursor.pos++;
        }
        if (cursor.pos < cursor.text.length && cursor.text[cursor.pos] === "#") {
          cursor.pos = cursor.text.length;
        }
        if (cursor.pos < cursor.text.length) return true;
        if (!advanceLine()) return false;
      }
    }
    function readQuotedFlow(quoteChar) {
      let buf = cursor.text.slice(cursor.pos);
      const qStartLine = cursor.lineIdx;
      while (true) {
        try {
          const decoded = quoteChar === '"' ? decodeDoubleQuoted(buf, 0, qStartLine) : decodeSingleQuoted(buf, 0, qStartLine);
          const consumedOnLastLine = decoded.end - (buf.length - cursor.text.length + (cursor.lineIdx === qStartLine ? cursor.pos : 0));
          cursor.pos = cursor.lineIdx === qStartLine ? cursor.pos + decoded.end : consumedOnLastLine;
          return decoded.value;
        } catch (err) {
          if (!/unterminated/.test(err.message)) throw err;
          if (!advanceLine()) throw err;
          buf += "\n" + cursor.text;
        }
      }
    }
    function parseFlowValue(inMappingKey = false, depth = startDepth) {
      if (!skipWS()) fail(cursor.lineIdx, "unexpected end of input in flow collection");
      checkDepth(depth, budget, cursor.lineIdx);
      let anchor = null;
      let tag = null;
      for (let pass = 0; pass < 2; pass++) {
        if (cursor.text[cursor.pos] === "&" && !anchor) {
          const m = /^&([^\s,[\]{}]+)/.exec(cursor.text.slice(cursor.pos));
          if (!m) fail(cursor.lineIdx, "invalid anchor in flow collection");
          anchor = m[1];
          cursor.pos += m[0].length;
          if (!skipWS()) fail(cursor.lineIdx, "unexpected end of input after anchor");
        } else if (cursor.text[cursor.pos] === "!" && !tag) {
          const m = /^(!\S*)/.exec(cursor.text.slice(cursor.pos));
          if (!m) break;
          tag = m[1];
          cursor.pos += m[0].length;
          if (!skipWS()) fail(cursor.lineIdx, "unexpected end of input after tag");
        }
      }
      const ch = cursor.text[cursor.pos];
      let val;
      let rawStr;
      if (ch === "[") {
        val = parseFlowSeq(depth);
      } else if (ch === "{") {
        val = parseFlowMap(depth);
      } else if (ch === '"' || ch === "'") {
        if (!inMappingKey) consumeNode(budget, cursor.lineIdx);
        val = readQuotedFlow(ch);
        rawStr = val;
      } else if (ch === "*") {
        const m = /^\*([^\s,[\]{}]+)/.exec(cursor.text.slice(cursor.pos));
        if (!m) fail(cursor.lineIdx, "invalid alias in flow collection");
        cursor.pos += m[0].length;
        if (!state.anchors.has(m[1])) fail(cursor.lineIdx, `unknown alias *${m[1]}`);
        val = deepClone(state.anchors.get(m[1]), budget, depth, cursor.lineIdx);
      } else {
        if (!inMappingKey) consumeNode(budget, cursor.lineIdx);
        const start = cursor.pos;
        while (cursor.pos < cursor.text.length) {
          const c = cursor.text[cursor.pos];
          if (c === "," || c === "]" || c === "}") break;
          if (c === "#" && cursor.pos > start && (cursor.text[cursor.pos - 1] === " " || cursor.text[cursor.pos - 1] === "	")) break;
          if (inMappingKey && c === ":") {
            const next = cursor.text[cursor.pos + 1];
            if (next === void 0 || next === " " || next === "	" || next === "," || next === "}" || next === "]") break;
          }
          cursor.pos++;
        }
        rawStr = cursor.text.slice(start, cursor.pos).trim();
        val = inMappingKey ? rawStr : parsePlainScalar(rawStr);
      }
      val = applyTag(tag, val, rawStr, cursor.lineIdx);
      if (anchor) state.anchors.set(anchor, val);
      return val;
    }
    function parseFlowSeq(depth) {
      const openLine = cursor.lineIdx;
      checkDepth(depth, budget, openLine);
      consumeNode(budget, openLine);
      cursor.pos++;
      const arr = [];
      while (true) {
        if (!skipWS()) fail(openLine, "unterminated flow sequence [");
        if (cursor.text[cursor.pos] === "]") {
          cursor.pos++;
          return arr;
        }
        arr.push(parseFlowValue(false, depth + 1));
        if (!skipWS()) fail(openLine, "unterminated flow sequence [");
        if (cursor.text[cursor.pos] === ",") {
          cursor.pos++;
          continue;
        }
        if (cursor.text[cursor.pos] === "]") {
          cursor.pos++;
          return arr;
        }
        fail(cursor.lineIdx, `expected ',' or ']' in flow sequence, got ${JSON.stringify(cursor.text[cursor.pos])}`);
      }
    }
    function parseFlowMap(depth) {
      const openLine = cursor.lineIdx;
      checkDepth(depth, budget, openLine);
      consumeNode(budget, openLine);
      cursor.pos++;
      const obj = /* @__PURE__ */ Object.create(null);
      const explicitKeys = /* @__PURE__ */ new Set();
      while (true) {
        if (!skipWS()) fail(openLine, "unterminated flow mapping {");
        if (cursor.text[cursor.pos] === "}") {
          cursor.pos++;
          return obj;
        }
        const keyLine = cursor.lineIdx;
        const keyQuoted = cursor.text[cursor.pos] === '"' || cursor.text[cursor.pos] === "'";
        const key = String(parseFlowValue(true, depth + 1));
        if ((keyQuoted || key !== "<<") && explicitKeys.has(key)) {
          fail(keyLine, `duplicate key ${JSON.stringify(key)}`);
        }
        if (!skipWS()) fail(openLine, "unterminated flow mapping {");
        if (cursor.text[cursor.pos] !== ":") {
          fail(cursor.lineIdx, `expected ':' after key ${JSON.stringify(key)} in flow mapping`);
        }
        cursor.pos++;
        if (!skipWS()) fail(openLine, "unterminated flow mapping {");
        let val;
        if (cursor.text[cursor.pos] === "," || cursor.text[cursor.pos] === "}") {
          checkDepth(depth + 1, budget, cursor.lineIdx);
          consumeNode(budget, cursor.lineIdx);
          val = null;
        } else {
          val = parseFlowValue(false, depth + 1);
        }
        if (!keyQuoted && key === "<<") {
          applyMerge(obj, explicitKeys, val, budget, depth, cursor.lineIdx);
        } else {
          setOwn(obj, key, val);
          explicitKeys.add(key);
        }
        if (!skipWS()) fail(openLine, "unterminated flow mapping {");
        if (cursor.text[cursor.pos] === ",") {
          cursor.pos++;
          continue;
        }
        if (cursor.text[cursor.pos] === "}") {
          cursor.pos++;
          return obj;
        }
        fail(cursor.lineIdx, `expected ',' or '}' in flow mapping, got ${JSON.stringify(cursor.text[cursor.pos])}`);
      }
    }
    const result = parseFlowValue(false, startDepth);
    const tail = stripComment(cursor.text.slice(cursor.pos)).trim();
    if (tail) fail(cursor.lineIdx, `unexpected trailing content after flow collection: ${JSON.stringify(tail)}`);
    state.idx++;
    return result;
  }
  function parseQuotedBlock(inlineText, startLineNum) {
    const quoteChar = inlineText[0];
    let buf = inlineText;
    while (true) {
      try {
        const decoded = quoteChar === '"' ? decodeDoubleQuoted(buf, 0, startLineNum) : decodeSingleQuoted(buf, 0, startLineNum);
        const tail = stripComment(buf.slice(decoded.end)).trim();
        if (tail) fail(state.idx, `unexpected trailing content after quoted string: ${JSON.stringify(tail)}`);
        state.idx++;
        return decoded.value;
      } catch (err) {
        if (!/unterminated/.test(err.message)) throw err;
        state.idx++;
        if (state.idx >= state.lines.length) throw err;
        buf += "\n" + state.lines[state.idx];
      }
    }
  }
  function parseInlineValue(rawValue, parentIndent, lineNum, { allowSameIndentSeq = false, depth = 0 } = {}) {
    checkDepth(depth, budget, lineNum);
    const { anchor, tag, rest } = parseNodeProps(rawValue);
    const stripped = stripComment(rest).trim();
    let val;
    let rawForTag;
    if (stripped === "") {
      state.idx++;
      const next = peekNextContentLine();
      if (next && (next.indent > parentIndent || allowSameIndentSeq && next.indent === parentIndent && isSeqEntry(next.content))) {
        val = parseBlock(next.indent, depth);
      } else {
        consumeNode(budget, lineNum);
        val = null;
      }
    } else if (rest[0] === "|" || rest[0] === ">") {
      consumeNode(budget, lineNum);
      state.idx++;
      val = parseBlockScalar(rest, parentIndent, lineNum);
      rawForTag = val;
    } else if (rest[0] === "[" || rest[0] === "{") {
      val = parseFlowFrom(rest, lineNum, depth);
    } else if (rest[0] === '"' || rest[0] === "'") {
      consumeNode(budget, lineNum);
      val = parseQuotedBlock(rest, lineNum);
      rawForTag = val;
    } else if (stripped.startsWith("*")) {
      const m = /^\*([^\s,[\]{}]+)$/.exec(stripped);
      if (!m) fail(lineNum, `invalid alias ${JSON.stringify(stripped)}`);
      if (!state.anchors.has(m[1])) fail(lineNum, `unknown alias *${m[1]}`);
      state.idx++;
      val = deepClone(state.anchors.get(m[1]), budget, depth, lineNum);
    } else {
      consumeNode(budget, lineNum);
      let parts = [stripped];
      state.idx++;
      let blankRun = 0;
      while (state.idx < state.lines.length) {
        const line2 = state.lines[state.idx];
        if (isDocEnd(line2) || isDocStart(line2)) break;
        if (line2.trim() === "") {
          blankRun++;
          state.idx++;
          continue;
        }
        if (line2.trimStart().startsWith("#")) {
          state.idx++;
          continue;
        }
        const ind = indentOf(line2, state.idx);
        if (ind <= parentIndent) {
          break;
        }
        const cont = stripComment(line2.slice(ind)).trim();
        if (blankRun > 0) {
          parts.push("\n".repeat(blankRun) + cont);
          blankRun = 0;
        } else {
          parts.push(" " + cont);
        }
        state.idx++;
      }
      rawForTag = parts.join("");
      val = parsePlainScalar(rawForTag);
    }
    val = applyTag(tag, val, rawForTag, lineNum);
    if (anchor) state.anchors.set(anchor, val);
    return val;
  }
  function parseBlockSequence(seqIndent, depth = 0) {
    checkDepth(depth, budget, state.idx);
    consumeNode(budget, state.idx);
    const arr = [];
    while (state.idx < state.lines.length) {
      skipIgnorable();
      if (state.idx >= state.lines.length) break;
      const line2 = state.lines[state.idx];
      if (isDocEnd(line2) || isDocStart(line2)) break;
      const ind = indentOf(line2, state.idx);
      if (ind < seqIndent) break;
      if (ind > seqIndent) fail(state.idx, `unexpected indentation in sequence`);
      const content = line2.slice(ind);
      if (!isSeqEntry(content)) break;
      const lineNum = state.idx;
      const afterDash = content.slice(1);
      let pad = 0;
      while (pad < afterDash.length && afterDash[pad] === " ") pad++;
      const itemText = afterDash.slice(pad);
      const itemCol = ind + 1 + pad;
      if (stripComment(itemText).trim() === "") {
        state.idx++;
        const next = peekNextContentLine();
        if (next && next.indent > seqIndent) {
          arr.push(parseBlock(next.indent, depth + 1));
        } else {
          checkDepth(depth + 1, budget, lineNum);
          consumeNode(budget, lineNum);
          arr.push(null);
        }
        continue;
      }
      const props = parseNodeProps(itemText);
      if ((props.anchor || props.tag) && stripComment(props.rest).trim() === "") {
        state.idx++;
        const next = peekNextContentLine();
        let v = null;
        if (next && next.indent > seqIndent) {
          v = parseBlock(next.indent, depth + 1);
        } else {
          checkDepth(depth + 1, budget, lineNum);
          consumeNode(budget, lineNum);
        }
        v = applyTag(props.tag, v, void 0, lineNum);
        if (props.anchor) state.anchors.set(props.anchor, v);
        arr.push(v);
        continue;
      }
      if (isSeqEntry(itemText)) {
        arr.push(parseCompactSequence(itemText, itemCol, lineNum, depth + 1));
        continue;
      }
      const colonIdx = findMappingColon(itemText, lineNum);
      if (colonIdx !== -1) {
        arr.push(parseBlockMapping(itemCol, { firstLineContent: itemText, firstLineNum: lineNum }, depth + 1));
        continue;
      }
      arr.push(parseInlineValue(itemText, seqIndent, lineNum, { depth: depth + 1 }));
    }
    return arr;
  }
  function parseCompactSequence(firstItemText, col, lineNum, depth) {
    const saved = state.lines[lineNum];
    state.lines[lineNum] = " ".repeat(col) + firstItemText;
    try {
      return parseBlockSequence(col, depth);
    } finally {
      state.lines[lineNum] = saved;
    }
  }
  function parseBlockMapping(mapIndent, firstOverride = null, depth = 0) {
    const startLine = firstOverride ? firstOverride.firstLineNum : state.idx;
    checkDepth(depth, budget, startLine);
    consumeNode(budget, startLine);
    const obj = /* @__PURE__ */ Object.create(null);
    const explicitKeys = /* @__PURE__ */ new Set();
    let pendingFirst = firstOverride;
    while (state.idx < state.lines.length) {
      let lineNum;
      let content;
      if (pendingFirst) {
        lineNum = pendingFirst.firstLineNum;
        content = pendingFirst.firstLineContent;
        pendingFirst = null;
      } else {
        skipIgnorable();
        if (state.idx >= state.lines.length) break;
        const line2 = state.lines[state.idx];
        if (isDocEnd(line2) || isDocStart(line2)) break;
        const ind = indentOf(line2, state.idx);
        if (ind < mapIndent) break;
        if (ind > mapIndent) fail(state.idx, `unexpected indentation in mapping`);
        content = line2.slice(ind);
        if (isSeqEntry(content)) break;
        lineNum = state.idx;
      }
      const colonIdx = findMappingColon(content, lineNum);
      if (colonIdx === -1) fail(lineNum, `expected mapping key: value`);
      const { key, quoted: quoted2 } = parseKey(content.slice(0, colonIdx), lineNum);
      if ((quoted2 || key !== "<<") && explicitKeys.has(key)) {
        fail(lineNum, `duplicate key ${JSON.stringify(key)}`);
      }
      const valText = content.slice(colonIdx + 1);
      const val = parseInlineValue(valText, mapIndent, lineNum, { allowSameIndentSeq: true, depth: depth + 1 });
      if (!quoted2 && key === "<<") {
        applyMerge(obj, explicitKeys, val, budget, depth, lineNum);
      } else {
        setOwn(obj, key, val);
        explicitKeys.add(key);
      }
    }
    return obj;
  }
  function parseBlock(minIndent, depth = 0) {
    skipIgnorable();
    if (state.idx >= state.lines.length) return null;
    const line2 = state.lines[state.idx];
    if (isDocEnd(line2) || isDocStart(line2)) return null;
    const ind = indentOf(line2, state.idx);
    if (ind < minIndent) return null;
    checkDepth(depth, budget, state.idx);
    const content = line2.slice(ind);
    if (isSeqEntry(content)) return parseBlockSequence(ind, depth);
    if (findMappingColon(content, state.idx) !== -1) return parseBlockMapping(ind, null, depth);
    return parseInlineValue(content, ind, state.idx, { depth });
  }
  skipIgnorable();
  if (state.idx < state.lines.length && isDocStart(state.lines[state.idx])) {
    state.idx++;
    skipIgnorable();
  }
  if (state.idx >= state.lines.length || isDocEnd(state.lines[state.idx])) {
    return null;
  }
  const root = parseBlock(0, 0);
  skipIgnorable();
  if (state.idx < state.lines.length && isDocEnd(state.lines[state.idx])) {
    state.idx++;
    skipIgnorable();
  }
  if (state.idx < state.lines.length) {
    fail(state.idx, `unexpected content: ${JSON.stringify(state.lines[state.idx].trim())}`);
  }
  return root;
}

// scripts/config.mjs
var GORELEASER = "v2.20.3";
var CONFIG_NAMES = [".goreleaser.yml", ".goreleaser.yaml", "goreleaser.yml", "goreleaser.yaml"];
var SUFFIX = '{{ .Version }}_{{ .Os }}_{{ .Arch }}{{ with .Arm }}v{{ . }}{{ end }}{{ with .Mips }}_{{ . }}{{ end }}{{ if not (eq .Amd64 "v1") }}{{ .Amd64 }}{{ end }}';
var DEFAULTS = {
  builder: "go",
  goos: ["linux", "darwin", "windows"],
  goarch: ["amd64", "arm64", "386"],
  goamd64: "v1",
  go386: "sse2",
  goarm: "6",
  goarm64: "v8.0",
  gomips: "hardfloat",
  goppc64: "power8",
  goriscv64: "rva20u64",
  archiveId: "default",
  formats: ["tar.gz"],
  archiveName: `{{ .ProjectName }}_${SUFFIX}`,
  binaryName: `{{ .Binary }}_${SUFFIX}`,
  universalName: "{{ .ProjectName }}",
  checksumName: "{{ .ProjectName }}_{{ .Version }}_checksums.txt",
  algorithm: "sha256"
};
var FIRST_CLASS = ["darwin_amd64", "darwin_arm64", "linux_386", "linux_amd64", "linux_arm", "linux_arm64", "windows_386", "windows_amd64"];
var VALID = new Set(
  "aixppc64 android386 androidamd64 androidarm androidarm64 darwinamd64 darwinarm64 dragonflyamd64 freebsd386 freebsdamd64 freebsdarm freebsdarm64 illumosamd64 iosarm64 jswasm wasip1wasm linux386 linuxamd64 linuxarm linuxarm64 linuxppc64 linuxppc64le linuxmips linuxmipsle linuxmips64 linuxmips64le linuxs390x linuxriscv64 linuxloong64 netbsd386 netbsdamd64 netbsdarm netbsdarm64 openbsd386 openbsdamd64 openbsdarm openbsdarm64 plan9386 plan9amd64 plan9arm solarisamd64 solarissparc solarissparc64 windowsarm64 windows386 windowsamd64 openbsdriscv64".split(" ")
);
var VARIANT = { amd64: "goamd64", 386: "go386", arm: "goarm", arm64: "goarm64", mips: "gomips", mipsle: "gomips", mips64: "gomips", mips64le: "gomips", ppc64: "goppc64", ppc64le: "goppc64", riscv64: "goriscv64" };
var VARIANTS2 = ["goamd64", "go386", "goarm", "goarm64", "gomips", "goppc64", "goriscv64"];
var RUST_TARGETS = [
  "aarch64-apple-darwin",
  "aarch64-pc-windows-gnullvm",
  "aarch64-pc-windows-msvc",
  "aarch64-unknown-linux-gnu",
  "aarch64-unknown-linux-musl",
  "arm-unknown-linux-gnueabi",
  "arm-unknown-linux-gnueabihf",
  "armv7-unknown-linux-gnueabihf",
  "arm-unknown-linux-musleabihf",
  "armv7-unknown-linux-musleabihf",
  "i686-pc-windows-gnu",
  "i686-pc-windows-msvc",
  "i686-unknown-linux-gnu",
  "loongarch64-unknown-linux-gnu",
  "loongarch64-unknown-linux-musl",
  "powerpc-unknown-linux-gnu",
  "powerpc64-unknown-linux-gnu",
  "powerpc64le-unknown-linux-gnu",
  "riscv64gc-unknown-linux-gnu",
  "riscv64gc-unknown-linux-musl",
  "s390x-unknown-linux-gnu",
  "x86_64-apple-darwin",
  "x86_64-pc-windows-gnu",
  "x86_64-pc-windows-msvc",
  "x86_64-unknown-freebsd",
  "x86_64-unknown-illumos",
  "x86_64-unknown-linux-gnu",
  "x86_64-unknown-linux-musl",
  "x86_64-unknown-netbsd"
];
var RUST_DEFAULT_TARGETS = ["x86_64-unknown-linux-gnu", "x86_64-apple-darwin", "x86_64-pc-windows-gnu", "aarch64-unknown-linux-gnu", "aarch64-apple-darwin"];
var RUST_ARCH = { aarch64: "arm64", x86_64: "amd64", i386: "386", i586: "386", i686: "386", x86: "386", loongarch64: "loong64", powerpc: "ppc", powerpc64: "ppc64", powerpc64le: "ppc64le", riscv64: "riscv64", riscv64gc: "riscv64", s390x: "s390x", arm: "arm", armv7: "arm", wasm32: "wasm" };
var RUST_ARM = { arm: "6", armv5te: "5", armv7: "7", armv7a: "7", armv7r: "7" };
var RUST_REFUSED = ["ldflags", "goos", "goarch", "goamd64", "go386", "goarm", "goarm64", "gomips", "goppc64", "goriscv64", "ignore", "buildmode", "tags", "asmflags", "overrides", "main"];
var refuse3 = (message) => {
  throw new RefusedError(message);
};
function parseConfigYaml(text2, file2, opts) {
  let cfg;
  try {
    cfg = parseYaml(text2, opts);
  } catch (err) {
    if (err instanceof YamlError) refuse3(`${file2}: not valid YAML: ${err.message}`);
    throw err;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) refuse3(`${file2}: not a mapping`);
  return cfg;
}
function parseConfig(cue, text2, file2) {
  const dir = mkdtempSync3(join4(tmpdir3(), "install-config-"));
  try {
    const path2 = join4(dir, "config.yaml");
    writeFileSync3(path2, text2);
    let out;
    try {
      out = execFileSync2(cue, ["export", "--out", "json", path2], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
    } catch (err) {
      if (err.status === void 0 || err.status === null) throw err;
      refuse3(`${file2}: not YAML cue reads: ${`${err.stderr || ""}`.replaceAll(dir, ".").trim().split("\n")[0]}`);
    }
    const cfg = JSON.parse(out);
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) refuse3(`${file2}: not a mapping`);
    return cfg;
  } finally {
    rmSync3(dir, { recursive: true, force: true });
  }
}
var noTemplate = (v, key) => {
  if (typeof v === "string" && v.includes("{{")) refuse3(`${key}: ${JSON.stringify(v)} is a template; the action reads a plain value here, so that a release decides nothing`);
  return v;
};
function scalar(v, key) {
  if (v === void 0 || v === null) return "";
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") refuse3(`${key}: ${JSON.stringify(v)} is not a string`);
  return noTemplate(v, key);
}
function list(v, key) {
  if (v === void 0 || v === null) return [];
  if (!Array.isArray(v)) refuse3(`${key}: ${JSON.stringify(v)} is not a list`);
  return v.map((x, i) => scalar(x, `${key}[${i}]`));
}
function flag(v, key) {
  if (v === void 0 || v === null || v === false) return false;
  if (v === true) return true;
  if (typeof v !== "string") refuse3(`${key}: ${JSON.stringify(v)} is not a boolean`);
  return noTemplate(v, key).trim().toLowerCase() === "true";
}
var template = (v, key, fallback) => {
  if (v === void 0 || v === null || v === "") return fallback;
  if (typeof v !== "string") refuse3(`${key}: ${JSON.stringify(v)} is not a string`);
  return v;
};
function fixTarget(t) {
  const parts = t.split("_");
  const key = VARIANT[parts[1]];
  return parts.length === 2 && key ? `${t}_${DEFAULTS[key]}` : t;
}
function parseTarget(t, key) {
  const [goos, goarch, extra, ...rest] = t.split("_");
  if (!goos || !goarch || rest.length) refuse3(`${key}: ${t} is not a build target`);
  const a = { goos, goarch };
  const field = VARIANT[goarch];
  if (extra && field) {
    if (field === "goarm") {
      const [v, abi] = extra.split(",");
      a.goarm = v;
      if (abi) a.abi = abi;
    } else a[field] = extra;
  }
  return a;
}
function targetsOf(build, key) {
  const explicit = list(build.targets, `${key}.targets`);
  if (explicit.length) {
    const set = /* @__PURE__ */ new Set();
    for (const t of explicit) {
      if (t === "go_first_class" || t === "go_118_first_class") FIRST_CLASS.forEach((x) => set.add(fixTarget(x)));
      else set.add(fixTarget(t));
    }
    return [...set].sort().map((t) => parseTarget(t, `${key}.targets`));
  }
  const of = (k, d) => {
    const v = list(build[k], `${key}.${k}`);
    return v.length ? v : d;
  };
  const goos = of("goos", DEFAULTS.goos);
  const goarch = of("goarch", DEFAULTS.goarch);
  const variants = Object.fromEntries(VARIANTS2.map((k) => [k, of(k, [DEFAULTS[k]])]));
  const ignore = (Array.isArray(build.ignore) ? build.ignore : []).map(
    (ig, i) => Object.fromEntries(["goos", "goarch", ...VARIANTS2].map((k) => [k, scalar(ig?.[k], `${key}.ignore[${i}].${k}`)]))
  );
  const targets = [];
  for (const os of goos) {
    for (const arch of goarch) {
      const field = VARIANT[arch];
      for (const v of field ? variants[field] : [""]) {
        const t = { goos: os, goarch: arch };
        if (field === "goarm") {
          const [version, abi] = v.split(",");
          t.goarm = version;
          if (abi) t.abi = abi;
        } else if (field) t[field] = v;
        if (!VALID.has(os + arch)) continue;
        const full = (k) => k === "goarm" ? [t.goarm, t.abi].filter(Boolean).join(",") : t[k] || "";
        const ignored = ignore.some((ig) => (!ig.goos || ig.goos === os) && (!ig.goarch || ig.goarch === arch) && VARIANTS2.every((k) => !ig[k] || ig[k] === full(k)));
        if (!ignored) targets.push(t);
      }
    }
  }
  return targets;
}
function stripGlibc(t) {
  const dot = t.indexOf(".");
  if (dot < 0) return t;
  const prefix = t.slice(0, dot);
  const dash = prefix.lastIndexOf("-");
  if (dash < 0) return t;
  const abi = prefix.slice(dash + 1);
  return abi.startsWith("gnu") && abi !== "gnullvm" ? prefix : t;
}
function parseRustTarget(t, key) {
  if (!/^[A-Za-z0-9_.-]+$/.test(t) || !RUST_TARGETS.includes(stripGlibc(t))) refuse3(`${key}: ${t} is not a Rust target GoReleaser ${GORELEASER} builds`);
  const [arch, , os, abi = ""] = t.split("-");
  const a = { goos: os, goarch: RUST_ARCH[arch] || arch };
  if (RUST_ARM[arch]) a.goarm = RUST_ARM[arch];
  return { ...a, builder: "rust", rustAbi: abi.split(".")[0], target: t };
}
var present = (v, k) => {
  if (v === void 0 || v === null) return false;
  if (typeof v === "string") {
    if (k === "tags") return v.trim() !== "";
    if (k === "buildmode" || k === "main") return v !== "";
    return true;
  }
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
};
function rustTargetsOf(build, key, resolved) {
  for (const k of RUST_REFUSED) {
    const v = build[k];
    if (!present(v, k) || k === "main" && resolved && v === ".") continue;
    if (k === "main") refuse3(`${key}.main: GoReleaser refuses main for builder rust; a Rust build reads Cargo.toml in dir`);
    if (k === "ignore") refuse3(`${key}.ignore: GoReleaser refuses it for builder rust; list the targets to build in targets`);
    if (k.startsWith("go")) refuse3(`${key}.${k}: GoReleaser refuses the go* keys for builder rust; list the targets to build in targets`);
    refuse3(`${key}.${k}: GoReleaser refuses it for builder rust`);
  }
  const explicit = list(build.targets, `${key}.targets`);
  const targets = explicit.length ? explicit : RUST_DEFAULT_TARGETS;
  return targets.map((t, i) => parseRustTarget(t, explicit.length ? `${key}.targets[${i}]` : `${key}.targets (the default ${t})`));
}
var GROUP_KEYS = ["abi", "goarm", "gomips", "goamd64", "go386", "goarm64", "goppc64", "goriscv64"];
var groupValue = (a, k) => (k === "abi" ? a.builder ? a.rustAbi : a.abi : a[k]) || "";
function rustGroups(binaries) {
  const full = GROUP_KEYS.some((k) => new Set(binaries.map((a) => groupValue(a, k)).filter(Boolean)).size > 1);
  const groups = /* @__PURE__ */ new Map();
  for (const a of binaries) {
    const k = [a.goos, a.goarch, ...full ? GROUP_KEYS.map((x) => groupValue(a, x)) : []].join("|");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  return groups;
}
function rustMixed(key, binaries) {
  if (!binaries.some((a) => a.builder) || !binaries.some((a) => !a.builder || a.builder === "mixed")) return null;
  return `${key} takes builds of Go and of Rust; the action models one builder per archive: give the builds of each their own archive (ids)`;
}
var clashRefusal = (clash) => clash.unknown ? `${clash.key}.no_unique_dist_dir is a template the action does not read, and ${clash.of.join(" and ")} would then share dist/${clash.path} with a Rust build: write it as true or false` : `${clash.key}: GoReleaser writes ${clash.of.join(" and ")} to one path, dist/${clash.path}, and copies one over the other: give the binary of ${clash.key} another path`;
function rustRefusal(key, groups, strip, tag, version) {
  const at = (a) => a.target || a.universal;
  for (const group of groups) {
    for (const a of group) {
      if (a.clash) return clashRefusal(a.clash);
      if (a.type !== "UniversalBinary") continue;
      const twice = a.slices.find((x, n) => a.slices.indexOf(x) !== n);
      if (twice) return `${key}: the universal binary of ${a.universal} takes two darwin/${twice} slices; the installer cannot tell them apart: build the target once`;
      if (!(a.slices.includes("amd64") && a.slices.includes("arm64"))) {
        return `${key}: the universal binary of ${a.universal} holds darwin/${a.slices.join(", darwin/")} only, and the installer would install it on every Mac: build both aarch64-apple-darwin and x86_64-apple-darwin`;
      }
    }
  }
  const byPlatform = /* @__PURE__ */ new Map();
  for (const group of groups) {
    const seen = /* @__PURE__ */ new Map();
    for (const a of group) {
      const path2 = base(expand(strip ? base(a.name) : a.name, tag, version));
      const was = seen.get(path2);
      if (was && was.target && was.target === a.target && was.extra.ID !== a.extra.ID) {
        return `${key}: the builds ${was.extra.ID} and ${a.extra.ID} both install ${path2} for ${a.target}; the installer cannot tell them apart: give the builds different binary names`;
      }
      if (was && was.universal && a.universal) return `${key}: the universal binaries of ${was.universal} and ${a.universal} both install as ${path2}; the installer cannot tell them apart: give them different name_template`;
      if (was) return `${key}: the targets ${at(was)} and ${at(a)} both install as ${path2}; the installer cannot tell them apart: build one of them`;
      seen.set(path2, a);
    }
    const p = platformKey(group[0]);
    if (byPlatform.has(p)) {
      return `${key}: the targets ${at(byPlatform.get(p))} and ${at(group[0])} both install on ${p}; the installer installs one: put each in a build and an archive of its own, with distinct names, and name the one it installs with the ids input`;
    }
    byPlatform.set(p, group[0]);
  }
  return null;
}
var targetFields = (a) => ({
  Os: str(a.goos),
  Arch: str(a.goarch),
  Amd64: str(a.goamd64 || ""),
  I386: str(a.go386 || ""),
  Arm: str(a.goarm || ""),
  Arm64: str(a.goarm64 || ""),
  Mips: str(a.gomips || ""),
  Ppc64: str(a.goppc64 || ""),
  Riscv64: str(a.goriscv64 || "")
});
var extOf = (a) => a.goarch === "wasm" ? ".wasm" : a.goos === "windows" ? ".exe" : "";
var base = (p) => p.split("/").pop();
var variantsOf = (a) => Object.fromEntries([...VARIANTS2, "abi"].filter((k) => a[k]).map((k) => [k, a[k]]));
var fullPlatform = (a) => [a.goos, a.goarch, a.abi, ...VARIANTS2.map((k) => a[k])].map((x) => x || "").join("|");
function artifactsOf(cfg, { project, where, resolved = false, tag = "", version = "" }) {
  const rel = releaseFields(project);
  const builds = Array.isArray(cfg.builds) && cfg.builds.length ? cfg.builds : [{}];
  let binaries = [];
  builds.forEach((b, i) => {
    const key = `builds[${i}]`;
    if (!b || typeof b !== "object") refuse3(`${key} is not a mapping`);
    const rustTargets = b.builder === "rust" ? rustTargetsOf(b, key, resolved) : null;
    if (flag(b.skip, `${key}.skip`)) return;
    const builder = scalar(b.builder, `${key}.builder`) || DEFAULTS.builder;
    if (builder !== "go" && builder !== "rust") refuse3(`${key}.builder: ${builder}; the action reads the builds of Go and Rust`);
    if (builder === "rust") {
      const targets = rustTargets;
      const id2 = scalar(b.id, `${key}.id`) || project;
      const tpl2 = template(b.binary, `${key}.binary`, project);
      const unique = b.no_unique_dist_dir;
      if (!(unique === void 0 || unique === null || unique === false || typeof unique === "string" && ["", "false"].includes(unique.trim().toLowerCase()))) {
        refuse3(`${key}.no_unique_dist_dir: the action reads a Rust build in a directory per target, as GoReleaser writes it by default: drop no_unique_dist_dir`);
      }
      for (const t of targets) {
        const bin = evaluate(tpl2, { ...rel, ...targetFields(t) }, `${key}.binary`);
        const ext = extOf(t);
        if (/[/\\]$/.test(bin.s)) refuse3(`${key}.binary: ${bin.s} ends with a directory; the action reads a Rust binary by its own name: name it without a trailing /`);
        const at = posix.normalize(expand(bin.s + ext, tag, version));
        if (at.startsWith("/") || at === ".." || at.startsWith("../")) {
          refuse3(`${key}.binary: ${bin.s + ext} leaves the directory of its target in dist; the action reads a Rust binary inside it: name it without .. or a leading /`);
        }
        const a = { type: "Binary", ...t, name: bin.s + ext, extra: { ID: id2, Binary: base(bin.s), Ext: ext }, binDep: bin.dep, binKey: `${key}.binary` };
        Object.defineProperty(a, "dist", { value: { key, dirs: [`${id2}_${t.target}`] } });
        binaries.push(a);
      }
      return;
    }
    const mode = scalar(b.buildmode, `${key}.buildmode`);
    if (["c-shared", "c-archive"].includes(mode)) refuse3(`${key}.buildmode: ${mode} builds a library, not a program an installer installs`);
    const id = scalar(b.id, `${key}.id`) || project;
    const tpl = template(b.binary, `${key}.binary`, project);
    for (const t of targetsOf(b, key)) {
      const bin = evaluate(tpl, { ...rel, ...targetFields(t) }, `${key}.binary`);
      const ext = extOf(t);
      const a = { type: "Binary", ...t, name: bin.s + ext, extra: { ID: id, Binary: base(bin.s), Ext: ext }, binDep: bin.dep, binKey: `${key}.binary` };
      const v = b.no_unique_dist_dir;
      const unknown = typeof v === "string" && v.includes("{{");
      const shared = v === true || typeof v === "string" && v.trim().toLowerCase() === "true";
      const own = `${id}_${t.goos}_${t.goarch}`;
      Object.defineProperty(a, "dist", { value: { key, unknown, dirs: unknown ? ["", own] : [shared ? "" : own] } });
      binaries.push(a);
    }
  });
  const universal = Array.isArray(cfg.universal_binaries) ? cfg.universal_binaries : [];
  const made = [];
  const built = [...binaries];
  const takes = [];
  universal.forEach((u, i) => {
    const key = `universal_binaries[${i}]`;
    const id = scalar(u?.id, `${key}.id`) || project;
    const ids = list(u?.ids, `${key}.ids`);
    const of = ids.length ? ids : [id];
    const replace = flag(u?.replace, `${key}.replace`);
    takes.push({ key, replace, slices: built.filter((a) => a.goos === "darwin" && of.includes(a.extra.ID)) });
    const darwin = binaries.filter((a) => a.goos === "darwin" && of.includes(a.extra.ID));
    if (!darwin.length) return;
    const name = evaluate(template(u?.name_template, `${key}.name_template`, DEFAULTS.universalName), rel, `${key}.name_template`);
    if (/[/\\]$/.test(name.s) && darwin.some((a) => a.builder)) refuse3(`${key}.name_template: ${name.s} ends with a directory; the action reads a universal binary of Rust slices by its own name: name it without a trailing /`);
    const names2 = new Set(darwin.map((a) => a.extra.Binary));
    const binary = names2.size === 1 ? darwin[0].extra.Binary : null;
    const rust = darwin.filter((a) => a.builder === "rust");
    const mark = rust.length ? { builder: rust.length === darwin.length ? "rust" : "mixed", slices: darwin.map((a) => a.goarch).sort() } : {};
    const ub = { type: "UniversalBinary", goos: "darwin", goarch: "all", ...mark, name: name.s, extra: { ID: id, Binary: binary, Ext: "" }, binDep: darwin[0].binDep, binKey: darwin[0].binKey, universal: key };
    Object.defineProperty(ub, "dist", { value: { key, dirs: [`${id}_darwin_all`] } });
    Object.defineProperty(ub, "parts", { value: darwin });
    made.push(ub);
    if (replace) binaries = binaries.filter((a) => !darwin.includes(a));
  });
  binaries.push(...made);
  for (const [n, x] of takes.entries()) {
    for (const y of takes.slice(n + 1)) {
      const both = x.slices.filter((a) => y.slices.includes(a));
      if (both.some((a) => a.builder) && (x.replace || y.replace)) {
        refuse3(`${(x.replace ? x : y).key}: replaces the slices ${both.map((a) => a.target || `${a.goos}/${a.goarch}`).join(", ")} that ${(x.replace ? y : x).key} takes too, and GoReleaser makes both at once: which one gets them depends on the run; give each universal binary its own builds, or drop replace`);
      }
    }
  }
  const escapes = (name) => {
    const at = posix.normalize(expand(name, tag, version));
    return at.startsWith("/") || at === ".." || at.startsWith("../");
  };
  if (built.some((a) => a.builder)) {
    for (const a of [...built, ...made]) {
      if (/[/\\]/.test(a.extra.ID)) {
        refuse3(`${a.dist.key}.id: ${a.extra.ID} makes a directory in dist, next to the builds of Rust: name it without / or \\`);
      }
    }
    for (const a of [...built, ...made]) {
      if (!a.builder && a.type === "Binary" && escapes(a.name)) {
        refuse3(`${a.dist.key}.binary: ${a.name} leaves the directory of its target in dist, next to the builds of Rust: name it without .. or a leading /`);
      }
      if (a.type === "UniversalBinary" && escapes(a.name)) {
        refuse3(`${a.universal}.name_template: ${a.name} leaves the directory of the universal binary in dist, next to the builds of Rust: name it without .. or a leading /`);
      }
    }
  }
  const byPath = /* @__PURE__ */ new Map();
  for (const a of [...built, ...made]) {
    for (const dir of a.dist.dirs) {
      const path2 = posix.normalize(posix.join(dir, expand(a.name, tag, version))).replace(/\/+$/, "");
      if (!byPath.has(path2)) byPath.set(path2, /* @__PURE__ */ new Set());
      byPath.get(path2).add(a);
    }
  }
  for (const [path2, set] of byPath) {
    const all = [...set];
    const twice = all.every((a) => a.type === "Binary" && a.dist.key === all[0].dist.key && a.target === all[0].target);
    if (all.length < 2 || !all.some((a) => a.builder) || twice) continue;
    const unknown = all.filter((a) => !a.dist.unknown).length < 2 && all.find((a) => a.dist.unknown);
    const by = unknown || all.find((a) => !a.builder) || all[0];
    const clash = { key: by.dist.key, path: path2, unknown: !!unknown, of: all.map((a) => a.universal ? `the universal binary of ${a.universal}` : `${a.target || `${a.goos}/${a.goarch}`} of ${a.dist.key}`) };
    for (const a of all) if (!a.clash) Object.defineProperty(a, "clash", { value: clash });
  }
  for (const u of made) {
    const c = u.parts.find((a) => a.clash)?.clash;
    if (c && !u.clash) Object.defineProperty(u, "clash", { value: c });
  }
  const out = [];
  const archives = Array.isArray(cfg.archives) && cfg.archives.length ? cfg.archives : [{}];
  archives.forEach((ar, i) => {
    const key = `archives[${i}]`;
    if (!ar || typeof ar !== "object") refuse3(`${key} is not a mapping`);
    if (flag(ar.meta, `${key}.meta`)) return;
    const formats = [...list(ar.formats, `${key}.formats`), ...ar.format ? [scalar(ar.format, `${key}.format`)] : []];
    if (!formats.length) formats.push(...DEFAULTS.formats);
    const id = scalar(ar.id, `${key}.id`) || DEFAULTS.archiveId;
    const ids = [...list(ar.ids, `${key}.ids`), ...list(ar.builds, `${key}.builds`)];
    const nameT = template(ar.name_template, `${key}.name_template`, formats.includes("binary") ? DEFAULTS.binaryName : DEFAULTS.archiveName);
    let wrapT = "";
    const w = ar.wrap_in_directory;
    if (w === true || typeof w === "string" && w === "true") wrapT = nameT;
    else if (w === void 0 || w === null || w === false || w === "" || w === "false") wrapT = "";
    else wrapT = template(w, `${key}.wrap_in_directory`, "");
    const strip = flag(ar.strip_binary_directory, `${key}.strip_binary_directory`);
    const allowDifferent = flag(ar.allow_different_binary_count, `${key}.allow_different_binary_count`);
    const overrides = (Array.isArray(ar.format_overrides) ? ar.format_overrides : []).map((o, j) => ({
      goos: scalar(o?.goos, `${key}.format_overrides[${j}].goos`),
      formats: [...list(o?.formats, `${key}.format_overrides[${j}].formats`), ...o?.format ? [scalar(o.format, `${key}.format_overrides[${j}].format`)] : []]
    }));
    const taken = binaries.filter((a) => !ids.length || ids.includes(a.extra.ID));
    const over = (a) => overrides.find((o) => o.goos && o.formats.length && a.goos.startsWith(o.goos));
    const makes = (g) => (over(g[0]) || { formats }).formats.some((f) => f !== "none");
    let groups = /* @__PURE__ */ new Map();
    let refusal = null;
    if (taken.some((a) => a.builder && makes([a]))) {
      groups = rustGroups(taken);
      const made2 = [...groups.values()].filter(makes);
      const mixed = rustMixed(key, made2.flat());
      if (mixed) {
        out.push({ type: "Refused", refusal: mixed, name: key, extra: { ID: id } });
        return;
      }
      refusal = rustRefusal(key, made2, strip, tag, version);
    } else {
      for (const a of taken) {
        const k = fullPlatform(a);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(a);
      }
      const hit = [...groups.values()].filter(makes).flat().find((a) => a.clash);
      if (hit) refusal = clashRefusal(hit.clash);
    }
    const marked = refusal ? { refusal } : {};
    const counted = taken.some((a) => a.builder) ? rustGroups(taken) : groups;
    if (!formats.includes("binary") && !allowDifferent && new Set([...counted.values()].map((g) => g.length)).size > 1) {
      refuse3(`${key}: its platforms hold different numbers of binaries, which GoReleaser refuses without allow_different_binary_count`);
    }
    for (const group of groups.values()) {
      const first = group[0];
      const fields = (a, k) => {
        const f = { ...rel, ...targetFields(a) };
        Object.defineProperty(f, "Binary", {
          enumerable: true,
          get: () => {
            if (a.extra.Binary === null) refuse3(`${k}: .Binary of the universal binary of ${a.universal}, made of builds of different binaries, is one of them in no fixed order`);
            return str(a.extra.Binary, a.binDep.length ? [`.Binary (${a.binKey} holds ${a.binDep.join(", ")})`] : []);
          }
        });
        return f;
      };
      const named = (tpl, k, a) => evaluate(tpl, fields(a, k), k);
      const once = (tpl, k) => {
        const all = group.map((a) => named(tpl, k, a));
        if (new Set(all.map((v) => v.s)).size > 1) refuse3(`${k}: ${JSON.stringify(tpl)} gives ${[...new Set(all.map((v) => v.s))].join(" and ")} for one archive of ${group.length} binaries; GoReleaser takes .Binary of one of them, in no fixed order`);
        return all[0];
      };
      const override = over(first);
      for (const format of override ? override.formats : formats) {
        if (format === "none") continue;
        if (format === "binary") {
          for (const a of group) {
            const name2 = named(nameT, `${key}.name_template`, a);
            out.push({ type: "UploadableBinary", goos: a.goos, goarch: a.goarch, ...variantsOf(a), ...marked, name: name2.s + a.extra.Ext, extra: { ID: id, Format: "binary", Binary: base(a.name) } });
          }
          continue;
        }
        const name = once(nameT, `${key}.name_template`);
        const wrap = wrapT ? once(wrapT, `${key}.wrap_in_directory`) : { s: "" };
        out.push({
          type: "Archive",
          goos: first.goos,
          goarch: first.goarch,
          ...variantsOf(first),
          ...marked,
          name: `${name.s}.${format}`,
          extra: { ID: id, Format: format, WrappedIn: wrap.s, Binaries: group.map((a) => strip ? base(a.name) : a.name) }
        });
      }
    }
  });
  const cs = cfg.checksum && typeof cfg.checksum === "object" ? cfg.checksum : {};
  if (flag(cs.disable, "checksum.disable")) refuse3("checksum.disable: the installer verifies every download; keep checksum enabled");
  if (flag(cs.split, "checksum.split")) refuse3("checksum.split: split checksum files; the installer reads one combined file");
  const algorithm = scalar(cs.algorithm, "checksum.algorithm") || DEFAULTS.algorithm;
  const sumIds = list(cs.ids, "checksum.ids");
  for (const a of out) if (!sumIds.length || sumIds.includes(a.extra.ID)) a.extra.Checksum = `${algorithm}:0`;
  const checksum = evaluate(template(cs.name_template, "checksum.name_template", DEFAULTS.checksumName), rel, "checksum.name_template");
  out.push({ type: "Checksum", name: checksum.s });
  return out;
}
function configModel(cfg, { tag, version, ids, where, projectName, resolved = false }) {
  if (!cfg || typeof cfg !== "object") refuse3(`${where}: not a mapping`);
  if (cfg.version !== 2) refuse3(`${where}: version ${JSON.stringify(cfg.version ?? null)}; the action reads GoReleaser configurations of version: 2`);
  const project = scalar(cfg.project_name, "project_name") || projectName;
  if (!project) refuse3(`${where}: no project_name; GoReleaser guesses it from Cargo.toml, go.mod or the git remote, which the action does not read: set project_name`);
  if (!SAFE.test(project)) refuse3(`${where}: project_name ${JSON.stringify(project)} is not a plain name`);
  const at = { src: where, tag, version };
  let artifacts;
  try {
    artifacts = artifactsOf(cfg, { project, where, resolved, tag, version });
    const wanted = ids?.length ? new Set(ids) : null;
    const marked = artifacts.find((a) => a.refusal && (!wanted || wanted.has(a.extra?.ID)));
    if (marked) refuse3(marked.refusal);
  } catch (err) {
    if (err instanceof RefusedError && !err.message.startsWith(`${where}: `)) err.message = `${where}: ${err.message}`;
    throw err;
  }
  return { project, ...finish(choose(artifacts, { ...at, ids }), at) };
}
function witness(model, artifacts, { ids, tag, version, where }) {
  const at = { src: "artifacts.json", tag, version };
  const built = choose(artifacts, { ...at, ids });
  const x = (s) => expand(s, tag, version);
  const differ = (what, gives, got) => refuse3(`${where} does not describe ${tag}: ${what}the configuration gives ${gives}, GoReleaser built ${got}`);
  const mine = new Map(model.platforms.map((p) => [p.platform, p]));
  const theirs = new Map(built.platforms.map((p) => [p.platform, p]));
  for (const [k, p] of mine) if (!theirs.has(k)) differ(`${k}: `, x(p.file), "nothing for it");
  for (const [k, p] of theirs) if (!mine.has(k)) differ(`${k}: `, "nothing for it", p.file);
  for (const [k, p] of mine) {
    const b = theirs.get(k);
    if (x(p.file) !== b.file) differ(`${k}: `, x(p.file), b.file);
    if (p.format !== b.format) differ(`${k}: `, `the format ${p.format}`, b.format);
    const bins = p.binaries.map(x).sort();
    if (bins.join(" ") !== b.binaries.join(" ")) differ(`${k}: `, `the binaries ${bins.join(", ")}`, b.binaries.join(", "));
    if (x(p.wrap) !== b.wrap) differ(`${k}: `, p.wrap ? `the directory ${x(p.wrap)}` : "no directory", b.wrap ? `the directory ${b.wrap}` : "none");
    if (!b.sum) differ(`${k}: `, `${b.file} in the checksums file`, "it outside");
    if (b.sum !== model.algorithm) differ(`${k}: `, `${model.algorithm} checksums`, `${b.sum} ones`);
  }
  if (built.split || built.checksums.length !== 1 || built.checksums[0] !== x(model.checksum)) {
    differ("", `the checksums file ${x(model.checksum)}`, built.checksums.length ? built.checksums.join(", ") : "none");
  }
}
async function makeModel({ config, metadata, artifacts, tag: previewTag }, opts = {}) {
  const where = config.file;
  const cfg = config.data || (opts.cue ? parseConfig(await opts.cue(), config.text, where) : parseConfigYaml(config.text, where));
  if (!metadata) {
    if (!previewTag) throw new Error("makeModel: a tag or the witness");
    const version = previewTag.replace(/^v/, "");
    const model2 = configModel(cfg, { tag: previewTag, version, ids: opts.ids, where, resolved: !!config.resolved });
    return { ...model2, tag: previewTag, version, snapshot: false, commit: "", preview: true };
  }
  const release = releaseOf(metadata, opts);
  const model = configModel(cfg, { tag: release.tag, version: release.version, ids: opts.ids, where, projectName: metadata.project_name, resolved: !!config.resolved });
  witness(model, artifacts, { ids: opts.ids, tag: release.tag, version: release.version, where });
  return { ...release, ...model };
}

// node_modules/@octolab/hugs/record-core/project.mjs
import { constants, closeSync, fstatSync, lstatSync as lstatSync2, openSync, readSync } from "node:fs";
import { join as join5 } from "node:path";

// node_modules/@octolab/hugs/record-core/fields.mjs
var WS = "\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
var RE_WS = new RegExp(`[${WS}]`, "u");
var RE_WS_RUN = new RegExp(`[${WS}]+`, "gu");
var RE_EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "gu");
var RE_LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;
var RE_ANY_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
var RE_CC = new RegExp("\\p{Cc}", "u");
var RE_NOT_EMOJI = /[\u0000-\u007f\p{L}\p{N}\p{Z}\p{Cc}]/u;
var RE_URL = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]+)?(?:[/?#][A-Za-z0-9._~:/?#@!$&()*+,;=%-]*)?$/;
var KINDS = ["cli", "app", "action", "service", "library", "research", "catalog", "template", "site"];
var THEMES = ["agents", "dev-workflow", "knowledge", "productivity", "go-toolkit", "platform"];
var FAMILIES = ["octolab", "tact", "sparkle", "hugs", "lifeos"];
var STATUSES = ["active", "experimental", "legacy"];
var AXIS_VALUE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var DICTIONARIES = { kind: KINDS, theme: THEMES, family: FAMILIES, status: STATUSES };
var GENERIC_TITLES = ["tool", "service", "module", "library", "template", "project"];
var DESCRIPTION_MAX = 400;
var trim = (text2) => text2.replace(RE_EDGES, "");
var collapse = (text2) => trim(text2.replace(RE_WS_RUN, " "));
var isWhiteSpace = (ch) => RE_WS.test(ch) && ch.length === 1;
var isLetterOrDigit = (ch) => RE_LETTER_OR_DIGIT.test(ch);
var codePoints = (text2) => [...text2];
var length = (text2) => codePoints(text2).length;
var asciiLower2 = (text2) => text2.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
function isLine(text2) {
  if (typeof text2 !== "string" || text2 === "") return false;
  if (text2.includes("  ")) return false;
  for (const ch of text2) if (isWhiteSpace(ch) && ch !== " " || RE_CC.test(ch)) return false;
  return !isWhiteSpace(text2[0]) && !isWhiteSpace(text2[text2.length - 1]);
}
var isUrl = (text2) => RE_URL.test(text2);
function note(field, klass, code, detail) {
  const item = { field, class: klass, code };
  if (detail !== void 0) item.detail = detail;
  return item;
}
var warning = (field, code, detail) => note(field, "warning", code, detail);
var formError = (field, code, detail) => note(field, "form-error", code, detail);
function isEmoji(token) {
  const n = length(token);
  return n >= 1 && n <= 8 && !RE_NOT_EMOJI.test(token);
}
function firstToken(text2) {
  const found = RE_WS.exec(text2);
  return found === null ? [text2, text2.length] : [text2.slice(0, found.index), found.index];
}
function describe(description) {
  const text2 = trim(description ?? "");
  if (text2 === "") {
    return { emoji: null, about: null, diagnostics: [warning("project.emoji", "no-emoji"), warning("project.about", "no-description")] };
  }
  const diagnostics = [];
  const [token, end] = firstToken(text2);
  let emoji = null;
  let rest = text2;
  if (isEmoji(token) && end < text2.length) {
    emoji = token;
    rest = text2.slice(end);
  } else {
    diagnostics.push(warning("project.emoji", "no-emoji"));
  }
  let about = collapse(rest);
  if (!isLine(about)) {
    about = null;
    diagnostics.push(warning("project.about", "not-a-line"));
  }
  return { emoji, about, diagnostics };
}
function homepage(value) {
  const text2 = trim(value ?? "");
  if (text2 === "") return { url: null, diagnostics: [] };
  if (isUrl(text2)) return { url: text2, diagnostics: [] };
  return { url: null, diagnostics: [warning("project.url", "invalid-homepage")] };
}
function licenseId(license) {
  const spdx = license?.spdx_id;
  return spdx === void 0 || spdx === null || spdx === "NOASSERTION" ? null : spdx;
}
function axes(topics, isTemplate) {
  const diagnostics = [];
  const one = (axis) => {
    const start = `${axis}--`;
    const values = (Array.isArray(topics) ? topics : []).filter((topic) => typeof topic === "string" && topic.startsWith(start)).map((topic) => topic.slice(start.length));
    const field = `project.${axis}`;
    if (values.length > 1) {
      diagnostics.push(formError(field, "multiple-values", values.join(", ")));
      return [null, values.length];
    }
    if (values.length === 1) {
      const value = values[0];
      if (value === "") {
        diagnostics.push(formError(field, "empty-value"));
        return [null, 1];
      }
      if (!AXIS_VALUE.test(value)) {
        diagnostics.push(formError(field, "invalid-value", value));
        return [null, 1];
      }
      if (axis === "status" && value === "archived") {
        diagnostics.push(formError(field, "archived-is-a-flag"));
        return [null, 1];
      }
    }
    return [values.length ? values[0] : null, values.length];
  };
  let [kind, count] = one("kind");
  if (count === 0) {
    if (isTemplate) kind = "template";
    else diagnostics.push(warning("project.kind", "no-declaration"));
  } else if (kind === "template" && !isTemplate) {
    diagnostics.push(formError("project.kind", "template-without-flag"));
    kind = null;
  } else if (kind !== null && kind !== "template" && isTemplate) {
    diagnostics.push(formError("project.kind", "kind-against-template-flag", kind));
    kind = null;
  }
  const [theme, themes] = one("theme");
  if (themes === 0) diagnostics.push(warning("project.theme", "no-declaration"));
  const [family] = one("family");
  let [status, statuses] = one("status");
  if (statuses === 0) status = "active";
  return { kind, theme, family, status, diagnostics };
}
var S = "[\\t\\n\\f\\r ]";
var NS = "[^\\t\\n\\f\\r ]";
function names(list2, loneLower = false) {
  return list2.map((name) => loneLower && name.length === 1 ? name : name.replace(/[a-z]/g, (ch) => `[${ch}${ch.toUpperCase()}]`)).join("|");
}
var RE_FENCE = /^(`{3,})[^`]*$|^(~{3,})/;
var RE_HEADING = /^#[ \t]+([^\n]*)$/;
var RE_ONLY_HASHES = /^#+$/;
var RE_CLOSING_HASHES = /[ \t]#+$/;
var RE_SCOPE_END = /^#{1,6}(?:[ \t]|$)/;
var RE_SETEXT = /^(?:=+|-+)[ \t]*$/;
var RE_IMAGE = /!\[[^\]]*\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])?/g;
var RE_FOOTNOTE = /\[\^[^\]]*\]/g;
var RE_LINK = /\[([^[\]]*)\](?:\([^()]*(?:\([^()]*\)[^()]*)*\)|\[[^\]]*\])/g;
var RE_LINK_ANY = new RegExp(RE_LINK.source);
var RE_AUTOLINK = /<(https?:\/\/[^\t\n\f\r <>]*)>/g;
var RE_COMMENT = /<!--[^]*?-->/g;
var REMOVED_NAMES = ["sup", "sub", "picture", "svg", "style", "script"];
var BLOCK_NAMES = [
  "address",
  "article",
  "aside",
  "blockquote",
  "center",
  "details",
  "dialog",
  "div",
  "dl",
  "fieldset",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "ul"
];
var INLINE_NAMES = [
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "br",
  "cite",
  "code",
  "del",
  "dfn",
  "em",
  "font",
  "i",
  "img",
  "ins",
  "kbd",
  "mark",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strike",
  "strong",
  "tt",
  "u",
  "var",
  "wbr"
];
var RE_ELEMENT = new RegExp(`<(?:${names(REMOVED_NAMES)})(?:${S}[^>]*)?>[^]*?</(?:${names(REMOVED_NAMES)})${S}*>`, "g");
var RE_TAG = new RegExp(`</?(?:${names([...BLOCK_NAMES, ...INLINE_NAMES], true)})(?:${S}[^<>]*)?/?>`, "g");
var ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\xA0",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  copy: "\xA9",
  reg: "\xAE",
  trade: "\u2122"
};
var RE_ENTITY = new RegExp(`&(${Object.keys(ENTITIES).join("|")}|#[0-9]+|#[xX][0-9A-Fa-f]+);`, "g");
var RE_BLOCK_HTML = new RegExp(`^</?(?:${names(BLOCK_NAMES)})(?:${S}|[/>]|$)`);
var RE_BLOCK_LIST = /^(?:[-*+]|[0-9]{1,9}[.)])(?:[ \t]|$)/;
var RE_BLOCK_TABLE = /^[-|: \t]+$/;
var RE_BLOCK_DEFINITION = new RegExp(`^\\[[^\\]]+\\]:[ \\t]*${NS}`);
var s3 = (text2) => text2.replace(/^ {0,3}/, "");
var isQuote = (line2) => s3(line2).startsWith(">");
function unwrap(line2) {
  let text2 = s3(line2);
  if (!text2.startsWith(">")) return text2;
  while (text2.startsWith(">")) {
    text2 = text2.slice(1);
    if (text2.startsWith(" ")) text2 = text2.slice(1);
  }
  return s3(text2);
}
var isIndented = (line2) => !isQuote(line2) && (line2.startsWith("    ") || line2.startsWith("	"));
var isEmpty = (line2) => trim(line2) === "";
function codeAndComments(lines, plain2) {
  const code = lines.map(() => false);
  const comment = lines.map(() => false);
  let i = 0;
  while (i < lines.length) {
    const fence = RE_FENCE.exec(plain2[i]);
    if (fence) {
      const mark = fence[1] ?? fence[2];
      const closing = new RegExp(`^${mark[0]}{${mark.length},}[${WS}]*$`, "u");
      code[i++] = true;
      while (i < lines.length) {
        code[i++] = true;
        if (closing.test(plain2[i - 1])) break;
      }
    } else if (s3(lines[i]).startsWith("<!--")) {
      while (i < lines.length) {
        comment[i++] = true;
        if (lines[i - 1].includes("-->")) break;
      }
    } else {
      i++;
    }
  }
  return { code, comment };
}
function entity(match, body) {
  if (body[0] !== "#") return ENTITIES[body];
  const hex = body[1] === "x" || body[1] === "X";
  const n = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
  if (!(n <= 1114111) || n >= 55296 && n <= 57343) return match;
  return String.fromCodePoint(n);
}
function emphasis(text2) {
  const chars = codePoints(text2);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === "*" || ch === "_") {
      const before2 = i > 0 ? chars[i - 1] : " ";
      const after = i + 1 < chars.length ? chars[i + 1] : " ";
      if (ch === "*" && (!isWhiteSpace(before2) || !isWhiteSpace(after))) continue;
      if (ch === "_" && !(isLetterOrDigit(before2) && isLetterOrDigit(after))) continue;
    }
    out += ch;
  }
  return out;
}
function clean(input2) {
  let text2 = input2.replace(RE_IMAGE, "");
  text2 = text2.replace(RE_FOOTNOTE, "");
  while (RE_LINK_ANY.test(text2)) text2 = text2.replace(RE_LINK, "$1");
  text2 = text2.replace(RE_AUTOLINK, "$1");
  text2 = text2.replace(RE_COMMENT, "");
  text2 = text2.replace(RE_ELEMENT, "");
  text2 = text2.replace(RE_TAG, "");
  text2 = text2.replace(RE_ENTITY, entity);
  text2 = text2.replaceAll("`", "").replaceAll("~~", "");
  text2 = emphasis(text2);
  return collapse(text2);
}
function emphasized(glue) {
  for (const marker of ["**", "__", "*", "_"]) {
    if (glue.startsWith(marker) && glue.endsWith(marker)) {
      return length(glue) > 2 * marker.length && !glue.slice(marker.length, -marker.length).includes(marker);
    }
  }
  return false;
}
var underlined = (block) => block.slice(1).some((line2) => RE_SETEXT.test(s3(line2)));
function skipped(block) {
  const first = s3(block[0]);
  const glue = trim(block.join(" "));
  return isIndented(block[0]) || RE_BLOCK_HTML.test(first) || RE_BLOCK_LIST.test(first) || first.startsWith("|") || block.length > 1 && RE_BLOCK_TABLE.test(s3(block[1])) || block.every((line2) => RE_BLOCK_DEFINITION.test(s3(line2))) || emphasized(glue) || !RE_ANY_LETTER_OR_DIGIT.test(clean(glue));
}
function decodeReadme(data) {
  const text2 = new TextDecoder("utf-8", { ignoreBOM: true }).decode(data);
  return (text2.startsWith("\uFEFF") ? text2.slice(1) : text2).replace(/\r\n?/g, "\n");
}
function readme(text2) {
  if (text2 === null || text2 === void 0) {
    return { title: null, description: null, diagnostics: [warning("project.title", "no-readme"), warning("project.description", "no-readme")] };
  }
  const lines = text2.split("\n");
  const plain2 = lines.map(unwrap);
  const { code, comment } = codeAndComments(lines, plain2);
  const prose = (i) => !code[i] && !comment[i];
  let heading = -1;
  let headingText = null;
  for (let i = 0; i < lines.length; i++) {
    const match = prose(i) ? RE_HEADING.exec(plain2[i]) : null;
    if (!match) continue;
    const candidate = trim(match[1]);
    headingText = RE_ONLY_HASHES.test(candidate) ? "" : trim(candidate.replace(RE_CLOSING_HASHES, ""));
    heading = i;
    break;
  }
  if (heading < 0) {
    return { title: null, description: null, diagnostics: [warning("project.title", "no-heading"), warning("project.description", "no-heading")] };
  }
  const diagnostics = [];
  let title = clean(headingText);
  const [token, end] = firstToken(title);
  if (isEmoji(token)) title = trim(title.slice(end));
  if (title === "") {
    title = null;
    diagnostics.push(warning("project.title", "empty-heading"));
  } else if (GENERIC_TITLES.includes(asciiLower2(title))) {
    title = null;
    diagnostics.push(warning("project.title", "generic-title"));
  } else if (!isLine(title)) {
    title = null;
    diagnostics.push(warning("project.title", "not-a-line"));
  }
  const blocks = [];
  let current = [];
  for (let i = heading + 1; i < lines.length; i++) {
    if (prose(i) && RE_SCOPE_END.test(plain2[i])) break;
    if (!prose(i) || isEmpty(lines[i]) || isQuote(lines[i])) {
      if (current.length) blocks.push(current);
      current = [];
      continue;
    }
    current.push(lines[i]);
  }
  if (current.length) blocks.push(current);
  let description = null;
  let reason = warning("project.description", "no-paragraph");
  for (const block of blocks) {
    if (underlined(block)) break;
    if (skipped(block)) continue;
    description = clean(trim(block.join(" ")));
    const n = length(description);
    if (n > DESCRIPTION_MAX) {
      reason = warning("project.description", "too-long", `${n} characters`);
      description = null;
    } else if (!isLine(description)) {
      reason = warning("project.description", "not-a-line");
      description = null;
    }
    break;
  }
  if (description === null) diagnostics.push(reason);
  return { title, description, diagnostics };
}

// node_modules/@octolab/hugs/record-core/guides.mjs
var file = ".github/hugs.json";
var limit = 4096;
var DeclarationError = class extends Error {
  constructor(field, message) {
    super(message);
    this.name = "DeclarationError";
    this.field = field;
  }
};
var refuse4 = (reason) => {
  throw new DeclarationError("project.guides", `${file}: ${reason}`);
};
var path = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]*(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*\/?$/;
var plain = (value) => value && typeof value === "object" && !Array.isArray(value);
function directory(url) {
  if (typeof url !== "string" || !isUrl(url) || !URL.canParse(url)) refuse4("project.guides needs a valid project.url (HTTPS)");
  const base2 = new URL(url);
  base2.search = base2.hash = "";
  if (!base2.pathname.endsWith("/")) base2.pathname += "/";
  return base2;
}
function resolveGuides({ url, guides }) {
  const base2 = directory(url);
  if (!plain(guides) || !Object.keys(guides).length) refuse4("expected human and/or agent guide paths");
  return Object.fromEntries(Object.entries(guides).map(([key, value]) => {
    if (!["human", "agent"].includes(key) || typeof value !== "string" || !path.test(value)) refuse4("expected simple relative human and/or agent guide paths");
    return [key, new URL(value, base2).href];
  }));
}
function additions(project, topics = [], bytes2) {
  const fields = {};
  const series = (topics ?? []).filter((t) => t.startsWith("series--")).map((t) => t.slice(8));
  if (series.length) {
    if (series.length !== 1 || !AXIS_VALUE.test(series[0]) || !project.family || !AXIS_VALUE.test(project.family))
      throw new DeclarationError("project.series", "project.series needs one series--<slug> and one family--<slug> topic");
    fields.series = series[0];
  }
  if (bytes2 !== void 0) {
    const shared = typeof SharedArrayBuffer !== "undefined" && bytes2 instanceof SharedArrayBuffer;
    if (!ArrayBuffer.isView(bytes2) && !(bytes2 instanceof ArrayBuffer) && !shared) {
      throw new TypeError("guideFile must contain bytes");
    }
    if (bytes2.byteLength > limit) refuse4("over 4096 bytes");
    let config;
    try {
      config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes2));
    } catch {
      refuse4("invalid UTF-8 JSON");
    }
    if (!plain(config) || Object.keys(config).join() !== "guides") refuse4("expected only guides");
    resolveGuides({ ...project, guides: config.guides });
    fields.guides = config.guides;
  }
  return fields;
}

// node_modules/@octolab/hugs/record-core/project.mjs
function workingGuide(root) {
  const parent = join5(root, ".github");
  const stat = lstatSync2(parent, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory()) refuse4("expected a regular .github directory");
  const entry = lstatSync2(join5(root, file), { throwIfNoEntry: false });
  if (!entry) return;
  if (!entry.isFile() || entry.size > limit) refuse4("expected a regular file up to 4096 bytes");
  const fd = openSync(join5(root, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const actual = fstatSync(fd);
    if (!actual.isFile() || actual.ino !== entry.ino || actual.dev !== entry.dev) refuse4("file changed");
    const buf = Buffer.alloc(limit + 1);
    let n = 0;
    while (n < buf.length) {
      const read2 = readSync(fd, buf, n, buf.length - n);
      if (!read2) break;
      n += read2;
    }
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}
var oid = /^[a-f0-9]{40}$/;
async function remoteGuide(rest, repository, commit) {
  if (!oid.test(commit)) refuse4("expected a commit SHA");
  const get = (suffix) => rest("GET", `/repos/${repository}/git/${suffix}`);
  let ref = commit;
  for (const name of file.split("/")) {
    const tree = await get(`trees/${ref}`);
    if (tree?.truncated !== false || !Array.isArray(tree.tree)) refuse4("cannot verify tree");
    const entry = tree.tree.find((e) => e.path === name);
    if (!entry) return;
    if (!oid.test(entry.sha)) refuse4("missing object ID");
    ref = entry.sha;
    if (name === ".github") {
      if (entry.mode !== "040000" || entry.type !== "tree") refuse4("expected a .github tree");
    } else if (!/^100(644|755)$/.test(entry.mode) || entry.type !== "blob" || !Number.isInteger(entry.size) || entry.size < 0 || entry.size > limit) {
      refuse4("expected a regular file up to 4096 bytes");
    } else {
      const blob = await get(`blobs/${ref}`);
      if (blob?.sha !== ref || blob.encoding !== "base64" || typeof blob.content !== "string") refuse4("cannot verify blob");
      const bytes2 = Buffer.from(blob.content, "base64");
      if (bytes2.length !== entry.size) refuse4("wrong blob size");
      return bytes2;
    }
  }
}

// scripts/snapshot.mjs
import { existsSync as existsSync2, readdirSync as readdirSync2, readFileSync as readFileSync3, statSync } from "node:fs";
import { join as join6 } from "node:path";
var json = (path2) => JSON.parse(readFileSync3(path2, "utf8"));
var bytes = (path2) => existsSync2(path2) ? readFileSync3(path2) : null;
function readSnapshot(directory2) {
  const files = join6(directory2, "files.json");
  return {
    repo: json(join6(directory2, "repo.json")),
    release: json(join6(directory2, "release.json")),
    readme: bytes(join6(directory2, "README.md")),
    icon: bytes(join6(directory2, "icon.svg")),
    guideFile: workingGuide(directory2),
    files: existsSync2(files) ? json(files) : null
  };
}
var isSnapshot = (directory2) => existsSync2(join6(directory2, "repo.json"));
function listSnapshots(root) {
  const out = [];
  for (const slug of readdirSync2(root).sort()) {
    const main2 = join6(root, slug);
    if (!statSync(main2).isDirectory() || !isSnapshot(main2)) continue;
    out.push({ name: slug, directory: main2 });
    const head = join6(main2, "head");
    if (isSnapshot(head)) out.push({ name: `${slug}--head`, directory: head });
    const tags = join6(main2, "tags");
    if (existsSync2(tags)) {
      for (const tag of readdirSync2(tags).sort()) {
        const directory2 = join6(tags, tag);
        if (isSnapshot(directory2)) out.push({ name: `${slug}--${tag}`, directory: directory2 });
      }
    }
  }
  return out;
}

// scripts/offline.mjs
var json2 = (p) => JSON.parse(readFileSync4(p, "utf8"));
var decode = (s) => decodeURIComponent(s);
function readTreeAll(dir, files = /* @__PURE__ */ new Map(), rel = "") {
  if (!existsSync3(dir)) return files;
  for (const e of readdirSync3(join7(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) readTreeAll(dir, files, p);
    else if (e.isFile()) files.set(p, readFileSync4(join7(dir, p)));
  }
  return files;
}
function guideResponse(path2, commit, bytes2) {
  if (!commit) return null;
  const id = (content) => createHash3("sha1").update(content).digest("hex");
  const directory2 = id(`${commit}:.github`);
  if (path2 === `/git/trees/${commit}`) {
    const tree = bytes2 ? [{ path: ".github", type: "tree", mode: "040000", sha: directory2 }] : [];
    return { tree, truncated: false };
  }
  if (!bytes2) return null;
  const sha = id(bytes2);
  if (path2 === `/git/trees/${directory2}`) {
    return { truncated: false, tree: [{ path: "hugs.json", type: "blob", mode: "100644", sha, size: bytes2.length }] };
  }
  if (path2 === `/git/blobs/${sha}`) return { sha, encoding: "base64", content: bytes2.toString("base64") };
  return null;
}
function sourceOf({ snapshots, witnesses, overlay }) {
  const repos = /* @__PURE__ */ new Map();
  const byId = /* @__PURE__ */ new Map();
  for (const { name, directory: directory2 } of listSnapshots(snapshots)) {
    if (name.includes("--")) continue;
    const snap = readSnapshot(directory2);
    const repo = { ...snap.repo };
    const add = overlay?.projects?.[repo.full_name]?.add_topics;
    if (add) repo.topics = [...repo.topics ?? [], ...add.filter((t) => !(repo.topics ?? []).includes(t))];
    const short = repo.full_name.split("/")[1];
    const witness2 = witnesses && existsSync3(join7(witnesses, short)) ? join7(witnesses, short) : null;
    const entry = { repo, snap, witness: witness2, assets: [] };
    if (witness2 && existsSync3(join7(witness2, "assets.json"))) {
      entry.assets = json2(join7(witness2, "assets.json")).map((a, i) => ({ id: repo.id * 100 + i + 1, name: typeof a === "string" ? a : a.name, size: 0, ...a?.digest && { digest: a.digest } }));
    }
    repos.set(repo.full_name.toLowerCase(), entry);
    byId.set(repo.id, entry);
  }
  const assets = /* @__PURE__ */ new Map();
  for (const e of repos.values()) for (const a of e.assets) assets.set(a.id, { entry: e, name: a.name });
  const releaseOf2 = (e, tag) => {
    const r = e.snap.release;
    if (!r || r.tag_name !== tag || !r.published_at) return null;
    return { tag_name: r.tag_name, name: r.name, draft: false, prerelease: Boolean(r.prerelease), published_at: r.published_at, assets: e.assets };
  };
  const rest = async (method, path2) => {
    if (method !== "GET") throw Object.assign(new Error(`offline: ${method} ${path2}`), { status: 405 });
    const url = new URL(path2, "http://x");
    const p = url.pathname;
    let m;
    if (m = p.match(/^\/repositories\/(\d+)$/)) return byId.get(Number(m[1]))?.repo ?? null;
    if (!(m = p.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/))) return null;
    const e = repos.get(`${decode(m[1])}/${decode(m[2])}`.toLowerCase());
    if (!e) return null;
    const rest2 = m[3] || "";
    if (!rest2) return e.repo;
    if (rest2.startsWith("/git/")) return guideResponse(rest2, e.snap.release?.sha, e.snap.guideFile);
    if (m = rest2.match(/^\/releases\/tags\/(.+)$/)) return releaseOf2(e, decode(m[1]));
    if (rest2 === "/releases") return [e.snap.release && releaseOf2(e, e.snap.release.tag_name)].filter(Boolean);
    if (m = rest2.match(/^\/commits\/(.+)$/)) return e.snap.release?.tag_name === decode(m[1]) ? { sha: e.snap.release.sha } : null;
    if (m = rest2.match(/^\/contents\/(.+)$/)) {
      const file2 = decode(m[1]);
      if (url.searchParams.get("ref") !== e.snap.release?.tag_name) return null;
      let bytes2 = null;
      if (file2 === "README.md") bytes2 = e.snap.readme;
      else if (file2 === "docs/public/icon.svg") bytes2 = e.snap.icon;
      else if (CONFIG_NAMES[0] === file2 && e.witness) bytes2 = readFileSync4(join7(e.witness, "config.yaml"));
      return bytes2 ? { type: "file", encoding: "base64", content: bytes2.toString("base64"), path: file2, size: bytes2.length } : null;
    }
    return null;
  };
  const asset = async (path2) => {
    const m = path2.match(/\/releases\/assets\/(\d+)$/);
    const a = m && assets.get(Number(m[1]));
    if (!a) return null;
    const file2 = a.entry.witness && join7(a.entry.witness, a.name);
    return file2 && existsSync3(file2) ? readFileSync4(file2) : Buffer.from("");
  };
  return { rest, asset, graphql: async () => {
    throw new Error("offline: no GraphQL on the source");
  } };
}
function catalogOf({ catalog, from, out, gate, commits }) {
  const state = { n: 0, files: /* @__PURE__ */ new Map(), messages: [] };
  for (const [p, b] of readTreeAll(from || "")) state.files.set(p, b);
  const oid2 = () => `offline-${state.n}`;
  const write = () => {
    mkdirSync2(out, { recursive: true });
    rmSync4(join7(out, "catalog"), { recursive: true, force: true });
    rmSync4(join7(out, "history"), { recursive: true, force: true });
    for (const [p, b] of state.files) {
      if (!p.startsWith("catalog/") && !p.startsWith("history/") && p !== "ownership.yml") continue;
      mkdirSync2(dirname2(join7(out, p)), { recursive: true });
      writeFileSync4(join7(out, p), b);
    }
  };
  const rest = async (method, path2) => {
    const url = new URL(path2, "http://x");
    const p = decode(url.pathname);
    if (method !== "GET") throw Object.assign(new Error(`offline: ${method} ${p}`), { status: 405 });
    if (p === `/repos/${catalog}/git/ref/heads/main`) return { object: { sha: oid2(), type: "commit" } };
    if (p === `/repos/${catalog}`) return { full_name: catalog };
    if (p === `/repos/${catalog}/actions/organization-variables`) {
      const variables = gate === null || gate === void 0 ? [] : [{ name: "PUB_INSTALL", value: gate }];
      return { total_count: variables.length, variables };
    }
    const m = p.match(new RegExp(`^/repos/${catalog}/contents/(.+)$`));
    if (!m) return null;
    const ref = url.searchParams.get("ref");
    if (ref !== null && ref !== oid2()) return null;
    const at = m[1];
    if (state.files.has(at)) {
      const bytes2 = state.files.get(at);
      return { type: "file", encoding: "base64", content: bytes2.toString("base64"), path: at, size: bytes2.length };
    }
    const entries = /* @__PURE__ */ new Map();
    for (const k of state.files.keys()) {
      if (!k.startsWith(`${at}/`)) continue;
      const [first, ...more] = k.slice(at.length + 1).split("/");
      entries.set(first, more.length || entries.get(first) === "dir" ? "dir" : "file");
    }
    if (!entries.size) return null;
    return [...entries].sort().map(([n, type]) => ({ type, name: n, path: `${at}/${n}` }));
  };
  const graphql = async (_query, { input: input2 }) => {
    if (input2.expectedHeadOid !== oid2()) return Promise.reject(Object.assign(new Error("stale"), { graphql: [{ type: "STALE_DATA", message: "Expected branch to point to" }] }));
    for (const a of input2.fileChanges.additions || []) state.files.set(a.path, Buffer.from(a.contents, "base64"));
    for (const d of input2.fileChanges.deletions || []) state.files.delete(d.path);
    state.n++;
    const message = `${input2.message.headline}

${input2.message.body}`;
    state.messages.push(message);
    write();
    if (commits) appendFileSync(`${resolve(out)}.commits`, `${oid2()}
${message}

`);
    return { createCommitOnBranch: { commit: { oid: oid2(), url: `file://${resolve(out)}` } } };
  };
  return { rest, graphql, asset: async () => null, state };
}
function offlineClients(config) {
  return { sourceClient: sourceOf(config), catalogClient: catalogOf(config) };
}
function fromEnv(env = process.env) {
  const file2 = env.INSTALL_ACTION_OFFLINE;
  if (!file2) return null;
  const base2 = dirname2(resolve(file2));
  const c = json2(file2);
  const at = (p) => p ? resolve(base2, p) : p;
  const config = {
    ...c,
    snapshots: at(c.snapshots),
    witnesses: at(c.witnesses),
    overlay: typeof c.overlay === "string" ? json2(at(c.overlay)) : c.overlay,
    // without from, the catalog is the one the runs before wrote to out
    from: at(c.from) || at(c.out),
    out: at(c.out)
  };
  if (config.from && config.out && statSync2(config.from, { throwIfNoEntry: false }) && resolve(config.from) !== resolve(config.out) && !existsSync3(config.out)) {
    cpSync(config.from, config.out, { recursive: true });
  }
  return { config, ...offlineClients(config) };
}

// scripts/ownership.mjs
var FILE = "ownership.yml";
var isName = (s) => NAME.test(s) && s.length <= 64;
var LABEL = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
var ID = /^[1-9][0-9]*$/;
var LINE = /^([^:\s"'{}]+): \{"([^"]*)": "([^"]*)"\}$/;
var EXPECTED = `expected <name>: {"<repository id>": "owner/repo"}`;
var MISSING = `${FILE} is missing; every showcase holds its names in it`;
var isId = (s) => ID.test(s) && Number.isSafeInteger(Number(s));
var before = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) < 0;
function parse3(text2) {
  const names2 = /* @__PURE__ */ new Map();
  if (text2 === "") return { names: names2 };
  const lines = text2.split("\n");
  const tail = lines.pop();
  if (tail !== "") lines.push(null);
  let last = null;
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const m = lines[i] === null ? null : LINE.exec(lines[i]);
    if (!m || !isName(m[1]) || !isId(m[2]) || !LABEL.test(m[3])) return { error: `${FILE}:${n}: ${EXPECTED}` };
    const [, name, id, label] = m;
    if (names2.has(name)) return { error: `${FILE}:${n}: ${name} appears twice` };
    if (last !== null && !before(last, name)) return { error: `${FILE}:${n}: ${name} is out of order; lines are sorted by name` };
    names2.set(name, { id: Number(id), label });
    last = name;
  }
  return { names: names2 };
}
var line = (name, { id, label }) => `${name}: {${JSON.stringify(String(id))}: ${JSON.stringify(label)}}`;
function serialize(names2) {
  const sorted2 = [...names2].sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  return sorted2.map(([name, v]) => `${line(name, v)}
`).join("");
}
var heldBy = (name, { id, label }) => `${name} is held by ${label} (repository ${id}) in ${FILE}; choose another name, or a maintainer moves the line`;
function recordProblem(names2, name, id) {
  const owner = names2.get(name);
  if (!owner) return `${name} has records but no line in ${FILE}`;
  if (owner.id !== id) return `repository ${id} does not hold ${name}; ${FILE} gives it to ${owner.label} (${owner.id})`;
  return null;
}
var idOf = (bytes2) => {
  if (!bytes2) return null;
  try {
    const v = JSON.parse(bytes2.toString("utf8"));
    return v && typeof v === "object" && !Array.isArray(v) && Number.isSafeInteger(v.repository_id) && v.repository_id > 0 ? v.repository_id : null;
  } catch {
    return null;
  }
};
function ownershipFor({ bytes: bytes2, name, repo, current, history }) {
  if (!bytes2) return { problem: MISSING };
  const { names: names2, error } = parse3(bytes2.toString("utf8"));
  if (error) return { problem: error };
  const own = names2.get(name);
  if (own && own.id !== repo.id) return { problem: heldBy(name, own) };
  const files = [[`catalog/${name}/index.json`, current.get("index.json")], ...[...history].filter(([f]) => f.endsWith(".json")).map(([f, b]) => [`history/${name}/${f}`, b])];
  const ids = files.map(([p, b]) => [p, idOf(b)]).filter(([, id]) => id !== null);
  if (own) {
    for (const [p, id] of ids) {
      const wrong = recordProblem(names2, name, id);
      if (wrong) return { problem: `${p}: ${wrong}; the showcase is inconsistent: a maintainer fixes the record or the line, then the job runs again` };
    }
    if (own.label === repo.full_name) return { change: null, notice: null };
    names2.set(name, { id: repo.id, label: repo.full_name });
    return { change: Buffer.from(serialize(names2)), notice: `${FILE}: the line of ${name} names ${own.label}; this publication writes ${repo.full_name}, the owner/repo of repository ${repo.id} now` };
  }
  const other = ids.find(([, id]) => id !== repo.id);
  if (other) return { problem: `${other[0]}: repository ${other[1]} holds records of ${name}, and ${FILE} has no line of ${name}; the showcase is inconsistent: a maintainer adds the line of ${name} or removes the records, then the job runs again` };
  if (!ids.length && (current.size || history.size)) {
    return { problem: `${name} has records but no line in ${FILE}, and no record of ${name} gives its repository id; the showcase is inconsistent: a maintainer adds the line of ${name} or removes the records, then the job runs again` };
  }
  names2.set(name, { id: repo.id, label: repo.full_name });
  return { change: Buffer.from(serialize(names2)), notice: `${FILE}: ${name} is claimed for ${repo.full_name} (repository ${repo.id}) by this publication` };
}

// scripts/check.mjs
async function inspectDirectory({ name, files, vet: vet2, resolveId = null, history = null, vetVersion = null }) {
  const { problems, warnings, record } = await inspectPair({ name, files, vet: vet2, resolveId });
  if (history && vetVersion && (record || history.size)) {
    const h = await inspectHistory({ name, files: history, record, script: files.get("install.sh"), vet: vetVersion, resolveId });
    problems.push(...h.problems);
    warnings.push(...h.warnings);
  }
  return { problems, warnings, record };
}
var checkDirectory = async (opts) => (await inspectDirectory(opts)).problems;
function readTree(dir) {
  const files = /* @__PURE__ */ new Map();
  const walk = (rel) => {
    for (const entry of readdirSync4(join8(dir, rel), { withFileTypes: true })) {
      const path2 = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path2);
      else files.set(path2, entry.isFile() ? readFileSync5(join8(dir, path2)) : null);
    }
  };
  walk("");
  return files;
}
function readCatalogTree(root) {
  const base2 = join8(root, ROOT);
  const out = { names: /* @__PURE__ */ new Map(), problems: [] };
  if (!existsSync4(base2)) return out;
  if (!lstatSync3(base2).isDirectory()) return { ...out, problems: [`${ROOT}: not a directory`] };
  for (const entry of readdirSync4(base2, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    if (!entry.isDirectory()) out.problems.push(`${ROOT}/${entry.name}: not a directory; ${ROOT}/ holds one directory per name`);
    else out.names.set(entry.name, readTree(join8(base2, entry.name)));
  }
  return out;
}
function readHistoryTree(root, problems = []) {
  const base2 = join8(root, HISTORY);
  const out = /* @__PURE__ */ new Map();
  if (!existsSync4(base2)) return out;
  if (!lstatSync3(base2).isDirectory()) {
    problems.push(`${HISTORY}: not a directory`);
    return out;
  }
  for (const entry of readdirSync4(base2, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    if (!entry.isDirectory()) problems.push(`${HISTORY}/${entry.name}: not a directory; ${HISTORY}/ holds one directory per name`);
    else out.set(entry.name, readTree(join8(base2, entry.name)));
  }
  return out;
}
function idOf2(bytes2) {
  if (!bytes2) return null;
  try {
    const v = JSON.parse(bytes2.toString("utf8"));
    return Number.isSafeInteger(v?.repository_id) ? v.repository_id : null;
  } catch {
    return null;
  }
}
function checkOwnership(root, records) {
  const path2 = join8(root, FILE);
  if (!existsSync4(path2) || !lstatSync3(path2).isFile()) return [MISSING];
  const { names: names2, error } = parse3(readFileSync5(path2, "utf8"));
  if (error) return [error];
  const problems = [];
  for (const [name, { current, history }] of [...records].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    if (!names2.has(name)) {
      problems.push(recordProblem(names2, name, null));
      continue;
    }
    const files = [[`${recordDir(name)}/${RECORD_FILE}`, current.get(RECORD_FILE)], ...[...history].filter(([f]) => f.endsWith(".json")).sort(([a], [b]) => a < b ? -1 : 1).map(([f, b]) => [`${HISTORY}/${name}/${f}`, b])];
    for (const [rel, bytes2] of files) {
      const id = idOf2(bytes2);
      if (id === null) continue;
      const wrong = recordProblem(names2, name, id);
      if (wrong) problems.push(`${rel}: ${wrong}`);
    }
  }
  return problems;
}
function resolverFromEnv(env = process.env) {
  const offline = fromEnv(env);
  if (offline) return resolverOf(offline.sourceClient.rest);
  return resolverOf(client(env.GITHUB_TOKEN || env.GH_TOKEN || "", { env }).rest);
}
async function checkCatalog({ root = ".", env = process.env, cue = () => ensureCue(), resolveId = resolverFromEnv(env) } = {}) {
  const problems = [];
  const warnings = [];
  const tree = readCatalogTree(root);
  const histories = readHistoryTree(root, problems);
  for (const name of histories.keys()) if (!tree.names.has(name)) problems.push(`${HISTORY}/${name}: a history without a record ${recordDir(name)}; revoke removes both`);
  const held = /* @__PURE__ */ new Map();
  for (const name of /* @__PURE__ */ new Set([...tree.names.keys(), ...histories.keys()])) held.set(name, { current: tree.names.get(name) || /* @__PURE__ */ new Map(), history: histories.get(name) || /* @__PURE__ */ new Map() });
  problems.push(...checkOwnership(root, held));
  if (!existsSync4(join8(root, ROOT))) return { records: 0, problems, warnings };
  if (!lstatSync3(join8(root, ROOT)).isDirectory()) return { records: 0, problems: [...problems, ...tree.problems], warnings };
  const bin = await cue();
  const vetter = async (bytes2) => vet(bin, bytes2);
  const vetVersion = async (bytes2) => vet(bin, bytes2, VERSION);
  let records = 0;
  const all = [...tree.names].map(([name, files]) => ({ name, files }));
  const stray = tree.problems;
  const items = [...all.map((x) => ({ key: x.name, x })), ...stray.map((p) => ({ key: p.slice(ROOT.length + 1).split(":")[0], p }))].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  for (const item of items) {
    if (item.p) {
      problems.push(item.p);
      continue;
    }
    records++;
    const r = await inspectDirectory({ name: item.x.name, files: item.x.files, vet: vetter, resolveId, history: histories.get(item.x.name) || /* @__PURE__ */ new Map(), vetVersion });
    problems.push(...r.problems);
    warnings.push(...r.warnings);
  }
  return { records, problems, warnings };
}

// scripts/cli.mjs
import { execFileSync as execFileSync3 } from "node:child_process";
import { readFileSync as readFileSync8 } from "node:fs";

// scripts/event.mjs
import { readFileSync as readFileSync6, statSync as statSync3 } from "node:fs";
import { resolve as resolve2 } from "node:path";
var REPOSITORY2 = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
var VISIBILITIES = ["public", "private", "internal"];
var EventInputError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "EventInputError";
  }
};
var isPlainObject2 = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function validateRepository(repo, label = "repository", { requireVisibility = false } = {}) {
  if (!isPlainObject2(repo)) throw new EventInputError(`${label}: expected a JSON object`);
  if (typeof repo.id !== "number" || !Number.isSafeInteger(repo.id) || repo.id <= 0) {
    throw new EventInputError(`${label}: id must be a positive safe integer`);
  }
  if (typeof repo.full_name !== "string" || !REPOSITORY2.test(repo.full_name)) {
    throw new EventInputError(`${label}: full_name must be owner/name`);
  }
  if (repo.topics === void 0) {
    throw new EventInputError(`${label}: topics is required and must be an array of strings`);
  }
  if (!Array.isArray(repo.topics) || !repo.topics.every((t) => typeof t === "string")) {
    throw new EventInputError(`${label}: topics must be an array of strings`);
  }
  for (const flag2 of ["is_template", "archived", "fork"]) {
    if (typeof repo[flag2] !== "boolean") {
      throw new EventInputError(`${label}: ${flag2} must be a boolean`);
    }
  }
  for (const field of ["description", "homepage", "default_branch"]) {
    if (repo[field] !== void 0 && repo[field] !== null && typeof repo[field] !== "string") {
      throw new EventInputError(`${label}: ${field} must be a string or null`);
    }
  }
  if (repo.private !== void 0 && typeof repo.private !== "boolean") {
    throw new EventInputError(`${label}: private must be a boolean`);
  }
  if (repo.visibility === void 0) {
    if (requireVisibility) {
      throw new EventInputError(`${label}: visibility is required and must be one of ${VISIBILITIES.join(", ")}`);
    }
  } else if (typeof repo.visibility !== "string" || !VISIBILITIES.includes(repo.visibility)) {
    throw new EventInputError(`${label}: visibility must be one of ${VISIBILITIES.join(", ")}`);
  }
  if (repo.license !== void 0 && repo.license !== null) {
    if (!isPlainObject2(repo.license)) throw new EventInputError(`${label}: license must be an object or null`);
    if (repo.license.spdx_id !== void 0 && repo.license.spdx_id !== null && typeof repo.license.spdx_id !== "string") {
      throw new EventInputError(`${label}: license.spdx_id must be a string or null`);
    }
  }
  if (repo.parent !== void 0 && repo.parent !== null) {
    if (!isPlainObject2(repo.parent)) throw new EventInputError(`${label}: parent must be an object or null`);
    if (repo.parent.full_name !== void 0 && repo.parent.full_name !== null && typeof repo.parent.full_name !== "string") {
      throw new EventInputError(`${label}: parent.full_name must be a string or null`);
    }
  }
  return repo;
}
function repositoryFromEvent(payload, label = "event-file", opts = {}) {
  if (!isPlainObject2(payload)) throw new EventInputError(`${label}: expected a JSON object`);
  if (!isPlainObject2(payload.repository)) {
    throw new EventInputError(`${label}: event payload has no repository object (events such as schedule omit .repository; pass repository-file instead)`);
  }
  return validateRepository(payload.repository, `${label} (.repository)`, opts);
}
function checkRepositoryIdentity(repo, { repository, repositoryId } = {}) {
  const refusals = [];
  if (repository !== void 0 && repository !== null && repository !== "") {
    if (String(repository).toLowerCase() !== repo.full_name.toLowerCase()) {
      refusals.push(`${repo.full_name} does not match repository ${repository}`);
    }
  }
  if (repositoryId !== void 0 && repositoryId !== null && repositoryId !== "") {
    const wantId = Number(repositoryId);
    if (!Number.isSafeInteger(wantId) || wantId <= 0 || wantId !== repo.id) {
      refusals.push(`${repo.full_name} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`);
    }
  }
  return refusals;
}
function readJsonInput(path2, label, { cwd, allowStdin = false, stdin }) {
  let raw;
  if (allowStdin && path2 === "-") {
    try {
      raw = stdin !== void 0 ? String(stdin) : readFileSync6(0, "utf8");
    } catch (err) {
      throw new EventInputError(`${label} -: ${err.message}`);
    }
  } else {
    const resolved = resolve2(cwd, path2);
    try {
      if (!statSync3(resolved).isFile()) throw new EventInputError(`${label} ${path2}: not a file`);
      raw = readFileSync6(resolved, "utf8");
    } catch (err) {
      if (err instanceof EventInputError) throw err;
      throw new EventInputError(`${label} ${path2}: ${err.code === "ENOENT" ? "no such file" : err.message}`);
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new EventInputError(`${label} ${path2}: not valid JSON`);
  }
  if (!isPlainObject2(parsed)) throw new EventInputError(`${label} ${path2}: expected a JSON object`);
  return parsed;
}
function loadRepository({
  eventFile = "",
  repositoryFile = "",
  cwd = process.cwd(),
  allowStdin = false,
  stdin,
  requireVisibility = false
} = {}) {
  const hasEvent = Boolean(eventFile);
  const hasRepo = Boolean(repositoryFile);
  if (hasEvent && hasRepo) throw new EventInputError("event-file and repository-file exclude each other");
  if (!hasEvent && !hasRepo) throw new EventInputError("one of event-file or repository-file is required");
  if (hasEvent) {
    const payload2 = readJsonInput(eventFile, "event-file", { cwd, allowStdin, stdin });
    return repositoryFromEvent(payload2, `event-file ${eventFile}`, { requireVisibility });
  }
  const payload = readJsonInput(repositoryFile, "repository-file", { cwd, allowStdin, stdin });
  return validateRepository(payload, `repository-file ${repositoryFile}`, { requireVisibility });
}

// scripts/preview.mjs
import { existsSync as existsSync5, readFileSync as readFileSync7, statSync as statSync4 } from "node:fs";
import { join as join9 } from "node:path";

// node_modules/@octolab/hugs/record-core/index.mjs
function projectCard(repo, { readme: input2, guideFile, previewGuide } = {}) {
  if (guideFile !== void 0 && previewGuide !== void 0) {
    throw new TypeError("pass either guideFile or previewGuide");
  }
  if (previewGuide !== void 0 && typeof previewGuide !== "function") {
    throw new TypeError("previewGuide must be a function");
  }
  const { diagnostics: topicNotes, ...topics } = axes(repo.topics, Boolean(repo.is_template));
  const { diagnostics: descriptionNotes, ...description } = describe(repo.description);
  const { diagnostics: siteNotes, url } = homepage(repo.homepage);
  const text2 = input2 == null || typeof input2 === "string" ? input2 : decodeReadme(input2);
  const { diagnostics: readmeNotes, ...document } = readme(text2);
  const project = { ...topics, ...description, ...document, url, license: licenseId(repo.license) };
  const diagnostics = [...topicNotes, ...descriptionNotes, ...siteNotes, ...readmeNotes];
  if (previewGuide) {
    try {
      Object.assign(project, additions(project, repo.topics, previewGuide()));
    } catch (error) {
      if (!(error instanceof DeclarationError)) throw error;
      diagnostics.push(formError(error.field, "invalid-declaration", error.message));
    }
  } else {
    Object.assign(project, additions(project, repo.topics, guideFile));
  }
  return { project, diagnostics };
}

// scripts/core.mjs
function axisLines(project) {
  const lines = [];
  for (const [axis, dictionary] of Object.entries(DICTIONARIES)) {
    const value = project?.[axis] ?? null;
    lines.push(`axis ${axis}: ${value === null ? "\u2014" : value}`);
    if (value !== null && !dictionary.includes(value)) lines.push(`note: ${axis} ${value} is not one of the values in use (${dictionary.join(", ")}); a new value is fine, a typo is not`);
  }
  return lines;
}
var SLOGAN_MAX = 48;
var FIELD_ORDER = [
  "project.kind",
  "project.theme",
  "project.family",
  "project.status",
  "project.emoji",
  "project.about",
  "project.url",
  "project.license",
  "project.title",
  "project.description",
  "thumb",
  "icon",
  "slogan",
  "published_at"
];
function ordered(items) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of items) {
    const key = `${item.field}\0${item.class}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.map((item, i) => [FIELD_ORDER.indexOf(item.field), i, item]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , item]) => item);
}
function normalizeTime(value) {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match) throw new Error(`published_at is not an RFC 3339 time: ${JSON.stringify(value)}`);
  const [, y, mo, d, h, mi, s, zone] = match;
  let ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (zone !== "Z") ms -= (zone[0] === "-" ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6))) * 6e4;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}
function releaseLink(repository, tag) {
  let escaped = "";
  for (const byte of Buffer.from(tag, "utf8")) {
    const ch = String.fromCharCode(byte);
    escaped += /[A-Za-z0-9._~\-/]/.test(ch) ? ch : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return `https://github.com/${repository}/releases/tag/${escaped}`;
}
function slogan(tag, name) {
  const missing = { slogan: null, diagnostics: [warning("slogan", "no-slogan")] };
  if (name === null || name === void 0) return missing;
  const prefix = `${tag} \u2014 `;
  const trimmed = trim(name);
  if (!trimmed.startsWith(prefix)) return missing;
  let text2 = trimmed.slice(prefix.length);
  if (text2.endsWith(".") && !text2.endsWith("..")) text2 = text2.slice(0, -1);
  const n = length(text2);
  if (!isLine(text2) || n < 1 || n > SLOGAN_MAX) return missing;
  return { slogan: text2, diagnostics: [] };
}
function releaseFields2(repository, release) {
  const fields = { tag: null, sha: null, published_at: null, slogan: null, links: { release: null } };
  if (release === null || release === void 0) return { ...fields, diagnostics: [] };
  fields.tag = release.tag_name;
  fields.sha = release.sha;
  if (release.published_at === null || release.published_at === void 0) {
    return { ...fields, diagnostics: [warning("published_at", "no-release")] };
  }
  fields.published_at = normalizeTime(release.published_at);
  fields.links.release = releaseLink(repository, fields.tag);
  const named = slogan(fields.tag, release.name);
  fields.slogan = named.slogan;
  return { ...fields, diagnostics: named.diagnostics };
}
function coreOf(snapshot) {
  const repo = snapshot.repo;
  const release = releaseFields2(repo.full_name, snapshot.release ?? null);
  const { project, diagnostics } = projectCard(repo, {
    readme: snapshot.readme == null ? null : decodeReadme(snapshot.readme),
    guideFile: snapshot.guideFile,
    previewGuide: snapshot.previewGuide
  });
  const { title, about, description, emoji, url, kind, theme, family, status, license, series, guides } = project;
  const pictured = icon(snapshot.icon ?? null);
  const fork = Boolean(repo.fork);
  const core = {
    repository_id: repo.id,
    repository: repo.full_name,
    tag: release.tag,
    sha: release.sha,
    published_at: release.published_at,
    slogan: release.slogan,
    links: release.links,
    project: {
      title,
      about,
      description,
      emoji,
      url,
      kind,
      theme,
      family,
      status,
      archived: Boolean(repo.archived),
      fork,
      upstream: fork && repo.parent ? repo.parent.full_name : null,
      license,
      ...series !== void 0 && { series },
      ...guides !== void 0 && { guides }
    },
    icon: pictured.icon
  };
  return { core, diagnostics: ordered([...release.diagnostics, ...diagnostics, ...pictured.diagnostics]) };
}

// scripts/card.mjs
var README = "README.md";
var ICON = "docs/public/icon.svg";
var TOPICS_MAX = 20;
var NOTICE_MAX = 200;
var VERSION_COMMAND_MAX = 128;
var VERSION_COMMAND = /^[A-Za-z0-9._+-]+( [A-Za-z0-9._+=:/@-]+)*$/;
var refuse5 = (message) => {
  throw new RefusedError(message);
};
async function sourceFile(rest, repository, path2, ref) {
  const res = await rest("GET", `/repos/${encodePath(repository)}/contents/${encodePath(path2)}?ref=${encodeURIComponent(ref)}`);
  if (!res || Array.isArray(res) || res.type !== "file") return null;
  if (res.encoding !== "base64") return Buffer.alloc(Number(res.size) || 0);
  return Buffer.from(res.content, "base64");
}
async function tagCommit(rest, repository, tag) {
  const c = await rest("GET", `/repos/${encodePath(repository)}/commits/${encodePath(tag)}`);
  if (!c || !/^[0-9a-f]{40}$/.test(c.sha || "")) refuse5(`${repository}: the commit of ${tag} not found`);
  return c.sha;
}
var releaseOfTag = (release, sha) => ({ tag_name: release.tag_name, sha, published_at: release.published_at ?? null, name: release.name ?? null });
async function snapshotAt(rest, { repo, release, sha }) {
  const ref = release.tag_name;
  return {
    repo,
    release: releaseOfTag(release, sha),
    readme: await sourceFile(rest, repo.full_name, README, ref),
    icon: await sourceFile(rest, repo.full_name, ICON, ref)
  };
}
function serviceOf(cfg) {
  const brews = Array.isArray(cfg?.brews) ? cfg.brews : [];
  return brews.some((b) => b && typeof b === "object" && typeof b.service === "string" && b.service.trim() !== "");
}
function kindAgainstFact(kind, service) {
  if (kind === null || kind === void 0) return null;
  if (kind === "service" && !service) return "the repository declares kind--service, but the GoReleaser configuration has no service block in brews";
  if (kind !== "service" && service) return `the GoReleaser configuration has a service block in brews, but the repository declares kind--${kind}; declare kind--service`;
  return null;
}
function versionCommandProblem(command, binaries) {
  if (length(command) > VERSION_COMMAND_MAX) return `version-command is longer than ${VERSION_COMMAND_MAX} characters`;
  if (!VERSION_COMMAND.test(command)) return `version-command ${JSON.stringify(command)} is not one of the binaries with plain arguments, separated by single spaces`;
  const [bin] = command.split(" ");
  if (!binaries.includes(bin)) return `version-command ${JSON.stringify(command)} runs ${bin}, which is not one of the binaries: ${binaries.join(", ")}`;
  return null;
}
function noticeProblem(notice) {
  if (!isLine(notice)) return "notice is not one line: no white space at its edges, no two spaces in a row, no tab or line break";
  if (length(notice) > NOTICE_MAX) return `notice is longer than ${NOTICE_MAX} characters`;
  return null;
}
function occupancy(topics, needed = 0) {
  const taken = (topics ?? []).length;
  const free = TOPICS_MAX - taken;
  const short = Math.max(0, needed - free);
  return `topics: ${taken} of ${TOPICS_MAX} places taken${needed ? `, ${needed} needed${short ? `, ${short} missing: remove ${short} topic(s) first` : ""}` : ""}`;
}
var HINTS = {
  "project.kind no-declaration": "add one topic kind--<kind> to the repository",
  "project.theme no-declaration": "add one topic theme--<theme> to the repository",
  "project.kind multiple-values": "keep one kind--\u2026 topic",
  "project.theme multiple-values": "keep one theme--\u2026 topic",
  "project.family multiple-values": "keep one family--\u2026 topic",
  "project.status multiple-values": "keep one status--\u2026 topic",
  "project.kind empty-value": "give the topic kind-- a value, such as kind--cli",
  "project.theme empty-value": "give the topic theme-- a value",
  "project.family empty-value": "give the topic family-- a value",
  "project.status empty-value": "give the topic status-- a value, or remove it: no status is active",
  "project.kind invalid-value": "write the value in lower case letters and digits with single dashes",
  "project.theme invalid-value": "write the value in lower case letters and digits with single dashes",
  "project.family invalid-value": "write the value in lower case letters and digits with single dashes",
  "project.status invalid-value": "write the value in lower case letters and digits with single dashes",
  "project.status archived-is-a-flag": "remove status--archived and archive the repository instead",
  "project.emoji no-emoji": "start the description of the repository with an emoji and a space",
  "project.about no-description": "give the repository a description",
  "project.url invalid-homepage": "set the homepage of the repository to an https URL",
  "project.title no-readme": "add README.md with a heading # Title",
  "project.title no-heading": "start README.md with a heading # Title",
  "project.title generic-title": "name the project in the heading of README.md",
  "project.description no-paragraph": "put one paragraph under the heading of README.md",
  "project.description too-long": "keep the first paragraph of README.md within 400 characters",
  "icon no-file": "add docs/public/icon.svg",
  "slogan no-slogan": 'name the release "<tag> \u2014 <slogan>"',
  "published_at no-release": "publish a GitHub release of the tag"
};
function say(d) {
  const klass = d.class === "form-error" ? "form error" : "warning";
  const detail = d.detail === void 0 ? "" : ` (${d.detail})`;
  const hint = HINTS[`${d.field} ${d.code}`];
  return `${d.field}: ${klass}, ${d.code}${detail}${hint ? `: ${hint}` : ""}`;
}
var isTopicsError = (d) => d.class === "form-error" && ["project.kind", "project.theme", "project.family", "project.series", "project.status"].includes(d.field);

// scripts/version.mjs
var LIMIT = 1024 * 1024;

// scripts/preview.mjs
var PREVIEW_TAG = "v0.0.0";
var read = (path2) => existsSync5(path2) && statSync4(path2).isFile() ? readFileSync7(path2) : null;
function checkPreview(snapshot, name) {
  const { root, guideFile, ...files } = snapshot;
  const previewGuide = () => root ? workingGuide(root) : guideFile;
  const { core, diagnostics } = coreOf({ ...files, previewGuide, release: null });
  const preview2 = {
    repository_id: core.repository_id,
    repository: core.repository,
    project: { name, ...core.project },
    icon: core.icon
  };
  const fields = /* @__PURE__ */ new Set(["tag", "sha", "published_at", "slogan", "links.release"]);
  return { preview: preview2, diagnostics: diagnostics.filter((d) => !fields.has(d.field)) };
}
async function preview(opts = {}, deps = {}) {
  const log = deps.log || console.log;
  const warn = deps.warn || ((m) => log(`warning: ${m}`));
  const path2 = opts.path || ".";
  if (opts.dist) {
    throw new UsageError("dist is gone from check; run install-action verify-dist locally on a snapshot dist instead");
  }
  if (opts.catalog) {
    throw new UsageError("catalog-repository is not taken by check; check makes zero network calls and reads no catalog");
  }
  if (opts.token) {
    throw new UsageError("token is not taken by check; check makes zero network calls");
  }
  if (opts.repository && !REPOSITORY.test(opts.repository)) {
    throw new UsageError(`the repository ${opts.repository} is not owner/name`);
  }
  let repo;
  try {
    if (opts.repo !== void 0) {
      if (opts.eventFile || opts.repositoryFile) {
        throw new UsageError("repo cannot be combined with event-file or repository-file");
      }
      repo = validateRepository(opts.repo, "repository");
    } else {
      repo = loadRepository({
        eventFile: opts.eventFile,
        repositoryFile: opts.repositoryFile,
        cwd: path2,
        allowStdin: opts.allowStdin === true,
        stdin: opts.stdin
      });
    }
  } catch (err) {
    if (err instanceof EventInputError) throw new UsageError(err.message);
    throw err;
  }
  const name = checkName(opts.name || defaultName(repo.full_name.split("/")[1]));
  const problems = [];
  const warnings = [];
  const warning2 = (m, o) => {
    warnings.push(m);
    warn(m, o);
  };
  problems.push(
    ...checkRepositoryIdentity(repo, {
      repository: opts.repository,
      repositoryId: opts.repositoryId
    })
  );
  const { preview: view, diagnostics } = checkPreview(
    { repo, root: path2, readme: read(join9(path2, "README.md")), icon: read(join9(path2, "docs/public/icon.svg")) },
    name
  );
  for (const d of diagnostics) (d.class === "form-error" ? problems : warnings).push(say(d));
  for (const d of diagnostics) if (d.class !== "form-error") warn(say(d));
  for (const line2 of axisLines(view.project)) log(line2);
  if (diagnostics.some(isTopicsError)) {
    log(occupancy(repo.topics, diagnostics.filter((d) => d.code === "no-declaration").length));
  }
  if (repo.fork && !view.project.upstream) {
    log("note: project.upstream is null: repository is a fork, but parent.full_name is not in the input; publish reads it from the GitHub API");
  }
  let model = null;
  let cfg = null;
  const configPath = opts.config ? join9(path2, opts.config) : CONFIG_NAMES.map((n) => join9(path2, n)).find((p) => existsSync5(p));
  try {
    if (!configPath) throw new RefusedError(`${path2}: no GoReleaser configuration (${CONFIG_NAMES.join(", ")}); set the input config to its path`);
    if (!existsSync5(configPath) || !statSync4(configPath).isFile()) throw new RefusedError(`${configPath}: not found`);
    cfg = parseConfigYaml(readFileSync7(configPath, "utf8"), configPath);
    model = await makeModel({ config: { data: cfg, file: configPath }, tag: PREVIEW_TAG }, { ids: opts.ids || [], allowSnapshot: true });
  } catch (err) {
    if (!(err instanceof RefusedError)) throw err;
    problems.push(`the GoReleaser configuration: ${err.message}`);
  }
  if (cfg) {
    const against = kindAgainstFact(view.project.kind, serviceOf(cfg));
    if (against) problems.push(against);
  }
  if (opts.since && !parseVersion(opts.since)) problems.push(`since ${opts.since}: release tags look like vX.Y.Z`);
  const versionCommand = opts.versionCommand || null;
  const notice = opts.notice || null;
  if (notice && noticeProblem(notice)) problems.push(noticeProblem(notice));
  if (versionCommand && model) {
    const why = versionCommandProblem(versionCommand, commands(model));
    if (why) problems.push(why);
    else log(`note: version-command ${JSON.stringify(versionCommand)} matches the binaries; run install-action verify-dist locally on a snapshot dist to execute it`);
  }
  const out = { ...view };
  if (model) {
    Object.assign(out, {
      since: opts.since || null,
      platforms: [...new Set(model.platforms.map((p) => p.platform))].sort(),
      binaries: commands(model),
      checksum: model.algorithm,
      layout: layoutOf(model),
      script: SCRIPT_FILE
    });
  }
  out.version_command = versionCommand;
  out.notice = notice;
  return { preview: out, warnings, problems };
}

// scripts/published.mjs
import { createHash as createHash4 } from "node:crypto";
var refuse6 = (message) => {
  throw new RefusedError(message);
};
function sumOf(text2, name) {
  for (const line2 of text2.split("\n")) {
    const fields = line2.replace(/^[ \t]+/, "").split(/[ \t]+/);
    if (fields[1] === name || fields[1] === `*${name}`) return fields[0];
  }
  return null;
}
async function verifyPublished({ src, repository, release, model }) {
  const tag = release.tag_name;
  const byName = new Map((release.assets || []).map((a) => [a.name, a]));
  const archives = model.platforms.map((p) => expand(p.file, model.tag, model.version));
  const sumsName = expand(model.checksum, model.tag, model.version);
  const missing = [...archives, sumsName].filter((n) => !byName.has(n));
  if (missing.length) refuse6(`${repository} ${tag}: the release has no ${missing.join(", ")}, which the model of .goreleaser.yml at ${tag} names; the installer would download nothing`);
  const url = (a) => `/repos/${encodePath(repository)}/releases/assets/${a.id}`;
  const sumsBytes = await src.asset(url(byName.get(sumsName)));
  if (!sumsBytes) refuse6(`${repository} ${tag}: ${sumsName} could not be downloaded`);
  const sums = sumsBytes.toString("utf8");
  const algorithm = model.algorithm;
  for (const name of archives) {
    const want = sumOf(sums, name);
    if (!want) refuse6(`${repository} ${tag}: ${sumsName} has no line for ${name}`);
    const a = byName.get(name);
    let got = null;
    const digest = /^sha256:([0-9a-f]{64})$/.exec(a.digest || "");
    if (algorithm === "sha256" && digest) got = digest[1];
    else {
      const bytes2 = await src.asset(url(a));
      if (!bytes2) refuse6(`${repository} ${tag}: ${name} could not be downloaded to check its sum`);
      got = createHash4(algorithm).update(bytes2).digest("hex");
    }
    if (got !== want) refuse6(`${repository} ${tag}: the ${algorithm} of ${name} is ${got}, but ${sumsName} says ${want}; the installer would refuse the download`);
  }
  return [...archives, sumsName];
}

// scripts/gate.mjs
var VARIABLE = "PUB_INSTALL";
var FORM = '{"<repository id>": "owner/repo"}';
var ID2 = /^[1-9][0-9]*$/;
var guarded = (filter) => `if type=="object" and all(keys[]; test("^[1-9][0-9]*$")) and all(.[]; type=="string") then ${filter} else error("${VARIABLE} is not in the form {\\"<repository id>\\": \\"owner/repo\\"}") end`;
var ADD = guarded(". + {($id): $r}");
var DEL = guarded("del(.[$id])");
var OWNER_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
function gateOf(value) {
  let gate;
  try {
    gate = JSON.parse(value);
  } catch {
    return { error: `${VARIABLE} is not valid JSON; the gate is ${FORM}` };
  }
  if (!gate || typeof gate !== "object" || Array.isArray(gate)) return { error: `${VARIABLE} is not a JSON object; the gate is ${FORM}` };
  if (Object.keys(gate).some((k) => !ID2.test(k) || !Number.isSafeInteger(Number(k)))) return { error: `${VARIABLE}: a key is not a repository id; the gate is ${FORM}` };
  if (Object.values(gate).some((v) => typeof v !== "string" || !OWNER_REPO.test(v))) return { error: `${VARIABLE}: a value is not an owner/repo string; the gate is ${FORM}` };
  return { gate };
}
function decide(gate, { repositoryId, repository }) {
  const key = String(repositoryId);
  if (!Object.hasOwn(gate, key)) return { admitted: false, renamed: false };
  return { admitted: true, renamed: String(gate[key]).toLowerCase() !== String(repository).toLowerCase() };
}
var orgOf = (catalog) => catalog.split("/")[0];
function registration({ catalog, repository, first = false }) {
  const org = orgOf(catalog);
  const id = `id="$(gh api repos/${repository} -q .id)"`;
  const check = `gh variable get ${VARIABLE} --org ${org} | jq -e --arg id "$id" '.[$id] != null'`;
  if (first) {
    return `${id} && cid="$(gh api repos/${catalog} -q .id)" && v="$(jq -cn --arg id "$id" --arg r ${repository} '{($id): $r}')" && gh api -X POST orgs/${org}/actions/variables -f name=${VARIABLE} -f value="$v" -f visibility=selected -F "selected_repository_ids[]=$cid" && ${check}`;
  }
  return `${id} && v="$(gh variable get ${VARIABLE} --org ${org})" && v="$(printf '%s' "$v" | jq -ce --arg id "$id" --arg r ${repository} '${ADD}')" && gh api -X PATCH orgs/${org}/actions/variables/${VARIABLE} -f value="$v" && ${check}`;
}
var sharing = (catalog) => `gh api -X PUT orgs/${orgOf(catalog)}/actions/variables/${VARIABLE}/repositories/$(gh api repos/${catalog} -q .id)`;
async function admitted({ rest, catalog, repository, repositoryId }) {
  let found = null;
  try {
    for (let page = 1; page <= 50 && found === null; page++) {
      const res = await rest("GET", `/repos/${catalog}/actions/organization-variables?per_page=30&page=${page}`);
      if (!res) {
        return {
          status: "refused",
          reason: `${catalog}: the organization variables are not readable (404); the catalog must belong to an organization, with the App installed on it; then run the job again`
        };
      }
      const vars = res.variables ?? [];
      found = vars.find((v) => v.name === VARIABLE) ?? null;
      if (!vars.length || page * 30 >= (res.total_count ?? 0)) break;
    }
  } catch (err) {
    const status = Number(err?.status ?? 0);
    if (status === 401 || status === 403) {
      return {
        status: "refused",
        reason: `${catalog}: the token cannot read the organization variables shared with it (${status}); grant the App the repository permission Variables: read and mint the token without permission-* inputs, or wait out a rate limit, then run the job again`
      };
    }
    return { status: "refused", reason: `${catalog}: the organization variables could not be read (${status || "no response"}); run the job again` };
  }
  const org = orgOf(catalog);
  if (!found) {
    return {
      status: "refused",
      reason: `${catalog} has no ${VARIABLE} shared with it, so it admits no publisher. If ${org} has ${VARIABLE}, its owner shares it with the catalog: ${sharing(catalog)}. If it has none, the owner creates it with the first publisher: ${registration({ catalog, repository, first: true })}. Then run the job again.`
    };
  }
  const parsed = gateOf(found.value);
  if (parsed.error) return { status: "refused", reason: `${catalog}: ${parsed.error}; the owner of ${org} fixes the variable` };
  const d = decide(parsed.gate, { repositoryId, repository });
  if (!d.admitted) {
    return {
      status: "refused",
      reason: `${catalog} does not admit ${repository} (repository ${repositoryId}). The owner of ${org} admits it: ${registration({ catalog, repository })}. Then run the job again.`
    };
  }
  if (d.renamed) {
    const command = registration({ catalog, repository });
    return {
      status: "admitted",
      notice: `${VARIABLE} admits repository ${repositoryId} under another owner/repo than ${repository}; the value only names the repository for the reader, the owner of ${org} may update it: ${command}`,
      command
    };
  }
  return { status: "admitted" };
}

// scripts/publish.mjs
var ATTEMPTS = 5;
var sleep2 = (ms) => new Promise((resolve4) => setTimeout(resolve4, ms));
var refuse7 = (message) => {
  throw new RefusedError(message);
};
var backoff = (attempt) => 1e3 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500);
var isStale = (err) => (err.graphql || []).some((e) => e.type === "STALE_DATA" || /expected branch to point to/i.test(e.message || ""));
var CREATE_COMMIT = `
mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) {
    commit { oid url }
  }
}`;
function diff(before2, after) {
  const a = before2 ? before2.split("\n") : [];
  const b = after.split("\n");
  if (a.length * b.length > 4e6) return [...a.map((l) => `- ${l}`), ...b.map((l) => `+ ${l}`)].join("\n");
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i2 = n - 1; i2 >= 0; i2--) for (let j2 = m - 1; j2 >= 0; j2--) lcs[i2][j2] = a[i2] === b[j2] ? lcs[i2 + 1][j2 + 1] + 1 : Math.max(lcs[i2 + 1][j2], lcs[i2][j2 + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) out.push(`+ ${b[j++]}`);
    else out.push(`- ${a[i++]}`);
  }
  return out.join("\n");
}
async function sourceRelease(rest, repository, tag) {
  const release = await rest("GET", `/repos/${encodePath(repository)}/releases/tags/${encodePath(tag)}`);
  if (!release) refuse7(`${repository}: no published release ${tag}; run the installer job after GoReleaser has published it`);
  if (release.draft) refuse7(`${repository} ${tag}: the release is a draft; publish it first`);
  return release;
}
async function sourceConfig(rest, repository, tag, path2) {
  for (const name of path2 ? [path2] : CONFIG_NAMES) {
    const res = await rest("GET", `/repos/${encodePath(repository)}/contents/${encodePath(name)}?ref=${encodeURIComponent(tag)}`);
    if (!res) continue;
    if (Array.isArray(res) || res.type !== "file") refuse7(`${repository} ${tag}: ${name} is not a file`);
    if (res.encoding !== "base64") refuse7(`${repository} ${tag}: ${name} is too large to read through the API`);
    return { text: Buffer.from(res.content, "base64").toString("utf8"), file: name };
  }
  refuse7(
    path2 ? `${repository} ${tag}: no ${path2}; set the input config to the path of the GoReleaser configuration` : `${repository} ${tag}: no GoReleaser configuration (${CONFIG_NAMES.join(", ")}); set the input config to its path`
  );
}
async function headOf(rest, catalog) {
  const ref = await rest("GET", `/repos/${encodePath(catalog)}/git/ref/heads/main`);
  if (!ref) refuse7(`${catalog}: no main branch, or the token can't read it`);
  return ref.object.sha;
}
async function fileAt(rest, catalog, path2, ref) {
  const res = await rest("GET", `/repos/${encodePath(catalog)}/contents/${encodePath(path2)}?ref=${encodeURIComponent(ref)}`);
  if (!res || Array.isArray(res) || res.type !== "file" || res.encoding !== "base64") return null;
  return Buffer.from(res.content, "base64");
}
async function readDirectory(rest, catalog, name, ref, { dir = recordDir(name), read: read2 = FILES } = {}) {
  const files = /* @__PURE__ */ new Map();
  const walk = async (path2, depth) => {
    const res = await rest("GET", `/repos/${encodePath(catalog)}/contents/${encodePath(path2)}?ref=${encodeURIComponent(ref)}`);
    if (res === null) return;
    if (!Array.isArray(res)) refuse7(`${catalog}: ${path2} is not a directory; a maintainer has to look at it`);
    for (const e of res) {
      if (typeof e?.path !== "string" || !e.path.startsWith(`${dir}/`)) refuse7(`${catalog}: GitHub listed ${JSON.stringify(e?.path)} in ${path2}`);
      if (e.type === "dir") {
        if (depth >= 8) refuse7(`${catalog}: ${e.path} is nested too deep; a maintainer has to look at it`);
        await walk(e.path, depth + 1);
      } else {
        files.set(e.path.slice(dir.length + 1), null);
      }
    }
  };
  await walk(dir, 0);
  for (const f of read2 === "all" ? [...files.keys()] : read2) if (files.has(f)) files.set(f, await fileAt(rest, catalog, `${dir}/${f}`, ref));
  return files;
}
var SHOWCASE = "hugs.json";
function showcaseProblem(catalog, bytes2, contract = CONTRACT) {
  const where = `${catalog}/${SHOWCASE}`;
  if (!bytes2) return `${catalog} has no ${SHOWCASE}: it is not a showcase of the Hugs contract yet; its owner adds ${SHOWCASE} with the type ${TYPE} and the contract it accepts, then the job runs again`;
  let config;
  try {
    config = JSON.parse(bytes2.toString("utf8"));
  } catch (err) {
    return `${where}: not JSON (${err.message})`;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return `${where}: not a JSON object`;
  if (config.type !== TYPE) return `${where}: the showcase is of the type ${JSON.stringify(config.type ?? null)}, and install-action publishes to a showcase of the type ${TYPE}; check catalog-repository`;
  if (!Number.isSafeInteger(config.schema) || config.schema < 1) return `${where}: schema ${JSON.stringify(config.schema ?? null)} is not the number of a contract`;
  if (config.schema < contract) return `${where}: the showcase accepts contract ${config.schema}, and this action writes contract ${contract}: the showcase moves to a version of Hugs that accepts contract ${contract} first, then the job runs again`;
  return null;
}
function readable(bytes2) {
  if (!bytes2) return null;
  try {
    const r = JSON.parse(bytes2.toString("utf8"));
    if (!r || typeof r !== "object" || Array.isArray(r)) return null;
    return Number.isSafeInteger(r.repository_id) && parseVersion(r.tag) ? r : null;
  } catch {
    return null;
  }
}
function changesOf(files, current) {
  const additions2 = [...files].filter(([f, bytes2]) => !current.get(f)?.equals(bytes2)).map(([f]) => f);
  const deletions = [...current.keys()].filter((f) => !files.has(f)).sort();
  return { additions: additions2, deletions };
}
async function releasesOf(rest, repository) {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const res = await rest("GET", `/repos/${encodePath(repository)}/releases?per_page=100&page=${page}`);
    if (!Array.isArray(res)) refuse7(`${repository}: the releases are not readable with the github-token`);
    all.push(...res);
    if (res.length < 100) break;
  }
  return all.filter((r) => !r.draft && !r.prerelease && parseVersion(r.tag_name));
}
async function latestRelease(rest, repository) {
  const tags = (await releasesOf(rest, repository)).map((r) => r.tag_name);
  return tags.sort(compareVersions).at(-1) ?? null;
}
async function checkClaim({ claim, tag, caller, model, releases }) {
  const stable = await releases();
  if (!stable.some((r) => r.tag_name === claim)) refuse7(`since ${claim}: ${caller} has no published stable release ${claim}`);
  const range = stable.filter((r) => compareVersions(claim, r.tag_name) <= 0 && compareVersions(r.tag_name, tag) < 0);
  for (const r of range.sort((a, b) => compareVersions(a.tag_name, b.tag_name))) {
    const names2 = new Set((r.assets || []).map((a) => a.name));
    const missing = assetsOf({ ...model, tag: r.tag_name, version: r.tag_name.slice(1) }).filter((n) => !names2.has(n));
    if (missing.length) {
      refuse7(`since ${claim}: ${caller} ${r.tag_name} has no ${missing.join(", ")}, which the installer of ${tag} would ask for; set since to a release after ${r.tag_name}`);
    }
  }
}
async function sinceOf({ claim, tag, layout, kept, prior, releases, dir }) {
  if (claim) {
    if (kept && kept.tag !== tag && kept.layout !== layout && compareVersions(kept.tag, claim) >= 0) {
      refuse7(`since ${claim}: the installer of ${kept.tag} in ${dir} is of another layout than ${tag}, and ${kept.tag} is not older than ${claim}; set since to a release after ${kept.tag}`);
    }
    return { since: claim };
  }
  if (kept && kept.layout === layout) {
    if (kept.tag === tag) return { since: kept.since };
    const between = (await releases()).filter((r) => compareVersions(kept.tag, r.tag_name) < 0 && compareVersions(r.tag_name, tag) < 0).map((r) => r.tag_name);
    if (!between.length) return { since: kept.since };
    const unseen = between.sort(compareVersions).join(", ");
    return {
      since: tag,
      warning: `${tag} installs from ${tag}, no longer from ${kept.since}: the catalog never saw ${unseen}, released after ${kept.tag}; set the input since to ${kept.since} if they keep the layout of ${tag}`
    };
  }
  const before2 = kept || prior;
  if (!before2 || !parseVersion(before2.since) || compareVersions(before2.since, tag) >= 0) return { since: tag };
  const why = kept ? `${tag} is of another layout than ${kept.tag}` : `the pair in ${dir} was not whole`;
  return { since: tag, warning: `${tag} installs from ${tag}, no longer from ${before2.since}: ${why}; set the input since to the oldest release of the layout of ${tag} that you vouch for` };
}
async function recordOf(fields, cue) {
  const record = installRecord(fields);
  const bytes2 = Buffer.from(canonical(record));
  const problems = vet(await cue(), bytes2, RECORD);
  if (problems.length) refuse7(`the record of ${fields.name} does not pass ${RECORD} of schema/hugs:
${problems.join("\n")}`);
  return bytes2;
}
var sourceCommit = (rest, repository, tag) => tagCommit(rest, repository, tag);
async function load(opts, deps = {}) {
  const src = deps.sourceClient || client(opts.githubToken);
  const caller = opts.callerRepository;
  const tag = opts.tag;
  const release = await src.rest("GET", `/repos/${encodePath(caller)}/releases/tags/${encodePath(tag)}`);
  const draft = `${caller} ${tag}: the release is a draft: the installer installs published stable releases only`;
  if (!release) {
    const listed = await src.rest("GET", `/repos/${encodePath(caller)}/releases?per_page=100`);
    if (Array.isArray(listed) && listed.some((r) => r.draft && r.tag_name === tag)) return { skip: draft };
    refuse7(`${caller}: no published release ${tag}; run the installer job after GoReleaser has published it`);
  }
  if (release.draft) return { skip: draft };
  if (release.prerelease) return { skip: `${caller} ${tag} is a prerelease on GitHub: the installer installs stable releases only` };
  const source = await sourceConfig(src.rest, caller, tag, opts.config);
  const cue = deps.cue || (() => ensureCue());
  const cfg = parseConfig(await cue(), source.text, source.file);
  const model = await makeModel({ config: { data: cfg, file: source.file }, tag }, { ids: opts.ids, cue });
  await verifyPublished({ src, repository: caller, release, model });
  return { model, release, config: cfg };
}
async function sourceRepository(rest, caller, repositoryId) {
  const repo = await rest("GET", `/repos/${encodePath(caller)}`);
  if (!repo) refuse7(`${caller}: the repository is not readable with the github-token`);
  if (!Number.isSafeInteger(repo.id) || repo.id <= 0) refuse7(`${caller}: GitHub reports no repository id`);
  if (repositoryId && Number(repositoryId) !== repo.id) refuse7(`${caller} has id ${repo.id}, but the workflow runs in repository ${repositoryId}`);
  return repo;
}
function checkedVersionCommand({ command, binaries, warn, log = () => {
} }) {
  if (!command) return null;
  const why = versionCommandProblem(command, binaries);
  if (why) {
    warn(`${why}; the record goes without a version command`);
    return null;
  }
  log(`version-command ${JSON.stringify(command)}: taken as given; publish runs no binary of the release, the local check runs it on a snapshot`);
  return command;
}
async function publish(opts, deps = {}) {
  const log = deps.log || console.log;
  const notice = deps.notice || ((m) => log(annotation("notice", m)));
  const warn = deps.warn || ((m, o = {}) => log(annotation("warning", m, o.title || TITLE)));
  const wait = deps.wait || sleep2;
  const cue = deps.cue || (() => ensureCue());
  const catalog = opts.catalog;
  const caller = opts.callerRepository;
  let tag = opts.tag;
  const claim = opts.since || "";
  const writtenBy = opts.writtenBy || "octomation/install-action";
  if (!REPOSITORY.test(caller || "")) throw new UsageError(`the caller repository ${caller} is not owner/name`);
  if (!catalog) throw new UsageError("catalog-repository is required: the catalog the installer is published to, owner/name");
  if (!REPOSITORY.test(catalog)) throw new UsageError(`catalog-repository ${catalog} is not owner/name`);
  const name = checkName(opts.name || defaultName(caller.split("/")[1]));
  const dir = recordDir(name);
  const src = deps.sourceClient || client(opts.githubToken);
  if (!tag) {
    tag = await latestRelease(src.rest, caller);
    if (!tag) refuse7(`${caller} has no stable vX.Y.Z release to publish`);
    log(`tag: empty input, the latest stable release of ${caller} is ${tag}`);
  }
  const base2 = { name, "script-path": scriptPath(name), version: tag };
  const done = (decision, fields2) => {
    log(`decision: ${decision}${opts.dryRun ? " (dry run, nothing written)" : ""}`);
    return { ...base2, decision, changed: false, "catalog-commit": "", ...fields2 };
  };
  if (/^v\d+\.\d+\.\d+-/.test(tag || "")) {
    notice(`${tag} is a prerelease: the installer installs stable releases only, nothing to publish`);
    return done("skip");
  }
  if (!parseVersion(tag)) throw new UsageError(`tag ${tag}: release tags look like vX.Y.Z`);
  if (claim && !parseVersion(claim)) throw new UsageError(`since ${claim}: release tags look like vX.Y.Z`);
  if (claim && compareVersions(claim, tag) > 0) throw new UsageError(`since ${claim} is later than ${tag}: an installer installs from a release up to its own`);
  const cat = deps.catalogClient || client(opts.token);
  const loaded = await load({ ...opts, tag }, { ...deps, sourceClient: src });
  if (loaded.skip) {
    notice(loaded.skip);
    return done("skip");
  }
  const { model, release, config: cfg } = loaded;
  if (!release.published_at) refuse7(`${caller} ${tag}: the release has no publication time`);
  const repo = await sourceRepository(src.rest, caller, opts.repositoryId);
  const layout = layoutOf(model);
  let stable = null;
  const releases = async () => stable ??= await releasesOf(src.rest, caller);
  if (claim) await checkClaim({ claim, tag, caller, model, releases });
  log(`${caller} ${tag} \u2192 ${catalog} ${dir}: ${model.platforms.length} platform(s), ${model.platforms.map((p) => p.platform).join(" ")}`);
  const summary = { platforms: model.platforms.map((p) => p.platform).join(" "), project: model.project };
  const sha = await sourceCommit(src.rest, caller, tag);
  const snapshot = await snapshotAt(src.rest, { repo, release, sha });
  const { core, diagnostics } = coreOf({ ...snapshot, guideFile: await remoteGuide(src.rest, caller, sha) });
  for (const d of diagnostics) warn(`${caller} ${tag}: ${say(d)}`);
  const against = kindAgainstFact(core.project.kind, serviceOf(cfg));
  if (against) warn(`${caller}: ${against}; the record keeps the declared kind ${core.project.kind}`);
  const binaries = commands(model);
  const versionCommand = checkedVersionCommand({ command: opts.versionCommand || "", binaries, warn, log });
  const neighbors = await neighborsOf(opts.links, { showcase: catalog, vetLink: async (bytes2) => vet(await cue(), bytes2, NEIGHBOR), note: (m) => log(m) });
  let notes = opts.notice || null;
  if (notes && noticeProblem(notes)) {
    warn(`${noticeProblem(notes)}; the record goes without a notice`);
    notes = null;
  }
  const fields = {
    name,
    core,
    platforms: model.platforms.map((p) => p.platform),
    binaries,
    checksum: model.algorithm,
    layout,
    writtenBy,
    versionCommand,
    notice: notes,
    neighbors
  };
  const versionFields = {
    repositoryId: repo.id,
    publishedAt: core.published_at,
    slogan: core.slogan,
    release: core.links.release,
    notes: notesOf(neighbors),
    writtenBy,
    platforms: fields.platforms
  };
  const now = toSecond((deps.now || (() => /* @__PURE__ */ new Date()))());
  const mine = versionOf(writtenBy);
  const resolveId = resolverOf(src.rest);
  const vetter = async (bytes2) => vet(await cue(), bytes2);
  let lastHead = null;
  let attempts = 0;
  for (let attempt = 1; ; attempt++) {
    const head = await headOf(cat.rest, catalog);
    lastHead = head;
    attempts = attempt;
    const config = showcaseProblem(catalog, await fileAt(cat.rest, catalog, SHOWCASE, head));
    if (config) refuse7(config);
    const gate = await admitted({ rest: cat.rest, catalog, repository: caller, repositoryId: repo.id });
    if (gate.status !== "admitted") refuse7(gate.reason);
    log(`${catalog} admits ${caller} (repository ${repo.id})`);
    if (gate.notice && attempt === 1) warn(gate.notice, { title: VARIABLE, command: gate.command });
    const current = await readDirectory(cat.rest, catalog, name, head);
    const history = await readDirectory(cat.rest, catalog, name, head, { dir: historyDir(name), read: "all" });
    const owned = ownershipFor({ bytes: await fileAt(cat.rest, catalog, FILE, head), name, repo, current, history });
    if (owned.problem) refuse7(owned.problem);
    const told = () => owned.notice && notice(opts.dryRun ? `dry run: ${owned.notice}` : owned.notice);
    const unchanged = () => done("unchanged", summary);
    const prior = readable(current.get(RECORD_FILE));
    if (!prior && current.size) notice(`${dir} holds no readable record; this run replaces what is there`);
    let kept = null;
    if (prior) {
      const theirs = versionOf(prior.written_by);
      const order = compareVersions(tag, prior.tag);
      if (order < 0) {
        const problems2 = await pairProblems({ name, files: current, vet: vetter, resolveId });
        if (problems2.length) {
          refuse7(`${dir} holds the record of ${prior.tag}, newer than ${tag}, and the pair is not whole: ${problems2.join("; ")}. This run cannot make the installer of ${prior.tag}: rerun the release of ${prior.tag}`);
        }
        if (prior.layout !== layout && compareVersions(tag, prior.since) >= 0) {
          refuse7(
            `${catalog}: the installer of ${prior.tag} says it installs from ${prior.since}, and ${tag} is of another layout: set the input since to ${prior.tag}, or to a release after ${tag} that you vouch for, and publish ${prior.tag} again`
          );
        }
        const script2 = Buffer.from(render(model, { repository: repo.full_name, name, generator: writtenBy, since: claim || tag }));
        const plan2 = planHistory({ name, tag, sha, layout, fields: versionFields, current: history, record: { layout: prior.layout, since: prior.since }, priorScript: current.get(SCRIPT_FILE), script: script2, now });
        const writes2 = await stage({ name, head, current, history, plan: plan2, files: null, ownership: owned.change });
        if (!writes2) {
          log(`${historyDir(name)} already holds ${tag}`);
          return done("history", summary);
        }
        notice(`${catalog} installs ${prior.repository} ${prior.tag}; ${tag} is older: this run writes its version into ${historyDir(name)}/, the record stays`);
        if (opts.dryRun) {
          told();
          return done("history", summary);
        }
        const made2 = await commit(writes2, `chore(${name}): list ${tag}`);
        if (!made2) continue;
        told();
        return done("history", { changed: true, "catalog-commit": made2.oid, ...summary });
      }
      const problems = await pairProblems({ name, files: current, vet: vetter, resolveId });
      if (order === 0 && /^[0-9a-f]{40}$/.test(prior.sha || "") && prior.sha !== sha) {
        refuse7(`${dir}/index.json is of ${tag} at the commit ${prior.sha}, and ${tag} points at ${sha} now: a tag is never moved`);
      }
      if (order === 0) {
        const list2 = (xs) => [...new Set(xs || [])].sort().join(" ");
        const ours = { platforms: list2(model.platforms.map((p) => p.platform)), binaries: list2(commands(model)), layout };
        const theirs2 = { platforms: list2(prior.platforms), binaries: list2(prior.binaries), layout: /^[0-9a-f]{64}$/.test(prior.layout || "") ? prior.layout : layout };
        const differ = Object.keys(ours).filter((k) => ours[k] !== theirs2[k]);
        if (differ.length) refuse7(`${dir}/index.json: ${tag} was published with ${differ.map((k) => `${k} ${theirs2[k]}`).join(", ")}, and this run makes ${differ.map((k) => `${k} ${ours[k]}`).join(", ")}: the artifact of a version never changes; publish it with the inputs of its first publication (ids, config)`);
      }
      if (!problems.length && order === 0 && mine && theirs && compareVersions(mine, theirs) < 0) {
        const dropped = claim ? `. The input since ${claim} is not applied: publish ${tag} with ${prior.written_by} or a newer version to apply it` : "";
        (dropped ? warn : notice)(`${dir} holds the installer of ${tag} by ${prior.written_by}, newer than ${writtenBy}; nothing to do${dropped}`);
        return unchanged();
      }
      if (problems.length) {
        const newer = mine && theirs && compareVersions(mine, theirs) < 0 ? `, and replaces the work of ${prior.written_by}` : "";
        warn(`${dir} is not a whole pair: ${problems.join("; ")}. This run writes it again${newer}`);
      } else {
        kept = prior;
      }
    }
    const { since, warning: warning2 } = await sinceOf({ claim, tag, layout, kept, prior, releases, dir });
    if (warning2) warn(warning2);
    const script = Buffer.from(render(model, { repository: repo.full_name, name, generator: writtenBy, since }));
    const record = await recordOf({ ...fields, since }, cue);
    const files = /* @__PURE__ */ new Map([
      [RECORD_FILE, record],
      [SCRIPT_FILE, script]
    ]);
    if (core.icon) files.set(ICON_FILE, snapshot.icon);
    const after = await checkDirectory({ name, files, vet: vetter, resolveId });
    if (after.length) refuse7(`${dir} would not pass install-action check after this commit:
${after.join("\n")}`);
    const plan = planHistory({ name, tag, sha, layout, fields: versionFields, current: history, record: { layout, since }, priorScript: kept ? current.get(SCRIPT_FILE) : null, script, now });
    const writes = await stage({ name, head, current, history, plan, files, ownership: owned.change });
    if (!writes) {
      log(`${dir} already holds this installer and its record, and ${historyDir(name)} its version`);
      return unchanged();
    }
    if (opts.dryRun) {
      told();
      return done("publish", summary);
    }
    const made = await commit(writes, `chore(${name}): install ${tag}`);
    if (!made) continue;
    told();
    return done("publish", { changed: true, "catalog-commit": made.oid, ...summary });
  }
  async function stage({ name: name2, current, history, plan, files, ownership = null }) {
    const record = JSON.parse((files || current).get(RECORD_FILE).toString("utf8"));
    const checked = await inspectHistory({ name: name2, files: plan.files, record, script: (files || current).get(SCRIPT_FILE), vet: async (bytes2) => vet(await cue(), bytes2, VERSION), resolveId });
    if (checked.problems.length) refuse7(`${historyDir(name2)} would not pass install-action check after this commit:
${checked.problems.join("\n")}`);
    const additions2 = [];
    const deletions = [];
    const add = (base3, set, now2, why) => {
      const c = changesOf(set, now2);
      for (const f of c.additions) {
        log(`${base3}/${f}:
${diff(now2.get(f)?.toString("utf8") || "", set.get(f).toString("utf8"))}`);
        additions2.push({ path: `${base3}/${f}`, contents: set.get(f) });
      }
      for (const f of c.deletions) {
        log(`${base3}/${f}: deleted, ${why}`);
        deletions.push({ path: `${base3}/${f}` });
      }
    };
    if (files) add(recordDir(name2), files, current, "a file the contract does not name");
    add(historyDir(name2), plan.files, history, "a file the contract does not name, the file of another repository or an installer no version uses");
    if (ownership) {
      log(`${FILE}: the line of ${name2}`);
      additions2.push({ path: FILE, contents: ownership });
    }
    return additions2.length || deletions.length ? { additions: additions2, deletions } : null;
  }
  async function commit({ additions: additions2, deletions }, headline) {
    try {
      const data = await cat.graphql(CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: catalog, branchName: "main" },
          message: {
            headline,
            body: [`Platforms: ${summary.platforms}`, `Source: ${caller}@${sha}`, `Publisher: ${writtenBy}`].join("\n")
          },
          expectedHeadOid: lastHead,
          fileChanges: {
            additions: additions2.map((a) => ({ path: a.path, contents: a.contents.toString("base64") })),
            deletions
          }
        }
      });
      const created = data.createCommitOnBranch.commit;
      log(`published ${created.url}`);
      return created;
    } catch (err) {
      if (!isStale(err)) throw err;
      if (attempts >= ATTEMPTS) refuse7(`main of ${catalog} kept moving; ${ATTEMPTS} attempts failed, run it again`);
      log(`main moved while publishing (attempt ${attempts}); retrying`);
      await wait(backoff(attempts));
      return null;
    }
  }
}

// scripts/link.mjs
var refOf = ({ showcase, name, tag, since, platforms }) => ({ type: TYPE, showcase, name, tag: tag ?? null, since: since || null, platforms: [...new Set(platforms)].sort() });
function checkShowcase(showcase) {
  if (!showcase) throw new UsageError("catalog-repository is required: the showcase repository the installer is published to, owner/name");
  if (!REPOSITORY.test(showcase)) throw new UsageError(`catalog-repository ${showcase} is not owner/name`);
  return showcase;
}
async function link(opts, deps = {}) {
  const showcase = checkShowcase(opts.catalog);
  const repository = opts.repository;
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`repository: ${repository || "unknown"} is not owner/name`);
  if (opts.since && !parseVersion(opts.since)) throw new UsageError(`since ${opts.since}: release tags look like vX.Y.Z`);
  const name = checkName(opts.name || defaultName(repository.split("/")[1]));
  const src = deps.sourceClient || client(opts.githubToken);
  let tag = opts.tag;
  if (!tag) {
    tag = await latestRelease(src.rest, repository);
    if (!tag) return { link: null, why: `${repository} has no stable vX.Y.Z release` };
  }
  if (!parseVersion(tag)) return { link: null, why: `${tag} is no stable vX.Y.Z: the catalog installs stable releases only` };
  const repo = await src.rest("GET", `/repos/${encodePath(repository)}`);
  if (!repo) return { link: null, why: `${repository} could not be read` };
  if (repo.private) return { link: null, why: `${repository} is private: nothing private goes into the links of the hubs` };
  const release = await src.rest("GET", `/repos/${encodePath(repository)}/releases/tags/${encodePath(tag)}`);
  if (!release || release.draft) return { link: null, why: `${repository} has no published release ${tag}` };
  if (release.prerelease) return { link: null, why: `${repository} ${tag} is a prerelease on GitHub: the catalog installs stable releases only` };
  if (opts.since && compare(opts.since, tag) > 0) throw new UsageError(`since ${opts.since} is later than ${tag}`);
  const source = await sourceConfig(src.rest, repository, tag, opts.config);
  const cue = deps.cue || (() => ensureCue());
  const data = parseConfig(await cue(), source.text, source.file);
  const model = await makeModel({ config: { data, file: source.file }, tag }, { ids: opts.ids, cue });
  const ref = refOf({ showcase, name, tag, since: opts.since, platforms: model.platforms.map((p) => p.platform) });
  const refused = vet(await cue(), Buffer.from(JSON.stringify(ref)), REF);
  if (refused.length) throw new Error(`the link of ${name} does not pass ${REF} of schema/hugs: ${refused.join(" ")}`);
  return { link: ref, why: null };
}
function compare(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

// scripts/cli.mjs
var USAGE = `usage: install-action render [--dist DIR | --release TAG [--config PATH] | --config FILE --tag TAG]
                             [--repository OWNER/NAME] [--name NAME] [--ids ID,...]
                             [--since TAG] [--output FILE]
       install-action check [--root DIR]
       install-action preview (--event-file FILE|- | --repository-file FILE|-)
                              [--path DIR] [--repository OWNER/NAME] [--name NAME]
                              [--config PATH] [--ids ID,...] [--since TAG]
                              [--version-command CMD] [--notice TEXT]
       install-action verify-dist --dist DIR [--path DIR] [--config PATH]
                                  [--ids ID,...] [--version-command CMD]
       install-action link --catalog-repository OWNER/NAME [--tag TAG] [--repository OWNER/NAME]
                           [--name NAME] [--since TAG] [--config PATH] [--ids ID,...]
                           [--output FILE]
       install-action link --hub DIR --catalog-repository OWNER/NAME [--output FILE]

Prints the installer of a project's GoReleaser releases, made from its
GoReleaser configuration and checked against what GoReleaser built: the
config.yaml of a dist directory (default dist) with its metadata.json and
artifacts.json, or the configuration of the repository at TAG (--config
names its path), checked against the assets of the GitHub release TAG and
the sums of its checksums file. --config FILE --tag TAG makes a
preview from a local file with the defaults of GoReleaser ${GORELEASER},
compared with nothing. The installer is the one a catalog would get,
whatever the catalog: it names no address. --since is the oldest release
it installs, the tag of the release by default: a preview reads no
history. --repository defaults to GITHUB_REPOSITORY, then to the origin
remote; --name to the repository name. GITHUB_TOKEN, if set, reads the
release.

check checks the records of a catalog at DIR (default .): ownership.yml at
its root holds the installer names, one line per name, <name>:
{"<repository id>": "owner/repo"}, sorted, nothing else; every directory
catalog/<name>/ holds index.json and install.sh, and icon.svg when the
record names it; the record passes #InstallRecord of the contract
(schema/hugs/) and agrees with its installer; every file of
history/<name>/ passes #InstallVersion and names an installer that
installs its version. A file of the previous contract (publisher, link or
install in it) is refused with the fix. An installer downloads from the
record's repository, or from an earlier name that GitHub confirms is the
same repository: GET /repos/OWNER/REPO with GITHUB_TOKEN or GH_TOKEN when
set, else without a token; a name GitHub cannot confirm, the network down
included, is a problem. An installer name belongs to the repository of its
line in ownership.yml: a name with a record or a history and no line is a
problem, and so is a record or a file of the history of another
repository_id than its line; a line without records reserves the name.
check reads no organization variable: PUB_INSTALL admits publishers, and
only publish reads it, and the gate never reads ownership.yml. Each problem is
one line on stderr, each warning a line "warning: ..."; exit 1 when there
is a problem.

preview is the pure, zero-network check of a publisher before its tag, the
action's command: check: it reads repository metadata from an explicit local
JSON input (--event-file for a GitHub Actions event payload with .repository,
or --repository-file for a bare GitHub repository object; pass - for stdin),
reads README.md, docs/public/icon.svg, .github/hugs.json and the GoReleaser
configuration of the working copy at DIR (default .) in pure JS without cue
or network calls, and prints the record the catalog would get without the
fields of the release, and the warnings; exit 1 on a form error of the card,
a repository identity mismatch against --repository / GITHUB_REPOSITORY or
GITHUB_REPOSITORY_ID, a kind against the service block of brews, a
configuration the model does not read, a version-command that does not match
the binaries, or a --since that is no release tag.

verify-dist checks a local GoReleaser snapshot dist directory (--dist DIR,
after goreleaser release --snapshot --clean) against the working copy's
GoReleaser configuration and, when --version-command is given, unpacks the
archive for this machine and verifies that the command prints the snapshot
version. Exit 0 on pass, 1 on refusal, 2 on usage.

link prints the link the other channels of the release put into their
records about this installer, #InstallRef of the contract, one JSON
object: the type install, the showcase (--catalog-repository), the name of
the installer there, the tag, the input --since or null, and the platforms
of the GoReleaser configuration at TAG, read through the API (GITHUB_TOKEN,
if set); without --tag, the latest stable release. It holds no address and
no command. No link prints nothing, writes no --output and says why on
stderr, exit 0: a private repository, a tag that is no stable vX.Y.Z, a
release that is missing, a draft or a prerelease. link --hub reads the
records of a working copy of the showcase at DIR and prints the links of
all of them by repository_id, each of the tag and the since of its record;
a repository with several names gives the link of its main one (the name
equal to the repository's, else the newest tag), and a notice names the
others.`;
function originRepository(cwd) {
  try {
    const url = execFileSync3("git", ["remote", "get-url", "origin"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] || null;
  } catch {
    return null;
  }
}
var splitIds = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean);
async function renderCommand(opts, deps = {}) {
  const env = deps.env || process.env;
  const repository = opts.repository || env.GITHUB_REPOSITORY || originRepository(opts.cwd || process.cwd());
  if (!repository || !REPOSITORY.test(repository)) throw new UsageError(`--repository: ${repository || "unknown"} is not owner/name`);
  if (opts.dist && opts.release) throw new UsageError("--dist and --release exclude each other");
  const preview2 = opts.config && !opts.release;
  if (preview2 && opts.dist) throw new UsageError("--config FILE makes a preview; --dist reads the config.yaml GoReleaser wrote there");
  if (preview2 && !opts.tag) throw new UsageError("--config FILE needs --tag TAG: the release the preview names its files after");
  if (opts.tag && !preview2) throw new UsageError("--tag goes with --config FILE; --dist and --release take the tag of the release");
  if (opts.tag && !parseVersion(opts.tag)) throw new UsageError(`--tag ${opts.tag}: release tags look like vX.Y.Z`);
  const name = checkName(opts.name || defaultName(repository.split("/")[1]));
  if (opts.since && !parseVersion(opts.since)) throw new UsageError(`--since ${opts.since}: release tags look like vX.Y.Z`);
  let source;
  if (preview2) {
    let text2;
    try {
      text2 = readFileSync8(opts.config, "utf8");
    } catch (err) {
      throw new UsageError(`${opts.config}: ${err.code === "ENOENT" ? "not found" : err.message}`);
    }
    source = { config: { text: text2, file: opts.config }, tag: opts.tag };
  } else if (opts.release) {
    const src = deps.sourceClient || client(env.GITHUB_TOKEN);
    const release = await sourceRelease(src.rest, repository, opts.release);
    const config = await sourceConfig(src.rest, repository, opts.release, opts.config);
    const cue = deps.cue || (() => ensureCue({ env }));
    const model2 = await makeModel({ config, tag: opts.release }, { ids: opts.ids, cue });
    await verifyPublished({ src, repository, release, model: model2 });
    model2.preview = false;
    const since2 = opts.since || model2.tag;
    if (opts.since && compareVersions(opts.since, model2.tag) > 0) throw new UsageError(`--since ${opts.since} is later than ${model2.tag}`);
    const script2 = render(model2, { repository, name, generator: opts.generator, since: since2 });
    return { script: script2, model: model2, name, repository, since: since2 };
  } else {
    const dir = opts.dist || "dist";
    source = readDist(dir);
    if (!source.config) throw new RefusedError(`${dir}/config.yaml: not found; GoReleaser v2 writes it beside metadata.json`);
  }
  const model = await makeModel(source, { ids: opts.ids, allowSnapshot: true, cue: deps.cue || (() => ensureCue({ env })) });
  const since = opts.since || model.tag;
  if (opts.since && parseVersion(model.tag) && compareVersions(opts.since, model.tag) > 0) throw new UsageError(`--since ${opts.since} is later than ${model.tag}`);
  const script = render(model, { repository, name, generator: opts.generator, since });
  return { script, model, name, repository, since };
}

// scripts/action.mjs
var VERSION2 = JSON.parse(readFileSync9(new URL("../package.json", import.meta.url), "utf8")).version;
var input = (name, env = process.env) => (env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] || "").trim();
var escape = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
var OUTPUTS = ["decision", "changed", "catalog-commit", "name", "script-path", "script-file", "version", "link"];
function writeOutputs(out, env) {
  if (!env.GITHUB_OUTPUT) return;
  const lines = OUTPUTS.filter((k) => out[k] !== void 0).map((k) => `${k}=${String(out[k]).replace(/[\r\n]/g, " ")}
`);
  appendFileSync2(env.GITHUB_OUTPUT, lines.join(""));
}
function writeSummary(out, env, dryRun, catalog, notes) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  const cell = (s) => String(s ?? "").replace(/[|\r\n<>`]/g, " ");
  const rows = [
    "| Installer | Release | Decision | Platforms |",
    "|:--|:--|:--|:--|",
    `| ${cell(out["script-path"])} | ${cell(out.version)} | ${cell(out.decision)}${dryRun ? " (dry run)" : ""} | ${cell(out.platforms) || "\u2014"} |`
  ];
  appendFileSync2(env.GITHUB_STEP_SUMMARY, `${notes.take()}### ${cell(catalog || "Installer")}

${rows.join("\n")}
`);
}
function writeAttention(env, notes) {
  const block = notes.take();
  if (block && env.GITHUB_STEP_SUMMARY) appendFileSync2(env.GITHUB_STEP_SUMMARY, block);
}
var boolean = (name, env) => {
  const v = input(name, env) || "false";
  if (!["true", "false"].includes(v)) throw new UsageError(`${name} must be true or false, not ${v}`);
  return v === "true";
};
var tagOf = (env) => input("tag", env);
var FOREIGN = {
  check: ["catalog-repository", "token", "tag", "dry-run", "links", "link-file", "repository", "dist"],
  publish: ["event-file", "repository-file"],
  link: ["event-file", "repository-file"],
  render: ["event-file", "repository-file"]
};
async function main(env = process.env, deps = {}) {
  const command = input("command", env) || "publish";
  const workspace = env.GITHUB_WORKSPACE || process.cwd();
  const at = (p) => p ? isAbsolute(p) ? p : resolve3(workspace, p) : "";
  const writtenBy = `${env.GITHUB_ACTION_REPOSITORY || "octomation/install-action"}@v${VERSION2}`;
  const notes = collector({ title: TITLE, log: deps.log || console.log, warn: deps.warn });
  deps = { ...deps, warn: notes.warn };
  try {
    if (command === "vet") {
      const result = await checkCatalog({ root: at(input("path", env) || "."), env, ...deps.cue && { cue: deps.cue } });
      for (const warning2 of result.warnings) notes.warn(warning2);
      if (result.problems.length) throw new RefusedError(result.problems.join("\n"));
      writeOutputs({ decision: "pass", changed: false }, env);
      console.log(`${result.records} record(s): each a whole pair, each name of one repository`);
      writeAttention(env, notes);
      return 0;
    }
    if (FOREIGN[command]) {
      const foreign = FOREIGN[command].filter((n) => input(n, env) && !(n === "dry-run" && input(n, env) === "false"));
      if (foreign.length) {
        const hint = command === "check" && foreign.includes("dist") ? "; run install-action verify-dist locally on a snapshot dist instead" : "";
        throw new UsageError(`${command} does not take the input(s): ${foreign.join(", ")}${hint}`);
      }
    }
    if (command !== "check") {
      const offline = fromEnv(env);
      if (offline) {
        deps = { sourceClient: offline.sourceClient, catalogClient: offline.catalogClient, fetch: async () => ({ ok: false, status: 503 }), ...deps };
        console.log(`offline: the API from ${offline.config.snapshots}, the catalog written to ${offline.config.out}`);
      }
    }
    switch (command) {
      case "publish": {
        const missing = ["token", "catalog-repository"].filter((n) => !input(n, env));
        if (missing.length) throw new UsageError(`publish needs the input(s): ${missing.join(", ")}`);
        if (input("dist", env)) throw new UsageError("publish takes no dist since v0.3.1: the model is the one of .goreleaser.yml at the tag, checked against the assets and the checksums of the release; remove the input and the upload of dist");
        const dryRun = boolean("dry-run", env);
        const out = await publish(
          {
            token: input("token", env),
            githubToken: input("github-token", env),
            tag: tagOf(env),
            callerRepository: env.GITHUB_REPOSITORY,
            catalog: input("catalog-repository", env),
            repositoryId: env.GITHUB_REPOSITORY_ID,
            name: input("name", env),
            since: input("since", env),
            versionCommand: input("version-command", env),
            notice: input("notice", env),
            config: input("config", env),
            ids: splitIds(input("ids", env)),
            links: input("links", env),
            dryRun,
            writtenBy
          },
          deps
        );
        writeOutputs(out, env);
        writeSummary(out, env, dryRun, input("catalog-repository", env), notes);
        break;
      }
      case "link": {
        const file2 = input("link-file", env);
        const r = await link(
          {
            catalog: input("catalog-repository", env),
            repository: env.GITHUB_REPOSITORY,
            tag: tagOf(env),
            name: input("name", env),
            since: input("since", env),
            config: input("config", env),
            ids: splitIds(input("ids", env)),
            githubToken: input("github-token", env)
          },
          deps
        );
        if (!r.link) {
          console.log(`::notice::${escape(`no link: ${r.why}`)}`);
          writeOutputs({ decision: "none", changed: false, link: "" }, env);
          break;
        }
        const text2 = JSON.stringify(r.link);
        console.log(JSON.stringify(r.link, null, 2));
        if (file2) {
          const { mkdirSync: mkdirSync3 } = await import("node:fs");
          const { dirname: dirname3 } = await import("node:path");
          mkdirSync3(dirname3(at(file2)), { recursive: true });
          writeFileSync5(at(file2), `${text2}
`);
        }
        writeOutputs({ decision: "link", changed: false, link: text2 }, env);
        break;
      }
      case "check": {
        const r = await preview(
          {
            path: workspace,
            eventFile: input("event-file", env),
            repositoryFile: input("repository-file", env),
            // identity cross-checks against the workflow environment
            repository: env.GITHUB_REPOSITORY || void 0,
            repositoryId: env.GITHUB_REPOSITORY_ID || void 0,
            name: input("name", env),
            config: input("config", env),
            ids: splitIds(input("ids", env)),
            since: input("since", env),
            versionCommand: input("version-command", env),
            notice: input("notice", env)
          },
          deps
        );
        console.log(`preview of ${r.preview.project.name}, as the catalog would get it without the release:
${JSON.stringify(r.preview, null, 2)}`);
        writeOutputs({ decision: r.problems.length ? "refuse" : "pass", changed: false, name: r.preview.project.name, "script-path": scriptPath(r.preview.project.name) }, env);
        if (r.problems.length) throw new RefusedError(`check refuses:
${r.problems.join("\n")}`);
        break;
      }
      case "render": {
        const dist = input("dist", env);
        const repository = input("repository", env) || env.GITHUB_REPOSITORY;
        let tag = tagOf(env);
        if (!dist && !tag) {
          if (!REPOSITORY.test(repository || "")) throw new UsageError(`render needs the dist or the tag input, or the repository (owner/name) to read its latest release, not ${repository || "none"}`);
          tag = await latestRelease((deps.sourceClient || client(input("github-token", env))).rest, repository);
          if (!tag) throw new RefusedError(`${repository} has no stable vX.Y.Z release to render`);
          console.log(`tag: empty input, the latest stable release of ${repository} is ${tag}`);
        }
        const { script, model, name, since } = await renderCommand(
          {
            dist: at(dist),
            release: dist ? "" : tag,
            config: dist ? "" : input("config", env),
            repository,
            name: input("name", env),
            ids: splitIds(input("ids", env)),
            since: input("since", env),
            generator: writtenBy
          },
          { env: { ...env, GITHUB_TOKEN: input("github-token", env) }, ...deps }
        );
        const file2 = join10(env.RUNNER_TEMP || workspace, `install-${name}.sh`);
        writeFileSync5(file2, script, { mode: 493 });
        console.log(`${name}: ${model.project} ${model.tag}${model.snapshot ? ` (snapshot ${model.version})` : ""} from ${since}, ${model.platforms.map((p) => p.platform).join(" ")}`);
        console.log(`wrote ${file2}`);
        const out = {
          decision: "render",
          changed: false,
          name,
          "script-path": scriptPath(name),
          "script-file": file2,
          version: model.tag,
          platforms: model.platforms.map((p) => p.platform).join(" ")
        };
        writeOutputs(out, env);
        writeSummary(out, env, false, "", notes);
        break;
      }
      default:
        throw new UsageError(`command must be check, publish, link, render or vet, not ${command}${command === "describe" ? ": install-action has no describe since v0.3.1; to update the record without a release, publish the tag again (workflow_dispatch of cd.hub.yml)" : ""}`);
    }
    writeAttention(env, notes);
    return 0;
  } catch (err) {
    if (command === "vet") writeOutputs({ decision: "refuse", changed: false }, env);
    console.log(`::error::${escape(err.message)}`);
    writeAttention(env, notes);
    return err instanceof UsageError || err instanceof EventInputError ? 2 : 1;
  }
}
function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath2(import.meta.url));
  } catch {
    return false;
  }
}
if (isMain()) process.exitCode = await main();
export {
  VERSION2 as VERSION,
  escape,
  main
};
