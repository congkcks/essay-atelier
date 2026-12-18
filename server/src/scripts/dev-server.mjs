import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const tscBin = path.join(rootDir, "node_modules", "typescript", "bin", "tsc");
const serverEntry = path.join(rootDir, "dist", "server", "main.js");
const serverPkg = path.join(rootDir, "dist", "server", "package.json");

function ensureCommonJsMarker() {
  fs.mkdirSync(path.dirname(serverPkg), { recursive: true });
  fs.writeFileSync(serverPkg, JSON.stringify({ type: "commonjs" }));
}

// Initial build so dist/server/main.js exists before starting Node watcher
const initialBuild = spawnSync(process.execPath, [tscBin, "-p", "tsconfig.server.json"], {
  stdio: "inherit",
});
if (initialBuild.status !== 0) {
  process.exit(initialBuild.status ?? 1);
}
ensureCommonJsMarker();

const tscWatch = spawn(
  process.execPath,
  [tscBin, "-p", "tsconfig.server.json", "--watch", "--preserveWatchOutput"],
  { stdio: "inherit" },
);

const nodeWatch = spawn(
  process.execPath,
  ["--watch-path=" + path.join(rootDir, "dist", "server"), serverEntry],
  {
    stdio: "inherit",
  },
);

function shutdown(signal) {
  tscWatch.kill(signal);
  nodeWatch.kill(signal);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

nodeWatch.on("exit", (code) => {
  tscWatch.kill();
  process.exit(code ?? 0);
});
