import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, type Page } from "playwright";

const root = resolve(import.meta.dirname, "..", "..");
const application = pathToFileURL(join(root, "dist", "nex-polytomous.html")).href;
const fixture = join(root, "2009-early-and-middle-devonian-phacopidae-of-south-moroccan.nex");
const channel = process.env.PLAYWRIGHT_BROWSER ?? "msedge";

async function launch() {
  return channel === "firefox"
    ? firefox.launch({ headless: true })
    : chromium.launch({ headless: true, ...(channel === "chromium" ? {} : { channel }) });
}

async function generate(page: Page) {
  await page.locator("#generate").click();
  await page.waitForFunction(() => {
    const button = document.getElementById("download");
    return button instanceof HTMLButtonElement && !button.disabled;
  });
}

async function selectPair(page: Page) {
  await page.locator("#clear-all").click();
  await page.locator('input[data-taxon="1"]').check();
  await page.locator('input[data-taxon="3"]').check();
}

function contrast(first: string, second: string): number {
  function luminance(color: string): number {
    const parts = color.match(/\d+/g)?.slice(0, 3).map(value => {
      const c = Number(value) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    assert.ok(parts && parts.length === 3, `Unrecognized color: ${color}`);
    return (parts[0] ?? 0) * 0.2126 + (parts[1] ?? 0) * 0.7152 + (parts[2] ?? 0) * 0.0722;
  }
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const locale of ["zh-TW", "en-US"]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`R12: ${channel} file:// offline, ${locale}, ${colorScheme}`, { timeout: 60_000 }, async () => {
      const browser = await launch();
      const temp = await mkdtemp(join(tmpdir(), "nex-polytomous-e2e-"));
      try {
        const context = await browser.newContext({ locale, colorScheme, offline: true, acceptDownloads: true });
        const page = await context.newPage();
        const failures: string[] = [];
        const network: string[] = [];
        page.on("pageerror", error => failures.push(error.message));
        context.on("request", request => {
          if (/^https?:/i.test(request.url())) network.push(request.url());
        });
        await page.goto(application);
        const distribution = await readFile(join(root, "dist", "nex-polytomous.html"), "utf8");
        assert.match(distribution, /Copyright \(c\) 2026 Tom Lee/);
        assert.match(distribution, /Copyright \(c\) 2026 tomleetaiwan/);
        assert.match(distribution, /Permission is hereby granted, free of charge/);
        assert.equal(await page.locator("#app").evaluate(el => el.firstElementChild?.matches("header")), true);
        assert.equal(await page.locator("footer").count(), 0);
        assert.equal(await page.locator("#app").evaluate(el => el.lastElementChild?.classList.contains("workspace")), true);
        assert.equal(await page.locator("html").getAttribute("lang"), locale.startsWith("zh") ? "zh-Hant" : "en");
        assert.equal(await page.locator("html").getAttribute("data-theme"), colorScheme);
        const foregrounds = await page.evaluate(() => {
          const background = getComputedStyle(document.body).backgroundColor;
          return [...document.querySelectorAll(".masthead .small, .subtitle")].map(el => ({
            text: getComputedStyle(el).color, background,
          }));
        });
        for (const colors of foregrounds) assert.ok(contrast(colors.text, colors.background) >= 4.5);
        assert.equal(await page.locator("#generate").isDisabled(), true);
        await page.locator("#file").setInputFiles(fixture);
        await page.locator("#generate").waitFor({ state: "visible" });
        await page.waitForFunction(() => document.querySelectorAll("#taxon-list input").length === 29);
        const controls = await page.locator("#taxon-search").evaluate(el => {
          const style = getComputedStyle(el);
          return { border: style.borderTopColor, background: style.backgroundColor };
        });
        assert.ok(contrast(controls.border, controls.background) >= 3);
        assert.match(await page.locator("#character-count").innerText(), /^20 /);
        assert.equal(await page.locator("#format").inputValue(), "html-table");
        await generate(page);
        assert.equal(await page.locator("#preview strong em").count(), 29);
        assert.equal(await page.locator("#preview table tbody tr").count() > 28, true);
        assert.match(await page.locator("#result-meta").innerText(), /Geesops schlotheimi \/ Morocops struvei/);
        assert.equal(await page.locator("#preview table thead th").count(), 4);
        await page.locator("#notes").check();
        assert.equal(await page.locator("#download").isDisabled(), true);
        await generate(page);
        assert.equal(await page.locator("#preview table thead th").count(), 5);

        const downloadEvent = page.waitForEvent("download");
        await page.locator("#download").click();
        const download = await downloadEvent;
        assert.equal(await download.failure(), null);
        const exported = join(temp, "key.html");
        await download.saveAs(exported);
        const html = await readFile(exported, "utf8");
        assert.match(html, /^<!DOCTYPE html>/i);
        assert.doesNotMatch(html, /<script\b/i);
        const exportedPage = await context.newPage();
        await exportedPage.goto(pathToFileURL(exported).href);
        assert.equal(await exportedPage.locator("strong em").count(), 29);
        assert.equal(await exportedPage.locator("thead th").count(), 5);
        await exportedPage.close();

        await selectPair(page);
        assert.match(await page.locator("#character-count").innerText(), /^40 /);
        await page.locator('#character-list button[data-character="6"]').click();
        await page.locator('#character-list button[data-character="0"]').click();
        assert.equal(await page.locator("#priorities li").count(), 2);
        await page.locator('#priorities button[data-character="0"][data-action="up"]').click();
        assert.equal(await page.locator("#priorities li").first().getAttribute("data-character"), "0");
        await page.locator('#priorities button[data-character="6"][data-action="up"]').click();
        assert.equal(await page.locator("#priorities li").first().getAttribute("data-character"), "6");
        await generate(page);
        assert.match(await page.locator("#preview tbody tr").first().innerText(), /Tubercles on glabella/);
        assert.equal(await page.locator("#preview strong em").count(), 2);
        const first = await page.locator("#preview tbody tr").first().innerText();
        assert.match(first, /Acernaspis orestes/);

        for (const format of ["table", "indented"]) {
          await page.locator("#format").selectOption(format);
          assert.equal(await page.locator("#download").isDisabled(), true);
          assert.equal(await page.locator("#notes-options").isVisible(), format !== "indented");
          assert.equal(await page.locator("#notes").isVisible(), format !== "indented");
          assert.equal(await page.locator("#notes-help").isVisible(), format !== "indented");
          await generate(page);
          const pendingDownload = page.waitForEvent("download");
          await page.locator("#download").click();
          const md = await pendingDownload;
          assert.match(md.suggestedFilename(), /\.md$/);
          const path = join(temp, `${format}.md`);
          await md.saveAs(path);
          const content = await readFile(path, "utf8");
          assert.match(content, /\*\*\*Acernaspis orestes\*\*\*/);
          assert.match(content, /\*\*\*Austerops smoothops\*\*\*/);
          if (format === "indented") {
            assert.equal(await page.locator("#preview .key-line").count(), 2);
            assert.match(content, /\\\n1b\./);
          } else assert.match(content, /^\|/m);
        }
        await page.locator("#format").selectOption("html-table");
        assert.equal(await page.locator("#notes").isVisible(), true);
        assert.equal(await page.locator("#notes-help").isVisible(), true);
        assert.equal(await page.locator("#notes").isChecked(), true);
        await generate(page);
        assert.equal(await page.locator("#preview table thead th").count(), 5);
        await page.locator("#maximize").click();
        assert.equal(await page.locator("#app").evaluate(el => el.classList.contains("result-focus")), true);
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("#app").evaluate(el => el.classList.contains("result-focus")), false);
        assert.equal(await page.locator("#maximize").evaluate(el => el === document.activeElement), true);
        assert.deepEqual(network, []);
        assert.deepEqual(failures, []);
        console.log(`Verified ${channel} ${browser.version()} / ${locale} / ${colorScheme}`);
      } finally {
        await browser.close();
        await rm(temp, { recursive: true, force: true });
      }
    });
  }
}

