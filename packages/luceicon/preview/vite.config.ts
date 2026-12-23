import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { release } from "node:os";
import { fileURLToPath } from "node:url";
import { defaultClientConditions, defineConfig } from "vite";

function prepareWindowsExample(): void {
  if (process.platform !== "win32" || Number(release().split(".")[2]) < 22000) return;
  const packs = ["windows-11", "windows-11-providers"];
  if (packs.every((name) => {
    const path = new URL(`../${name}/manifest.json`, import.meta.url);
    return existsSync(path) && JSON.parse(readFileSync(path, "utf8")).format === "luceicon/2";
  })) return;
  const script = fileURLToPath(new URL("../tools/windows-11-icons.ps1", import.meta.url));
  const result = spawnSync("pwsh", ["-NoProfile", "-File", script], { stdio: "inherit" });
  if (result.status !== 0) console.warn(`Windows 11 example unavailable: ${result.error?.message ?? `exit ${result.status}`}. Run pnpm --filter @lucefold/luceicon icons:win11 to retry.`);
}

export default defineConfig(({ command, isPreview }) => {
  if (command === "serve" && !isPreview) prepareWindowsExample();
  return {
    base: "./",
    resolve: { conditions: ["source", ...defaultClientConditions] }
  };
});
