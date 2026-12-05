import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildKey, filterMatrix } from "../src/key.ts";
import { decodeNexus, parseNexus } from "../src/nexus.ts";
import { describeRow, outputFilename, renderDocument } from "../src/render.ts";
import type { KeyResult, NexusMatrix, OutputFormat, RenderOptions } from "../src/types.ts";

const dataset = parseNexus(decodeNexus(readFileSync(new URL("../2009-early-and-middle-devonian-phacopidae-of-south-moroccan.nex", import.meta.url))));
const pair = buildKey(dataset, filterMatrix(dataset, [1, 3]), [6, 0]);
const options: RenderOptions = { format: "html-table", locale: "en", includeNotes: false, theme: "light", stylesheet: ":root{color:green}" };

// Fixed, manually checked R06/R09 documents. These are not produced by renderDocument.
const expectedHtml = `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Polytomous Key (HTML table)</title>
<style>:root{color:green}</style>
</head>
<body>
<main>
<h1>Polytomous Key (HTML table)</h1>
<p>Selected taxa: 2.</p>
<p>Greedy information gain; required characters are tried in priority order. This is a fixed-step key, not a globally optimal or arbitrary-order identification engine.</p>
<table>
<thead><tr><th scope="col">Step</th><th scope="col">Character</th><th scope="col">State</th><th scope="col">Result</th></tr></thead>
<tbody>
<tr id="step-1"><td>1a</td><td>Tubercles on glabella [8 modified]</td><td>State is 0 (tubercles absent or bordering on granule-size (e.g., Reedops pembertoni, Pl. 4.10))</td><td><strong><em>Acernaspis orestes</em></strong></td></tr>
<tr><td>1b</td><td>Tubercles on glabella [8 modified]</td><td>State is 1 (tubercles weak, sparse (e.g., Boeckops stelcki, Pl. 11.8))</td><td><strong><em>Austerops smoothops</em></strong></td></tr>
</tbody>
</table>
</main>
</body>
</html>
`;
const expectedHtmlNotes = `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Polytomous Key (HTML table)</title>
<style>:root{color:green}</style>
</head>
<body>
<main>
<h1>Polytomous Key (HTML table)</h1>
<p>Selected taxa: 2.</p>
<p>Greedy information gain; required characters are tried in priority order. This is a fixed-step key, not a globally optimal or arbitrary-order identification engine.</p>
<table>
<thead><tr><th scope="col">Step</th><th scope="col">Character</th><th scope="col">State</th><th scope="col">Notes</th><th scope="col">Result</th></tr></thead>
<tbody>
<tr id="step-1"><td>1a</td><td>Tubercles on glabella [8 modified]</td><td>State is 0 (tubercles absent or bordering on granule-size (e.g., Reedops pembertoni, Pl. 4.10))</td><td></td><td><strong><em>Acernaspis orestes</em></strong></td></tr>
<tr><td>1b</td><td>Tubercles on glabella [8 modified]</td><td>State is 1 (tubercles weak, sparse (e.g., Boeckops stelcki, Pl. 11.8))</td><td></td><td><strong><em>Austerops smoothops</em></strong></td></tr>
</tbody>
</table>
</main>
</body>
</html>
`;
const expectedTable = String.raw`# Polytomous Key (Markdown table)

Selected taxa: 2.

Greedy information gain; required characters are tried in priority order. This is a fixed-step key, not a globally optimal or arbitrary-order identification engine.

---

| Step | Character | State | Result |
| --- | --- | --- | --- |
| 1a | Tubercles on glabella \[8 modified\] | State is 0 \(tubercles absent or bordering on granule\-size \(e\.g\., Reedops pembertoni, Pl\. 4\.10\)\) | 👉 ***Acernaspis orestes*** |
| 1b | Tubercles on glabella \[8 modified\] | State is 1 \(tubercles weak, sparse \(e\.g\., Boeckops stelcki, Pl\. 11\.8\)\) | 👉 ***Austerops smoothops*** |
`;
const expectedTableNotes = String.raw`# Polytomous Key (Markdown table)

Selected taxa: 2.

Greedy information gain; required characters are tried in priority order. This is a fixed-step key, not a globally optimal or arbitrary-order identification engine.

---

| Step | Character | State | Notes | Result |
| --- | --- | --- | --- | --- |
| 1a | Tubercles on glabella \[8 modified\] | State is 0 \(tubercles absent or bordering on granule\-size \(e\.g\., Reedops pembertoni, Pl\. 4\.10\)\) |  | 👉 ***Acernaspis orestes*** |
| 1b | Tubercles on glabella \[8 modified\] | State is 1 \(tubercles weak, sparse \(e\.g\., Boeckops stelcki, Pl\. 11\.8\)\) |  | 👉 ***Austerops smoothops*** |
`;
const expectedIndented = String.raw`# Indented Polytomous Key

Selected taxa: 2.

Greedy information gain; required characters are tried in priority order. This is a fixed-step key, not a globally optimal or arbitrary-order identification engine.

---

1a. Tubercles on glabella \[8 modified\]: State is 0 \(tubercles absent or bordering on granule\-size \(e\.g\., Reedops pembertoni, Pl\. 4\.10\)\) -----------------> 👉 ***Acernaspis orestes***\
1b. Tubercles on glabella \[8 modified\]: State is 1 \(tubercles weak, sparse \(e\.g\., Boeckops stelcki, Pl\. 11\.8\)\) -----------------> 👉 ***Austerops smoothops***
`;