test("R08/R13: preserve valid data, remove unavailable priorities, search and keyboard", { timeout: 60_000 }, async () => {
  const browser = await launch();
  try {
    const context = await browser.newContext({ locale: "zh-TW", offline: true });
    const page = await context.newPage();
    await page.goto(application);
    await page.locator("#file").setInputFiles(fixture);
    await page.waitForFunction(() => document.querySelectorAll("#taxon-list input").length === 29);
    await selectPair(page);
    await page.locator('#character-list button[data-character="4"]').click();
    await page.locator('#character-list button[data-character="6"]').click();
    await page.locator("#select-all").click();
    assert.equal(await page.locator("#priorities li").count(), 1);
    assert.equal(await page.locator("#priorities li").first().getAttribute("data-character"), "6");
    assert.match(await page.locator("#message").innerText(), /已移除/);
    await generate(page);
    const source = await page.locator("#source").inputValue();
    const raw = await readFile(fixture, "utf8");
    await page.locator("#file").setInputFiles({
      name: "invalid.nex", mimeType: "text/plain",
      buffer: Buffer.from(raw.replace("NTAX=29", "NTAX=28"), "utf8"),
    });
    await page.waitForFunction(() => document.getElementById("message")?.getAttribute("role") === "alert");
    assert.equal(await page.locator("#source").inputValue(), source);
    assert.equal(await page.locator("#download").isDisabled(), false);
    assert.match(await page.locator("#filename").innerText(), /2009-early/);
    await page.locator("#file").setInputFiles([]);
    assert.equal(await page.locator("#source").inputValue(), source);
    await page.locator("#taxon-search").fill("Acernaspis");
    assert.equal(await page.locator("#taxon-list .choice:visible").count(), 1);
    assert.equal(await page.locator("#taxon-list input:checked").count(), 29);
    const box = page.locator('input[data-taxon="1"]');
    await box.focus();
    await page.keyboard.press("Space");
    assert.equal(await box.isChecked(), false);
    assert.equal(await page.locator("#download").isDisabled(), true);
    await page.locator("#clear-all").click();
    assert.equal(await page.locator("#generate").isDisabled(), true);
    assert.match(await page.locator("#selection-help").innerText(), /至少選取一個/);
    await page.evaluate(text => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], "dropped.nex", { type: "text/plain" }));
      document.getElementById("drop-zone")?.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    }, raw);
    await page.waitForFunction(() => document.getElementById("filename")?.textContent === "dropped.nex");
    assert.equal(await page.locator("#taxon-list input:checked").count(), 29);
  } finally {
    await browser.close();
  }
});

