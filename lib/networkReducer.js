/**
 * The network document and its undo history.
 *
 * Document shape:
 *   { nodes: [{ id, type, name, x, y, ip }],
 *     edges: [{ id, a, b, cable }],     // id = edgeId(a, b), so a pair can only be linked once;
 *                                       // cable is 'straight' or 'crossover'
 *     policies: { [nodeId]: [policyId] },
 *     seq: number }                     // next node id counter
 *
 * Policies are keyed by the stable node id (never by IP), so changing an IP or
 * deleting a device can never orphan or resurrect a device's policies.
 */

import { isDeviceType, DEVICE_TYPES, canHaveIp, canHavePolicies } from './devices.js';
import { isPolicyId } from './policies.js';
import { IP_CLASSES, ipClassOf, isValidIPv4, nextHostIp, normalizeIp, validateHostIp } from './ip.js';
import { DEFAULT_CABLE, isCable } from './cabling.js';
import { edgeId, nextName } from './network.js';

export const HISTORY_LIMIT = 100;
export const NAME_MAX = 24;

/** A device name as it is stored: spaces collapsed, trimmed, no longer than NAME_MAX. */
export const cleanDeviceName = (value) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

export function emptyDoc() {
  return { nodes: [], edges: [], policies: {}, seq: 1 };
}

/** Accepts anything (saved JSON, older documents) and returns a clean, consistent document. */
export function normalizeDoc(raw) {
  const doc = emptyDoc();
  if (!raw || typeof raw !== 'object') return doc;

  const seen = new Set();
  const typeById = new Map();
  const rawNodeById = new Map();
  let maxSeq = 0;
  for (const n of Array.isArray(raw.nodes) ? raw.nodes : []) {
    if (!n || typeof n.id !== 'string' || seen.has(n.id) || !isDeviceType(n.type)) continue;
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
    seen.add(n.id);
    typeById.set(n.id, n.type);
    rawNodeById.set(n.id, n);
    const m = /^n(\d+)$/.exec(n.id);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    const ip = normalizeIp(n.ip);
    doc.nodes.push({
      id: n.id,
      type: n.type,
      name: cleanDeviceName(n.name) || nextName(doc.nodes, n.type),
      x: n.x,
      y: n.y,
      ip: canHaveIp(n.type) && isValidIPv4(ip) && !validateHostIp(ip) ? ip : '',
      ...(n.type === 'pc' ? { hardware: ['default', 'ethernet-usb', 'nic'].includes(n.hardware) ? n.hardware : 'default', portCount: Number.isInteger(n.portCount) && n.portCount >= 1 && n.portCount <= 6 ? n.portCount : 1, ipForwarding: n.ipForwarding === true } : {}),
    });
  }

  const edgeIds = new Set();
  for (const e of Array.isArray(raw.edges) ? raw.edges : []) {
    if (!e || !seen.has(e.a) || !seen.has(e.b) || e.a === e.b) continue;
    const id = edgeId(e.a, e.b);
    if (edgeIds.has(id)) continue;
    edgeIds.add(id);
    doc.edges.push({ id, a: e.a < e.b ? e.a : e.b, b: e.a < e.b ? e.b : e.a, cable: isCable(e.cable) ? e.cable : DEFAULT_CABLE });
  }

  // Older saved topologies had no PC hardware fields. Preserve their existing links by
  // inferring the minimum legacy NIC capacity; newly placed PCs still start with one port.
  for (const node of doc.nodes) {
    if (node.type !== 'pc') continue;
    const rawNode = rawNodeById.get(node.id);
    if (rawNode && rawNode.hardware == null && rawNode.portCount == null) {
      const degree = doc.edges.filter((edge) => edge.a === node.id || edge.b === node.id).length;
      if (degree > 1) {
        node.hardware = degree === 2 ? 'ethernet-usb' : 'nic';
        node.portCount = Math.min(6, degree);
      }
    }
    if (node.hardware === 'default') node.portCount = 1;
    if (node.hardware === 'ethernet-usb') node.portCount = 2;
    if (node.hardware === 'nic') node.portCount = Math.max(3, Math.min(6, node.portCount));
  }

  const rawPolicies = raw.policies && typeof raw.policies === 'object' ? raw.policies : {};
  for (const id of seen) {
    if (!canHavePolicies(typeById.get(id))) continue; // a hub never holds policies, even in an older save
    const list = Array.isArray(rawPolicies[id]) ? rawPolicies[id].filter(isPolicyId) : [];
    if (list.length) doc.policies[id] = [...new Set(list)];
  }

  doc.seq = Math.max(Number.isFinite(raw.seq) ? raw.seq : 1, maxSeq + 1);
  return doc;
}

/* ---------- Queries ---------- */

