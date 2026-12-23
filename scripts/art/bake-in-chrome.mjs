import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import puppeteer from "puppeteer-core";

// Serve the local client modules and models to an isolated, short-lived bake page.
export async function bakeInChrome(render, ...args) {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/") return res.end("<!doctype html><title>Portrait bake</title>");
    if (/^\/(src|assets)\/[\w./-]+\.(js|glb)$/.test(path)) {
      try {
        const bytes = await readFile("client" + path);
        res.setHeader("Content-Type", path.endsWith(".js") ? "text/javascript" : "application/octet-stream");
        return res.end(bytes);
      } catch {
        /* missing asset */
      }
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      args: ["--enable-unsafe-swiftshader"],
    });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return await page.evaluate(render, ...args);
  } finally {
    await browser?.close();
    server.close();
  }
}