test("safe preview, clipboard failure, theme override and responsive contrast", { timeout: 60_000 }, async () => {
  const browser = await launch();
  try {
    const context = await browser.newContext({ locale: "en-US", colorScheme: "light", offline: true });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("denied"); } } });
    });
    const page = await context.newPage();
    await page.goto(`${application}?scoutTheme=dark`);
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    const raw = await readFile(fixture, "utf8");
    const hostile = raw.replaceAll("'Acernaspis orestes'", "'<script>alert(1)</script> & A|B*'");
    await page.locator("#file").setInputFiles({ name: "unsafe.nex", mimeType: "text/plain", buffer: Buffer.from(hostile) });
    await page.waitForFunction(() => document.querySelectorAll("#taxon-list input").length === 29);
    await selectPair(page);
    await generate(page);
    assert.equal(await page.locator("#preview script").count(), 0);
    assert.match(await page.locator("#preview strong em").first().innerText(), /<script>/);
    await page.locator("#copy").click();
    await page.waitForFunction(() => document.getElementById("message")?.classList.contains("warning"));
    assert.match(await page.locator("#message").innerText(), /Clipboard access failed/);
    assert.equal(await page.locator("#source").evaluate(el => el instanceof HTMLTextAreaElement && el.selectionEnd === el.value.length), true);
    const colors = await page.locator("body").evaluate(el => {
      const style = getComputedStyle(el);
      return { text: style.color, background: style.backgroundColor };
    });
    assert.ok(contrast(colors.text, colors.background) >= 4.5);
    await page.setViewportSize({ width: 320, height: 800 });
    assert.equal(await page.locator("body").evaluate(el => el.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 640, height: 900 });
    await page.addStyleTag({ content: "html { zoom: 2; }" });
    assert.equal(await page.locator("body").evaluate(el => el.scrollWidth <= innerWidth), true);
    assert.equal(await page.locator("#generate").isVisible(), true);
  } finally {
    await browser.close();
  }
});

