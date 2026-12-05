import { decodeNexus, NexusError, parseNexus } from "./nexus.ts";
import { buildKeyAsync, filterMatrix } from "./key.ts";
import { describeRow, outputFilename, renderDocument } from "./render.ts";
import { detectLocale, messages } from "./i18n.ts";
import type { KeyResult, KeyRow, NexusMatrix, OutputFormat, Selection, Theme } from "./types.ts";

declare const __APP_STYLES__: string;
declare const __LICENSE_TEXT__: string;

const locale = detectLocale(navigator.languages, navigator.language);
const t = messages(locale);
document.documentElement.lang = locale;
document.title = t.title;
const theme: Theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";

function element<T extends HTMLElement>(id: string, constructor: { new(): T }): T {
  const node = document.getElementById(id);
  if (!(node instanceof constructor)) throw new Error(`Missing UI element: ${id}`);
  return node;
}

const app = element("app", HTMLElement);
app.innerHTML = `
<div class="topline collapsible-ui"><span class="brand">NEX · POLYTOMOUS</span><span class="small">${t.offline}</span></div>
<header class="masthead collapsible-ui"><h1>${t.title}</h1><p class="subtitle">${t.subtitle}</p><p class="small">${t.privacy}</p></header>
<section id="drop-zone" class="card summary collapsible-ui" aria-label="${t.open}">
  <div class="toolbar" style="padding:0;border:0">
    <label class="file-picker"><span class="file-button">${t.open}</span><input id="file" type="file" accept=".nex,.nexus" aria-label="${t.open}"></label>
    <span class="small">${t.drop}</span>
  </div>
  <p id="filename" class="filename">${t.noFile}</p>
  <p id="format-info" class="small" hidden>${t.formatInfo}</p>
  <div id="file-stats" class="stats" hidden></div>
  <details id="diagnostic-details" hidden><summary>${t.diagnostics}</summary><ul id="diagnostics" class="diagnostics"></ul></details>
</section>
<div id="message" class="collapsible-ui" role="status" aria-live="polite"></div>
<div class="workspace">
  <aside class="card sidebar collapsible-ui" aria-label="${t.output}">
    <section class="filter">
      <div class="section-head"><h2>${t.taxa}</h2><span id="selection-count" class="small">0 / 0</span></div>
      <input id="taxon-search" type="search" aria-label="${t.searchTaxa}" placeholder="${t.searchTaxa}">
      <div class="actions"><button id="select-all" type="button">${t.all}</button><button id="clear-all" type="button">${t.clear}</button></div>
      <div id="taxon-list" class="list" role="group" aria-label="${t.taxa}"></div>
    </section>
    <section class="filter">
      <h2>${t.characters}</h2><p id="character-count" class="small">—</p>
      <details id="removed-details" hidden><summary>${t.removedDetails}</summary><ul id="removed-list" class="diagnostics"></ul></details>
      <h3>${t.priority}</h3><p class="small">${t.priorityHelp}</p>
      <input id="character-search" type="search" aria-label="${t.searchCharacters}" placeholder="${t.searchCharacters}">
      <div id="character-list" class="list" role="group" aria-label="${t.characters}"></div>
      <p id="no-priorities" class="small">${t.noPriorities}</p>
      <ol id="priorities" class="priority-list" aria-label="${t.priority}"></ol>
    </section>
    <section class="filter">
      <h2>${t.output}</h2>
      <label for="format" class="small">${t.output}</label>
      <select id="format"><option value="html-table">${t.html}</option><option value="indented">${t.indented}</option><option value="table">${t.table}</option></select>
      <div id="notes-options">
        <label class="choice"><input id="notes" type="checkbox" aria-describedby="notes-help"><span>${t.notes}</span></label>
        <p id="notes-help" class="small">${t.notesHelp}</p>
      </div>
      <p id="selection-help" class="small">${t.unavailable}</p>
      <div class="apply-area"><button id="generate" class="primary" type="button">${t.generate}</button></div>
    </section>
  </aside>
  <section class="card result-card" aria-label="${t.result}">
    <div class="toolbar"><h2>${t.result}</h2><div class="actions">
      <button id="preview-tab" type="button" aria-pressed="true">${t.preview}</button>
      <button id="source-tab" type="button" aria-pressed="false">${t.source}</button>
      <button id="download" type="button">${t.download}</button>
      <button id="copy" type="button">${t.copy}</button>
      <button id="maximize" type="button" aria-pressed="false">${t.maximize}</button>
    </div></div>
    <p id="pending" role="status" hidden>${t.pending}</p>
    <div id="result-meta" class="result-meta" hidden></div>
    <div id="result-scroll" class="table-wrap">
      <div id="preview"><div class="empty"><div class="empty-mark">1a · 1b · 1c</div><h3>${t.empty}</h3><p>${t.emptyHelp}</p></div></div>
      <textarea id="source" readonly aria-label="${t.source}" spellcheck="false" hidden></textarea>
    </div>
  </section>
</div>
<footer class="collapsible-ui"><details><summary>${t.about}</summary><p>${t.limitations}</p><p>${t.algorithm}</p><p>${t.attribution}</p><pre id="licenses" class="licenses"></pre></details></footer>`;
element("licenses", HTMLElement).textContent = __LICENSE_TEXT__;

