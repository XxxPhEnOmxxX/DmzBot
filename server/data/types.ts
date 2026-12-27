import type { OpenedDataFile } from "./files.ts";
import type { TableFileFormat } from "./sql-text.ts";
import type {
  DataColumn,
  DataColumnStats,
  DataError,
  DataHistogram,
  DataPage,
  DataReduction,
  DataSource,
  DmzChartSpec,
} from "../../shared/data-surface.ts";

export type { DataColumn, DataColumnStats, DataError, DataHistogram, DataPage, DataReduction, DataSource, DmzChartSpec };

export class DataFailure extends Error {
  readonly error: DataError;
  constructor(error: DataError) {
    super(error.message);
    this.name = "DataFailure";
    this.error = error;
  }
}

/** `page`: bot pages' read-only queries, on their own connection so they never wait behind the bot or the panel. */
export type DataConnection = "bot" | "panel" | "page";
export type DataExtension = "httpfs" | "excel" | "azure" | "postgres" | "mysql" | "sqlite";

export interface RunOptions {
  connection: DataConnection;
  timeoutMs?: number;
  signal?: AbortSignal;
  maxRows?: number;
}

/** Where one load reads from, and so what its instance may reach (stage.ts). */
export type LoadFrom =
  | { kind: "file"; file: OpenedDataFile; /** A sqlite file's write-ahead log. */ wal?: OpenedDataFile; extensions?: DataExtension[] }
  | { kind: "folder"; roots: string[]; extensions?: DataExtension[] }
  | { kind: "url"; extensions: DataExtension[] }
  /** A file the server fetches into the stage folder, read there like a `file` source. */
  | { kind: "download"; suffix: string; save: (path: string) => Promise<void>; extensions?: DataExtension[] }
  | { kind: "database"; extensions: DataExtension[] };

/** One load at work. Security: its SQL is composed by the server alone; anything a bot or person wrote goes in as a quoted
 * literal or identifier. */
export interface DataLoader {
  /** The staged copy of a `file` source; undefined for the others. */
  readonly path?: string;
  run(sql: string, maxRows?: number): Promise<RunResult>;
  /** Creates a table in the bot's database from a relation this loader can read. */
  create(name: string, relation: string, replace: boolean): Promise<void>;
}

export interface RunResult {
  columns: DataColumn[];
  /** JSON cells: bigints and decimals as strings, dates and timestamps as text. */
  rows: Array<Array<string | number | boolean | null>>;
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
}

export interface MaterialiseResult {
  /** Fully qualified: `dmz_results.<name>`. */
  table: string;
  columns: DataColumn[];
  rowCount: number;
  elapsedMs: number;
}

export interface DescribeResult {
  rowCount: number;
  columns: DataColumn[];
}

export interface BotDatabase {
  readonly botId: string;
  run(sql: string, options: RunOptions): Promise<RunResult>;
  /** One SELECT from a bot's page, judged by page-query.ts and run read-only on the page connection; at most `maxRows`
   * rows, `truncated` when there were more. `rowCount` is the rows returned. */
  pageQuery(sql: string, params: unknown[] | Record<string, unknown> | undefined, options: { maxRows: number; timeoutMs: number; signal?: AbortSignal }): Promise<RunResult>;
  materialise(sql: string, name: string, options: RunOptions): Promise<MaterialiseResult>;
  /** Runs `work` with a loader for that source; everything it staged is gone when this settles. */
  load<T>(from: LoadFrom, options: RunOptions, work: (loader: DataLoader) => Promise<T>): Promise<T>;
  /** Writes a relation's rows to a new file at `path`, which the caller chose and checked. */
  copyTo(relation: string, path: string, format: TableFileFormat, options: RunOptions): Promise<RunResult>;
  /** A missing table is not an error. */
  dropResult(name: string, connection?: DataConnection): Promise<void>;
  page(target: string, options: { offset: number; limit: number; sort?: { column: string; direction: "asc" | "desc" }; filter?: string; filterColumn?: string; signal?: AbortSignal }): Promise<DataPage>;
  describe(target: string, options: RunOptions): Promise<DescribeResult>;
  stats(table: string, options?: { signal?: AbortSignal }): Promise<DataColumnStats>;
  histogram(table: string, column: string, options?: { bins?: number; signal?: AbortSignal }): Promise<DataHistogram>;
  listTables(): Promise<Array<{ name: string; sqlName?: string; rowCount: number; columns: DataColumn[] }>>;
  interrupt(connection: DataConnection): void;
  /** Resolves a bare or qualified identifier; `table_not_found` with candidates otherwise. */
  resolveTable(name: string, connection?: DataConnection): Promise<string>;
  close(): Promise<void>;
}

/** A bot's database a release could not close, kept open (never a second instance on its file) until it can be. */
export interface DataHeld { botId: string; why: "running" | "failed"; detail?: string }

export interface DataEngine {
  unavailable(): string | null;
  /** What a status read shows: the loaded binding's state, or, before anything has loaded it, whether its files are in
   * place. Asking never loads the binding. Files in place are confirmed by the first statement's load; files not found,
   * by a load a little later. `onInstalledChange` hears of an answer that turned out wrong either way. */
  installed(): boolean;
  onInstalledChange(listener: () => void): void;
  forBot(botId: string): Promise<BotDatabase>;
  /** Runs `work` with that database closed, refusing to open it meanwhile; false, with nothing run, when it would not
   * close. After `work` succeeds, a handle obtained before refuses for good. */
  withClosed(botId: string, work: () => Promise<void>): Promise<boolean>;
  /** Runs `work` once that database's file is closed and whole (a backup copies it); a statement that arrives meanwhile
   * waits for it, and the handles keep working. False, with nothing run, when it would not close. */
  atRest(botId: string, work: () => Promise<void>): Promise<boolean>;
  /** Deletes its database files; throws, deleting nothing, when it would not close. */
  deleteBot(botId: string): Promise<void>;
  /** Closes every bot's database, its WAL written into the file, so its files are at rest until its next statement (a
   * full backup copies them then). Returns the databases still open: a statement that did not stop, or a failed close. */
  release(): Promise<DataHeld[]>;
  closeAll(): Promise<void>;
}

/** Compiling throws DataFailure(spec_invalid) for a spec that names missing columns or mixes incompatible encodings. */
export interface CompiledChart {
  /** Selects the reduced rows; the panel binds them as dataset "table". */
  sql: string;
  vegaLite: Record<string, unknown>;
  reduction: Omit<DataReduction, "inputRows" | "outputRows">;
}

export type ChartCompiler = (spec: DmzChartSpec, columns: DataColumn[], from: string) => CompiledChart;

/** The JSON schema, no inline data, then one headless render; throws DataFailure(spec_invalid) with the validator's message. */
export type VegaLiteValidator = (spec: unknown) => Promise<Record<string, unknown>>;

export interface ChartRenderer {
  svg(vegaLite: Record<string, unknown>, rows: RunResult["rows"], columns: DataColumn[], options: { theme: "light" | "dark"; width?: number }): Promise<string>;
  png(vegaLite: Record<string, unknown>, rows: RunResult["rows"], columns: DataColumn[], options: { theme: "light" | "dark"; width?: number; scale?: number }): Promise<Buffer>;
}
