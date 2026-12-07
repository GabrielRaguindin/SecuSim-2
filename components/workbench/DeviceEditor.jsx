'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Sheet from '@/components/ui/Sheet';
import Switch from '@/components/ui/Switch';
import Icon from '@/components/ui/Icon';
import DeviceGlyph from '@/components/ui/DeviceGlyph';
import { DEVICE_TYPES, canHaveIp } from '@/lib/devices.js';
import { POLICY_CATEGORIES } from '@/lib/policies.js';
import { NAME_MAX, cleanDeviceName, validateIp, validateName } from '@/lib/networkReducer.js';
import { IP_CLASSES, IP_CLASS_IDS, ipClassOf, nextHostIp, normalizeIp } from '@/lib/ip.js';
import { categoryCounts, holderIds, ipSummary, policyState } from '@/lib/deviceEditor.js';
import { pluralize } from '@/lib/format.js';

/** The device's name. It is saved when you leave the field or press Enter, and Escape puts the old one back. */
function NameField({ node, doc, dispatch, disabled }) {
  const [draft, setDraft] = useState(node.name);
  const [error, setError] = useState(null);
  const errorId = useId();
  const cancelled = useRef(false);

  useEffect(() => {
    setDraft(node.name);
    setError(null);
  }, [node.id, node.name]);

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false; // Escape put the old name back, so the blur that follows must not save the draft
      return true;
    }
    if (cleanDeviceName(draft) === node.name && draft.trim() !== '') {
      setError(null); // nothing was changed, so there is nothing to check or to save
      return true;
    }
    const problem = validateName(doc, node.id, draft);
    setError(problem);
    if (problem) return false;
    const clean = cleanDeviceName(draft);
    setDraft(clean);
    if (clean !== node.name) dispatch({ type: 'rename', id: node.id, name: clean });
    return true;
  };

  return (
    <div className="sx-editor__namefield">
      <input
        className="sx-input sx-editor__name"
        aria-label="Device name"
        value={draft}
        maxLength={NAME_MAX}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => { cancelled.current = false; }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (commit()) e.currentTarget.blur();
          } else if (e.key === 'Escape' && (draft !== node.name || error)) {
            // The first Escape only puts the old name back. With nothing to undo, Escape closes the editor as usual.
            e.preventDefault();
            e.stopPropagation();
            cancelled.current = true;
            setDraft(node.name);
            setError(null);
            e.currentTarget.blur();
          }
        }}
      />
      {error && <p id={errorId} className="sx-field__error" role="alert">{error}</p>}
    </div>
  );
}

/** The IP address and its class on one row, with a single line saying what the address is. */
function AddressRow({ node, doc, dispatch, disabled }) {
  const [draft, setDraft] = useState(node.ip);
  const [error, setError] = useState(null);
  const inputId = useId();
  const errorId = useId();
  const cancelled = useRef(false);
  const current = ipClassOf(node.ip);

  useEffect(() => {
    setDraft(node.ip);
    setError(null);
  }, [node.id, node.ip]);

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false; // Escape put the old address back, so the blur that follows must not save the draft
      return true;
    }
    if (normalizeIp(draft) === node.ip) {
      setError(null); // nothing was changed, so there is nothing to check or to save
      return true;
    }
    const problem = validateIp(doc, node.id, draft);
    setError(problem);
    if (!problem && normalizeIp(draft) !== node.ip) dispatch({ type: 'setIp', id: node.id, ip: draft });
    return !problem;
  };

  const pick = (cls) => {
    if (current === cls) return;
    const taken = doc.nodes.filter((n) => n.id !== node.id).map((n) => n.ip).filter(Boolean);
    const ip = nextHostIp(taken, cls);
    if (ip) dispatch({ type: 'setIp', id: node.id, ip });
  };

  return (
    <section className="sx-editor__section" aria-label="Address">
      <label className="sx-field__label" htmlFor={inputId}>IP address</label>
      <div className="sx-editor__iprow">
        <input
          id={inputId}
          className="sx-input sx-tnum"
          value={draft}
          placeholder="192.168.1.10"
          inputMode="decimal"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => { cancelled.current = false; }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (commit()) e.currentTarget.blur();
            } else if (e.key === 'Escape' && (normalizeIp(draft) !== node.ip || error)) {
              // The first Escape only puts the old address back. With nothing to undo, Escape closes the editor as usual.
              e.preventDefault();
              e.stopPropagation();
              cancelled.current = true;
              setDraft(node.ip);
              setError(null);
              e.currentTarget.blur();
            }
          }}
        />
        <div className="sx-chips" role="group" aria-label="Address class">
          {IP_CLASS_IDS.map((cls) => (
            <button key={cls} type="button" className="sx-chip" data-on={current === cls} aria-pressed={current === cls} disabled={disabled} title={IP_CLASSES[cls].use} onClick={() => pick(cls)}>
              <span>{IP_CLASSES[cls].label}</span>
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p id={errorId} className="sx-field__error" role="alert">{error}</p>
      ) : (
        <p className="sx-caption sx-tnum">{ipSummary(node.ip) ?? 'Type an address, or pick a class for a starting one.'}</p>
      )}
    </section>
  );
}

