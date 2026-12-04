// Multi-file ingest: parse each export on its own, then merge by state.
// Dedupes a file added twice, and duplicate order IDs within one platform.
// Never drops an order just because the same ID appears on another platform.
import { parseOrders } from './parse.js';

function sameIdSet(a, b) {
  if (!a.length || a.length !== b.length) return false;
  const other = new Set(b);
  return a.every(id => other.has(id));
}

/**
 * @param {{name:string,size:number,text:string}} input
 * @returns {{ok:boolean,name:string,size:number,format:string|null,orders:any[],warnings:string[],orderIds:string[],error:string|null}}
 */
export function ingestFile({ name, size, text }) {
  try {
    const parsed = parseOrders(text);
    const orderIds = [...new Set(parsed.orders.map(o => o.id).filter(Boolean))];
    return {
      ok: true,
      name,
      size: Number(size) || 0,
      format: parsed.format,
      orders: parsed.orders,
      warnings: parsed.warnings,
      orderIds,
      error: null,
    };
  } catch (e) {
    return {
      ok: false,
      name,
      size: Number(size) || 0,
      format: null,
      orders: [],
      warnings: [],
      orderIds: [],
      error: e.message,
    };
  }
}

/**
 * A file is a duplicate if it has the same name and size, or (on the same
 * platform) the exact same set of order IDs.
 * @returns {{type:'same-file'|'same-ids', existing:object}|null}
 */
export function findDuplicate(existing, candidate) {
  for (const f of existing) {
    if (f.name === candidate.name && f.size === candidate.size) {
      return { type: 'same-file', existing: f };
    }
    if (
      f.format &&
      f.format === candidate.format &&
      candidate.orderIds?.length &&
      sameIdSet(f.orderIds || [], candidate.orderIds)
    ) {
      return { type: 'same-ids', existing: f };
    }
  }
  return null;
}

/**
 * Combine accepted files into one order list for computeExposure.
 * Within one platform, later copies of the same order ID are dropped.
 * Cross-platform IDs are left alone, so a Shopify #1001 and an Etsy 1001 both count.
 * @param {ReturnType<typeof ingestFile>[]} files
 */
export function mergeFiles(files) {
  const accepted = files.filter(f => f.ok);
  const byPlatform = new Map();
  for (const f of accepted) {
    const list = byPlatform.get(f.format) ?? [];
    list.push(f);
    byPlatform.set(f.format, list);
  }
  const orders = [];
  const warnings = [];
  let droppedWithin = 0;
  for (const group of byPlatform.values()) {
    const seen = new Set();
    for (const f of group) {
      for (const o of f.orders) {
        if (o.id && seen.has(o.id)) {
          droppedWithin += 1;
          continue;
        }
        if (o.id) seen.add(o.id);
        orders.push(o);
      }
    }
  }
  for (const f of accepted) warnings.push(...f.warnings);
  if (droppedWithin) {
    warnings.push(`${droppedWithin} duplicate order(s) in the same platform were counted once.`);
  }
  return {
    orders,
    warnings,
    formats: [...byPlatform.keys()],
    fileCount: accepted.length,
    droppedWithin,
  };
}
