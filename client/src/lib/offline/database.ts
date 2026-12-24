import type { Change, Word } from "shared";

/** The things for reading offline, on this device. Each user has their own. */

export interface SavedCollection {
  id: string;
  title: string;
  sourceLanguageId: number;
  targetLanguageId: number;
  sourceLanguage: { id: number; code: string; name: string };
  targetLanguage: { id: number; code: string; name: string };
  _count: { lessons: number };
  createdAt: string;
  updatedAt: string;
}

export interface SavedLesson {
  id: string;
  collectionId: string;
  title: string;
  position: number;
  audioUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedDictionary {
  languageId: number;
  label: string;
  urlTemplate: string;
}

export interface Library {
  /** When this was the state of the server, by its clock */
  now: string;
  collections: SavedCollection[];
  lessons: SavedLesson[];
  dictionaries: SavedDictionary[];
}

export interface SavedText {
  id: string;
  textContent: string;
  updatedAt: string;
}

export interface SavedProgress {
  lessonId: string;
  currentPage: number;
  position: number | null;
  openedAt: string;
}

export interface UnsentChange {
  /** Changes are sent in this order */
  order: number;
  id: string;
  change: Change;
}

interface Stores {
  library: Library;
  texts: SavedText;
  progress: SavedProgress;
  words: Word;
  changes: UnsentChange;
}

const KEY_PATHS: Record<keyof Stores, string | string[] | undefined> = {
  library: undefined,
  texts: "id",
  progress: "lessonId",
  words: ["languageId", "term"],
  changes: ["order", "id"],
};

const databaseName = (username: string) => `flute-${username}`;

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** One store, in a transaction */
class Table<T> {
  constructor(private store: IDBObjectStore) {}
  get = (key: IDBValidKey): Promise<T | undefined> => result(this.store.get(key));
  all = (range?: IDBKeyRange): Promise<T[]> => result(this.store.getAll(range));
  keys = (): Promise<IDBValidKey[]> => result(this.store.getAllKeys());
  put = (value: T, key?: IDBValidKey) => void this.store.put(value, key);
  delete = (key: IDBValidKey) => void this.store.delete(key);
}

type Tables<K extends keyof Stores> = { [P in K]: Table<Stores[P]> };

export class OfflineDatabase {
  private constructor(private db: IDBDatabase) {
    // Logging out in another tab deletes it
    db.onversionchange = () => db.close();
  }

  static async open(username: string): Promise<OfflineDatabase> {
    const request = indexedDB.open(databaseName(username), 1);
    request.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(KEY_PATHS))
        request.result.createObjectStore(name, { keyPath });
    };
    return new OfflineDatabase(await result(request));
  }

  static async remove(username: string): Promise<void> {
    await result(indexedDB.deleteDatabase(databaseName(username)));
  }

  /**
   * Read or change some stores, all or nothing. `run` may only wait for these
   * stores: the transaction ends when it waits for anything else.
   */
  private async run<K extends keyof Stores, T>(
    mode: IDBTransactionMode,
    names: K[],
    run: (tables: Tables<K>) => T | Promise<T>,
  ): Promise<T> {
    const transaction = this.db.transaction(names, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    // In case `run` fails first
    done.catch(() => {});
    const tables = Object.fromEntries(
      names.map((name) => [name, new Table(transaction.objectStore(name))]),
    ) as unknown as Tables<K>;
    try {
      const value = await run(tables);
      await done;
      return value;
    } catch (err) {
      try {
        transaction.abort();
      } catch {
        // It has ended already
      }
      throw err;
    }
  }

  read<K extends keyof Stores, T>(names: K[], run: (tables: Tables<K>) => T | Promise<T>) {
    return this.run("readonly", names, run);
  }

  write<K extends keyof Stores, T>(names: K[], run: (tables: Tables<K>) => T | Promise<T>) {
    return this.run("readwrite", names, run);
  }

  close() {
    this.db.close();
  }
}

/** All words in a language */
export const inLanguage = (languageId: number) =>
  // Arrays come after all text
  IDBKeyRange.bound([languageId], [languageId, []]);
