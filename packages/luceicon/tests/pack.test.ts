import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

function pack(folder: string, output: string) {
  return spawnSync(process.execPath, ["--conditions=source", fileURLToPath(new URL("../src/pack.ts", import.meta.url)), folder, output], { encoding: "utf8" });
}

it("ships the Aurora example with the package MIT license at the archive root", ({ onTestFinished }) => {
  const folder = mkdtempSync(fileURLToPath(new URL("../tmp-pack-", import.meta.url)));
  onTestFinished(() => rmSync(folder, { force: true, recursive: true }));
  const example = fileURLToPath(new URL("../example/", import.meta.url));
  const output = join(folder, "Aurora.luceicon");
  expect(readFileSync(join(example, "LICENSE.txt"), "utf8")).toBe(readFileSync(new URL("../LICENSE", import.meta.url), "utf8"));
  const result = pack(example, output);
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(output).includes("LICENSE.txt")).toBe(true);
});

it("packs just the manifest, referenced artwork and credits, and refuses incomplete or overwritten archives", ({ onTestFinished }) => {
  const folder = mkdtempSync(fileURLToPath(new URL("../tmp-pack-", import.meta.url)));
  onTestFinished(() => rmSync(folder, { force: true, recursive: true }));
  const output = join(folder, "test.luceicon");
  const run = () => pack(folder, output);
  mkdirSync(join(folder, "art"));
  const manifest = {
    format: "luceicon/2", name: "Test", icons: { "X.One": "art/base.svg", "X.Two": "art/base.svg" },
    variants: { "X.One": { dark: "art/深 色.svg" } }, unmatched: { mask: "mask.png" }
  };
  writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest));
  const files = ["art/base.svg", "art/深 色.svg", "LICENSE.txt", "NOTICE.txt", "AUTHORS.txt"];
  for (const name of [...files, "excluded.txt", "unused.png"]) writeFileSync(join(folder, name), "test");
  expect(run().stderr).toContain("mask.png");
  expect(existsSync(output)).toBe(false);
  writeFileSync(join(folder, "mask.png"), "test");
  const result = run();
  expect(result.status, result.stderr).toBe(0);
  const archive = readFileSync(output);
  expect(archive.readUInt32LE()).toBe(0x04034b50);
  expect(archive.readUInt16LE(archive.length - 12)).toBe(files.length + 2);
  for (const file of ["manifest.json", "mask.png", ...files]) expect(archive.includes(file), file).toBe(true);
  expect(archive.includes("excluded.txt")).toBe(false);
  expect(archive.includes("unused.png")).toBe(false);
  expect(run().stderr).toContain("EEXIST");
  expect(readFileSync(output)).toEqual(archive);
});
