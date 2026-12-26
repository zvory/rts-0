import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Puppeteer can reject launch before its own temporary profile cleanup runs.
// Keep the directory private to this launch and dispose it with the browser.
export async function launchIsolatedChrome(puppeteer, options) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rts-chrome-"));
  function cleanup() {
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.warn(`Could not remove temporary browser profile ${userDataDir}: ${error.message}`);
    }
  }
  let browser;
  try {
    browser = await puppeteer.launch({ ...options, userDataDir });
  } catch (error) {
    cleanup();
    throw error;
  }
  return {
    browser,
    async close() {
      const child = browser.process();
      try {
        await browser.close();
      } finally {
        // A failed close may leave Chrome running and writing the profile.
        if (child?.exitCode === null && child.signalCode === null) child.once("exit", cleanup);
        else cleanup();
      }
    },
  };
}
