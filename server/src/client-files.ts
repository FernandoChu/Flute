import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { type Router } from "express";

/**
 * Express makes these from the size and date of a file. Nix gives all files the
 * same date, and the size is often the same as well, because only names and
 * versions of equal length changed. Browsers would then keep the old version.
 */
function etag(file: string): string {
  return `"${createHash("sha256").update(fs.readFileSync(file)).digest("base64url")}"`;
}

/** Serves the built client. All pages are the same file. */
export function clientFiles(dist: string): Router {
  const router = express.Router();
  // Scripts, styles and fonts have a hash in their name, so they never change
  router.use(
    "/assets",
    express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y" }),
  );
  router.use(
    express.static(dist, {
      lastModified: false,
      setHeaders: (res, file) => res.setHeader("ETag", etag(file)),
    }),
  );
  router.get("*", (_req, res, next) => {
    const page = path.join(dist, "index.html");
    // While developing there may be none
    if (!fs.existsSync(page)) return next();
    res.sendFile(page, { lastModified: false, headers: { ETag: etag(page) } });
  });
  return router;
}
