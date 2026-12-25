import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import express from "express";
import { clientFiles } from "./client-files.js";

const dist = fs.mkdtempSync(path.join(os.tmpdir(), "flute-client-"));
let server: Server;
let address: string;

/** As Nix does: always the same date */
function build(version: string) {
  for (const name of ["index.html", "sw.js"]) {
    const file = path.join(dist, name);
    fs.writeFileSync(file, `${name} ${version}`);
    fs.utimesSync(file, 1, 1);
  }
}

beforeAll(async () => {
  server = express().use(clientFiles(dist)).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  fs.rmSync(dist, { recursive: true });
});

test.each([
  ["/", "index.html"],
  ["/settings", "index.html"],
  ["/sw.js", "sw.js"],
])("%s is only sent again when it changes, with the same size and date", async (url, name) => {
  build("aaaa");
  const etag = (await fetch(address + url)).headers.get("etag")!;
  const again = () => fetch(address + url, { headers: { "If-None-Match": etag } });
  expect((await again()).status).toBe(304);

  build("bbbb");
  const response = await again();
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(`${name} bbbb`);
});

test("browsers replace what they have from before", async () => {
  build("aaaa");
  const { size } = fs.statSync(path.join(dist, "index.html"));
  const response = await fetch(address, {
    headers: {
      "If-None-Match": `W/"${size.toString(16)}-3e8"`,
      "If-Modified-Since": "Thu, 01 Jan 1970 00:00:01 GMT",
    },
  });
  expect(response.status).toBe(200);
});
