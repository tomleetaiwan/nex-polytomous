import type { KeyResult, KeyRow, NexusMatrix, Selection } from "./types.ts";
import { isPolymorphicState, isUncertainState } from "./nexus.ts";

export function filterMatrix(matrix: NexusMatrix, taxonIndices: readonly number[]): Selection {
  const unique = new Set<number>();
  for (const index of taxonIndices) {
    if (!Number.isInteger(index) || index < 0 || index >= matrix.taxa.length) throw new Error(`Invalid taxon index: ${index}`);
    if (unique.has(index)) throw new Error(`Duplicate taxon index: ${index}`);
    unique.add(index);
  }
  const selected = [...unique].sort((a, b) => a - b);
  const characterIds: number[] = [], constantIds: number[] = [];
  const removed: { characterId: number; taxonIndices: number[] }[] = [];
  for (const character of matrix.characters) {
    const excluded = selected.filter(index => {
      const state = matrix.rows[index]![character.id]!;
      return state === matrix.missingSymbol || state === matrix.gapSymbol || isPolymorphicState(state) || isUncertainState(state);
    });
    if (excluded.length) removed.push({ characterId: character.id, taxonIndices: excluded });
    else {
      characterIds.push(character.id);
      if (new Set(selected.map(index => matrix.rows[index]![character.id])).size <= 1) constantIds.push(character.id);
    }
  }
  return { taxonIndices: selected, characterIds, removed, constantIds };
}

interface Work {
  taxa: readonly number[];
  candidates: readonly number[];
  depth: number;
  parent?: KeyRow;
}

function* generateKey(matrix: NexusMatrix, selection: Selection, requiredCharacterIds: readonly number[]): Generator<void, KeyResult> {
  if (!selection.taxonIndices.length) throw new Error("At least one taxon must be selected.");
  const canonical = filterMatrix(matrix, selection.taxonIndices);
  if (canonical.characterIds.length !== selection.characterIds.length || canonical.characterIds.some((id, index) => id !== selection.characterIds[index])) throw new Error("Selection has stale or invalid character IDs.");
  const available = new Set(canonical.characterIds);
  const priorities = new Set<number>();
  for (const id of requiredCharacterIds) {
    if (!Number.isInteger(id) || !available.has(id)) throw new Error(`Required character is unavailable: ${id}`);
    if (priorities.has(id)) throw new Error(`Duplicate required character: ${id}`);
    priorities.add(id);
  }
  const rows: KeyRow[] = [];
  const unresolvedTaxaGroups: number[][] = [];
  let stepCount = 0, terminalCount = 0, resolvedTaxonCount = 0, operations = 0;
  const work: Work[] = [{ taxa: canonical.taxonIndices, candidates: canonical.characterIds, depth: 0 }];
  while (work.length) {
    const node = work.pop()!;
    let chosen: number | undefined, chosenGain = -Infinity;
    let chosenGroups: Map<number, number[]> | undefined;
    const branchingIds: number[] = [];
    if (node.taxa.length > 1) {
      let priorityRank = Infinity;
      for (const id of node.candidates) {
        const groups = new Map<number, number[]>();
        for (const taxon of node.taxa) {
          const state = Number(matrix.rows[taxon]![id]);
          const group = groups.get(state);
          if (group) group.push(taxon); else groups.set(state, [taxon]);
          if (++operations % 8192 === 0) yield;
        }
        if (groups.size < 2) continue;
        branchingIds.push(id);
        const rank = requiredCharacterIds.indexOf(id);
        let remainder = 0;
        for (const state of [...groups.keys()].sort((a, b) => a - b)) {
          const size = groups.get(state)!.length;
          remainder += size / node.taxa.length * Math.log2(size);
        }
        const gain = Math.log2(node.taxa.length) - remainder;
        if (rank >= 0) {
          if (rank < priorityRank) {
            chosen = id; chosenGain = gain; chosenGroups = groups; priorityRank = rank;
          }
        } else if (priorityRank === Infinity && (gain > chosenGain || (gain === chosenGain && (chosen === undefined || id < chosen)))) {
          chosen = id; chosenGain = gain; chosenGroups = groups;
        }
      }
    }
    if (chosen === undefined || !chosenGroups) {
      const target = { kind: "taxa" as const, taxonIndices: [...node.taxa] };
      if (node.parent) node.parent.target = target;
      else rows.push({ stepId: null, branch: "", characterId: null, state: null, depth: 0, target });
      terminalCount++;
      if (node.taxa.length === 1) resolvedTaxonCount++; else unresolvedTaxaGroups.push([...node.taxa]);
      continue;
    }
    const stepId = ++stepCount;
    if (node.parent) node.parent.target = { kind: "step", stepId };
    const candidates = branchingIds.filter(id => id !== chosen);
    const children: Work[] = [];
    let branch = 0;
    for (const state of [...chosenGroups.keys()].sort((a, b) => a - b)) {
      const taxa = chosenGroups.get(state)!;
      const row: KeyRow = {
        stepId, branch: String.fromCharCode(97 + branch++), characterId: chosen, state, depth: node.depth,
        target: { kind: "taxa", taxonIndices: taxa },
      };
      rows.push(row);
      children.push({ taxa, candidates, depth: node.depth + 1, parent: row });
    }
    for (let i = children.length - 1; i >= 0; i--) work.push(children[i]!);
    if (++operations % 8192 === 0) yield;
  }
  rows.sort((a, b) => (a.stepId ?? 0) - (b.stepId ?? 0) || a.branch.localeCompare(b.branch));
  return { rows, stepCount, terminalCount, resolvedTaxonCount, unresolvedTaxaGroups };
}

export function buildKey(matrix: NexusMatrix, selection: Selection, requiredCharacterIds: readonly number[] = []): KeyResult {
  const generator = generateKey(matrix, selection, requiredCharacterIds);
  let next = generator.next();
  while (!next.done) next = generator.next();
  return next.value;
}

export async function buildKeyAsync(matrix: NexusMatrix, selection: Selection, requiredCharacterIds: readonly number[] = []): Promise<KeyResult> {
  const generator = generateKey(matrix, selection, requiredCharacterIds);
  // Always allow the caller's busy state to paint, including small matrices.
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  let next = generator.next();
  while (!next.done) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    next = generator.next();
  }
  return next.value;
}