test("five-run performance: real matrix and 1000 × 200 synthetic matrix", { timeout: 120_000 }, async () => {
  const browser = await launch();
  try {
    const context = await browser.newContext({ locale: "en-US", offline: true });
    const page = await context.newPage();
    await page.goto(application);
    const taxa = Array.from({ length: 1000 }, (_, i) => `Taxon_${i}`);
    const characters = Array.from({ length: 200 }, (_, i) => `Character_${i + 1}`);
    const synthetic = `#NEXUS
BEGIN DATA;
DIMENSIONS NTAX=1000 NCHAR=200;
FORMAT DATATYPE=STANDARD SYMBOLS="0123456789" MISSING=? GAP=-;
TAXLABELS ${taxa.join(" ")};
CHARLABELS ${characters.join(" ")};
STATELABELS ${characters.map((_, i) => `${i + 1} zero one two three four five six seven eight nine`).join(", ")};
MATRIX
${taxa.map((name, i) => `${name} ${characters.map((_, j) => Math.floor(i / 10 ** (j % 3)) % 10).join("")}`).join("\n")}
;
END;`;
    for (const [name, contents, count, threshold] of [
      ["real", await readFile(fixture), 29, 1000],
      ["synthetic", Buffer.from(synthetic), 1000, 5000],
    ] as const) {
      const timings: number[] = [];
      for (let run = 0; run < 5; run++) {
        const start = performance.now();
        await page.locator("#file").setInputFiles({ name: `${name}.nex`, mimeType: "text/plain", buffer: contents });
        await page.waitForFunction(expected => document.querySelectorAll("#taxon-list input").length === expected && document.getElementById("app")?.getAttribute("aria-busy") === "false", count);
        await generate(page);
        const terminals = await page.locator("#preview strong em").count();
        assert.equal(terminals, count);
        await page.locator("#preview").evaluate(el => el.getBoundingClientRect().height);
        timings.push(performance.now() - start);
      }
      const median = [...timings].sort((a, b) => a - b)[2];
      assert.ok(median !== undefined && median < threshold, `${name}: median ${median}ms >= ${threshold}ms`);
      console.log(`Performance ${name} / ${channel} ${browser.version()}: ${timings.map(v => Math.round(v)).join(", ")} ms; median ${Math.round(median)} ms`);
    }
    console.log(`Platform ${process.platform}/${process.arch}; Node ${process.version}`);
  } finally {
    await browser.close();
  }
});