test("R06/R09: complete two-taxon feature 7 outputs equal hardcoded documents in every format", () => {
  assert.equal(renderDocument(dataset, pair, options), expectedHtml);
  assert.equal(renderDocument(dataset, pair, { ...options, includeNotes: true }), expectedHtmlNotes);
  assert.equal(renderDocument(dataset, pair, { ...options, format: "table" }), expectedTable);
  assert.equal(renderDocument(dataset, pair, { ...options, format: "table", includeNotes: true }), expectedTableNotes);
  assert.equal(renderDocument(dataset, pair, { ...options, format: "indented" }), expectedIndented);
  assert.equal(renderDocument(dataset, pair, { ...options, format: "indented", includeNotes: true }), expectedIndented);
});

test("R04/R09/O01/O02: all formats preserve terminals, numeric sorting and valid internal destinations", () => {
  const key = buildKey(dataset, filterMatrix(dataset, dataset.taxa.map((_, index) => index)));
  for (const format of ["html-table", "table", "indented"] as const) {
    for (const includeNotes of [false, true]) {
      const output = renderDocument(dataset, key, { ...options, format, includeNotes });
      assert.ok(output.endsWith("\n") && !output.endsWith("\n\n"));
      assert.ok(!output.includes("\r"));
      const markup = format === "html-table" ? /<strong><em>(.*?)<\/em><\/strong>/gu : /\*\*\*([^*]+)\*\*\*/gu;
      const actualNames = [...output.matchAll(markup)].map(match => format === "html-table" ? match[1]! : match[1]!.replaceAll("\\", ""));
      assert.deepEqual(actualNames.sort(), [...dataset.taxa].sort());
      if (format === "html-table") {
        assert.ok(output.indexOf("<td>2a</td>") < output.indexOf("<td>10a</td>"));
        const ids = [...output.matchAll(/ id="step-(\d+)"/gu)].map(match => match[1]);
        assert.equal(ids.length, key.stepCount);
        for (const match of output.matchAll(/href="#step-(\d+)"/gu)) assert.ok(ids.includes(match[1]));
        for (const row of output.matchAll(/<tr[^>]*>(.*?)<\/tr>/gu)) assert.equal([...row[1]!.matchAll(/<(?:td|th)\b/gu)].length, includeNotes ? 5 : 4);
        assert.ok(output.includes("<strong><em>Geesops schlotheimi</em></strong> / <strong><em>Morocops struvei</em></strong>"));
      } else if (format === "table") {
        assert.ok(output.indexOf("| 2a |") < output.indexOf("| 10a |"));
        const tableLines = output.split("\n").filter(line => line.startsWith("|"));
        for (const line of tableLines) assert.equal(line.split("|").length - 2, includeNotes ? 5 : 4);
      } else {
        const lines = output.split("\n").filter(line => /^\s*\d+[a-j]\./u.test(line));
        assert.equal(lines.length, key.rows.length);
        assert.ok(lines.find(line => line.startsWith("   2a.")));
        assert.ok(lines.find(line => line.startsWith("      3a.")));
        lines.forEach((line, index) => assert.equal(line.endsWith("\\"), index < lines.length - 1));
        assert.ok(output.indexOf("   2a.") < output.indexOf("   10a."));
      }
    }
  }
});

