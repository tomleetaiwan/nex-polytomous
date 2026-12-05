import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildKey, buildKeyAsync, filterMatrix } from "../src/key.ts";
import { decodeNexus, parseNexus } from "../src/nexus.ts";
import type { KeyResult, NexusMatrix, Selection } from "../src/types.ts";

const dataset = parseNexus(decodeNexus(readFileSync(new URL("../2009-early-and-middle-devonian-phacopidae-of-south-moroccan.nex", import.meta.url))));
const all = dataset.taxa.map((_, index) => index);
const completePair = [dataset.taxa.indexOf("Acernaspis orestes"), dataset.taxa.indexOf("Austerops smoothops")];
const retained = [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 15, 16, 25, 26, 27, 30, 31, 33, 34];

function synthetic(rows: string[][], names?: string[]): NexusMatrix {
  return {
    taxa: rows.map((_, index) => `Taxon ${index}`),
    characters: (rows[0] ?? []).map((_, id) => ({ id, name: names?.[id] ?? `Character ${id}`, stateLabels: new Map([[0, "absent"], [1, "present"]]) })),
    rows, symbols: [..."0123456789"], missingSymbol: "?", gapSymbol: "-", diagnostics: [],
  };
}

function invariants(matrix: NexusMatrix, selection: Selection, result: KeyResult): void {
  const usedTaxa = result.rows.flatMap(row => row.target.kind === "taxa" ? [...row.target.taxonIndices] : []);
  assert.deepEqual(usedTaxa.sort((a, b) => a - b), [...selection.taxonIndices].sort((a, b) => a - b));
  const stepIds = new Set(result.rows.flatMap(row => row.stepId === null ? [] : [row.stepId]));
  assert.deepEqual([...stepIds], Array.from({ length: result.stepCount }, (_, index) => index + 1));
  for (const row of result.rows) {
    if (row.characterId !== null) assert.ok(selection.characterIds.includes(row.characterId));
    if (row.target.kind === "step") assert.ok(stepIds.has(row.target.stepId));
    else assert.ok(row.target.taxonIndices.length > 0);
  }
  if (!result.stepCount) return;
  const work = [{ id: 1, path: new Set<number>(), depth: 0 }];
  const visited = new Set<number>();
  while (work.length) {
    const node = work.pop()!;
    assert.ok(!visited.has(node.id), "No repeated destination or cycle");
    visited.add(node.id);
    const branches = result.rows.filter(row => row.stepId === node.id);
    assert.ok(branches.length >= 2 && branches.length <= 10);
    const character = branches[0]!.characterId!;
    assert.ok(!node.path.has(character), "A path never reuses a character");
    const nextPath = new Set(node.path).add(character);
    const states = branches.map(row => row.state!);
    assert.deepEqual(states, [...new Set(states)].sort((a, b) => a - b));
    branches.forEach((row, index) => {
      assert.equal(row.branch, String.fromCharCode(97 + index));
      assert.equal(row.characterId, character);
      assert.equal(row.depth, node.depth);
      if (row.target.kind === "step") work.push({ id: row.target.stepId, path: nextPath, depth: node.depth + 1 });
      else for (const taxon of row.target.taxonIndices) assert.equal(Number(matrix.rows[taxon]![character]), row.state);
    });
  }
  assert.equal(visited.size, result.stepCount);
}

test("R03/R08/S01/S02: selected missing values remove entire original columns and selection restores them", () => {
  const full = filterMatrix(dataset, all);
  assert.deepEqual(full.characterIds.map(id => id + 1), retained);
  assert.equal(full.removed.length, 20);
  assert.equal(full.removed.find(item => item.characterId === 4)!.taxonIndices[0], 0);
  assert.deepEqual(filterMatrix(dataset, [...completePair].reverse()).taxonIndices, completePair);
  assert.equal(filterMatrix(dataset, completePair).characterIds.length, 40);
  const priorities = [4, 6].filter(id => full.characterIds.includes(id));
  assert.deepEqual(priorities, [6]);
  assert.equal(buildKey(dataset, full, priorities).rows[0]!.characterId, 6);
  assert.equal(filterMatrix(dataset, completePair).characterIds.length, 40);
  assert.equal(dataset.characters[31]!.name, "'Marginulation'");
  const matrix = synthetic([["0", "1", "-"], ["1", "1", "0"], ["?", "0", "1"]]);
  assert.deepEqual(filterMatrix(matrix, [0, 1]).characterIds, [0, 1]);
  assert.deepEqual(filterMatrix(matrix, [0, 1]).constantIds, [1]);
  assert.deepEqual(filterMatrix(matrix, [1]).characterIds, [0, 1, 2]);
  assert.deepEqual(filterMatrix(matrix, [0, 1, 2]).removed, [{ characterId: 0, taxonIndices: [2] }, { characterId: 2, taxonIndices: [0] }]);
});

