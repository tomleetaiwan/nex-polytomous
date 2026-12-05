import type { KeyResult, KeyRow, Locale, NexusMatrix, OutputFormat, RenderOptions } from "./types.ts";

const words = {
  en: {
    titles: { "html-table": "Polytomous Key (HTML table)", table: "Polytomous Key (Markdown table)", indented: "Indented Polytomous Key" },
    columns: ["Step", "Character", "State", "Result"], notes: "Notes",
    state: (state: number) => `State is ${state}`,
    goto: (step: number) => `Go to step number ${step}`,
    count: (count: number) => `Selected taxa: ${count}.`,
    method: "Greedy information gain; required characters are tried in priority order. This is a fixed-step key, not a globally optimal or arbitrary-order identification engine.",
  },
  "zh-Hant": {
    titles: { "html-table": "多分叉檢索表（HTML 表格）", table: "多分叉檢索表（Markdown 表格）", indented: "編號縮排式多分叉檢索表" },
    columns: ["編號", "特徵", "狀態", "結果"], notes: "註解",
    state: (state: number) => `狀態為 ${state}`,
    goto: (step: number) => `前往步驟編號 ${step}`,
    count: (count: number) => `已選物種數：${count}。`,
    method: "採逐節點貪婪資訊增益；必要特徵依優先順序嘗試。這是固定步驟的檢索表，不保證全域最優，亦非可任意順序觀察的鑑定引擎。",
  },
};

export function describeRow(matrix: NexusMatrix, row: KeyRow, locale: Locale): { step: string; feature: string; state: string; targetText: string } {
  const labels = words[locale];
  const character = row.characterId === null ? undefined : matrix.characters.find(item => item.id === row.characterId);
  const description = row.state === null ? undefined : character?.stateLabels.get(row.state);
  return {
    step: row.stepId === null ? "" : `${row.stepId}${row.branch}`,
    feature: character?.name ?? "",
    state: row.state === null ? "" : labels.state(row.state) + (description === undefined ? "" : locale === "zh-Hant" ? `（${description}）` : ` (${description})`),
    targetText: row.target.kind === "step" ? labels.goto(row.target.stepId) : row.target.taxonIndices.map(index => matrix.taxa[index]!).join(" / "),
  };
}

function html(text: string): string {
  return text.replace(/\r\n?/gu, "\n").replace(/[&<>"']/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
function markdown(text: string): string {
  return text.replace(/[\r\n\u2028\u2029]+/gu, " ").replace(/[\\`*_{}\[\]()#+.!|<>~^=$:&-]/gu, "\\$&");
}

export function renderDocument(matrix: NexusMatrix, result: KeyResult, options: RenderOptions): string {
  const { format, locale, includeNotes, theme, stylesheet } = options;
  const labels = words[locale];
  const title = labels.titles[format];
  const rows = [...result.rows].sort((a, b) => (a.stepId ?? 0) - (b.stepId ?? 0) || a.branch.localeCompare(b.branch));
  const count = rows.reduce((total, row) => total + (row.target.kind === "taxa" ? row.target.taxonIndices.length : 0), 0);
  const summary = labels.count(count);
  const headers = [...labels.columns];
  if (includeNotes && format !== "indented") headers.splice(3, 0, labels.notes);
  const target = (row: KeyRow, markup: "html" | "md"): string => {
    const description = describeRow(matrix, row, locale);
    if (row.target.kind === "step") return markup === "html" ? `<a href="#step-${row.target.stepId}">${html(description.targetText)}</a>` : markdown(description.targetText);
    const names = row.target.taxonIndices.map(index => markup === "html" ? `<strong><em>${html(matrix.taxa[index]!)}</em></strong>` : `***${markdown(matrix.taxa[index]!)}***`);
    return (markup === "md" ? "👉 " : "") + names.join(" / ");
  };
  if (format === "html-table") {
    const seen = new Set<number>();
    const body = rows.map(row => {
      const description = describeRow(matrix, row, locale);
      let anchor = "";
      if (row.stepId !== null && !seen.has(row.stepId)) { seen.add(row.stepId); anchor = ` id="step-${row.stepId}"`; }
      const cells = [html(description.step), html(description.feature), html(description.state)];
      if (includeNotes) cells.push("");
      cells.push(target(row, "html"));
      return `<tr${anchor}>${cells.map(cell => `<td>${cell}</td>`).join("")}</tr>`;
    }).join("\n");
    // The stylesheet is trusted application CSS, never NEXUS source text.
    const safeStyle = stylesheet.replace(/\r\n?/gu, "\n").replace(/<\/style/giu, "<\\/style");
    return `<!DOCTYPE html>
<html lang="${locale}" data-theme="${theme}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html(title)}</title>
<style>${safeStyle}</style>
</head>
<body>
<main>
<h1>${html(title)}</h1>
<p>${html(summary)}</p>
<p>${html(labels.method)}</p>
<table>
<thead><tr>${headers.map(header => `<th scope="col">${html(header)}</th>`).join("")}</tr></thead>
<tbody>
${body}
</tbody>
</table>
</main>
</body>
</html>
`;
  }
  const prefix = `# ${title}\n\n${summary}\n\n${labels.method}\n\n---\n\n`;
  if (format === "table") {
    const body = rows.map(row => {
      const description = describeRow(matrix, row, locale);
      const cells = [markdown(description.step), markdown(description.feature), markdown(description.state)];
      if (includeNotes) cells.push("");
      cells.push(target(row, "md"));
      return `| ${cells.join(" | ")} |`;
    }).join("\n");
    return `${prefix}| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n${body}\n`;
  }
  const lines = rows.map(row => {
    if (row.stepId === null) return target(row, "md");
    const description = describeRow(matrix, row, locale);
    const colon = locale === "zh-Hant" ? "：" : ": ";
    return `${" ".repeat(row.depth * 3)}${description.step}. ${markdown(description.feature)}${colon}${markdown(description.state)} -----------------> ${target(row, "md")}`;
  });
  return prefix + lines.map((line, index) => line + (index < lines.length - 1 ? "\\" : "")).join("\n") + "\n";
}

export function outputFilename(sourceName: string, format: OutputFormat): string {
  const extension = format === "html-table" ? ".html" : ".md";
  const stem = sourceName.trim().replace(/\.[^.]*$/u, "").replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "_").replace(/[. ]+$/u, "");
  return stem && /[^\s_.]/u.test(stem) ? `${stem}-polytomous-key${extension}` : `polytomous-key${extension}`;
}