function Layer1Note() {
  return (
    <div className="sx-layer1">
      <p className="sx-callout"><strong>Layer 1 Device</strong></p>
      <p className="sx-caption">A Hub just broadcasts incoming signal it receives out of every port to all connected devices, it never reads an address or a rule. There is nothing else to set here.</p>
    </div>
  );
}

/** Four categories, one open at a time, each saying how many of its policies are on. */
function PolicyAccordion({ doc, ids, dispatch, disabled }) {
  const [open, setOpen] = useState(null);
  const base = useId();
  const holders = holderIds(doc, ids);
  const counts = categoryCounts(doc, ids);

  return (
    <section className="sx-editor__section" aria-label="Policies">
      <h3 className="sx-field__label">Policies</h3>
      <div className="sx-acc">
        {POLICY_CATEGORIES.map((category) => {
          const row = counts.find((c) => c.id === category.id);
          const isOpen = open === category.id;
          const panelId = `${base}-${category.id}`;
          return (
            <div key={category.id} className="sx-acc__item" data-open={isOpen}>
              <h4 className="sx-acc__title">
                <button type="button" className="sx-acc__head" aria-expanded={isOpen} aria-controls={panelId} onClick={() => setOpen(isOpen ? null : category.id)}>
                  <span className="sx-acc__label">{category.label}</span>
                  <span className="sx-pill" data-count={row.on} data-tone={row.on > 0 ? 'on' : 'off'}>{row.on} of {row.total} on</span>
                  <span className="sx-acc__chevron" aria-hidden="true"><Icon name="chevronDown" size={18} /></span>
                </button>
              </h4>
              {isOpen && (
                <ul id={panelId} className="sx-acc__body">
                  {category.policies.map((p) => (
                    <li key={p.id} className="sx-policy">
                      <div>
                        <p className="sx-callout">{p.label}</p>
                        <p className="sx-caption">{p.help}</p>
                      </div>
                      <Switch
                        checked={policyState(doc, ids, p.id)}
                        label={p.label}
                        disabled={disabled}
                        onChange={(next) => dispatch({ type: 'togglePolicy', ids: holders, policy: p.id, on: next })}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** PC-only physical hardware and transit-forwarding controls. */
function PcHardwareSection({ node, doc, dispatch, disabled }) {
  const used = doc.edges.filter((edge) => edge.a === node.id || edge.b === node.id).length;
  const hardware = node.hardware ?? 'default';
  const portCount = node.portCount ?? 1;
  const changeHardware = (next) => {
    dispatch({ type: 'setPcHardware', id: node.id, hardware: next, portCount: next === 'nic' ? 3 : undefined });
  };

  return (
    <section className="sx-editor__section" aria-label="PC hardware">
      <h3 className="sx-field__label">Hardware / physical ports</h3>
      <div className="sx-pc-hardware">
        <label className="sx-field__label" htmlFor={`pc-hardware-${node.id}`}>Network adapter</label>
        <select id={`pc-hardware-${node.id}`} className="sx-input" value={hardware} disabled={disabled} onChange={(event) => changeHardware(event.target.value)}>
          <option value="default" disabled={used > 1}>Default PC — 1 port</option>
          <option value="ethernet-usb" disabled={used > 2}>Ethernet-to-USB — 2 ports</option>
          <option value="nic">Additional NIC — 3–6 ports</option>
        </select>
        {hardware === 'nic' && (
          <>
            <label className="sx-field__label" htmlFor={`pc-ports-${node.id}`}>NIC port count</label>
            <select id={`pc-ports-${node.id}`} className="sx-input" value={portCount} disabled={disabled} onChange={(event) => dispatch({ type: 'setPcHardware', id: node.id, hardware: 'nic', portCount: Number(event.target.value) })}>
              {[3, 4, 5, 6].map((count) => <option key={count} value={count} disabled={used > count}>{count} ports</option>)}
            </select>
          </>
        )}
        <p className="sx-caption">{used} of {portCount} physical {portCount === 1 ? 'port is' : 'ports are'} in use.</p>
        {used > 1 && <p className="sx-caption">To reduce port capacity, remove the extra links first. Existing connections are never disconnected automatically.</p>}
      </div>
      <div className="sx-policy">
        <div>
          <p className="sx-callout">IP Forwarding</p>
          <p className="sx-caption">Allow this PC to forward packets addressed to other devices when it is between the sender and receiver.</p>
        </div>
        <Switch checked={node.ipForwarding === true} label="IP Forwarding" disabled={disabled} onChange={(enabled) => dispatch({ type: 'setPcForwarding', id: node.id, enabled })} />
      </div>
    </section>
  );
}

/**
 * Everything about one device, or the policies of several, in one place:
 * a name, an address and four collapsible categories of policies.
 * Every change is applied as you make it and is one step in the undo history.
 * `token` changes each time the editor is opened, so a field never carries text, or an error, over from
 * the last device or the last time: every opening starts clean.
 */
export default function DeviceEditor({ open, ids, token = 0, doc, dispatch, disabled, onClose, onRemove }) {
  const nodes = ids.map((id) => doc.nodes.find((n) => n.id === id)).filter(Boolean);
  const single = nodes.length === 1 ? nodes[0] : null;
  const holders = holderIds(doc, ids);

  const title = single ? `Edit ${single.name}` : `Edit ${pluralize(nodes.length, 'device')}`;
  const header = single ? (
    <div className="sx-editor__head">
      <span className="sx-editor__tile" data-type={single.type}><DeviceGlyph type={single.type} size={26} /></span>
      <div className="sx-editor__who">
        <NameField key={`name:${token}:${single.id}`} node={single} doc={doc} dispatch={dispatch} disabled={disabled} />
        <p className="sx-caption">{DEVICE_TYPES[single.type].blurb}</p>
      </div>
    </div>
  ) : (
    <div className="sx-editor__head">
      <span className="sx-editor__tile sx-editor__tile--multi" aria-hidden="true">{nodes.length}</span>
      <div className="sx-editor__who">
        <h2 className="sx-title-3">{pluralize(nodes.length, 'device')}</h2>
        <p className="sx-caption">Policy changes apply to every selected device. Hubs are skipped, because they can’t hold policies.</p>
      </div>
    </div>
  );

  return (
    <Sheet open={open && nodes.length > 0} onClose={onClose} title={title} header={header}>
      <div className="sx-editor">
        {single?.type === 'pc' && <PcHardwareSection node={single} doc={doc} dispatch={dispatch} disabled={disabled} />}
        {single && canHaveIp(single.type) && <AddressRow key={`address:${token}:${single.id}`} node={single} doc={doc} dispatch={dispatch} disabled={disabled} />}
        {holders.length > 0 ? <PolicyAccordion key={`policies:${token}:${ids.join(',')}`} doc={doc} ids={ids} dispatch={dispatch} disabled={disabled} /> : <Layer1Note />}
      </div>
      <div className="sx-sheet__actions sx-editor__actions">
        <button type="button" className="sx-btn sx-btn--danger" disabled={disabled} onClick={() => onRemove(ids)}>
          <Icon name="trash" size={18} /> {single ? 'Remove device' : `Remove ${nodes.length} devices`}
        </button>
        <button type="button" className="sx-btn sx-btn--primary" onClick={onClose} data-autofocus="">Done</button>
      </div>
    </Sheet>
  );
}
