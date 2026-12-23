// Run from the repository root with node scripts/art/bake-resources.mjs.
import { readFile, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";

const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
try {
  const page = await browser.newPage();
  const files = new Map([
    ["/models.js", "scripts/art/resource-models.mjs"],
    ...["three.module.js", "three.core.js"].map((file) => {
      const url = "/assets/experiments/rifleman-live-3d/three/" + file;
      return [url, "client" + url];
    }),
  ]);
  await page.setRequestInterception(true);
  page.on("request", async (req) => {
    const file = files.get(new URL(req.url()).pathname);
    if (file)
      return req.respond({
        contentType: "text/javascript",
        body: await readFile(file),
      });
    return req.respond({ contentType: "text/html", body: "<!doctype html>" });
  });
  await page.goto("http://localhost/");
  const data = await page.evaluate(async () =>
    (await import("/models.js")).bake(),
  );
  await writeFile(
    "client/assets/rigs/resource-machinery/models.png",
    Buffer.from(data.split(",")[1], "base64"),
  );
} finally {
  await browser.close();
}