test("R04: full dataset fixed branches, preorder steps, targets and all 28 terminals", () => {
  const selection = filterMatrix(dataset, all);
  const key = buildKey(dataset, selection);
  assert.equal(key.stepCount, 11);
  assert.equal(key.terminalCount, 28);
  assert.equal(key.resolvedTaxonCount, 27);
  assert.deepEqual(key.unresolvedTaxaGroups, [[24, 26]]);
  assert.deepEqual(key.unresolvedTaxaGroups[0]!.map(index => dataset.taxa[index]), ["Geesops schlotheimi", "Morocops struvei"]);
  // Independently checked against each source MATRIX column: [step+branch, original one-based character, state, depth, jump/taxa].
  const expected = [
    ["1a", 7, 0, 0, 2], ["1b", 7, 1, 0, 4], ["1c", 7, 2, 0, 5], ["1d", 7, 3, 0, 6],
    ["1e", 7, 4, 0, 10], ["1f", 7, 5, 0, [5]], ["1g", 7, 6, 0, 11],
    ["2a", 1, 0, 1, [1]], ["2b", 1, 1, 1, [0]], ["2c", 1, 2, 1, 3], ["2d", 1, 3, 1, [13]],
    ["3a", 2, 1, 2, [12]], ["3b", 2, 2, 2, [14]],
    ["4a", 26, 1, 1, [3]], ["4b", 26, 3, 1, [8]], ["4c", 26, 4, 1, [6]], ["4d", 26, 5, 1, [7]],
    ["5a", 25, 0, 1, [20]], ["5b", 25, 2, 1, [9]], ["5c", 25, 3, 1, [10]], ["5d", 25, 4, 1, [21]],
    ["6a", 26, 0, 1, [11]], ["6b", 26, 1, 1, 7], ["6c", 26, 2, 1, 8], ["6d", 26, 3, 1, [28]], ["6e", 26, 4, 1, 9],
    ["7a", 2, 2, 2, [4]], ["7b", 2, 3, 2, [2]],
    ["8a", 11, 0, 2, [24, 26]], ["8b", 11, 1, 2, [22]], ["8c", 11, 2, 2, [23]],
    ["9a", 1, 1, 2, [15]], ["9b", 1, 2, 2, [27]],
    ["10a", 2, 2, 1, [25]], ["10b", 2, 3, 1, [19]], ["10c", 2, 4, 1, [16]],
    ["11a", 2, 2, 1, [17]], ["11b", 2, 3, 1, [18]],
  ];
  assert.deepEqual(key.rows.map(row => [`${row.stepId}${row.branch}`, row.characterId! + 1, row.state, row.depth, row.target.kind === "step" ? row.target.stepId : row.target.taxonIndices]), expected);
  invariants(dataset, selection, key);
  assert.deepEqual(buildKey(dataset, selection), key);
});

test("polymorphic exclusion depends only on selected taxa and preserves the original cells", () => {
  const matrix = synthetic([["(0 1)", "0", "1"], ["1", "1", "?"], ["0", "(01)", "0"]]);
  const original = matrix.rows.map(row => [...row]);
  const full = filterMatrix(matrix, [0, 1, 2]);
  assert.deepEqual(full.characterIds, []);
  assert.deepEqual(full.removed, [
    { characterId: 0, taxonIndices: [0] },
    { characterId: 1, taxonIndices: [2] },
    { characterId: 2, taxonIndices: [1] },
  ]);
  const terminal = buildKey(matrix, full);
  assert.equal(terminal.stepCount, 0);
  assert.deepEqual(terminal.unresolvedTaxaGroups, [[0, 1, 2]]);
  const withoutFirst = filterMatrix(matrix, [1, 2]);
  assert.deepEqual(withoutFirst.characterIds, [0]);
  const key = buildKey(matrix, withoutFirst);
  assert.equal(key.resolvedTaxonCount, 2);
  invariants(matrix, withoutFirst, key);
  assert.deepEqual(filterMatrix(matrix, [0, 1]).characterIds, [1]);
  assert.deepEqual(filterMatrix(matrix, [0, 1, 2]).characterIds, []);
  assert.deepEqual(matrix.rows, original);
});

