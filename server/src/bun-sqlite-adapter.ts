import { Database, type SQLQueryBindings } from "bun:sqlite";
import {
  ColumnTypeEnum,
  DriverAdapterError,
  type ArgType,
  type ColumnType,
  type IsolationLevel,
  type MappedError,
  type ResultValue,
  type SqlDriverAdapter,
  type SqlDriverAdapterFactory,
  type SqlQuery,
  type SqlQueryable,
  type SqlResultSet,
  type Transaction,
} from "@prisma/driver-adapter-utils";

type Value = string | number | bigint | Uint8Array | null;

/** Convert an argument from Prisma to a value that SQLite can store. */
function toSqlite(arg: unknown, { scalarType }: ArgType): SQLQueryBindings {
  if (typeof arg === "boolean") return arg ? 1 : 0;
  if (arg instanceof Date || (typeof arg === "string" && scalarType === "datetime")) {
    // The format of Prisma's own SQLite adapters. Dates are compared as text,
    // so all of them need the same one.
    return new Date(arg).toISOString().replace("Z", "+00:00");
  }
  if (typeof arg === "string") {
    if (scalarType === "int" || scalarType === "bigint") return BigInt(arg);
    if (scalarType === "float" || scalarType === "decimal") return Number(arg);
    if (scalarType === "bytes") return Buffer.from(arg, "base64");
  }
  return arg as SQLQueryBindings;
}

const DECLARED_TYPES: Record<string, ColumnType | undefined> = {
  INTEGER: ColumnTypeEnum.Int32,
  INT: ColumnTypeEnum.Int32,
  BIGINT: ColumnTypeEnum.Int64,
  REAL: ColumnTypeEnum.Double,
  DECIMAL: ColumnTypeEnum.Numeric,
  TEXT: ColumnTypeEnum.Text,
  DATETIME: ColumnTypeEnum.DateTime,
  BOOLEAN: ColumnTypeEnum.Boolean,
  BLOB: ColumnTypeEnum.Bytes,
  JSONB: ColumnTypeEnum.Json,
};

/** The type of a column: as declared in the table, or else that of its values. */
function columnType(declared: string | null, values: Value[]): ColumnType {
  const known = DECLARED_TYPES[declared?.toUpperCase() ?? ""];
  if (known !== undefined) return known;

  const value = values.find((v) => v !== null);
  switch (typeof value) {
    case "string":
      return ColumnTypeEnum.Text;
    case "bigint":
      return ColumnTypeEnum.Int64;
    case "number":
      return ColumnTypeEnum.UnknownNumber;
    case "object":
      return ColumnTypeEnum.Bytes;
    default:
      return ColumnTypeEnum.Int32;
  }
}

/** Convert a value from SQLite to what Prisma expects. */
function fromSqlite(value: Value, type: ColumnType): ResultValue {
  if (typeof value !== "bigint") return value;
  if (type === ColumnTypeEnum.DateTime) return new Date(Number(value)).toISOString();
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value.toString();
}

function toPrismaError(err: unknown): unknown {
  const { code, message } = (err ?? {}) as { code?: unknown; message?: unknown };
  if (typeof code !== "string" || typeof message !== "string") return err;

  // For example "UNIQUE constraint failed: words.user_id, words.term"
  const fields = message
    .split("constraint failed: ")[1]
    ?.split(", ")
    .map((field) => field.split(".").pop()!);
  const constraint = fields && { fields };

  const mapped = ((): MappedError | null => {
    switch (code) {
      case "SQLITE_BUSY":
        return { kind: "SocketTimeout" };
      case "SQLITE_CONSTRAINT_UNIQUE":
      case "SQLITE_CONSTRAINT_PRIMARYKEY":
        return { kind: "UniqueConstraintViolation", constraint };
      case "SQLITE_CONSTRAINT_NOTNULL":
        return { kind: "NullConstraintViolation", constraint };
      case "SQLITE_CONSTRAINT_FOREIGNKEY":
        return { kind: "ForeignKeyConstraintViolation", constraint: { foreignKey: {} } };
    }
    if (message.startsWith("no such table: ")) {
      return { kind: "TableDoesNotExist", table: message.split(": ")[1] };
    }
    if (message.startsWith("no such column: ")) {
      return { kind: "ColumnNotFound", column: message.split(": ")[1] };
    }
    return null;
  })();
  if (!mapped) return err;
  return new DriverAdapterError({ ...mapped, originalCode: code, originalMessage: message });
}

