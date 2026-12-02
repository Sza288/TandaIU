import { isEmulatorMode, type WorkerEnv } from '../env.js';
import { ApiError } from '../errors.js';
import { getGoogleAccessToken } from '../google/oauth.js';
import {
  decodeFirestoreFields,
  encodeFirestoreFields,
  encodeFirestoreValue,
  type FirestoreRestValue,
} from './codec.js';

export type FirestoreData = Record<string, unknown>;

export type FirestoreDocSnapshot = {
  id: string;
  path: string;
  exists: boolean;
  data: FirestoreData | null;
};

export type QueryFilterOp = '==' | 'in' | '<=' | '<' | '>=' | '>';

export type QueryFilter = {
  field: string;
  op: QueryFilterOp;
  value: unknown;
};

export type WritePrecondition = {
  exists?: boolean;
};

export type FirestoreWriteOp =
  | {
    kind: 'set';
    path: string;
    data: FirestoreData;
    merge?: boolean;
    precondition?: WritePrecondition;
  }
  | {
    kind: 'update';
    path: string;
    data: FirestoreData;
  }
  | {
    kind: 'delete';
    path: string;
  };

export interface FirestoreTransactionClient {
  get(path: string): Promise<FirestoreDocSnapshot>;
  query(collectionId: string, filters: QueryFilter[], limit?: number): Promise<FirestoreDocSnapshot[]>;
  set(path: string, data: FirestoreData, options?: { merge?: boolean; createOnly?: boolean }): void;
  update(path: string, data: FirestoreData): void;
  delete(path: string): void;
}

export interface FirestoreClient {
  getDoc(path: string): Promise<FirestoreDocSnapshot>;
  query(collectionId: string, filters: QueryFilter[], limit?: number): Promise<FirestoreDocSnapshot[]>;
  setDoc(path: string, data: FirestoreData, options?: { merge?: boolean; createOnly?: boolean }): Promise<void>;
  updateDoc(path: string, data: FirestoreData): Promise<void>;
  deleteDoc(path: string): Promise<void>;
  commitBatch(writes: FirestoreWriteOp[]): Promise<void>;
  runTransaction<T>(fn: (tx: FirestoreTransactionClient) => Promise<T>): Promise<T>;
}

type RestDocument = {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
};

type RestWrite = {
  update?: {
    name: string;
    fields: Record<string, FirestoreRestValue>;
  };
  updateMask?: {
    fieldPaths: string[];
  };
  delete?: string;
  currentDocument?: {
    exists: boolean;
  };
};

function mapQueryOp(op: QueryFilterOp): string {
  switch (op) {
    case '==':
      return 'EQUAL';
    case 'in':
      return 'IN';
    case '<=':
      return 'LESS_THAN_OR_EQUAL';
    case '<':
      return 'LESS_THAN';
    case '>=':
      return 'GREATER_THAN_OR_EQUAL';
    case '>':
      return 'GREATER_THAN';
  }
}

function buildStructuredQuery(
  collectionId: string,
  filters: QueryFilter[],
  limit?: number,
): Record<string, unknown> {
  const query: Record<string, unknown> = {
    from: [{ collectionId }],
  };

  if (filters.length === 1) {
    const f = filters[0];
    query.where = {
      fieldFilter: {
        field: { fieldPath: f.field },
        op: mapQueryOp(f.op),
        value: encodeFirestoreValue(f.value),
      },
    };
  } else if (filters.length > 1) {
    query.where = {
      compositeFilter: {
        op: 'AND',
        filters: filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field },
            op: mapQueryOp(f.op),
            value: encodeFirestoreValue(f.value),
          },
        })),
      },
    };
  }

  if (typeof limit === 'number' && limit > 0) {
    query.limit = limit;
  }

  return query;
}

function docIdFromPath(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '');
  const parts = clean.split('/');
  return parts[parts.length - 1] ?? '';
}

function relativePathFromDocName(docName: string, documentsPrefix: string): string {
  if (docName.startsWith(`${documentsPrefix}/`)) {
    return docName.slice(documentsPrefix.length + 1);
  }
  const marker = '/documents/';
  const index = docName.indexOf(marker);
  return index >= 0 ? docName.slice(index + marker.length) : docName;
}

