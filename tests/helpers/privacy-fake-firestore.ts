import type { ReadCollection, ReadDocument, ReadFirestore, ReadQuery, ReadSnapshot } from "../../lib/privacy/export.ts";

type Data = Record<string, unknown>;
const writeMethods = ["set", "update", "create", "delete", "batch", "runTransaction", "bulkWriter", "recursiveDelete", "add"] as const;

/** A map-backed fake, including missing parents and adversarial query results. */
export class PrivacyFakeFirestore implements ReadFirestore {
  readonly documents: Map<string, Data>;
  readonly writes: { method: string; path: string }[] = [];
  readonly queryCalls: { path: string; field: string; op: string; value: unknown }[] = [];
  ignoreWhere = false;
  constructor(entries: Iterable<readonly [string, Data]> = []) {
    this.documents = new Map(entries);
    this.guard(this, "");
  }
  private guard<T extends object>(object: T, path: string): T {
    for (const method of writeMethods) Object.defineProperty(object, method, {
      value: (..._args: unknown[]) => {
        this.writes.push({ method, path });
        throw new Error(`Forbidden write: ${method}`);
      },
    });
    return object;
  }
  doc(path: string): ReadDocument {
    return this.guard({
      id: path.split("/").at(-1)!, path,
      get: async () => this.snapshot(path),
      collection: (name: string) => this.collection(`${path}/${name}`),
      listCollections: async () => {
        const names = [...new Set([...this.documents.keys()]
          .filter((key) => key.startsWith(`${path}/`))
          .map((key) => key.slice(path.length + 1).split("/")[0]))].sort();
        return names.map((name) => this.collection(`${path}/${name}`));
      },
    }, path);
  }
  private snapshot(path: string): ReadSnapshot {
    return { id: path.split("/").at(-1)!, ref: this.doc(path), exists: this.documents.has(path), data: () => this.documents.get(path) };
  }
  collection(path: string): ReadCollection {
    const matching = () => [...this.documents.keys()].filter((key) => key.startsWith(`${path}/`) && key.split("/").length === path.split("/").length + 1).sort().map((key) => this.snapshot(key));
    const query = (filters: { field: string; value: unknown }[]): ReadQuery => this.guard({
      get: async () => ({ docs: matching().filter((doc) => this.ignoreWhere || filters.every(({ field, value }) => doc.data()?.[field] === value)) }),
      where: (field: string, op: "==", value: unknown) => {
        if (op !== "==") throw new Error("Only equality queries are supported");
        this.queryCalls.push({ path, field, op, value });
        return query([...filters, { field, value }]);
      },
    }, path);
    return this.guard({
      id: path.split("/").at(-1)!, path,
      doc: (id: string) => this.doc(`${path}/${id}`),
      listDocuments: async () => [...new Set([...this.documents.keys()].filter((key) => key.startsWith(`${path}/`)).map((key) => `${path}/${key.slice(path.length + 1).split("/")[0]}`))].sort().map((key) => this.doc(key)),
      get: async () => ({ docs: matching() }),
      where: (field: string, op: "==", value: unknown) => query([]).where(field, op, value),
    }, path);
  }
}
