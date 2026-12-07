# PC hardware and IP forwarding

## Overview

SecuSim gives PCs configurable physical network-port capacity and an optional IP-forwarding setting. These controls apply only to PCs. Routers, switches, hubs and other device types retain their existing configuration and packet-handling behavior.

The feature models the PC's physical ability to connect to other devices and whether it is allowed to carry packets that are passing through it. It does not add per-interface IP addresses: each device continues to use the existing single-IP-address model.

## PC network adapters and port capacity

Open a PC's device editor to find **Hardware / physical ports** and the **Network adapter** selector.

| Adapter | Physical ports | Behavior |
|---|---:|---|
| Default PC | 1 | The default configuration for newly placed PCs |
| Ethernet-to-USB | 2 | Expands the PC to two physical connections |
| Additional NIC | 3–6 | Adds a selectable capacity of three, four, five or six connections |

The editor shows how many physical ports are currently in use. A PC cannot be connected beyond its configured capacity. When capacity is reduced, any option that would leave fewer ports than existing connections is disabled, and the reducer also rejects the unsafe change. Existing links are not silently removed. Remove enough links before reducing the adapter capacity.

The canvas displays the PC's configured physical-port count, making the capacity visible without opening the editor.

## IP Forwarding

The PC editor also contains an **IP Forwarding** switch. It is off by default.

A PC normally acts as an end host: it can send or receive packets addressed to itself, but it does not forward packets for another device. If a packet's route passes through a PC as an intermediate device, that PC drops the transit packet while IP Forwarding is off. Enabling IP Forwarding allows it to carry transit packets, provided the other route, cabling, addressing and policy checks also pass.

The forwarding check applies only to intermediate PCs. The source and destination PCs do not need IP Forwarding enabled to send or receive their own traffic.

The packet result identifies the PC that dropped the packet and explains that IP Forwarding must be enabled there.

## Persistence, compatibility and history

PC configuration is stored on the PC node:

- `hardware`: `default`, `ethernet-usb` or `nic`
- `portCount`: integer from 1 through 6, constrained by the selected adapter
- `ipForwarding`: boolean

New PCs start with the default one-port adapter and IP Forwarding off. PC settings are included in the normal topology document, so they are preserved when a topology is saved and loaded. Changes are committed through the network reducer and participate in the existing undo/redo history.

Older saved topologies that do not contain the new hardware fields remain loadable. During normalization, legacy PC connection counts are inspected so existing multi-link PCs retain enough physical capacity: two existing links are migrated to the two-port adapter, and three or more links are migrated to an additional NIC, capped at six ports. Legacy PCs with no need for extra capacity remain on the default adapter. IP Forwarding defaults to off when it is absent.

The existing one-IP-address-per-device model is unchanged. The feature does not create separate addresses or network interfaces for each physical port.

## Implementation map

| Area | File | Responsibility |
|---|---|---|
| PC configuration and migration | `lib/networkReducer.js` | Normalizes PC hardware fields, migrates older topologies, enforces port capacity, and records hardware/forwarding changes in history |
| Packet behavior | `lib/packets.js` | Blocks transit through PCs when IP Forwarding is off; leaves source and destination PCs exempt |
| Device editor | `components/workbench/DeviceEditor.jsx` | Shows PC-only adapter, NIC port-count and IP Forwarding controls |
| Canvas | `components/workbench/NetworkCanvas.jsx` | Shows physical-port count and forwarding status in PC accessibility text; displays the port-count badge |
| Unit tests | `tests/reducer.test.js`, `tests/packets.test.js`, `tests/storage.test.js` | Covers reducer defaults and constraints, forwarding behavior and topology persistence |
| Browser tests | `e2e/editor.spec.js`, `e2e/packets.spec.js` | Covers PC-only controls, physical-port limits, unsafe reductions and transit forwarding in the UI |

## Verification

The project owner manually tested the application and confirmed that it works. The reported test run completed with:

- **244 unit tests passed**
- **142 Playwright E2E tests passed**

These counts record the successful run reported by the project owner. They are not a claim that a production build, lint run, or additional browser engines were also checked.

## Scope and limitations

- Hardware and IP Forwarding controls are PC-only.
- NIC expansion supports three through six physical ports.
- Existing links are preserved; unsafe capacity reductions are rejected rather than disconnecting links automatically.
- IP Forwarding controls transit behavior only. Other existing packet checks still apply.
- Each device retains one IP address; addresses are not assigned per physical port.