function mergeWritesForCommit(writes: FirestoreWriteOp[]): FirestoreWriteOp[] {
  const orderedPaths: string[] = [];
  const byPath = new Map<string, FirestoreWriteOp>();

  for (const write of writes) {
    const existing = byPath.get(write.path);
    if (!existing) {
      orderedPaths.push(write.path);
      byPath.set(write.path, write);
      continue;
    }

    if (write.kind === 'delete') {
      byPath.set(write.path, write);
      continue;
    }

    if (existing.kind === 'delete') {
      byPath.set(write.path, write);
      continue;
    }

    if (write.kind === 'update') {
      if (existing.kind === 'update') {
        byPath.set(write.path, {
          kind: 'update',
          path: write.path,
          data: { ...existing.data, ...write.data },
        });
      } else {
        byPath.set(write.path, {
          kind: 'set',
          path: write.path,
          data: { ...existing.data, ...write.data },
          merge: existing.merge,
          precondition: existing.precondition,
        });
      }
      continue;
    }

    // write.kind === 'set'
    if (write.merge && (existing.kind === 'set' || existing.kind === 'update')) {
      byPath.set(write.path, {
        kind: existing.kind,
        path: write.path,
        data: { ...existing.data, ...write.data },
        ...(existing.kind === 'set'
          ? { merge: existing.merge, precondition: existing.precondition }
          : {}),
      } as FirestoreWriteOp);
    } else {
      byPath.set(write.path, write);
    }
  }

  return orderedPaths.map((path) => byPath.get(path)!);
}

function toRestWrite(write: FirestoreWriteOp, documentsResourceName: string): RestWrite {
  const fullName = `${documentsResourceName}/${write.path.replace(/^\/+/, '')}`;
  if (write.kind === 'delete') {
    return { delete: fullName };
  }
  const fields = encodeFirestoreFields(write.data);
  if (write.kind === 'update') {
    return {
      update: { name: fullName, fields },
      updateMask: { fieldPaths: Object.keys(fields) },
      currentDocument: { exists: true },
    };
  }
  const restWrite: RestWrite = {
    update: { name: fullName, fields },
  };
  if (write.merge) {
    restWrite.updateMask = { fieldPaths: Object.keys(fields) };
  }
  if (write.precondition?.exists !== undefined) {
    restWrite.currentDocument = { exists: write.precondition.exists };
  }
  return restWrite;
}

