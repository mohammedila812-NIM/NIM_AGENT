/**
 * NIM Brain — Knowledge Graph DB (Phase 3)
 *
 * Persistent entity-relationship graph stored in IndexedDB.
 * Survives across browser sessions. Passively fills as the agent browses.
 *
 * Schema:
 *   nodes:  { id, label, type, attributes, seenCount, firstSeen, lastSeen }
 *   edges:  { id, fromId, toId, relation, weight, updatedAt }
 *
 * Design principles:
 *   - Pure IndexedDB wrapper (no chrome.* APIs) — works in any context
 *   - Idempotent upserts: re-inserting the same entity merges attributes
 *   - Full-text search via cursor scan (no external index needed)
 *   - Capped at 10,000 nodes to avoid unbounded storage growth
 */

const DB_NAME = 'nim-knowledge-graph';
const DB_VERSION = 1;
const MAX_NODES = 10_000;

// In-memory fallback for test runners / environments without IndexedDB or incognito
const inMemoryNodes = new Map<string, GraphNode>();
const inMemoryEdges = new Map<string, GraphEdge>();

import { shouldSkipPersistence, type PersistenceContext } from '../security/incognito';
import { redactSensitiveText } from '../security/redact';

export async function canPersistGraph(persistence?: PersistenceContext): Promise<boolean> {
  if (!isIndexedDBAvailable()) return false;
  try {
    if (await shouldSkipPersistence(persistence)) return false;
  } catch {
    // safe fallback
  }
  return true;
}

export function isIndexedDBAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

export type NodeType =
  | 'product'
  | 'person'
  | 'organization'
  | 'location'
  | 'concept'
  | 'price'
  | 'date'
  | 'stat'
  | 'source'
  | 'file'
  | 'unknown';

export interface GraphNode {
  id: string;                          // sha1-like: label + type slug
  label: string;                       // e.g. "Sony WH-1000XM5"
  type: NodeType;
  attributes: Record<string, string>;  // e.g. { price: "$349", rating: "4.8" }
  sourceUrl?: string;
  seenCount: number;
  firstSeen: number;                   // Unix ms
  lastSeen: number;
}

export interface GraphEdge {
  id: string;                          // fromId + relation + toId
  fromId: string;
  toId: string;
  relation: string;                    // e.g. "made_by", "priced_at", "found_on"
  weight: number;                      // 1 = single observation; increments on repeat
  updatedAt: number;
}

export interface GraphQueryResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  summary: string;                     // Human-readable summary for agent context
}

// ─── DB Initialization ────────────────────────────────────────────────────────

