import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

export const ZK682_STABILITY_PLAYWRIGHT_TEST = "zk682-stability.e2e.ts-ZK--95686-lemental-stability-evidence";

export function stabilityScreenshotFiles(outputDirectory, playwrightDirectory) {
  const screenshot = join(outputDirectory, "zk682-stability-final.png");
  const original = lstatSync(screenshot, { throwIfNoEntry: false });
  if (original && (!original.isFile() || original.nlink !== 1 || realpathSync(screenshot) !== screenshot)) {
    throw new Error("invalid Playwright stability screenshot: expected a regular, unlinked original");
  }
  const files = original ? [screenshot] : [];

  // Locked Playwright names this test's output directory from its spec and title.
  const testDirectory = join(playwrightDirectory, ZK682_STABILITY_PLAYWRIGHT_TEST);
  const attachments = join(testDirectory, "attachments");
  for (const directory of [playwrightDirectory, testDirectory, attachments]) {
    const entry = lstatSync(directory, { throwIfNoEntry: false });
    if (!entry) return files;
    if (!entry.isDirectory() || realpathSync(directory) !== directory) {
      throw new Error("invalid Playwright stability screenshot: expected a real attachment directory");
    }
  }
  const names = readdirSync(attachments);
  if (names.length === 0) return files;

  // Playwright hashes the absolute source path for path attachments. The
  // producer and aggregator use the same workspace path in certification CI.
  const pathHash = createHash("sha1").update(screenshot).digest("hex");
  const name = `zk682-stability-final-${pathHash}.png`;
  if (names.length !== 1 || names[0] !== name || !original) {
    throw new Error("invalid Playwright stability screenshot: expected one exact producer attachment and its original");
  }
  const attached = join(attachments, name);
  const entry = lstatSync(attached);
  if (!entry.isFile() || entry.nlink !== 1 || realpathSync(attached) !== attached
    || entry.size !== original.size || !readFileSync(screenshot).equals(readFileSync(attached))) {
    throw new Error("invalid Playwright stability screenshot: expected a regular byte-identical attachment");
  }
  return [...files, attached];
}