test("uncertain states preserve raw cells, explain exclusion and restore columns", { timeout: 60_000 }, async () => {
  const browser = await launch();
  try {
    for (const locale of ["zh-TW", "en-US"]) {
      const context = await browser.newContext({ locale, offline: true });
      const page = await context.newPage();
      await page.goto(application);
      await page.locator("#file").setInputFiles({
        name: "uncertain.nex",
        mimeType: "text/plain",
        buffer: Buffer.from(`#NEXUS
BEGIN DATA;
DIMENSIONS NTAX=3 NCHAR=2;
FORMAT DATATYPE=STANDARD SYMBOLS="01";
TAXLABELS A B C;
CHARLABELS First Second;
STATELABELS 1 zero one, 2 absent present;
MATRIX
A {01}{0 1}
B 00
C 11
;
END;`),
      });
      await page.waitForFunction(() => document.querySelectorAll("#taxon-list input").length === 3);
      assert.match(await page.locator("#character-count").innerText(), /^0 .*2 /);
      await page.locator("#removed-details summary").click();
      const reasons = await page.locator("#removed-list").innerText();
      assert.match(reasons, locale === "zh-TW" ? /不確定狀態/ : /uncertain states/);
      assert.ok(reasons.includes("{01}") && reasons.includes("{0 1}"));
      await generate(page);
      assert.equal(await page.locator("#preview strong em").count(), 3);
      await page.locator('input[data-taxon="0"]').uncheck();
      assert.match(await page.locator("#character-count").innerText(), /^2 .*0 /);
      await page.locator('#character-list button[data-character="0"]').click();
      await generate(page);
      assert.equal(await page.locator("#preview strong em").count(), 2);
      await page.locator('input[data-taxon="0"]').check();
      assert.equal(await page.locator("#priorities li").count(), 0);
      assert.match(await page.locator("#character-count").innerText(), /^0 .*2 /);
      assert.equal(await page.locator("#download").isDisabled(), true);
      assert.ok((await page.locator("#removed-list").textContent() ?? "").includes("{0 1}"));
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test("2019 polymorphic matrix imports, explains exclusion, exports and restores columns for clean taxa", { timeout: 60_000 }, async () => {
  const browser = await launch();
  const temp = await mkdtemp(join(tmpdir(), "nex-polytomous-polymorphic-"));
  try {
    for (const locale of ["zh-TW", "en-US"]) {
      const context = await browser.newContext({ locale, offline: true, acceptDownloads: true });
      const page = await context.newPage();
      await page.goto(application);
      await page.locator("#file").setInputFiles(join(root, "2019-Phylogeny of some Devonian trilobites Austerops.nex"));
      await page.waitForFunction(() => document.querySelectorAll("#taxon-list input").length === 24);
      assert.match(await page.locator("#character-count").innerText(), /^17 .*46 /);
      assert.match(await page.locator("#removed-list").textContent() ?? "", /Calyptaulax callirachis.*\(0 1\)/);
      assert.match(await page.locator("#removed-list").textContent() ?? "", locale === "zh-TW" ? /多態狀態/ : /multiple states/);
      assert.notEqual(await page.locator("#message").getAttribute("role"), "alert");
      for (const format of ["html-table", "table", "indented"]) {
        await page.locator("#format").selectOption(format);
        await generate(page);
        assert.equal(await page.locator("#preview strong em").count(), 24);
        assert.notEqual(await page.locator("#message").getAttribute("role"), "alert");
        const event = page.waitForEvent("download");
        await page.locator("#download").click();
        const download = await event;
        assert.equal(await download.failure(), null);
        const path = join(temp, `${locale}-${format}.${format === "html-table" ? "html" : "md"}`);
        await download.saveAs(path);
        const text = await readFile(path, "utf8");
        assert.match(text, /Calyptaulax callirachis/);
        assert.match(text, /Paciphacops logani/);
      }
      await page.locator("#clear-all").click();
      await page.locator('input[data-taxon="11"]').check();
      await page.locator('input[data-taxon="22"]').check();
      assert.match(await page.locator("#character-count").innerText(), /^63 .*0 /);
      await page.locator('#character-list button[data-character="36"]').click();
      await generate(page);
      assert.equal(await page.locator("#preview strong em").count(), 2);
      await page.locator("#select-all").click();
      assert.equal(await page.locator("#priorities li").count(), 0);
      assert.match(await page.locator("#message").innerText(), locale === "zh-TW" ? /已移除/ : /were removed/);
      assert.match(await page.locator("#character-count").innerText(), /^17 .*46 /);
      assert.equal(await page.locator("#download").isDisabled(), true);
      await generate(page);
      assert.equal(await page.locator("#preview strong em").count(), 24);
      await context.close();
    }
  } finally {
    await browser.close();
    await rm(temp, { recursive: true, force: true });
  }
});
