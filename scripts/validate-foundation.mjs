import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const requiredFiles = [
  "README.md",
  "package.json",
  "pnpm-workspace.yaml",
  "tsconfig.base.json",
  "docs/architecture/overview.md",
  "docs/architecture/ui-preservation.md",
  "docs/architecture/integration-decisions.md",
  "docs/roadmap.md",
];
const requiredDirectories = [
  "apps/client",
  "apps/api",
  "apps/worker",
  "apps/audio-engine",
  "packages",
  "infrastructure",
  "scripts",
];

const errors = [];
for (const path of requiredFiles) {
  try { await access(join(root, path)); }
  catch { errors.push(`Missing required file: ${path}`); }
}
for (const path of requiredDirectories) {
  try { await access(join(root, path)); }
  catch { errors.push(`Missing required directory: ${path}`); }
}

try {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  if (pkg.name !== "yimzo" || pkg.private !== true) {
    errors.push("Root package must be named yimzo and remain private.");
  }
  if (pkg.packageManager !== "pnpm@12.21.0") {
    errors.push("Root package manager must match the pinned pnpm version.");
  }
} catch (error) {
  errors.push(`Invalid root package.json: ${error.message}`);
}

if (errors.length) {
  console.error("Yimzo foundation validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log("Yimzo foundation structure validated.");
}
