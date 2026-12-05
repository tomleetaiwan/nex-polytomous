export type Locale = "zh-Hant" | "en";
export type Theme = "light" | "dark";
export type OutputFormat = "html-table" | "indented" | "table";

export interface Character {
  id: number;
  name: string;
  stateLabels: ReadonlyMap<number, string>;
}

export interface Diagnostic {
  severity: "error" | "warning";
  code: string;
  message: string;
  line?: number;
  column?: number;
}

export interface NexusMatrix {
  taxa: readonly string[];
  characters: readonly Character[];
  rows: readonly (readonly string[])[];
  symbols: readonly string[];
  missingSymbol: string;
  gapSymbol: string;
  diagnostics: readonly Diagnostic[];
}

export type KeyTarget =
  | { kind: "step"; stepId: number }
  | { kind: "taxa"; taxonIndices: readonly number[] };

export interface KeyRow {
  stepId: number | null;
  branch: string;
  characterId: number | null;
  state: number | null;
  depth: number;
  target: KeyTarget;
}

export interface Selection {
  taxonIndices: readonly number[];
  characterIds: readonly number[];
  removed: readonly { characterId: number; taxonIndices: readonly number[] }[];
  constantIds: readonly number[];
}

export interface KeyResult {
  rows: readonly KeyRow[];
  stepCount: number;
  terminalCount: number;
  resolvedTaxonCount: number;
  unresolvedTaxaGroups: readonly (readonly number[])[];
}

export interface RenderOptions {
  format: OutputFormat;
  locale: Locale;
  includeNotes: boolean;
  theme: Theme;
  stylesheet: string;
}
