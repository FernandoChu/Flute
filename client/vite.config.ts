import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * The commit that this is built from, and its date. Nix sets them, because it
 * builds without the repository. Docker has neither: then it's the current date.
 */
function findVersion(): { commit: string; date: string } {
  const { FLUTE_COMMIT, FLUTE_DATE } = process.env;
  if (FLUTE_COMMIT && FLUTE_DATE) return { commit: FLUTE_COMMIT, date: FLUTE_DATE };
  try {
    const [commit, date] = execFileSync("git", ["log", "-1", "--format=%h %cI"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .trim()
      .split(" ");
    if (commit && date) return { commit, date };
  } catch {
    // No git, or no repository
  }
  return { commit: "", date: new Date().toISOString() };
}

/**
 * Puts the version in the page, which is what a device has, and in
 * `version.json`, which is what the server has. Not in the scripts: they would
 * have to be downloaded again for every commit.
 */
function version(): Plugin {
  const version = JSON.stringify(findVersion());
  return {
    name: "version",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { name: "flute-version", content: version }, injectTo: "head" },
    ],
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: version });
    },
  };
}

/** Always from the server */
const NOT_KEPT = ["sw.js", "version.json"];

/** Writes `sw.js`, with the names of all files that it has to keep. */
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    writeBundle({ dir }) {
      const files = fs
        .readdirSync(dir!, { recursive: true, encoding: "utf8" })
        .filter((file) => !NOT_KEPT.includes(file) && fs.statSync(path.join(dir!, file)).isFile())
        .sort();
      const source = fs.readFileSync(
        path.join(import.meta.dirname, "service-worker.js"),
        "utf8",
      );
      const version = createHash("sha256").update(source);
      for (const file of files) version.update(file).update(fs.readFileSync(path.join(dir!, file)));
      const urls = files
        .map((file) => "/" + file.split(path.sep).join("/"))
        .map((url) => (url === "/index.html" ? "/" : url));
      fs.writeFileSync(
        path.join(dir!, "sw.js"),
        source
          .replace("__VERSION__", version.digest("hex").slice(0, 16))
          .replace('["__FILES__"]', JSON.stringify(urls, null, 2)),
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), version(), serviceWorker()],
  server: {
    host: true,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
