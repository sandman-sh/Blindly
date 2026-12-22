<div align="center">

![Blindly Banner](./assets/banner.jpg)

# Blindly

**Real-time blind trading poker on Solana — zero database, real browser wallets, live market feeds, and MagicBlock Ephemeral Rollups.**

[![Solana Devnet](https://img.shields.io/badge/Solana-Devnet%20Live-0f6b4b?style=flat-square&logo=solana&logoColor=white)](https://explorer.solana.com/address/6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H?cluster=devnet)
[![MagicBlock](https://img.shields.io/badge/MagicBlock-ER%20%7C%20PER%20TEE-111311?style=flat-square)](https://docs.magicblock.gg)
[![Anchor](https://img.shields.io/badge/Anchor-sBPFv3-c26227?style=flat-square)](https://www.anchor-lang.com)
[![React](https://img.shields.io/badge/React-18%20%2B%20TypeScript-1d9b6f?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![GitHub](https://img.shields.io/badge/Source-sandman--sh%2FBlindly-111311?style=flat-square&logo=github)](https://github.com/sandman-sh/Blindly)

[Overview](#overview) · [Architecture](#architecture) · [Onchain Addresses](#onchain-addresses--verified-proofs) · [Quick Start](#quick-start) · [Program Build & Deploy](#program-build--deploy) · [Project Structure](#project-structure)

</div>

---

## Overview

**Blindly** turns real-time perpetual market duels into multiplayer blind poker on Solana. Every room, player seat, avatar, reaction emote, stake escrow, and position state lives onchain — with **no backend database** and **no simulated counterparties**.

- **Zero-Database Multiplayer** — Rooms (`Round` PDAs) and player seats (`PlayerPosition` PDAs) are discovered live from Solana Devnet and MagicBlock Ephemeral Rollups via `getProgramAccounts`. Share `?room=<round_id>` to join the exact same table.
- **Real Browser Wallets** — Connects directly with **Phantom**, **Solflare**, or **Backpack** on Solana Devnet.
- **Onchain Avatars & Live Emotes** — Pick from 8 geometric avatars stored onchain (`avatar_id`) and broadcast reactions (`send_emote`) that float above your avatar for every trader in the room.
- **Fast Ephemeral Rollup Execution** — Supports session-key signing for position flips (`update_position`) and live reactions (`send_emote`) inside MagicBlock's Ephemeral Rollup without repeated wallet popups.
- **Confidential State Primitives** — Includes MagicBlock Permission Program (`ACLseoPoy...`) integration and delegation hooks targeting MagicBlock's Intel TDX TEE validator (`MTEWGuqx...`).
- **Live Market Data** — Real-time 1-minute candlesticks streamed directly from Binance public REST + WebSocket (`wss://stream.binance.com:9443`), paired with CoinGecko token logos for `SOL`, `BTC`, `JUP`, `BONK`, `WIF`, `PYTH`, `RAY`, and `JTO`.
- **Editorial Desktop Workspace** — Light-mode-first warm ivory and forest emerald interface (switchable dark mode), Ubuntu-style left dock with running/minimized indicators, macOS Genie minimize/restore animations, and freely draggable, resizable candlestick windows with live `ResizeObserver` reflow, EMA-9, volume histogram, PnL entry band, and interactive OHLC crosshair tooltips.

---

## Architecture

```mermaid
flowchart LR
    W["Browser Wallet (Phantom / Solflare / Backpack)"] -->|"create_round / join_round / settle"| L1["Solana Devnet (L1) — Escrow & Settlement"]
    W -->|"delegate_position"| DEL["MagicBlock Delegation Program"]
    DEL --> ER["MagicBlock ER / TEE Validator"]
    SK["Ephemeral Session Key"] -->|"update_position / send_emote (zero popups)"| ER
    ER -->|"commit_and_undelegate"| L1
    L1 -->|"getProgramAccounts"| UI["Blindly React Workspace (No Database)"]
    ER -->|"getProgramAccounts"| UI
    BIN["Binance REST + WS (1m Klines)"] --> UI
    CG["CoinGecko Markets API (Logos & Spot)"] --> UI
```

### Smart Contract Instructions (`programs/dark_candle/src/lib.rs`)

| Instruction | Layer | Purpose |
| --- | --- | --- |
| `create_round` | Solana L1 | Initializes a `Round` PDA and system-owned `vault` PDA for escrow |
| `join_round` | Solana L1 | Escrows stake, registers `session_key` and `avatar_id`, opens `PlayerPosition` PDA |
| `create_position_permission` | Solana L1 | Creates a MagicBlock Permission Program ACL restricting TEE read access |
| `delegate_position` | Solana L1 → ER | Delegates a `PlayerPosition` PDA to MagicBlock ER / TEE validator |
| `delegate_round` | Solana L1 → ER | Delegates a `Round` PDA to MagicBlock ER / TEE validator |
| `update_position` | ER / TEE | Flips `side`, `leverage`, `bluff_tag`, and entry price via wallet or session key |
| `send_emote` | ER / L1 | Writes `emote` and `emote_ts` directly to `PlayerPosition` for live reactions |
| `trigger_vrf_shock` | ER / L1 | Records a mid-round verifiable volatility shock modifier (`shock_bps`, `vrf_seed`) |
| `commit_and_undelegate_position` | ER → L1 | Commits final position state and returns PDA ownership to the program |
| `commit_and_undelegate_round` | ER → L1 | Commits final round state and returns PDA ownership to the program |
| `settle_round` | Solana L1 | Locks final `end_price_e6` and marks the round `SETTLED` |
| `reveal_and_claim` | Solana L1 | Computes signed PnL (including shock bps), unseals position, pays out from `vault` |

---

## Onchain Addresses & Verified Proofs

| Component | Address / Link |
| --- | --- |
| **Program ID (`dark_candle`)** | [`6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H`](https://explorer.solana.com/address/6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H?cluster=devnet) |
| **Latest Upgrade Tx (avatars + emotes, Slot `535607256`)** | [`5Cqwss7ExRQsdzq3GccwBPZCiu9CzJ16TcSANeNthYGP3XfsgH6Gfh5TRXC2Be5j8CQF3UKivYVqdwzHomRMJ2gf`](https://explorer.solana.com/tx/5Cqwss7ExRQsdzq3GccwBPZCiu9CzJ16TcSANeNthYGP3XfsgH6Gfh5TRXC2Be5j8CQF3UKivYVqdwzHomRMJ2gf?cluster=devnet) |
| **Initial Deploy Tx (sBPFv3 / SIMD-0500, Slot `535602056`)** | [`2Ks73R7jjJZXLUw3vrDhsqRJ7A3XFUN9NmeFHyhgd73mmFgMXGH6FXHaWrRjt5SHocMJyRDDq4uWwByE1L2JW1vF`](https://explorer.solana.com/tx/2Ks73R7jjJZXLUw3vrDhsqRJ7A3XFUN9NmeFHyhgd73mmFgMXGH6FXHaWrRjt5SHocMJyRDDq4uWwByE1L2JW1vF?cluster=devnet) |
| **Live Avatar + Emote Smoke Test Tx (`Room #1797881283`)** | [`2Rui2NrmXgscaSG5B1YULxYQkVJwBtYqZiVnQCtaucCnmeKZiKrK8s79Cy3jSLbVKEeiFZ6tWWxYHoucERdGZDVF`](https://explorer.solana.com/tx/2Rui2NrmXgscaSG5B1YULxYQkVJwBtYqZiVnQCtaucCnmeKZiKrK8s79Cy3jSLbVKEeiFZ6tWWxYHoucERdGZDVF?cluster=devnet) |
| **Live Delegation Smoke Test Tx (`Round #1797879940`)** | [`5YW1u1BsNisPMZMo1ZA3h5gUXoNN5pietbrTsMTnWJMtzGznkm3d7KUByTWqMuMcEtteMAugrY8TbbbEEnimPZEA`](https://explorer.solana.com/tx/5YW1u1BsNisPMZMo1ZA3h5gUXoNN5pietbrTsMTnWJMtzGznkm3d7KUByTWqMuMcEtteMAugrY8TbbbEEnimPZEA?cluster=devnet) |
| **MagicBlock Devnet RPC** | `https://rpc.magicblock.app/devnet` |
| **MagicBlock ER Validator (`devnet`)** | `MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57` (`https://devnet.magicblock.app`) |
| **MagicBlock TEE Validator (`devnet-tee`)** | `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo` (`https://devnet-tee.magicblock.app`) |
| **MagicBlock Delegation Program** | `DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh` |
| **MagicBlock Permission Program** | `ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1` |

---

## Quick Start

### Prerequisites

- Node.js `18+` and `npm`
- A Solana browser wallet extension (**Phantom**, **Solflare**, or **Backpack**) switched to **Devnet**

### Clone & Run Frontend

```bash
git clone https://github.com/sandman-sh/Blindly.git
cd Blindly/app
npm install
npm run dev
```

Open `http://localhost:5173`, connect your browser wallet on Devnet, pick your avatar, and create or join a live room.

### Production Build

```bash
cd app
npm run build
```

---

## Program Build & Deploy

Built for Solana **sBPFv3 (SIMD-0500)** using `platform-tools v1.58`, `anchor-lang`, `ephemeral-rollups-sdk 0.16.2`, and **Agave CLI `4.5.0`**.

```bash
# Build sBPFv3 binary
bash scripts/build_program.sh

# Upgrade an existing deployment on Solana Devnet
bash scripts/upgrade_program.sh
```

---

## Project Structure

```text
Blindly/
├── assets/
│   └── banner.jpg                  # README hero banner
├── programs/
│   └── dark_candle/
│       ├── Cargo.toml              # Anchor + ephemeral-rollups-sdk (access-control)
│       └── src/lib.rs              # Onchain rounds, escrow, delegation, avatars & emotes
├── app/
│   ├── index.html                  # App metadata & favicon links
│   ├── public/
│   │   ├── favicon.svg             # Vector brand mark
│   │   └── assets/                 # Custom logo & 3D hardware dock icons
│   └── src/
│       ├── App.tsx                 # Workspace shell, live room sync & wallet actions
│       ├── polyfills.ts            # Buffer polyfill loaded prior to SDK evaluation
│       ├── styles/forma.css        # Editorial light/dark design system & dock styling
│       ├── components/
│       │   ├── AsciiBackdrop.tsx   # Dynamic ASCII wave canvas
│       │   ├── CandleChart.tsx     # Resizable candlesticks, EMA-9, volume & OHLC crosshair
│       │   ├── Modals.tsx          # Rooms, Markets, Proof Ledger, Wallet/Avatar, Rules
│       │   └── PlayerAvatar.tsx    # 8 geometric SVG avatars & floating emote bubbles
│       └── lib/
│           ├── solana.ts           # PDAs, raw Anchor decoders, ER/TEE & wallet helpers
│           ├── prices.ts           # Binance REST/WS klines & CoinGecko logos
│           ├── genie.ts            # WAAPI macOS Genie minimize/restore animations
│           ├── audio.ts            # Web Audio feedback & ambient beat synth
│           └── types.ts            # Shared types & market definitions
├── scripts/
│   ├── build_program.sh            # Clean sBPFv3 build & initial deploy script
│   ├── upgrade_program.sh          # Incremental sBPFv3 rebuild & Devnet upgrade script
│   └── deploy_only.sh              # Standalone Agave CLI deploy helper
├── Anchor.toml
├── Cargo.toml
└── README.md
```

---

## Contributing & Issues

Issues and pull requests are welcome at [github.com/sandman-sh/Blindly](https://github.com/sandman-sh/Blindly).

## License

MIT — © [sandman-sh](https://github.com/sandman-sh)