test("R07/O02/O03: single and indistinguishable terminals have full table cells and no empty steps", () => {
  const single = buildKey(dataset, filterMatrix(dataset, [1]));
  const unresolved = buildKey(dataset, filterMatrix(dataset, [24, 26]));
  for (const key of [single, unresolved]) {
    assert.equal(key.stepCount, 0);
    for (const format of ["html-table", "table", "indented"] as const) {
      for (const includeNotes of [false, true]) {
        const output = renderDocument(dataset, key, { ...options, format, includeNotes });
        assert.ok(output.includes("Acernaspis orestes") || output.includes("Geesops schlotheimi"));
        if (format === "html-table") {
          assert.ok(!output.includes('id="step-'));
          const row = output.match(/<tbody>\n(.*?)\n<\/tbody>/u)![1]!;
          assert.equal([...row.matchAll(/<td>/gu)].length, includeNotes ? 5 : 4);
          assert.ok(row.includes("<td></td><td></td><td></td>"));
        } else if (format === "indented") {
          assert.ok(!output.includes("1a."));
          assert.ok(!output.trimEnd().endsWith("\\"));
        }
      }
    }
  }
});

test("describeRow keeps literal source text and localizes state/step text with numeric fallback", () => {
  assert.deepEqual(describeRow(dataset, pair.rows[0]!, "zh-Hant"), {
    step: "1a", feature: "Tubercles on glabella [8 modified]",
    state: "狀態為 0（tubercles absent or bordering on granule-size (e.g., Reedops pembertoni, Pl. 4.10)）",
    targetText: "Acernaspis orestes",
  });
  const jump = { ...pair.rows[0]!, target: { kind: "step" as const, stepId: 10 } };
  assert.equal(describeRow(dataset, jump, "en").targetText, "Go to step number 10");
  assert.equal(describeRow(dataset, jump, "zh-Hant").targetText, "前往步驟編號 10");
  const fallback = { ...pair.rows[0]!, state: 9 };
  assert.equal(describeRow(dataset, fallback, "en").state, "State is 9");
  assert.equal(describeRow(dataset, fallback, "zh-Hant").state, "狀態為 9");
  const single = buildKey(dataset, filterMatrix(dataset, [1]));
  assert.deepEqual(describeRow(dataset, single.rows[0]!, "en"), { step: "", feature: "", state: "", targetText: "Acernaspis orestes" });
});