const fileInput = element("file", HTMLInputElement);
const taxonSearch = element("taxon-search", HTMLInputElement);
const characterSearch = element("character-search", HTMLInputElement);
const taxonList = element("taxon-list", HTMLDivElement);
const characterList = element("character-list", HTMLDivElement);
const prioritiesList = element("priorities", HTMLOListElement);
const formatInput = element("format", HTMLSelectElement);
const notesInput = element("notes", HTMLInputElement);
const source = element("source", HTMLTextAreaElement);
const preview = element("preview", HTMLDivElement);
const message = element("message", HTMLDivElement);
const maximize = element("maximize", HTMLButtonElement);

let matrix: NexusMatrix | null = null;
let selection: Selection | null = null;
let selected = new Set<number>();
let priorities: number[] = [];
let result: KeyResult | null = null;
let sourceName = "";
let busy = false;
let stale = false;

function notify(text: string, kind: "info" | "error" | "warning" = "info"): void {
  message.textContent = text;
  message.className = `collapsible-ui ${kind}`;
  message.setAttribute("role", kind === "error" ? "alert" : "status");
}

function report(error: unknown): void {
  console.error(error);
  if (error instanceof NexusError) {
    const d = error.diagnostic;
    const position = d.line === undefined ? "" : ` (${t.line} ${d.line}${d.column === undefined ? "" : `, ${t.column} ${d.column}`})`;
    notify(`${d.code}: ${d.message}${position}`, "error");
  } else {
    notify(`${t.failure}: ${error instanceof Error ? error.message : String(error)}`, "error");
  }
}

function format(): OutputFormat {
  const value = formatInput.value;
  if (value !== "html-table" && value !== "table" && value !== "indented") {
    throw new Error(`Invalid output format: ${value}`);
  }
  return value;
}

function updateControls(): void {
  const noData = matrix === null;
  fileInput.disabled = busy;
  taxonSearch.disabled = busy || noData;
  characterSearch.disabled = busy || noData || selected.size === 0;
  formatInput.disabled = busy || noData;
  element("notes-options", HTMLDivElement).hidden = format() === "indented";
  notesInput.disabled = busy || noData;
  for (const id of ["select-all", "clear-all"]) element(id, HTMLButtonElement).disabled = busy || noData;
  for (const checkbox of taxonList.querySelectorAll("input")) checkbox.disabled = busy;
  for (const button of characterList.querySelectorAll("button")) button.disabled = busy || priorities.includes(Number(button.dataset.character));
  for (const button of prioritiesList.querySelectorAll("button")) {
    const index = priorities.indexOf(Number(button.dataset.character));
    button.disabled = busy || (button.dataset.action === "up" && index === 0) || (button.dataset.action === "down" && index === priorities.length - 1);
  }
  element("generate", HTMLButtonElement).disabled = busy || noData || selected.size === 0;
  for (const id of ["download", "copy", "preview-tab", "source-tab"]) {
    element(id, HTMLButtonElement).disabled = busy || result === null || stale;
  }
  maximize.disabled = busy || result === null;
  element("pending", HTMLElement).hidden = !stale;
  app.setAttribute("aria-busy", String(busy));
}