export function createFirestoreRestClient(
  env: WorkerEnv,
  options: { fetchImpl?: typeof fetch } = {},
): FirestoreClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const projectId = env.FIREBASE_PROJECT_ID.trim();
  const emulator = isEmulatorMode(env);
  const documentsResourceName = `projects/${projectId}/databases/(default)/documents`;
  const apiOrigin = emulator
    ? `http://${(env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').trim()}`
    : 'https://firestore.googleapis.com';
  const baseUrl = `${apiOrigin}/v1/${documentsResourceName}`;

  async function authHeaders(): Promise<Record<string, string>> {
    if (emulator) {
      return {
        Authorization: 'Bearer owner',
        'Content-Type': 'application/json',
      };
    }
    const token = await getGoogleAccessToken(
      {
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY,
      },
      { fetchImpl },
    );
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  async function requestJson<T>(url: string, init: RequestInit): Promise<{ status: number; body: T }> {
    let response: Response;
    try {
      response = await fetchImpl(url, init);
    } catch {
      throw new ApiError('unavailable', 'Firestore tidak dapat dihubungi.');
    }
    const text = await response.text();
    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }
    return { status: response.status, body: parsed as T };
  }

  function assertOk(status: number, body: unknown, context: string): void {
    if (status >= 200 && status < 300) return;
    if (status === 409) {
      throw new ApiError('already-exists', `Konflik transaksi Firestore (${context}).`);
    }
    if (status === 412) {
      throw new ApiError('failed-precondition', `Prasyarat Firestore tidak terpenuhi (${context}).`);
    }
    if (status === 403 || status === 401) {
      throw new ApiError('permission-denied', `Akses Firestore ditolak (${context}).`);
    }
    const detail = typeof body === 'object' && body !== null && 'error' in body
      ? JSON.stringify((body as { error?: unknown }).error).slice(0, 200)
      : `HTTP ${status}`;
    throw new ApiError('unavailable', `Operasi Firestore gagal (${context}): ${detail}`);
  }

  async function getDocInternal(path: string, transaction?: string): Promise<FirestoreDocSnapshot> {
    const cleanPath = path.replace(/^\/+/, '');
    if (transaction) {
      // Gunakan POST :batchGet dengan transaction di JSON body agar kompatibel
      // penuh dengan Production Cloud Firestore sekaligus Firebase Firestore Emulator
      // (Firestore Emulator REST menolak query param ?transaction= sebagai BYTE_STRING).
      const fullName = `${documentsResourceName}/${cleanPath}`;
      const { status, body } = await requestJson<{ found?: RestDocument; missing?: string }[]>(
        `${baseUrl}:batchGet`,
        {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({
            documents: [fullName],
            transaction,
          }),
        },
      );
      assertOk(status, body, `batchGet ${cleanPath}`);
      const first = Array.isArray(body) ? body[0] : undefined;
      if (!first?.found) {
        return { id: docIdFromPath(cleanPath), path: cleanPath, exists: false, data: null };
      }
      return {
        id: docIdFromPath(cleanPath),
        path: cleanPath,
        exists: true,
        data: decodeFirestoreFields(first.found.fields),
      };
    }

    const { status, body } = await requestJson<RestDocument>(`${baseUrl}/${cleanPath}`, {
      method: 'GET',
      headers: await authHeaders(),
    });
    if (status === 404) {
      return { id: docIdFromPath(cleanPath), path: cleanPath, exists: false, data: null };
    }
    assertOk(status, body, `get ${cleanPath}`);
    return {
      id: docIdFromPath(cleanPath),
      path: cleanPath,
      exists: true,
      data: decodeFirestoreFields(body.fields),
    };
  }

  async function queryInternal(
    collectionId: string,
    filters: QueryFilter[],
    limit?: number,
    transaction?: string,
  ): Promise<FirestoreDocSnapshot[]> {
    const payload: Record<string, unknown> = {
      structuredQuery: buildStructuredQuery(collectionId, filters, limit),
    };
    if (transaction) {
      payload.transaction = transaction;
    }
    const { status, body } = await requestJson<{ document?: RestDocument }[]>(
      `${baseUrl}:runQuery`,
      {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(payload),
      },
    );
    assertOk(status, body, `query ${collectionId}`);
    if (!Array.isArray(body)) return [];
    const docs: FirestoreDocSnapshot[] = [];
    for (const row of body) {
      if (!row.document?.name) continue;
      const relPath = relativePathFromDocName(row.document.name, documentsResourceName);
      docs.push({
        id: docIdFromPath(relPath),
        path: relPath,
        exists: true,
        data: decodeFirestoreFields(row.document.fields),
      });
    }
    return docs;
  }

  async function commitInternal(writes: FirestoreWriteOp[], transaction?: string): Promise<void> {
    const merged = mergeWritesForCommit(writes);
    const payload: Record<string, unknown> = {
      writes: merged.map((write) => toRestWrite(write, documentsResourceName)),
    };
    if (transaction) {
      payload.transaction = transaction;
    }
    const { status, body } = await requestJson<Record<string, unknown>>(
      `${baseUrl}:commit`,
      {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(payload),
      },
    );
    assertOk(status, body, transaction ? 'transaction commit' : 'batch commit');
  }

  async function rollbackInternal(transaction: string): Promise<void> {
    try {
      await requestJson(`${baseUrl}:rollback`, {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ transaction }),
      });
    } catch {
      // Best-effort rollback
    }
  }

  return {
    getDoc(path) {
      return getDocInternal(path);
    },

    query(collectionId, filters, limit) {
      return queryInternal(collectionId, filters, limit);
    },

    async setDoc(path, data, options) {
      await commitInternal([
        {
          kind: 'set',
          path: path.replace(/^\/+/, ''),
          data,
          merge: options?.merge,
          ...(options?.createOnly ? { precondition: { exists: false } } : {}),
        },
      ]);
    },

    async updateDoc(path, data) {
      await commitInternal([
        {
          kind: 'update',
          path: path.replace(/^\/+/, ''),
          data,
        },
      ]);
    },

    async deleteDoc(path) {
      await commitInternal([{ kind: 'delete', path: path.replace(/^\/+/, '') }]);
    },

    async commitBatch(writes) {
      if (writes.length === 0) return;
      await commitInternal(writes);
    },

    async runTransaction<T>(fn: (tx: FirestoreTransactionClient) => Promise<T>): Promise<T> {
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const begin = await requestJson<{ transaction?: string }>(
          `${baseUrl}:beginTransaction`,
          {
            method: 'POST',
            headers: await authHeaders(),
            body: JSON.stringify({ options: { readWrite: {} } }),
          },
        );
        assertOk(begin.status, begin.body, 'beginTransaction');
        const txToken = begin.body.transaction;
        if (!txToken) {
          throw new ApiError('unavailable', 'Firestore tidak mengembalikan token transaksi.');
        }

        const pendingWrites: FirestoreWriteOp[] = [];
        const txClient: FirestoreTransactionClient = {
          get: (path) => getDocInternal(path, txToken),
          query: (collectionId, filters, limit) =>
            queryInternal(collectionId, filters, limit, txToken),
          set: (path, data, opts) => {
            pendingWrites.push({
              kind: 'set',
              path: path.replace(/^\/+/, ''),
              data,
              merge: opts?.merge,
              ...(opts?.createOnly ? { precondition: { exists: false } } : {}),
            });
          },
          update: (path, data) => {
            pendingWrites.push({
              kind: 'update',
              path: path.replace(/^\/+/, ''),
              data,
            });
          },
          delete: (path) => {
            pendingWrites.push({ kind: 'delete', path: path.replace(/^\/+/, '') });
          },
        };

        let result: T;
        try {
          result = await fn(txClient);
        } catch (error) {
          await rollbackInternal(txToken);
          throw error;
        }

        try {
          await commitInternal(pendingWrites, txToken);
          return result;
        } catch (error) {
          if (error instanceof ApiError && error.code === 'already-exists' && attempt < maxAttempts) {
            continue;
          }
          throw error;
        }
      }
      throw new ApiError('unavailable', 'Transaksi Firestore gagal setelah beberapa percobaan.');
    },
  };
}
