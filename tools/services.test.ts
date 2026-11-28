import assert from "node:assert/strict";
import test from "node:test";
import { rateLimiter, startSpacer } from "./services.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs three 60 ms tasks through `limit` and reports how many ran at once. */
async function peakConcurrency(limit: <T>(task: () => Promise<T>) => Promise<T>): Promise<number> {
  let running = 0;
  let peak = 0;
  const task = async () => {
    running += 1;
    peak = Math.max(peak, running);
    await sleep(60);
    running -= 1;
  };
  await Promise.all([limit(task), limit(task), limit(task)]);
  return peak;
}

void test("startSpacer spaces starts but lets requests overlap; rateLimiter runs one at a time", async () => {
  assert.equal(await peakConcurrency(startSpacer(5)), 3);
  assert.equal(await peakConcurrency(rateLimiter(5)), 1);
});