function invalidate(): void {
  stale = result !== null;
  updateControls();
}

function setBusy(value: boolean): void {
  busy = value;
  updateControls();
}

function buildTaxonList(): void {
  if (!matrix) return;
  const fragment = document.createDocumentFragment();
  matrix.taxa.forEach((name, index) => {
    const label = document.createElement("label");
    label.className = "choice";
    label.dataset.search = name.toLocaleLowerCase();
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = selected.has(index);
    input.dataset.taxon = String(index);
    const text = document.createElement("span");
    text.textContent = `${index + 1}. ${name}`;
    input.setAttribute("aria-label", name);
    label.append(input, text);
    fragment.append(label);
  });
  taxonList.replaceChildren(fragment);
}

function searchList(container: HTMLElement, query: string): void {
  const needle = query.trim().toLocaleLowerCase();
  for (const child of container.children) {
    if (child instanceof HTMLElement) child.hidden = !(child.dataset.search ?? "").includes(needle);
  }
}

function buildCharacterList(): void {
  if (!matrix || !selection) return;
  const fragment = document.createDocumentFragment();
  for (const id of selection.characterIds) {
    const character = matrix.characters[id];
    if (!character) throw new Error(`Unknown character: ${id}`);
    const line = document.createElement("div");
    line.className = "choice character-choice";
    line.dataset.search = `${id + 1} ${character.name}`.toLocaleLowerCase();
    const label = document.createElement("span");
    label.textContent = `${id + 1}. ${character.name}`;
    if (selection.constantIds.includes(id)) {
      const hint = document.createElement("small");
      hint.className = "small";
      hint.textContent = ` (${t.constant})`;
      label.append(hint);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.character = String(id);
    button.textContent = t.add;
    button.setAttribute("aria-label", `${t.add} ${id + 1}. ${character.name}`);
    line.append(label, button);
    fragment.append(line);
  }
  characterList.replaceChildren(fragment);
  searchList(characterList, characterSearch.value);
}

function buildPriorities(): void {
  if (!matrix) return;
  const fragment = document.createDocumentFragment();
  for (const id of priorities) {
    const character = matrix.characters[id];
    if (!character) throw new Error(`Unknown character: ${id}`);
    const item = document.createElement("li");
    item.dataset.character = String(id);
    const label = document.createElement("span");
    label.textContent = `${id + 1}. ${character.name}`;
    const controls = document.createElement("div");
    controls.className = "priority-controls";
    for (const [action, caption] of [["up", t.up], ["down", t.down], ["remove", t.remove]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.character = String(id);
      button.dataset.action = action;
      button.textContent = caption ?? "";
      button.setAttribute("aria-label", `${caption} ${id + 1}. ${character.name}`);
      controls.append(button);
    }
    item.append(label, controls);
    fragment.append(item);
  }
  prioritiesList.replaceChildren(fragment);
  element("no-priorities", HTMLElement).hidden = priorities.length > 0;
}

function updateSelection(): void {
  if (!matrix) return;
  selection = filterMatrix(matrix, [...selected]);
  const lost = priorities.filter(id => !selection?.characterIds.includes(id));
  priorities = priorities.filter(id => selection?.characterIds.includes(id));
  element("selection-count", HTMLElement).textContent = `${selected.size} / ${matrix.taxa.length} ${t.selected}`;
  element("character-count", HTMLElement).textContent = `${selection.characterIds.length} ${t.kept} / ${selection.removed.length} ${t.removed}`;
  element("selection-help", HTMLElement).textContent = selected.size === 0 ? t.noSelection : selection.characterIds.length === 0 ? t.noCharacters : t.priorityHelp;
  const removed = element("removed-list", HTMLUListElement);
  removed.replaceChildren();
  for (const entry of selection.removed) {
    const item = document.createElement("li");
    item.textContent = `${entry.characterId + 1}. ${matrix.characters[entry.characterId]?.name}: ${entry.taxonIndices.map(index => matrix?.taxa[index]).join(" / ")}`;
    removed.append(item);
  }
  element("removed-details", HTMLDetailsElement).hidden = selection.removed.length === 0;
  buildCharacterList();
  buildPriorities();
  invalidate();
  if (lost.length) notify(`${t.priorityRemoved} ${lost.map(id => `${id + 1}. ${matrix?.characters[id]?.name}`).join(" / ")}`, "warning");
}

async function loadFile(file: File): Promise<void> {
  if (busy) return;
  if (!/\.(nex|nexus)$/i.test(file.name)) {
    notify(t.fileType, "error");
    return;
  }
  setBusy(true);
  notify(t.loading);
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    const parsed = parseNexus(decodeNexus(bytes, locale), locale);
    const nextSelected = new Set(parsed.taxa.map((_, index) => index));
    const nextSelection = filterMatrix(parsed, [...nextSelected]);
    matrix = parsed;
    selected = nextSelected;
    selection = nextSelection;
    priorities = [];
    result = null;
    stale = false;
    sourceName = file.name;
    taxonSearch.value = "";
    characterSearch.value = "";
    element("filename", HTMLElement).textContent = sourceName;
    element("format-info", HTMLElement).hidden = false;
    const stats = element("file-stats", HTMLElement);
    stats.hidden = false;
    stats.replaceChildren(stat(parsed.taxa.length, t.taxa), stat(parsed.characters.length, t.characters));
    const diagnostics = element("diagnostics", HTMLUListElement);
    diagnostics.replaceChildren(...parsed.diagnostics.map(d => {
      const item = document.createElement("li");
      item.textContent = `${d.code}: ${d.message}${d.line === undefined ? "" : ` (${t.line} ${d.line})`}`;
      return item;
    }));
    element("diagnostic-details", HTMLDetailsElement).hidden = parsed.diagnostics.length === 0;
    buildTaxonList();
    updateSelection();
    preview.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = t.emptyHelp;
    preview.append(empty);
    source.value = "";
    element("result-meta", HTMLElement).hidden = true;
    showView(false);
    notify(t.loaded);
  } catch (error) {
    report(error);
  } finally {
    setBusy(false);
    fileInput.value = "";
  }
}

function stat(value: number, caption: string): HTMLElement {
  const node = document.createElement("div");
  node.className = "stat";
  const number = document.createElement("strong");
  number.textContent = String(value);
  const label = document.createElement("span");
  label.textContent = caption;
  node.append(number, label);
  return node;
}

function appendTarget(container: HTMLElement, row: KeyRow, current: NexusMatrix): void {
  if (row.target.kind === "step") {
    const link = document.createElement("a");
    link.href = `#step-${row.target.stepId}`;
    link.textContent = describeRow(current, row, locale).targetText;
    link.addEventListener("click", event => {
      event.preventDefault();
      const target = document.getElementById(`step-${row.target.kind === "step" ? row.target.stepId : ""}`);
      if (target) {
        target.scrollIntoView({ block: "center", behavior: "smooth" });
        target.classList.add("highlight");
        setTimeout(() => target.classList.remove("highlight"), 1500);
      }
    });
    container.append(link);
  } else {
    container.append(document.createTextNode("👉 "));
    row.target.taxonIndices.forEach((index, position) => {
      if (position) container.append(document.createTextNode(" / "));
      const strong = document.createElement("strong");
      const em = document.createElement("em");
      em.textContent = current.taxa[index] ?? "";
      strong.append(em);
      container.append(strong);
    });
  }
}

async function paintResult(current: NexusMatrix, generated: KeyResult): Promise<DocumentFragment> {
  const fragment = document.createDocumentFragment();
  const seen = new Set<number>();
  const isIndented = format() === "indented";
  const table = document.createElement("table");
  const tbody = document.createElement("tbody");
  if (!isIndented) {
    const head = table.createTHead().insertRow();
    const headers = [t.number, t.character, t.state, ...(notesInput.checked ? [t.note] : []), t.target];
    for (const text of headers) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = text;
      head.append(th);
    }
    table.append(tbody);
    fragment.append(table);
  }
  let lastYield = performance.now();
  for (const row of generated.rows) {
    const display = describeRow(current, row, locale);
    let node: HTMLElement;
    if (isIndented) {
      node = document.createElement("p");
      node.className = "key-line";
      node.style.paddingInlineStart = `${16 + row.depth * 24}px`;
      node.append(document.createTextNode(row.stepId === null ? "" : `${display.step}. ${display.feature}：${display.state} → `));
      appendTarget(node, row, current);
      fragment.append(node);
    } else {
      const tr = document.createElement("tr");
      for (const value of [display.step, display.feature, display.state, ...(notesInput.checked ? [""] : [])]) {
        const cell = document.createElement("td");
        cell.textContent = value;
        tr.append(cell);
      }
      const target = document.createElement("td");
      appendTarget(target, row, current);
      tr.append(target);
      tbody.append(tr);
      node = tr;
    }
    if (row.stepId !== null && !seen.has(row.stepId)) {
      node.id = `step-${row.stepId}`;
      seen.add(row.stepId);
    }
    if (performance.now() - lastYield > 12) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
  }
  return fragment;
}