test("2019 Austerops full selection retains 17 scalar columns; clean taxa restore all 63 columns", () => {
  const matrix = parseNexus(decodeNexus(readFileSync(new URL("../2019-Phylogeny of some Devonian trilobites Austerops.nex", import.meta.url))));
  const selected = filterMatrix(matrix, matrix.taxa.map((_, index) => index));
  assert.deepEqual(selected.characterIds.map(id => id + 1), [1, 2, 3, 7, 10, 11, 12, 14, 15, 17, 22, 23, 29, 30, 34, 35, 41]);
  assert.equal(selected.removed.length, 46);
  assert.ok(selected.removed.find(entry => entry.characterId === 36)!.taxonIndices.includes(0));
  const key = buildKey(matrix, selected);
  assert.equal(key.terminalCount, 24);
  assert.equal(key.resolvedTaxonCount, 24);
  assert.deepEqual(key.unresolvedTaxaGroups, []);
  invariants(matrix, selected, key);
  const cleanTaxa = ["Austerops salamandar", "Pedinopariops vagabundus"].map(name => matrix.taxa.indexOf(name));
  const clean = filterMatrix(matrix, cleanTaxa);
  assert.equal(clean.characterIds.length, 63);
  invariants(matrix, clean, buildKey(matrix, clean));
  assert.equal(matrix.rows[0]![36], "(0 1)");
});

test("uncertain cells act like missing values for keys without changing the source", () => {
  const matrix = synthetic([["{0 1}", "0"], ["1", "{01}"], ["0", "1"], ["1", "0"]]);
  matrix.missingSymbol = "X";
  const original = matrix.rows.map(row => [...row]);
  const full = filterMatrix(matrix, [0, 1, 2, 3]);
  assert.deepEqual(full.removed, [
    { characterId: 0, taxonIndices: [0] },
    { characterId: 1, taxonIndices: [1] },
  ]);
  const missing = { ...matrix, rows: matrix.rows.map(row => row.map(state => state.startsWith("{") ? "X" : state)) };
  assert.deepEqual(full, filterMatrix(missing, [0, 1, 2, 3]));
  assert.deepEqual(buildKey(matrix, full), buildKey(missing, full));
  assert.deepEqual(buildKey(matrix, full).unresolvedTaxaGroups, [[0, 1, 2, 3]]);
  assert.deepEqual(filterMatrix(matrix, [0, 2, 3]).characterIds, [1]);
  const clean = filterMatrix(matrix, [2, 3]);
  assert.deepEqual(clean.characterIds, [0, 1]);
  const key = buildKey(matrix, clean);
  assert.equal(key.resolvedTaxonCount, 2);
  invariants(matrix, clean, key);
  assert.throws(() => buildKey(matrix, full, [0]), /Required character is unavailable/);
  assert.deepEqual(filterMatrix(matrix, [0, 1, 2, 3]), full);
  assert.deepEqual(matrix.rows, original);
});

test("R05–R07: complete taxa roots use first tied ID, required feature 7, and a single unnumbered terminal", () => {
  const selection = filterMatrix(dataset, completePair);
  const normal = buildKey(dataset, selection);
  const required = buildKey(dataset, selection, [6, 0]);
  assert.deepEqual(normal.rows.map(row => [row.stepId, row.branch, row.characterId, row.state, row.target]), [
    [1, "a", 0, 0, { kind: "taxa", taxonIndices: [1] }],
    [1, "b", 0, 2, { kind: "taxa", taxonIndices: [3] }],
  ]);
  assert.deepEqual(required.rows.map(row => [row.stepId, row.branch, row.characterId, row.state, row.target]), [
    [1, "a", 6, 0, { kind: "taxa", taxonIndices: [1] }],
    [1, "b", 6, 1, { kind: "taxa", taxonIndices: [3] }],
  ]);
  invariants(dataset, selection, required);
  const single = buildKey(dataset, filterMatrix(dataset, [1]));
  assert.deepEqual(single.rows, [{ stepId: null, branch: "", characterId: null, state: null, depth: 0, target: { kind: "taxa", taxonIndices: [1] } }]);
  assert.equal(single.stepCount, 0);
  assert.equal(single.resolvedTaxonCount, 1);
});

test("S03: zero selection remains zero, no usable columns and constant rows preserve every taxon", () => {
  const zero = filterMatrix(dataset, []);
  assert.deepEqual(zero.taxonIndices, []);
  assert.throws(() => buildKey(dataset, zero), /At least one taxon/u);
  const matrix = synthetic([["?"], ["0"], ["-"]]);
  const selection = filterMatrix(matrix, [0, 1, 2]);
  assert.deepEqual(selection.characterIds, []);
  const key = buildKey(matrix, selection);
  assert.equal(key.stepCount, 0);
  assert.equal(key.terminalCount, 1);
  assert.equal(key.resolvedTaxonCount, 0);
  assert.deepEqual(key.unresolvedTaxaGroups, [[0, 1, 2]]);
  invariants(matrix, selection, key);
  const constant = synthetic([["0", "1"], ["0", "1"]], ["same", "same"]);
  assert.deepEqual(buildKey(constant, filterMatrix(constant, [0, 1])).unresolvedTaxaGroups, [[0, 1]]);
});

