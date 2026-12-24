import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Writes `sw.js`, with the names of all files that it has to keep. */
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    writeBundle({ dir }) {
      const files = fs
        .readdirSync(dir!, { recursive: true, encoding: "utf8" })
        .filter((file) => file !== "sw.js" && fs.statSync(path.join(dir!, file)).isFile())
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
  plugins: [react(), tailwindcss(), serviceWorker()],
  server: {
    host: true,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