async function generate(): Promise<void> {
  if (busy || !matrix || !selection || selected.size === 0) return;
  setBusy(true);
  notify(t.generating);
  try {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    const generated = await buildKeyAsync(matrix, selection, priorities);
    const documentText = renderDocument(matrix, generated, {
      format: format(), locale, includeNotes: notesInput.checked, theme, stylesheet: __APP_STYLES__,
    });
    const content = await paintResult(matrix, generated);
    preview.replaceChildren(content);
    source.value = documentText;
    result = generated;
    stale = false;
    const meta = element("result-meta", HTMLElement);
    meta.hidden = false;
    const stats = document.createElement("div");
    stats.className = "stats";
    stats.append(stat(selected.size, t.taxa), stat(generated.stepCount, t.steps), stat(generated.terminalCount, t.terminals), stat(generated.resolvedTaxonCount, t.resolved));
    meta.replaceChildren(stats);
    if (generated.unresolvedTaxaGroups.length) {
      const title = document.createElement("h3");
      title.textContent = t.unresolved;
      const list = document.createElement("ul");
      for (const group of generated.unresolvedTaxaGroups) {
        const item = document.createElement("li");
        item.textContent = group.map(index => matrix?.taxa[index]).join(" / ");
        list.append(item);
      }
      meta.append(title, list);
    }
    showView(false);
    notify(selection.characterIds.length ? t.generated : `${t.generated}\n${t.noCharacters}`, selection.characterIds.length ? "info" : "warning");
  } catch (error) {
    report(error);
  } finally {
    setBusy(false);
  }
}