test("K01/K02: IG 4/4, 7/1, 2/2/2/2 chooses maximum; exact ties use original ID, not name", () => {
  const rows = Array.from({ length: 8 }, (_, index) => [index < 4 ? "0" : "1", index < 7 ? "0" : "1", String(Math.floor(index / 2))]);
  const matrix = synthetic(rows);
  const selection = filterMatrix(matrix, rows.map((_, index) => index));
  assert.equal(buildKey(matrix, selection).rows[0]!.characterId, 2);
  assert.equal(buildKey(matrix, selection, [1]).rows[0]!.characterId, 1);
  assert.equal(buildKey(matrix, selection, [0]).rows[0]!.characterId, 0);
  const tied = synthetic([["0", "0"], ["1", "1"]], ["Zulu", "Alpha"]);
  assert.equal(buildKey(tied, filterMatrix(tied, [0, 1])).rows[0]!.characterId, 0);
});

test("K03/K04/K05: constant priorities skipped, feature used independently on sibling paths", () => {
  const matrix = synthetic([["0", "0", "0"], ["0", "0", "1"], ["0", "1", "0"], ["0", "1", "1"]], ["same", "same", "same"]);
  const selection = filterMatrix(matrix, [0, 1, 2, 3]);
  const result = buildKey(matrix, selection, [0, 1, 2]);
  assert.deepEqual(result.rows.map(row => row.characterId), [1, 1, 2, 2, 2, 2]);
  assert.deepEqual(result.rows.filter(row => row.stepId === 1).map(row => row.target), [{ kind: "step", stepId: 2 }, { kind: "step", stepId: 3 }]);
  invariants(matrix, selection, result);
  const duplicateVectors = synthetic([["0", "0"], ["0", "0"], ["1", "1"]], ["same", "same"]);
  const duplicateKey = buildKey(duplicateVectors, filterMatrix(duplicateVectors, [0, 1, 2]));
  assert.deepEqual(duplicateKey.unresolvedTaxaGroups, [[0, 1]]);
});

test("K05: iterative construction supports deep priority paths and numeric step ordering", () => {
  const depth = 180;
  const matrix = synthetic(Array.from({ length: depth + 1 }, (_, taxon) => Array.from({ length: depth }, (_, character) => taxon === character ? "1" : "0")));
  const selection = filterMatrix(matrix, matrix.taxa.map((_, index) => index));
  const key = buildKey(matrix, selection, selection.characterIds);
  assert.equal(key.stepCount, depth);
  assert.equal(Math.max(...key.rows.map(row => row.depth)), depth - 1);
  assert.equal(key.terminalCount, depth + 1);
  assert.equal(key.rows[18]!.stepId, 10);
  invariants(matrix, selection, key);
});

test("invalid indices, duplicates, stale selection and invalid priorities throw explicit errors", () => {
  for (const index of [-1, 29, 0.5, NaN, Infinity]) assert.throws(() => filterMatrix(dataset, [index]), /Invalid taxon index/u);
  assert.throws(() => filterMatrix(dataset, [1, 1]), /Duplicate taxon index/u);
  const selection = filterMatrix(dataset, all);
  assert.throws(() => buildKey(dataset, selection, [4]), /unavailable/u);
  assert.throws(() => buildKey(dataset, selection, [6, 6]), /Duplicate required character/u);
  assert.throws(() => buildKey(dataset, selection, [-1]), /unavailable/u);
  assert.throws(() => buildKey(dataset, { ...selection, characterIds: [0] }), /stale or invalid/u);
});

test("async generator returns the identical result while allowing repeated timer turns", async () => {
  const matrix = synthetic(Array.from({ length: 1000 }, (_, taxon) => Array.from({ length: 200 }, (_, character) => String(Math.floor(taxon / 10 ** (character % 3)) % 10))));
  const selection = filterMatrix(matrix, matrix.taxa.map((_, index) => index));
  let timerTurns = 0;
  const timer = setInterval(() => { timerTurns++; }, 0);
  try {
    const actual = await buildKeyAsync(matrix, selection, [2, 0]);
    assert.deepEqual(actual, buildKey(matrix, selection, [2, 0]));
    assert.ok(timerTurns > 1, `Expected periodic yielding, got ${timerTurns} timer turns`);
    invariants(matrix, selection, actual);
    assert.deepEqual(await buildKeyAsync(dataset, filterMatrix(dataset, completePair), [6, 0]), buildKey(dataset, filterMatrix(dataset, completePair), [6, 0]));
  } finally { clearInterval(timer); }
});