async function openDB(persistence?: PersistenceContext): Promise<IDBDatabase> {
  if (!(await canPersistGraph(persistence))) {
    return Promise.reject(new Error('IndexedDB not available'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // Nodes store
      if (!db.objectStoreNames.contains('nodes')) {
        const nodeStore = db.createObjectStore('nodes', { keyPath: 'id' });
        nodeStore.createIndex('label', 'label', { unique: false });
        nodeStore.createIndex('type', 'type', { unique: false });
        nodeStore.createIndex('lastSeen', 'lastSeen', { unique: false });
      }

      // Edges store
      if (!db.objectStoreNames.contains('edges')) {
        const edgeStore = db.createObjectStore('edges', { keyPath: 'id' });
        edgeStore.createIndex('fromId', 'fromId', { unique: false });
        edgeStore.createIndex('toId', 'toId', { unique: false });
        edgeStore.createIndex('relation', 'relation', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ─── ID Generation ────────────────────────────────────────────────────────────

/** Simple deterministic ID from label + type (no crypto API needed). */
function makeNodeId(label: string, type: NodeType): string {
  const slug = `${type}:${label.toLowerCase().trim().replace(/\s+/g, '_').slice(0, 64)}`;
  return slug;
}

function makeEdgeId(fromId: string, relation: string, toId: string): string {
  return `${fromId}--${relation}--${toId}`;
}

// ─── Node CRUD ────────────────────────────────────────────────────────────────

/**
 * Upsert a node into the graph.
 * If the node already exists: merges attributes, increments seenCount, updates lastSeen.
 * If new: inserts with seenCount=1.
 */
export async function upsertNode(
  label: string,
  type: NodeType,
  attributes: Record<string, string> = {},
  sourceUrl?: string,
  persistence?: PersistenceContext,
): Promise<GraphNode> {
  const cleanLabel = redactSensitiveText(label);
  const cleanAttributes: Record<string, string> = {};
  for (const [k, v] of Object.entries(attributes)) {
    cleanAttributes[k] = typeof v === 'string' ? redactSensitiveText(v) : v;
  }
  const id = makeNodeId(cleanLabel, type);
  const now = Date.now();

  if (!(await canPersistGraph(persistence))) {
    if (inMemoryNodes.size >= MAX_NODES && !inMemoryNodes.has(id)) {
      const oldestKey = inMemoryNodes.keys().next().value;
      if (oldestKey) inMemoryNodes.delete(oldestKey);
    }
    const existing = inMemoryNodes.get(id);
    const node: GraphNode = existing
      ? {
          ...existing,
          attributes: { ...existing.attributes, ...cleanAttributes },
          sourceUrl: sourceUrl ?? existing.sourceUrl,
          seenCount: existing.seenCount + 1,
          lastSeen: now,
        }
      : {
          id,
          label: cleanLabel,
          type,
          attributes: cleanAttributes,
          sourceUrl,
          seenCount: 1,
          firstSeen: now,
          lastSeen: now,
        };
    inMemoryNodes.set(id, node);
    return node;
  }

  const db = await openDB(persistence);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('nodes', 'readwrite');
    const store = tx.objectStore('nodes');

    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result as GraphNode | undefined;
      const node: GraphNode = existing
        ? {
            ...existing,
            attributes: { ...existing.attributes, ...cleanAttributes },
            sourceUrl: sourceUrl ?? existing.sourceUrl,
            seenCount: existing.seenCount + 1,
            lastSeen: now,
          }
        : {
            id,
            label: cleanLabel,
            type,
            attributes: cleanAttributes,
            sourceUrl,
            seenCount: 1,
            firstSeen: now,
            lastSeen: now,
          };

      const putReq = store.put(node);
      putReq.onsuccess = () => resolve(node);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

/**
 * Upsert an edge between two nodes.
 * If edge already exists, increments weight.
 */
export async function upsertEdge(
  fromId: string,
  relation: string,
  toId: string,
  persistence?: PersistenceContext,
): Promise<GraphEdge> {
  const id = makeEdgeId(fromId, relation, toId);
  const now = Date.now();

  if (!(await canPersistGraph(persistence))) {
    const existing = inMemoryEdges.get(id);
    const edge: GraphEdge = existing
      ? { ...existing, weight: existing.weight + 1, updatedAt: now }
      : { id, fromId, toId, relation, weight: 1, updatedAt: now };
    inMemoryEdges.set(id, edge);
    return edge;
  }

  const db = await openDB(persistence);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('edges', 'readwrite');
    const store = tx.objectStore('edges');

    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result as GraphEdge | undefined;
      const edge: GraphEdge = existing
        ? { ...existing, weight: existing.weight + 1, updatedAt: now }
        : { id, fromId, toId, relation, weight: 1, updatedAt: now };

      const putReq = store.put(edge);
      putReq.onsuccess = () => resolve(edge);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

/** Retrieve a single node by id. */
export async function getNode(
  id: string,
  persistence?: PersistenceContext,
): Promise<GraphNode | null> {
  if (!(await canPersistGraph(persistence))) {
    return inMemoryNodes.get(id) ?? null;
  }
  const db = await openDB(persistence);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('nodes', 'readonly');
    const req = tx.objectStore('nodes').get(id);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

/** Get all edges where fromId or toId matches the given node id. */
export async function getEdgesForNode(
  nodeId: string,
  persistence?: PersistenceContext,
): Promise<GraphEdge[]> {
  if (!(await canPersistGraph(persistence))) {
    return [...inMemoryEdges.values()].filter((e) => e.fromId === nodeId || e.toId === nodeId);
  }
  const db = await openDB(persistence);

  const [fromEdges, toEdges] = await Promise.all([
    new Promise<GraphEdge[]>((resolve, reject) => {
      const tx = db.transaction('edges', 'readonly');
      const idx = tx.objectStore('edges').index('fromId');
      const req = idx.getAll(nodeId);
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    }),
    new Promise<GraphEdge[]>((resolve, reject) => {
      const tx = db.transaction('edges', 'readonly');
      const idx = tx.objectStore('edges').index('toId');
      const req = idx.getAll(nodeId);
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    }),
  ]);

  return [...fromEdges, ...toEdges];
}

// ─── Full-Text Search ─────────────────────────────────────────────────────────

const SEARCH_STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new',
  'now', 'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say',
  'she', 'too', 'use', 'what', 'with', 'that', 'this', 'from', 'your', 'have',
  'been', 'about', 'which', 'when', 'where', 'will', 'would', 'could', 'should',
]);

const SEARCH_SYNONYMS: Record<string, string[]> = {
  watching: ['streaming', 'stream', 'watch'],
  watch: ['streaming', 'stream', 'watching'],
  streaming: ['watching', 'watch', 'stream'],
  site: ['website', 'page', 'portal', 'domain'],
  website: ['site', 'page', 'domain'],
  favorite: ['preferred', 'fav', 'favourite', 'best'],
  favourite: ['preferred', 'favorite', 'fav'],
  preferred: ['favorite', 'favourite'],
};

function expandSearchTokens(keyword: string): string[] {
  const rawTokens = keyword
    .toLowerCase()
    .split(/[^a-z0-9.+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !SEARCH_STOPWORDS.has(t));
  const expanded = new Set<string>(rawTokens);
  for (const tok of rawTokens) {
    const syns = SEARCH_SYNONYMS[tok];
    if (syns) syns.forEach((s) => expanded.add(s));
  }
  return [...expanded];
}

function scoreNodeForQuery(node: GraphNode, lowerQuery: string, tokens: string[]): number {
  const searchable = [
    node.label,
    node.type,
    ...Object.keys(node.attributes),
    ...Object.values(node.attributes),
    node.sourceUrl ?? '',
  ].join(' ').toLowerCase();

  let score = 0;
  if (lowerQuery && searchable.includes(lowerQuery)) score += 10;
  for (const tok of tokens) {
    if (node.label.toLowerCase().includes(tok)) score += 4;
    else if (searchable.includes(tok)) score += 2;
  }
  if (score === 0) return 0;
  return score + Math.min(3, node.seenCount * 0.25);
}

/**
 * Full-text search across all nodes using tokenized scoring and basic synonyms.
 * Scans all nodes before ranking so newest/highest-relevance matches are not cut off early.
 */
export async function searchNodes(
  keyword: string,
  limit = 20,
  persistence?: PersistenceContext,
): Promise<GraphNode[]> {
  const lower = keyword.trim().toLowerCase();
  if (!lower) return [];
  const tokens = expandSearchTokens(lower);

  const rank = (all: GraphNode[]): GraphNode[] =>
    all
      .map((node) => ({ node, score: scoreNodeForQuery(node, lower, tokens) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.node.lastSeen - a.node.lastSeen)
      .slice(0, limit)
      .map((entry) => entry.node);

  if (!(await canPersistGraph(persistence))) {
    return rank([...inMemoryNodes.values()]);
  }

  const db = await openDB(persistence);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('nodes', 'readonly');
    const store = tx.objectStore('nodes');
    const all: GraphNode[] = [];

    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(rank(all));
        return;
      }
      all.push(cursor.value as GraphNode);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

// ─── Graph Query (Agent Tool) ─────────────────────────────────────────────────

/**
 * High-level query: find nodes matching keyword + their immediate 1-hop neighbors.
 * Returns a `GraphQueryResult` with both data and a human-readable summary.
 */
export async function queryGraph(
  keyword: string,
  maxNodes = 10,
  persistence?: PersistenceContext,
): Promise<GraphQueryResult> {
  const nodes = await searchNodes(keyword, maxNodes, persistence);

  if (nodes.length === 0) {
    return {
      nodes: [],
      edges: [],
      summary: `No knowledge found for "${keyword}". The graph has not yet observed this topic.`,
    };
  }

  // Gather edges for all matched nodes
  const allEdgeArrays = await Promise.all(nodes.map(n => getEdgesForNode(n.id, persistence)));
  const edgeMap = new Map<string, GraphEdge>();
  for (const arr of allEdgeArrays) {
    for (const e of arr) edgeMap.set(e.id, e);
  }
  const edges = [...edgeMap.values()];

  // Build node lookup and fetch missing 1-hop neighbor nodes (do not silently drop them!)
  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const missingIds = new Set<string>();
  for (const e of edges) {
    if (!nodeMap.has(e.toId)) missingIds.add(e.toId);
    if (!nodeMap.has(e.fromId)) missingIds.add(e.fromId);
  }
  if (missingIds.size > 0) {
    const neighbors = await Promise.all([...missingIds].slice(0, 20).map((id) => getNode(id, persistence)));
    for (const nb of neighbors) {
      if (nb) nodeMap.set(nb.id, nb);
    }
  }

  // Generate human-readable summary (compact, token-efficient)
  const lines: string[] = [`**Knowledge Graph — "${keyword}" (${nodes.length} nodes found):**\n`];
  for (const node of nodes) {
    const attrs = Object.entries(node.attributes)
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
    const isUntrusted = node.attributes?.untrusted === 'true';
    const trustBadge = isUntrusted ? ' [web-derived, unverified]' : '';
    lines.push(`• **${node.label}** [${node.type}]${trustBadge}${attrs ? ` — ${attrs}` : ''}`);

    // Add outgoing and incoming relationships with resolved neighbor labels
    const nodeEdges = edges.filter(e => e.fromId === node.id || e.toId === node.id);
    for (const edge of nodeEdges.slice(0, 4)) {
      if (edge.fromId === node.id) {
        const target = nodeMap.get(edge.toId);
        if (target) lines.push(`  → ${edge.relation}: **${target.label}**`);
      } else {
        const source = nodeMap.get(edge.fromId);
        if (source) lines.push(`  ← ${edge.relation}: **${source.label}**`);
      }
    }
  }

  return { nodes, edges, summary: lines.join('\n') };
}

// ─── Storage Stats ────────────────────────────────────────────────────────────

export async function getGraphStats(
  persistence?: PersistenceContext,
): Promise<{ nodeCount: number; edgeCount: number }> {
  if (!(await canPersistGraph(persistence))) {
    return { nodeCount: inMemoryNodes.size, edgeCount: inMemoryEdges.size };
  }
  const db = await openDB(persistence);
  const [nodeCount, edgeCount] = await Promise.all([
    new Promise<number>((resolve, reject) => {
      const req = db.transaction('nodes', 'readonly').objectStore('nodes').count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }),
    new Promise<number>((resolve, reject) => {
      const req = db.transaction('edges', 'readonly').objectStore('edges').count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }),
  ]);
  return { nodeCount, edgeCount };
}

/** Wipe the entire graph (used in tests or user-initiated reset). */
export async function clearGraph(persistence?: PersistenceContext): Promise<void> {
  inMemoryNodes.clear();
  inMemoryEdges.clear();
  if (!(await canPersistGraph(persistence))) return;
  const db = await openDB(persistence);
  await Promise.all([
    new Promise<void>((resolve, reject) => {
      const req = db.transaction('nodes', 'readwrite').objectStore('nodes').clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }),
    new Promise<void>((resolve, reject) => {
      const req = db.transaction('edges', 'readwrite').objectStore('edges').clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }),
  ]);
}