function showView(raw: boolean): void {
  source.hidden = !raw;
  preview.hidden = raw;
  element("preview-tab", HTMLButtonElement).setAttribute("aria-pressed", String(!raw));
  element("source-tab", HTMLButtonElement).setAttribute("aria-pressed", String(raw));
}

function toggleMaximize(force?: boolean): void {
  const on = force ?? !app.classList.contains("result-focus");
  app.classList.toggle("result-focus", on);
  maximize.textContent = on ? t.restore : t.maximize;
  maximize.setAttribute("aria-pressed", String(on));
  maximize.focus();
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void loadFile(file);
});
const dropZone = element("drop-zone", HTMLElement);
dropZone.addEventListener("dragover", event => {
  event.preventDefault();
  if (!busy) dropZone.classList.add("dragging");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
dropZone.addEventListener("drop", event => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  const files = event.dataTransfer?.files;
  if (!files || files.length !== 1) notify(t.singleFile, "error");
  else if (files[0]) void loadFile(files[0]);
});
taxonSearch.addEventListener("input", () => searchList(taxonList, taxonSearch.value));
characterSearch.addEventListener("input", () => searchList(characterList, characterSearch.value));
taxonList.addEventListener("change", event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || busy) return;
  const index = Number(input.dataset.taxon);
  if (input.checked) selected.add(index);
  else selected.delete(index);
  updateSelection();
});
element("select-all", HTMLButtonElement).addEventListener("click", () => {
  if (!matrix || busy) return;
  selected = new Set(matrix.taxa.map((_, index) => index));
  for (const input of taxonList.querySelectorAll("input")) input.checked = true;
  updateSelection();
});
element("clear-all", HTMLButtonElement).addEventListener("click", () => {
  if (!matrix || busy) return;
  selected.clear();
  for (const input of taxonList.querySelectorAll("input")) input.checked = false;
  updateSelection();
});
characterList.addEventListener("click", event => {
  const button = event.target;
  if (!(button instanceof HTMLButtonElement) || busy || button.disabled) return;
  const id = Number(button.dataset.character);
  if (!selection?.characterIds.includes(id) || priorities.includes(id)) return;
  priorities.push(id);
  buildPriorities();
  invalidate();
  prioritiesList.querySelector<HTMLButtonElement>(`button[data-character="${id}"][data-action="remove"]`)?.focus();
});
prioritiesList.addEventListener("click", event => {
  const button = event.target;
  if (!(button instanceof HTMLButtonElement) || busy || button.disabled) return;
  const id = Number(button.dataset.character);
  const index = priorities.indexOf(id);
  if (index < 0) return;
  const action = button.dataset.action;
  if (action === "remove") priorities.splice(index, 1);
  else {
    const destination = index + (action === "up" ? -1 : 1);
    if (destination < 0 || destination >= priorities.length) return;
    priorities.splice(index, 1);
    priorities.splice(destination, 0, id);
  }
  buildPriorities();
  invalidate();
  const next = prioritiesList.querySelector<HTMLButtonElement>(`button[data-character="${id}"][data-action="${action}"]`);
  if (next && !next.disabled) next.focus();
  else prioritiesList.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
});
formatInput.addEventListener("change", invalidate);
notesInput.addEventListener("change", invalidate);
element("generate", HTMLButtonElement).addEventListener("click", () => void generate());
element("preview-tab", HTMLButtonElement).addEventListener("click", () => showView(false));
element("source-tab", HTMLButtonElement).addEventListener("click", () => showView(true));
maximize.addEventListener("click", () => toggleMaximize());
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && app.classList.contains("result-focus")) toggleMaximize(false);
});
element("download", HTMLButtonElement).addEventListener("click", () => {
  if (!result || stale || busy) return;
  try {
    const blob = new Blob([source.value], { type: format() === "html-table" ? "text/html;charset=utf-8" : "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = outputFilename(sourceName, format());
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (error) {
    report(error);
  }
});
element("copy", HTMLButtonElement).addEventListener("click", () => {
  if (!result || stale || busy) return;
  void (async () => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard API is unavailable");
      await navigator.clipboard.writeText(source.value);
      notify(t.copied);
    } catch (error) {
      console.warn(error);
      showView(true);
      source.focus();
      source.select();
      notify(t.copyFailed, "warning");
    }
  })();
});
updateControls();