export function hasPolicy(doc, nodeId, policyId) {
  return (doc.policies[nodeId] ?? []).includes(policyId);
}

/** Returns a message the user can act on, or null when the IP can be used. Empty clears the IP. */
export function validateIp(doc, nodeId, value) {
  const ip = normalizeIp(value);
  if (ip === '') return null;
  const node = doc.nodes.find((n) => n.id === nodeId);
  if (node && !canHaveIp(node.type)) {
    return `${node.name} is a hub. Hubs work at Layer 1: they repeat signals and have no IP address.`;
  }
  if (!isValidIPv4(ip)) return 'Use four numbers from 0 to 255, like 192.168.1.10.';
  const reason = validateHostIp(ip);
  if (reason) return reason;
  const owner = doc.nodes.find((n) => n.ip === ip && n.id !== nodeId);
  if (owner) return `${ip} is already used by ${owner.name}.`;
  return null;
}

/**
 * Returns a message the user can act on, or null when the name can be used.
 * Names must be unique (ignoring case), so a message like "Router 1 dropped it" is never ambiguous.
 */
export function validateName(doc, nodeId, value) {
  const raw = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (raw === '') return 'Give the device a name.';
  if (raw.length > NAME_MAX) return `Use ${NAME_MAX} characters or fewer.`;
  const clash = doc.nodes.find((n) => n.id !== nodeId && n.name.toLowerCase() === raw.toLowerCase());
  if (clash) return `${clash.name} is already the name of another device.`;
  return null;
}

export function canConnect(doc, a, b) {
  if (a === b) return { ok: false, reason: 'A device can’t link to itself.' };
  const ids = new Set(doc.nodes.map((n) => n.id));
  if (!ids.has(a) || !ids.has(b)) return { ok: false, reason: 'Both devices must exist.' };
  if (doc.edges.some((e) => e.id === edgeId(a, b))) return { ok: false, reason: 'Those devices are already linked.' };
  for (const id of [a, b]) {
    const node = doc.nodes.find((n) => n.id === id);
    if (node.type !== 'pc') continue;
    const used = doc.edges.filter((edge) => edge.a === id || edge.b === id).length;
    const available = Number.isInteger(node.portCount) ? node.portCount : 1;
    if (used >= available) return { ok: false, reason: `${node.name} has used all ${available} physical ${available === 1 ? 'port' : 'ports'}. Expand its PC hardware before adding another link.` };
  }
  return { ok: true, reason: null };
}

/* ---------- State and reducer ---------- */

export function createState(doc) {
  return { doc: normalizeDoc(doc), past: [], future: [] };
}

function commit(state, nextDoc) {
  if (nextDoc === state.doc) return state;
  return {
    doc: nextDoc,
    past: [...state.past, state.doc].slice(-HISTORY_LIMIT),
    future: [],
  };
}