test("O04: hostile names and descriptions remain inert, Markdown-safe and newline-normalized", () => {
  const hostile = '<script>alert("x")</script>& | * ` \\ [a](https://example.invalid) # _ ~\r\nnext';
  const matrix: NexusMatrix = {
    taxa: [hostile, "Other"],
    characters: [{ id: 0, name: hostile, stateLabels: new Map([[0, hostile]]) }],
    rows: [["0"], ["1"]], symbols: ["0", "1"], missingSymbol: "?", gapSymbol: "-", diagnostics: [],
  };
  const key = buildKey(matrix, filterMatrix(matrix, [0, 1]));
  const htmlOutput = renderDocument(matrix, key, options);
  assert.ok(!htmlOutput.includes("<script>"));
  assert.ok(htmlOutput.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;"));
  assert.ok(htmlOutput.includes("<strong><em>&lt;script&gt;"));
  assert.ok(!htmlOutput.includes("\r"));
  for (const format of ["table", "indented"] as const) {
    const output = renderDocument(matrix, key, { ...options, format });
    assert.ok(!output.includes("<script>"));
    assert.ok(output.includes(String.raw`\<script\>alert\("x"\)\</script\>\& \| \* ` + "\\`" + String.raw` \\ \[a\]\(https\://example\.invalid\) \# \_ \~ next`));
    assert.ok(!output.includes("\r"));
    const terminalName = output.match(/\*\*\*(.*?)\*\*\*/u)![1]!;
    assert.ok(terminalName.includes("\\*") && terminalName.includes("\\|") && terminalName.includes("\\\\"));
    if (format === "table") {
      for (const line of output.split("\n").filter(line => line.startsWith("|"))) {
        assert.equal([...line.matchAll(/(?<!\\)\|/gu)].length, 5);
      }
    }
  }
});

test("localized full HTML embeds only provided stylesheet and freezes the current theme", () => {
  const output = renderDocument(dataset, pair, { ...options, locale: "zh-Hant", theme: "dark", stylesheet: "body{color:red}\r\n/* </STYLE> */" });
  assert.ok(output.includes('<html lang="zh-Hant" data-theme="dark">'));
  assert.ok(output.includes("<title>多分叉檢索表（HTML 表格）</title>"));
  assert.ok(output.includes("已選物種數：2。"));
  assert.ok(output.includes("狀態為 0（"));
  assert.ok(output.includes("<style>body{color:red}\n/* <\\/style> */</style>"));
  assert.equal([...output.matchAll(/<style>/gu)].length, 1);
  assert.ok(!/<script|<link|<img|@import|prefers-color-scheme/iu.test(output));
});

test("O01: rendering sorts supplied rows numerically without changing the structured result", () => {
  const key: KeyResult = {
    rows: [10, 2, 1].map(stepId => ({ stepId, branch: "a", characterId: 6, state: 0, depth: 0, target: { kind: "taxa", taxonIndices: [1] } })),
    stepCount: 3, terminalCount: 3, resolvedTaxonCount: 3, unresolvedTaxaGroups: [],
  };
  const before = JSON.stringify(key);
  for (const format of ["html-table", "table", "indented"] as const) {
    const output = renderDocument(dataset, key, { ...options, format });
    const matcher = format === "html-table" ? /<td>(\d+)a<\/td>/gu : format === "table" ? /\| (\d+)a \|/gu : /^(\d+)a\./gmu;
    assert.deepEqual([...output.matchAll(matcher)].map(match => Number(match[1])), [1, 2, 10]);
  }
  assert.equal(JSON.stringify(key), before);
});

test("filenames strip final extension, replace illegal characters and provide a safe fallback", () => {
  const cases: [string, OutputFormat, string][] = [
    ["source.nex", "html-table", "source-polytomous-key.html"],
    ["source.nexus", "table", "source-polytomous-key.md"],
    ["source.v2.nex", "indented", "source.v2-polytomous-key.md"],
    ["bad<>:\"/\\|?*\u0000.nex", "table", "bad__________-polytomous-key.md"],
    ["", "html-table", "polytomous-key.html"],
    [".nex", "table", "polytomous-key.md"],
    ["???.nex", "table", "polytomous-key.md"],
    [" Name .nex ", "html-table", "Name-polytomous-key.html"],
    ["資料.nex", "html-table", "資料-polytomous-key.html"],
  ];
  for (const [source, format, expected] of cases) assert.equal(outputFilename(source, format), expected);
});