class Connection implements SqlQueryable {
  readonly provider = "sqlite";
  readonly adapterName = "bun-sqlite";

  constructor(protected readonly db: Database) {}

  async queryRaw({ sql, args, argTypes }: SqlQuery): Promise<SqlResultSet> {
    try {
      using statement = this.db.prepare(sql);
      const rows = statement.values(
        ...args.map((arg, i) => toSqlite(arg, argTypes[i])),
      ) as Value[][];
      const columnTypes = statement.declaredTypes.map((declared, i) =>
        columnType(declared, rows.map((row) => row[i])),
      );
      return {
        columnNames: statement.columnNames,
        columnTypes,
        rows: rows.map((row) => row.map((value, i) => fromSqlite(value, columnTypes[i]))),
      };
    } catch (err) {
      throw toPrismaError(err);
    }
  }

  async executeRaw({ sql, args, argTypes }: SqlQuery): Promise<number> {
    try {
      using statement = this.db.prepare(sql);
      return statement.run(...args.map((arg, i) => toSqlite(arg, argTypes[i]))).changes;
    } catch (err) {
      throw toPrismaError(err);
    }
  }
}

class OpenTransaction extends Connection implements Transaction {
  // Prisma sends COMMIT and ROLLBACK itself, before calling the methods below
  readonly options = { usePhantomQuery: false };

  constructor(
    db: Database,
    private readonly close: () => void,
  ) {
    super(db);
  }

  async commit(): Promise<void> {
    this.close();
  }

  async rollback(): Promise<void> {
    this.close();
  }

  async createSavepoint(name: string): Promise<void> {
    this.db.run(`SAVEPOINT ${name}`);
  }

  async rollbackToSavepoint(name: string): Promise<void> {
    this.db.run(`ROLLBACK TO ${name}`);
  }

  async releaseSavepoint(name: string): Promise<void> {
    this.db.run(`RELEASE SAVEPOINT ${name}`);
  }
}

/**
 * Everything shares one connection. Without care, a query from another request
 * would run inside an open transaction, and be undone with it if it rolls back.
 * So queries outside the transaction wait until it is closed.
 *
 * For the same reason, only use `tx` inside `prisma.$transaction(async (tx) => …)`:
 * a query on `prisma` itself would wait for the transaction that is waiting for it.
 */
class MainConnection extends Connection implements SqlDriverAdapter {
  private openTransaction: Promise<void> | null = null;

  async queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    while (this.openTransaction) await this.openTransaction;
    return super.queryRaw(query);
  }

  async executeRaw(query: SqlQuery): Promise<number> {
    while (this.openTransaction) await this.openTransaction;
    return super.executeRaw(query);
  }

  async executeScript(script: string): Promise<void> {
    while (this.openTransaction) await this.openTransaction;
    try {
      this.db.run(script);
    } catch (err) {
      throw toPrismaError(err);
    }
  }

  async startTransaction(isolationLevel?: IsolationLevel): Promise<Transaction> {
    if (isolationLevel && isolationLevel !== "SERIALIZABLE") {
      throw new DriverAdapterError({ kind: "InvalidIsolationLevel", level: isolationLevel });
    }
    while (this.openTransaction) await this.openTransaction;
    try {
      this.db.run("BEGIN");
    } catch (err) {
      throw toPrismaError(err);
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    this.openTransaction = promise;
    return new OpenTransaction(this.db, () => {
      if (this.openTransaction === promise) this.openTransaction = null;
      resolve();
    });
  }

  async dispose(): Promise<void> {
    this.db.close();
  }
}

/** Lets Prisma use Bun's built-in SQLite. */
export class BunSqliteAdapter implements SqlDriverAdapterFactory {
  readonly provider = "sqlite";
  readonly adapterName = "bun-sqlite";

  constructor(private readonly file: string) {}

  async connect(): Promise<SqlDriverAdapter> {
    // Integers are read as bigints, because large ones don't fit in a number
    const db = new Database(this.file, { create: true, safeIntegers: true });
    // Bun leaves both of these off: wait when another process is writing, and
    // check foreign keys, which also deletes the lessons of a deleted collection
    db.run("PRAGMA busy_timeout = 5000");
    db.run("PRAGMA foreign_keys = ON");
    // Lets other processes, such as backups, read while the server writes
    db.run("PRAGMA journal_mode = WAL");
    // Much faster writes. A power cut can lose the last changes, but can't damage
    // the database
    db.run("PRAGMA synchronous = NORMAL");
    return new MainConnection(db);
  }
}