export function networkReducer(state, action) {
  const { doc } = state;
  switch (action.type) {
    case 'add': {
      if (!isDeviceType(action.nodeType)) return state;
      const node = {
        id: `n${doc.seq}`,
        type: action.nodeType,
        name: nextName(doc.nodes, action.nodeType),
        x: action.x,
        y: action.y,
        ip: '',
        ...(action.nodeType === 'pc' ? { hardware: 'default', portCount: 1, ipForwarding: false } : {}),
      };
      return commit(state, { ...doc, nodes: [...doc.nodes, node], seq: doc.seq + 1 });
    }

    case 'checkpoint':
      return { ...state, past: [...state.past, doc].slice(-HISTORY_LIMIT), future: [] };

    case 'preview': {
      const positions = action.positions ?? {};
      let changed = false;
      const nodes = doc.nodes.map((n) => {
        const p = positions[n.id];
        if (!p || (p.x === n.x && p.y === n.y)) return n;
        changed = true;
        return { ...n, x: p.x, y: p.y };
      });
      return changed ? { ...state, doc: { ...doc, nodes } } : state;
    }

    case 'remove': {
      const ids = new Set(action.ids ?? []);
      if (!doc.nodes.some((n) => ids.has(n.id))) return state;
      const policies = { ...doc.policies };
      for (const id of ids) delete policies[id];
      return commit(state, {
        ...doc,
        nodes: doc.nodes.filter((n) => !ids.has(n.id)),
        edges: doc.edges.filter((e) => !ids.has(e.a) && !ids.has(e.b)),
        policies,
      });
    }

    case 'removeEdge': {
      if (!doc.edges.some((e) => e.id === action.id)) return state;
      return commit(state, { ...doc, edges: doc.edges.filter((e) => e.id !== action.id) });
    }

    case 'connect': {
      if (!canConnect(doc, action.a, action.b).ok) return state;
      const [a, b] = action.a < action.b ? [action.a, action.b] : [action.b, action.a];
      const cable = isCable(action.cable) ? action.cable : DEFAULT_CABLE;
      return commit(state, { ...doc, edges: [...doc.edges, { id: edgeId(a, b), a, b, cable }] });
    }

    case 'rename': {
      if (validateName(doc, action.id, action.name) !== null) return state;
      const name = cleanDeviceName(action.name);
      const target = doc.nodes.find((n) => n.id === action.id);
      if (!target || target.name === name) return state;
      return commit(state, { ...doc, nodes: doc.nodes.map((n) => (n.id === action.id ? { ...n, name } : n)) });
    }

    case 'setCable': {
      const edge = doc.edges.find((e) => e.id === action.id);
      if (!edge || !isCable(action.cable) || edge.cable === action.cable) return state;
      return commit(state, { ...doc, edges: doc.edges.map((e) => (e.id === action.id ? { ...e, cable: action.cable } : e)) });
    }

    case 'setPcHardware': {
      const target = doc.nodes.find((n) => n.id === action.id && n.type === 'pc');
      if (!target) return state;
      const hardware = action.hardware;
      if (!['default', 'ethernet-usb', 'nic'].includes(hardware)) return state;
      const requestedPorts = Number.isInteger(action.portCount) ? action.portCount : 3;
      const portCount = hardware === 'default' ? 1 : hardware === 'ethernet-usb' ? 2 : Math.max(3, Math.min(6, requestedPorts));
      const used = doc.edges.filter((edge) => edge.a === target.id || edge.b === target.id).length;
      if (used > portCount) return state;
      if (target.hardware === hardware && target.portCount === portCount) return state;
      return commit(state, { ...doc, nodes: doc.nodes.map((n) => n.id === target.id ? { ...n, hardware, portCount } : n) });
    }

    case 'setPcForwarding': {
      const target = doc.nodes.find((n) => n.id === action.id && n.type === 'pc');
      if (!target || target.ipForwarding === Boolean(action.enabled)) return state;
      return commit(state, { ...doc, nodes: doc.nodes.map((n) => n.id === target.id ? { ...n, ipForwarding: Boolean(action.enabled) } : n) });
    }

    case 'setIp': {
      if (validateIp(doc, action.id, action.ip) !== null) return state;
      const ip = normalizeIp(action.ip);
      const target = doc.nodes.find((n) => n.id === action.id);
      if (!target || target.ip === ip) return state;
      return commit(state, {
        ...doc,
        nodes: doc.nodes.map((n) => (n.id === action.id ? { ...n, ip } : n)),
      });
    }

    case 'autoIps': {
      // Gives every device an address in the chosen class. Devices already in that class keep theirs.
      const ipClass = IP_CLASSES[action.ipClass] ? action.ipClass : 'C';
      let working = doc;
      for (const n of doc.nodes) {
        if (!canHaveIp(n.type)) continue; // hubs have no address
        if (n.ip && ipClassOf(n.ip) === ipClass) continue;
        const taken = working.nodes.filter((m) => m.id !== n.id).map((m) => m.ip).filter(Boolean);
        const ip = nextHostIp(taken, ipClass);
        if (!ip) break;
        working = { ...working, nodes: working.nodes.map((m) => (m.id === n.id ? { ...m, ip } : m)) };
      }
      return commit(state, working);
    }

    case 'togglePolicy': {
      if (!isPolicyId(action.policy)) return state;
      // Hubs are skipped: they can't hold a policy.
      const ids = (action.ids ?? []).filter((id) => doc.nodes.some((n) => n.id === id && canHavePolicies(n.type)));
      if (ids.length === 0) return state;
      const everyHas = ids.every((id) => hasPolicy(doc, id, action.policy));
      const turnOn = typeof action.on === 'boolean' ? action.on : !everyHas;
      const policies = { ...doc.policies };
      for (const id of ids) {
        const current = policies[id] ?? [];
        const without = current.filter((p) => p !== action.policy);
        const next = turnOn ? [...without, action.policy] : without;
        if (next.length) policies[id] = next;
        else delete policies[id];
      }
      return commit(state, { ...doc, policies });
    }

    case 'clear':
      if (doc.nodes.length === 0) return state;
      return commit(state, { ...emptyDoc(), seq: doc.seq });

    case 'load':
      return createState(action.doc);

    case 'undo': {
      if (state.past.length === 0) return state;
      return {
        doc: state.past[state.past.length - 1],
        past: state.past.slice(0, -1),
        future: [doc, ...state.future],
      };
    }

    case 'redo': {
      if (state.future.length === 0) return state;
      return {
        doc: state.future[0],
        past: [...state.past, doc],
        future: state.future.slice(1),
      };
    }

    default:
      return state;
  }
}

export const DEVICE_LABELS = Object.fromEntries(Object.entries(DEVICE_TYPES).map(([k, v]) => [k, v.label]));
