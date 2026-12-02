**12×12 Tactical Chess — Cross-Platform Online Multiplayer Master Plan**

> **Document Control & Baseline Scope**

| Attribute | Value |
|---|---|
| **Repository & Branch** | `chess-12` on branch `nhap-ui-2` (commit `41f36000a9b200c97acc6d122a4d15124497b0f3`) |
| **Ruleset & Protocol Baseline** | `RULESET_VERSION = '0.4'` (`12×12` board, `52` starting pieces, `PROTOCOL_VERSION = 1`) |
| **Target Client Platforms** | Web (`apps/web`), Desktop (`apps/desktop` — Tauri v2), Mobile (`apps/mobile` — Expo SDK 53+ & Skia) |
| **Backend & Persistence Stack** | Node.js 24 LTS + Fastify 5 + Socket.IO v4 + Redis 7 (`ioredis`) + MySQL 8.x (`InnoDB` + Drizzle ORM) |
| **Monorepo Toolchain** | `pnpm` Workspaces + Turborepo + TypeScript 7 (`strict: true`, `ES2022`) |
| **Excluded / Untouched Scope** | `src/bot/*` (14 files) & `src/selfPlay/*` — strictly untouched and excluded from online cross-play |

---

# 1. Executive Summary & Scope Constraints

## 1.1 Product Vision & Cross-Play Objectives

The existing **12×12 Tactical Chess** application on branch `nhap-ui-2` is a zero-dependency React 19 + TypeScript 7 + Vite 8 single-page prototype implementing a rich custom chess variant (`RULESET_VERSION = '0.4'`) with 144 squares (`A1`–`L12`), 52 identity-tracked pieces, Dragon directional fire cones with 2-turn delayed burn captures, Shielder orthogonal frontal-guard and cone-cancellation wards, and Necromancer graveyard resurrections. Today, all matches run strictly in browser memory (`Session` in `src/App.tsx`), with no user accounts, no persistent match history, no human match clocks, and no networking.

This plan specifies the complete engineering transformation required to evolve the `nhap-ui-2` codebase into a **unified, real-time cross-play online multiplayer product** across **Web**, **Desktop** (Windows, macOS, Linux), and **Mobile** (iOS, Android), backed by an **authoritative Node.js multiplayer backend** and **MySQL 8.x** persistence. Players on any platform will authenticate under a single cross-play identity, match via ELO-bucketed queues or universal 8-character Crockford Base32 room links (`/join/<code>`), play identical server-validated 12×12 rules with monotonic lag-compensated clocks, reconnect seamlessly across devices or mobile network transitions, and review full interactive replays.

## 1.2 Hard Scope Constraints & `src/bot/*` Quarantine

This architecture enforces four non-negotiable constraints:

1. **Zero Modifications to `src/bot/*`:** Per project scope, the existing chess AI bot (`src/bot/*`, 14 files) is **strictly untouched** (`0` bytes changed) and **completely excluded from online multiplayer cross-play**. No server bot endpoints, remote AI workers, or mobile bot runners are introduced.
2. **Online Fair-Play Isolation:** Online match views (`apps/web`, `apps/desktop`, `apps/mobile`) never mount `<BotEngineHost />`, never call `useBot` or `useBotHint`, and never bundle `src/bot/*` into online runtime chunks. An ESLint `no-restricted-imports` rule and a CI pull-request diff guard (`ci-pr.yml`) block any accidental edits to `src/bot/*`. If optional single-player local practice is retained on Web/Desktop, it sits behind a lazy-loaded offline route (`/practice/bot`) consuming `src/engine/*` via re-export shims.
3. **Zero Existing Source Edits During Planning:** This planning phase produces `plan/PLAN.md` and `plan/PLAN.docx` only; existing files in `src/`, `package.json`, `tsconfig.json`, and `vite.config.ts` remain unmodified.
4. **Authoritative Rules Parity:** All four runtimes (`apps/server`, `apps/web`, `apps/desktop`, `apps/mobile`) execute the exact same pure TypeScript rules engine (`@chess12/engine`, extracted from `src/engine/*`) so Dragon fire expiration, Shielder cancellation, Necromancer `baseType`/`hasMoved` preservation, castling transit checks, and repetition keys never diverge.

## 1.3 Key Architectural Decisions Summary

| Domain | Selected Architecture | Primary Justification Grounded in `nhap-ui-2` |
|---|---|---|
| **Monorepo** | `pnpm` Workspaces + Turborepo | Isolates pure ES2022 `@chess12/engine` and `@chess12/protocol` (no `"DOM"` lib) from browser UI while keeping `src/bot/*` untouched via 1-line shims in `src/engine/*.ts`. |
| **Shared Engine** | `@chess12/engine` + `verify.ts` | `src/engine/*` (5 files, 996 lines) has zero DOM/Node/bot dependencies; adding `parseAction`, UTF-16 `canonicalStateBytes`, pure-TS SHA-256 `stateHash`, and `replayMatch` enables server and Hermes/Web parity. |
| **Backend Server** | Node.js 24 LTS + Fastify 5 + Socket.IO v4 + Redis 7 | Matches `package.json` `engines.node`; single-writer Redis-leased `MatchActor` eliminates split-brain clock/fire races; Socket.IO Redis adapter scales fanout across pods. |
| **Database** | MySQL 8.x (`InnoDB`, `utf8mb4_unicode_ci`) + Drizzle ORM + `mysql2` | 16 normalized tables persist identity-bound 52-piece states, bounded snapshots (`core_state_json` + `repetition_counts_json`), and `user_id ASC` lock-ordered Glicko-2 updates. |
| **Wire Protocol** | `@chess12/protocol` (Zod v3/v4, Snapshot + Delta) | Wrapping pure `GameState` in `MatchSnapshot` + `<1 KB` `MatchDelta` avoids $O(N^2)$ `repetitionHistory` wire bloat and adds `timeout`, `resignation`, `abandoned`, and `aborted` outcomes. |
| **Web App** | `apps/web`: Vite 8 + React 19 + TanStack Router & Query + Zustand + Workbox PWA | Preserves existing 4-layer `Board.tsx` + `BoardVfxCanvas.tsx` + `PieceGlyph.tsx`; adds orientation flip, Pinned Tactical Action Strip, PointerEvents drag, `<MatchClock />` isolation, and scoped COOP/COEP. |
| **Desktop App** | `apps/desktop`: **Tauri v2** (over Electron) | Ships `~10–15 MB` installers and `~50–85 MB` idle RAM for Chess 12's `~401.6 KiB` Vite bundle; native OS `keyring`, system tray, `1200×860` (`min 980×700`) bounds, `chess12://` deep links, signed updater. |
| **Mobile App** | `apps/mobile`: **React Native + Expo SDK 53+ (New Arch, CNG) + Skia** | Shares `@chess12/engine`, `@chess12/protocol`, and `@chess12/ui-core` directly on Hermes; `@shopify/react-native-skia` delivers 60/120fps additive fire VFX; `1.65×` `-42pt` drag magnifier solves `~28pt` 12×12 squares. |
| **Auth & Rating** | Guest Upgrade + Email (Argon2id) + Google/Apple/Discord OAuth2 PKCE + Glicko-2 | Full-page Web PKCE avoids `COOP: same-origin` popup breakage; rotating refresh tokens detect reuse theft; Glicko-2 (`r0=1500, RD0=350, sigma0=0.06`) calibrates players on the new 12×12 variant. |

---

# 2. Existing Codebase Audit (`nhap-ui-2`)

## 2.1 Repository Baseline, Git History & Toolchain

Direct inspection of `c:\Users\VTS\OneDrive\Desktop\chess 12` confirms the workspace is checked out on a clean `nhap-ui-2` branch (`commit 41f36000a9b200c97acc6d122a4d15124497b0f3`, `"Nháp UI 2"`). `git diff --stat main..nhap-ui-2` affects 9 UI/entry files only (`index.html`, `src/App.tsx`, `src/styles.css`, and 6 files in `src/components/`), leaving `src/engine/*` and `src/bot/*` identical to `main`.

- **`package.json` (29 lines, 647 B):** `"name": "chess-12"`, `"type": "module"`, `"engines": { "node": "^22.12.0 || ^24.0.0 || >=26.0.0" }`. Runtime dependencies consist solely of `react@19.3.1` and `react-dom@19.3.1` (zero router, state library, WebSocket client, or backend driver). Dev dependencies are `@types/react@19.3.3`, `@types/react-dom@19.3.0`, `@vitejs/plugin-react@6.3.0`, `typescript@7.0.2`, `vite@8.4.0`, and `vitest@5.1.2`.
- **`tsconfig.json` (28 lines, 528 B):** Enforces `"strict": true`, `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`, `"isolatedModules": true`, `"verbatimModuleSyntax": true`, `"noFallthroughCasesInSwitch": true`, and `"noEmit": true`. Note that `"lib": ["ES2022", "DOM", "DOM.Iterable"]` and `"types": ["vite/client"]` are currently global, which must be split per workspace package during monorepo extraction.
- **`vite.config.ts` (17 lines, 360 B):** Applies `isolationHeaders` (`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`) to both `server.headers` and `preview.headers` to unlock `SharedArrayBuffer` for Lazy SMP in `src/bot/execute.ts`.
- **`index.html` (15 lines, 823 B) & `public/`:** Minimal SPA shell (`<meta name="theme-color" content="#121418" />`, inline SVG data-URI favicon, `/src/main.tsx` entry). No `public/` directory, PWA manifest, or service worker exists.
- **Production Bundle Baseline (`dist/assets/`):** `index-CiTR1uWl.js` (`310,387` B), `bot.worker-CmXYHzA-.js` (`75,066` B), `index-Bmsoh81t.css` (`25,835` B) — **`411,288` B (`~401.6 KiB`)** total JS+CSS payload.
- **Verified Baseline Checks:** `npm run typecheck` (`tsc --noEmit`) exits `0`, and `npm test` (`vitest run`) passes **11 test files, 110 tests** (`movement.test.ts` 17, `game.test.ts` 11, `shielder.test.ts` 22, `dragon.test.ts` 15, `necromancer.test.ts` 11, `bot.test.ts` 18, `botStrengthAndTactics.test.ts` 6, `selfPlayRun.test.ts` 1, `selfPlaySearch.test.ts` 2, `selfPlayStats.test.ts` 4, `fastBoardParity.test.ts` 3).

## 2.2 Pure Rules Engine (`src/engine/*` — 5 Files, 996 Lines)

The core variant ruleset (`RULESET_VERSION = '0.4'`) is cleanly encapsulated in five modules totaling 996 lines (`36,677` B) with **zero DOM, React, Vite, Node.js, or `src/bot/*` imports**, zero randomness (`Math.random`, `Date`, `crypto`), and plain JSON-serializable state structures.

| File | Lines | Size | Primary Responsibility & Key Exported Symbols |
|---|---:|---:|---|
| `src/engine/model.ts` | 244 | 6,675 B | `BOARD_SIZE` (`12`), `FILES` (`"ABCDEFGHIJKL"`), `COLORS`, `PROMOTION_TYPES`, `RULESET_VERSION` (`'0.4'`), `RESURRECTION_LIMIT`, `PieceType`, `Square`, `Piece`, `FireEffect`, `FireState`, `Action` (`MoveAction` \| `DragonAction` \| `CastleAction` \| `ResurrectionAction`), `GameStatus`, `TurnRecord`, `GameState`, `createPosition`, `squareName`, `parseSquare`, `remainingResurrections` |
| `src/engine/fire.ts` | 132 | 4,884 B | `fireCone`, `turnsRemaining`, `isBurnable`, `isHostileFire`, `firePreview`, `igniteFire`, `expireFire`, `shielderAxis` |
| `src/engine/movement.ts` | 191 | 5,872 B | `isFrontalAttack` (Shielder), `canCaptureDirect`, `enPassantVictim`, `moveDestinations`, `attacksSquare` |
| `src/engine/rules.ts` | 337 | 15,831 B | `kingOf`, `isSquareAttacked`, `isInCheck`, `livingNecromancers`, `resurrectionBlock`, `safeTransitions`, `safeActions`, `describeTurn`, `simulateAction`, `sameAction`, `dragonPreview`, `actionFireRisk`, `positionKey`, `actionLanding` |
| `src/engine/game.ts` | 92 | 3,415 B | `evaluateStatus`, `automaticDraw`, `claimableDraws`, `startPosition`, `createGame`, `legalActions`, `applyAction`, `claimDraw`, `agreeDraw`, `Session`, `createSession`, `updateSession`, `undo` |

**Variant Rules & Persistence-Critical Invariants:**

- **12×12 Formation & Persistent Piece Identity (`model.ts:139–142, 195–244`):** 26 pieces per side (52 total). `BACK_RANK` is `["rook", "knight", "necromancer", "dragon", "bishop", "queen", "king", "bishop", "dragon", "necromancer", "knight", "rook"]` on rank `0` (White) and `11` (Black); two Shielders spawn at `F2, G2` and `F11, G11`; twelve Pawns spawn on `A3..L3` and `A10..L10`. Each `Piece` carries a deterministic `id` (`"${color}-${squareName(spawnSquare)}"`), `baseType`, `type`, `spawnSquare`, `currentSquare`, `hasMoved`, and `promoted`.
- **Dragon & Delayed Fire Zones (`fire.ts:18–120`, `rules.ts:166–181`):** Moves like a Knight and submits `DragonAction` with `fireTiming: 'none' | 'before' | 'after'`. `fireCone(origin, color)` projects 4 forward squares (`[0,+d], [-1,+2d], [0,+2d], [+1,+2d]`). `igniteFire()` stamps `id = [owner, file, rank, currentTurnIndex].join(':')` and `expiresAfterTurn = currentTurnIndex + 1` (survives ignition turn and opponent's reply). `expireFire()` runs at the end of every turn, capturing `isBurnable` enemy pieces (`type !== 'king' && type !== 'shielder'`) into `graveyard` and resetting `halfMoveClock`. Active hostile fire puts the enemy King in check (`rules.ts:78–82`).
- **Shielder (`movement.ts:19–37, 110–113`, `fire.ts:34, 50, 122–132`):** Slides 1–3 orthogonal squares, is immune to fire (`isBurnable` returns `false`), blocks direct frontal attacks on the same file (`isFrontalAttack`), and **cancels an entire new Dragon `fireCone`** if any Shielder of either color occupies any square of the cone (`firePreview` / `igniteFire`).
- **Necromancer & Resurrection (`model.ts:22–27`, `rules.ts:106–139`):** Steps 1 square in 8 directions or spends a turn on `ResurrectionAction`, reviving an ally from `graveyard[color]` onto its empty `spawnSquare` subject to `RESURRECTION_LIMIT` (`3` Pawns; `1` each of Queen, Rook, Bishop, Knight, Necromancer, Dragon, Shielder; `0` Kings). `revive()` (`rules.ts:132–139`) restores `type: baseType, promoted: false` while **preserving `hasMoved`** (so previously moved pawns cannot double-step, and `positionKey` tracks `hasMoved` on captured pawns).
- **12×12 Castling (`rules.ts:11–14, 89–104`):** King spawns on `G` (file `6`). `kingSide` moves King `G→I` (`8`) and Rook `L→H` (`11→7`, clearing `H..K`); `queenSide` moves King `G→E` (`4`) and Rook `A→F` (`0→5`, clearing `B..F`). Checks unmoved pieces, clear path, no check on origin/transit/landing, and no `isHostileFire` on transit/landing.
- **Endgame Precedence & Repetition (`game.ts:12–74`, `rules.ts:298–321`):** Checkmate and Stalemate take precedence over automatic draws (`bare-kings`, `fivefold` `>=5`, `seventy-five-move` `>=150`); claimable draws are `threefold` (`>=3`) and `fifty-move` (`>=100`). Note two multiplayer gaps: (1) `GameStatus` has no `resignation`, `timeout`, `abandonment`, or `aborted` states; (2) `claimDraw` / `agreeDraw` do not append to `moveHistory`, `applyAction` trusts the TS shape of `requested: Action` without runtime schema bounds checking, and `positionKey()` uses `.localeCompare()` (`rules.ts:307, 312`), which must remain unchanged for `src/bot/fastBoard.ts:1373` parity while online cryptographic state verification uses a dedicated UTF-16 codepoint hash.

## 2.3 Frontend Shell, Board, VFX & Styling (`src/App.tsx`, `src/components/*`, `src/styles.css`)

| File | Lines | Size | Coupling & Online Gaps Identified |
|---|---:|---:|---|
| `src/App.tsx` | 1,009 | 47,629 B | Monolithic local `Session` state (`:405`), `mode` (`local\|white\|black\|self-play`), `localStorage['chess12-theme']`, `<dialog>` modals, inline `History`/`Graveyard`/`Rules`/`SpectatorStats`, direct bot imports (`:4–8`), zero match clocks or auth/routing. |
| `src/components/Board.tsx` | 397 | 15,520 B | 4-layer `.board` stack (`.board-surface` 144 buttons, `.pieces-layer` `translate3d` + WAAPI leap/revive + `burnGhosts`, `<BoardVfxCanvas />`, `.board-hud-layer`). Hardcodes White-at-bottom (`ranks = [11..0]`, `files = A..L` at `:11–12, 286, 355, 380`); click/keyboard only (no pointer drag). |
| `src/components/BoardVfxCanvas.tsx` | 936 | 31,063 B | `BLEED = 20`, `ResizeObserver`, DPR capped at `2`, pre-baked sprite cache, on-demand `requestAnimationFrame` `'lighter'` flame tongues (6 outer + 3 inner per fire) & `<=280` particles, `prefers-reduced-motion` support. Hardcodes `(BOARD_SIZE - 1 - sq.rank)` at `:129, 645, 731`; lacks `clearPendingBursts()` on optimistic rollback. |
| `src/components/PieceGlyph.tsx` | 224 | 8,069 B | Inline SVG `<PieceGlyphDefs />` global `<linearGradient>` IDs (`#pg-white`, `#pg-black`, etc.) referenced by `<PieceGlyph />`. Works in single web DOM; invalid across isolated `react-native-svg` `<Svg>` trees on Mobile. |
| `src/styles.css` | 1,090 | 31,675 B | `:root[data-theme="dark"\|"light"]` tokens (`:1–56`), 2-column `.game-layout` collapsing to 1-column at `@media (max-width: 959px)` (`:1032`), narrowing down to `280px`. On `<960px`, `.console-column` (Dragon timing, `"Confirm dragon turn"`, Necromancer revival list) drops below the fold. |

## 2.4 Chess AI Bot Boundary (`src/bot/*` — 14 Files, Untouched)

The bot subsystem consists of **14 files**: `bot.worker.ts`, `evaluation.ts`, `execute.ts`, `fastBoard.ts`, `moveOrder.ts`, `openingBook.ts`, `profiles.ts`, `protocol.ts`, `pst.ts`, `search.ts`, `see.ts`, `tt.ts`, `useBot.ts`, and `zobrist.ts` (plus `src/selfPlay/{run,stats}.ts` and `scripts/self-play.mjs`).

- **Outbound Imports:** `src/bot/*` imports **only** from `../engine/model`, `../engine/game`, and `../engine/rules` (specifically `positionKey` in `openingBook.ts` and exact format parity in `fastBoard.ts:1373`), plus React/Web Worker APIs in `useBot.ts`, `execute.ts`, and `bot.worker.ts`.
- **Inbound Coupling:** Outside `src/tests/*` and `src/selfPlay/*`, only `src/App.tsx` (`:4–8`), `src/components/BotEngineHost.tsx` (244 lines), `src/components/BotPanel.tsx` (205 lines), and `src/components/botTelemetryStore.ts` (71 lines) touch `src/bot/*`. `BotEngineHost.tsx` already isolates `useBot`/`useBotHint` behind a renderless memoized host component, making it clean to exclude completely from online routes without touching a single line of `src/bot/*`.
- **`SharedArrayBuffer` Fallback (`execute.ts:16–29, 156–162`):** `execute.ts` checks `crossOriginIsolated` before allocating a 16 MB `SharedArrayBuffer` TT and already falls back cleanly to standard Web Workers when COOP/COEP is absent.

---

# 3. Target Cross-Platform System Architecture

## 3.1 End-to-End Topology & Data Flow

```text
+--------------------+     +-----------------------+     +------------------------+
|  apps/web (PWA)    |     | apps/desktop (Tauri2) |     | apps/mobile (Expo RN)  |
|  Vite + React 19   |     | Rust Host + WebView   |     | Hermes + Skia + RNGH   |
|  @chess12/engine   |     | @chess12/engine       |     | @chess12/engine        |
|  @chess12/ui-core  |     | @chess12/ui-core      |     | @chess12/ui-core       |
|  @chess12/ui-dom   |     | @chess12/ui-dom       |     | Native Skia/Sheet UI   |
+---------+----------+     +-----------+-----------+     +-----------+------------+
          |                            |                             |
          +----------------------------+-----------------------------+
                                       |
                   HTTPS REST (/api/v1) + WSS (/v1/game Socket.IO)
                                       |
                    +------------------v------------------+
                    |   Edge CDN / TLS 1.3 ALB / Proxy    |
                    |   (Static Web + Updates + WSS Sticky)|
                    +------------------+------------------+
                                       |
           +---------------------------+---------------------------+
           |                                                       |
+----------v-----------+   Redis Streams / PubSub     +------------v-----------+
|  apps/server Pod A   |<---------------------------->|   apps/server Pod B    |
|  Fastify 5 + IO v4   |   @socket.io/redis-adapter   |   Fastify 5 + IO v4    |
|  MatchActor Leases   |                              |   MatchActor Leases    |
|  @chess12/engine     |                              |   @chess12/engine      |
+-----+----------+-----+                              +-----+------------+-----+
      |          |                                          |            |
      |          +--------------------+---------------------+            |
      |                               |                                  |
+-----v-------------------------------v-----+   +------------------------v-----+
|             Redis 7 Cluster               |   |        MySQL 8.x (InnoDB)    |
| - match:owner:{id} single-writer leases   |   | - Primary (writes, TX settle)|
| - match:state:{id} live checkpoints       |   | - Read Replica (replays, LB) |
| - mm:queue:{ver}:{pool}:{rated} ZSETs     |   | - 16 tables (Drizzle + mysql2|
| - presence:{userId}, rate limits, WS bus  |   | - PITR binlogs + S3 archive  |
+-------------------------------------------+   +------------------------------+

[QUARANTINED / UNTOUCHED]: src/bot/* (14 files) — zero imports in server, mobile, or online routes.
```

## 3.2 Authoritative Server Model & Cross-Play Guarantees

1. **Single Source of Rules Truth:** `apps/server` executes `@chess12/engine` (`applyAction`, `claimDraw`, `agreeDraw`, `evaluateStatus`) on every incoming move. Clients also run `@chess12/engine` locally to render legal destinations, `dragonPreview`, `actionFireRisk`, `shielderAxis`, and optimistic move animations at 0ms local latency—never committing state permanently without server acknowledgement (`match.action_ack` / `match.delta`).
2. **Single-Writer Match Ownership:** Each live match is owned by exactly one `MatchActor` event loop on one `apps/server` pod via a Redis lease (`match:owner:{matchId}`), eliminating race conditions between concurrent move submissions, Dragon fire expiration, and timeout timers.
3. **Canonical Addressing Across Perspectives:** Wire payloads exclusively transmit 0-based `Square { file: 0..11, rank: 0..11 }` and persistent `Piece.id` (`"white-G1"`). Flipping the board for Black players is strictly a client projection (`boardCoords.ts`), ensuring identical coordinates across Web, Desktop, and Mobile.
4. **Device-Agnostic Identity & Handoff:** Match seats bind to `userId`, not device sockets. A player can queue on Desktop, receive a push alert or open an active match on Mobile (`GET /api/v1/me/active-match`), and finish the game seamlessly on Web.

## 3.3 Platform Capability & Technology Matrix

| Capability | Web (`apps/web`) | Desktop (`apps/desktop`) | Mobile (`apps/mobile`) |
|---|---|---|---|
| **Shell / Runtime** | Vite 8 + React 19 + Workbox PWA | Tauri v2 (Rust + OS WebView) | React Native + Expo SDK 53+ (Hermes, New Arch, CNG) |
| **Board & VFX Renderer** | HTML5 Grid + SVG + Canvas 2D (`BoardVfxCanvas`) | Shared `@chess12/ui-dom` (WebView2 / WKWebView / WebKitGTK) | `BoardGrid` + Pre-rasterized Skia `SkImage` glyphs + `BoardVfxSkia` (`BlendMode.Plus`) |
| **12×12 Touch / Input** | PointerEvents drag (`-0.8*sq` touch offset) + Tap + Keyboard | Mouse + Hover `'after'` preview + Roving Keyboard + Shortcuts | Tap + `1.65×` `-42pt` drag magnifier + Pinch Zoom + `@gorhom/bottom-sheet` |
| **Secure Refresh Token** | `HttpOnly; Secure; SameSite=Lax` Cookie | Rust `keyring` v3 (Win Cred Mgr / Keychain / Secret Service) | `expo-secure-store` (iOS Keychain / Android Keystore) |
| **OAuth2 Flow** | Full-page Redirect + PKCE (COOP-safe) | System Browser + PKCE + `chess12://` / Loopback | Apple Sign-In (`expo-apple-authentication`) + Google Native + PKCE |
| **Push / Background** | Web Push (VAPID) + `<title>` pulse | `tauri-plugin-notification` + Tray + Focus-aware flash | Direct FCM v1 & APNs HTTP/2 (`expo-notifications`) + `AppState` resync |
| **Deep Links / Invites** | `https://play.chess12.app/join/<code>` | `chess12://join/<code>` + `single-instance` | iOS Universal Links (`AASA`) + Android App Links (`assetlinks.json`) |
| **Updates** | Instant CDN deploy + SW prompt | `tauri-plugin-updater` (Ed25519 signed `latest.json`) | Store binaries (EAS Build/Submit) + JS OTA (`expo-updates`) |

---

# 4. Monorepo Transformation Plan (`pnpm` + Turborepo)

## 4.1 Target Workspace Layout

```text
chess-12/
├── package.json                  # Root workspace scripts & pnpm catalog/overrides
├── pnpm-workspace.yaml           # packages: ["apps/*", "packages/*"]
├── turbo.json                    # Pipeline DAG: build, typecheck, test, lint, db:migrate
├── tsconfig.base.json            # Shared strict TS7 config (ES2022, verbatimModuleSyntax)
├── .github/workflows/            # ci-pr.yml (bot guard) + cd-{server,web,desktop,mobile}.yml
├── plan/                         # /plan deliverables (PLAN.md, PLAN.docx)
├── packages/
│   ├── engine/                   # @chess12/engine — pure TS rules (from src/engine/* + verify.ts)
│   ├── protocol/                 # @chess12/protocol — Zod schemas, WS/REST DTOs, TimeControls
│   ├── ui-core/                  # @chess12/ui-core — tokens, piece SVG paths, stores, boardCoords
│   └── ui-dom/                   # @chess12/ui-dom — shared React DOM Board, VFX Canvas, Seats, HUD
├── apps/
│   ├── server/                   # @chess12/server — Node 24 Fastify 5 + Socket.IO + Redis + Drizzle/MySQL
│   ├── web/                      # @chess12/web — Vite 8 + React 19 PWA (+ lazy /practice/bot)
│   ├── desktop/                  # @chess12/desktop — Tauri v2 (Rust shell + PlatformAdapter)
│   └── mobile/                   # @chess12/mobile — Expo SDK 53+ RN + Skia + BottomSheet
├── src/
│   ├── engine/*.ts               # 1-line re-export shims -> @chess12/engine/* (zero bot breakage)
│   ├── bot/                      # QUARANTINED & UNTOUCHED (all 14 files, 0 bytes modified)
│   ├── selfPlay/                 # Preserved intact for scripts/self-play.mjs
│   └── tests/                    # Existing bot & parity tests preserved intact
└── scripts/self-play.mjs         # Preserved intact
```

## 4.2 `@chess12/engine` Extraction & Verification Additions

1. **Zero-Dependency Extraction:** Move the implementation of `src/engine/{model,fire,movement,rules,game}.ts` into `packages/engine/src/` with `"lib": ["ES2022"]` and `"types": []` in `packages/engine/tsconfig.json`, guaranteeing compile-time rejection of any accidental `window`, `document`, or `node:*` reference. Export subpath entry points (`"."`, `"./model"`, `"./fire"`, `"./movement"`, `"./rules"`, `"./game"`, `"./verify"`) using NodeNext-compatible ESM output.
2. **Preserve `positionKey()` & `src/bot/*` Untouched:** Keep `positionKey(state)` (`rules.ts:298–321`) verbatim so `src/bot/fastBoard.ts:1373` parity holds 100%. Replace `src/engine/{model,fire,movement,rules,game}.ts` with 1-line re-export shims (`export * from '@chess12/engine/model'`, etc.) so all `../engine/*` imports across the 14 untouched files in `src/bot/*` resolve identically.
3. **Add `packages/engine/src/verify.ts` for Multiplayer Integrity:**
   - `parseAction(raw: unknown): Action | null`: Runtime structural and bounds validator verifying exact `kind` discriminant, non-empty piece IDs, integer `inBounds(destination)`, valid `PROMOTION_TYPES` / `DragonFireTiming` / `CastleSide`, and rejecting unexpected extra keys before calling `applyAction()`.
   - `canonicalStateBytes(state: GameState): Uint8Array`: Deterministic serializer over rules-significant fields (`RULESET_VERSION`, `currentPlayer`, `castlingRights`, `enPassant`, sorted `pieces`, sorted `graveyard`, `resurrectionState`, sorted active fire normalized by `turnsRemaining`, `halfMoveClock`, `fullMoveNumber`, `status`, and repetition counts) using **UTF-16 codepoint comparison (`a < b ? -1 : a > b ? 1 : 0`)** instead of locale-sensitive `localeCompare`.
   - `stateHash(state: GameState): string`: Synchronous **pure-TypeScript SHA-256** hex digest over `canonicalStateBytes(state)` (zero `node:crypto` or async `crypto.subtle` divergence across Node 24, browsers, WebViews, and React Native Hermes, executing in `< 1 ms`).
   - `TurnEvent` & `replayMatch(events, initialState = createGame())`: Extended replay log covering `{ kind: 'action', action } | { kind: 'claim-draw', reason } | { kind: 'agree-draw' }` so `claimDraw` and `agreeDraw` (currently unrecorded in `moveHistory`) are deterministically auditable and hash-verified at every ply.

## 4.3 `@chess12/protocol` & `@chess12/ui-core` / `@chess12/ui-dom` Boundaries

- **`@chess12/protocol`:** Depends only on `zod` and `@chess12/engine` (`lib: ["ES2022"]`). Owns `PROTOCOL_VERSION = 1`, `RULESET_VERSION = '0.4'`, `TimeControl` presets, `MatchSnapshot`, `MatchDelta`, `ClockSnapshot`, `MatchTermination`, REST request/response DTOs, Socket.IO event schemas, and canonical error codes (`UPGRADE_REQUIRED`, `STALE_PLY`, `ILLEGAL_ACTION`, etc.).
- **`@chess12/ui-core`:** Platform-agnostic TypeScript (`@chess12/engine`, `@chess12/protocol`, `zustand`, peer `react`, zero DOM/CSS/RN imports). Contains theme token palettes (extracted from `src/styles.css:1–56`), raw SVG vector path/circle data for all 9 `PieceType`s (extracted from `src/components/PieceGlyph.tsx`), `boardCoords.ts` (`toVisualRow`, `toVisualCol`, orientation-aware arrow deltas), `boardSelection.ts` (selection, `timing`, `pending` Dragon preview, promotion, fire-risk gate), `formatMove.ts` (`PairedTurn`, notation, `drawNames`), Zustand stores (`useAuthStore`, `useSocketStore`, `useLiveMatchStore`, `usePreferencesStore`), `MatchSocketClient`, and the `PlatformAdapter` interface.
- **`@chess12/ui-dom`:** Shared React DOM + Canvas 2D layer consumed by **Web (`apps/web`) and Desktop (`apps/desktop`)** only (never imported by `apps/mobile`). Contains the refactored orientation-aware `Board.tsx` (memoized `<BoardSquare />`, PointerEvents drag-and-drop), `BoardVfxCanvas.tsx` (`vfxTier` + `clearPendingBursts()`), `PieceGlyph.tsx`, `BoardSeat.tsx` + `<MatchClock />`, `TacticalActionBar`, `Rules`, `History`, `Graveyard`, and `styles.css`.

## 4.4 `turbo.json`, TypeScript Profiles & Zero-Regression Migration Sequence

- **`tsconfig` Profiles:** `tsconfig.base.json` retains `strict: true`, `target: "ES2022"`, `verbatimModuleSyntax: true`. `packages/engine` & `packages/protocol` set `lib: ["ES2022"], types: []`; `apps/server` adds `types: ["node"]`; `packages/ui-dom` & `apps/web` add `DOM`, `DOM.Iterable`, `jsx: "react-jsx"`; `apps/mobile` extends Expo's `tsconfig.base` with isolated React resolution if Expo SDK 53 requires `react@19.0.x` alongside Web's `react@19.3.1` (`pnpm` `node-linker` / workspace overrides prevent Metro from resolving `react-dom`).
- **`turbo.json` DAG:** `build` (`dependsOn: ["^build"]`, `outputs: ["dist/**"]`), `typecheck` (`dependsOn: ["^typecheck"]`), `test` (`dependsOn: ["^build"]`), `lint`, `db:migrate` (`cache: false`), `dev` (`persistent: true, cache: false`).
- **6-Step Extraction Sequence:**
  - **Step 0.1:** Initialize `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (`corepack enable pnpm`).
  - **Step 0.2:** Extract `src/engine/*` → `packages/engine/src/`, add `verify.ts`, leave 1-line shims in `src/engine/*.ts`.
  - **Step 0.3:** Run existing Vitest suite (`fastBoardParity.test.ts`, `bot.test.ts`, `selfPlay*.test.ts`) unmodified; verify `git diff -- src/bot/` is empty.
  - **Step 0.4:** Implement `@chess12/protocol` with Zod contracts and round-trip tests.
  - **Step 0.5:** Extract `@chess12/ui-core` and `@chess12/ui-dom` from `src/App.tsx`, `src/components/*`, and `src/styles.css`.
  - **Step 0.6:** Wire `apps/web`, `apps/server`, `apps/desktop` (Tauri v2), and `apps/mobile` (Expo SDK 53+).

---

# 5. Backend & Real-Time Multiplayer Design (`apps/server`)

## 5.1 Runtime Stack & Service Modules

| Layer | Technology | Role in `apps/server` |
|---|---|---|
| **Runtime** | Node.js 24 LTS (ESM, TS 7 `strict`) | Matches `package.json` `engines.node`; `process.hrtime.bigint()` monotonic clocks; native fast crypto. |
| **HTTP / REST** | Fastify 5 + `fastify-type-provider-zod` | Auth, guest upgrade, OAuth callbacks, rooms, `/me/active-match`, replays, leaderboards, reports, health (`/healthz`, `/readyz`). |
| **Real-Time WS** | Socket.IO v4 (`/v1/game`) + `@socket.io/redis-adapter` | Cross-platform Web/Mobile/Desktop real-time transport with automatic WS/long-polling fallback, room fanout (`match:{id}`, `spectate:{id}`), acks, and heartbeats. |
| **State & Matchmaking** | Redis 7 (`ioredis`) | Single-writer `MatchActor` leases, live match checkpoints, Lua atomic matchmaking ZSETs, presence hashes, rate limits, WS cross-pod RPC. |
| **Persistence** | MySQL 8.x + Drizzle ORM + `mysql2/promise` | Durable users, sessions, Glicko-2 ratings, rooms, matches, append-only plies, bounded snapshots, social/moderation tables. |

## 5.2 Single-Writer `MatchActor` & Horizontal Scaling Topology

Chess clocks, Dragon fire expiration ordering, idempotency deduplication, and `applyAction()` transitions must execute strictly sequentially per match. Allowing two backend pods to handle concurrent moves for the same `matchId` would risk split-brain state.

1. **Lease Acquisition & Fencing:** When a match starts or recovers, a pod acquires a Redis lease:
   `SET match:owner:{matchId} {nodeId}:{fenceToken} NX PX 15000`
   and renews it every `5,000 ms`. Every Redis checkpoint write checks the `fenceToken` via Lua to prevent zombie pods from overwriting state after a GC pause.
2. **Cross-Pod Command Forwarding:** Clients connect through an L7 load balancer (sticky routing preferred, not required). If a `match.submit_action` event arrives at Pod B while Pod A holds the lease for `matchId`, Pod B forwards the command over a Redis Stream/channel (`node:cmd:{podAId}`) and awaits the result—guaranteeing all `applyAction` and clock mutations execute inside Pod A's single in-memory `MatchActor` loop, while `@socket.io/redis-adapter` broadcasts `match.delta` to all connected players and spectators across pods.
3. **Checkpoint & Sub-15s Failover:** After every accepted ply, draw offer, or clock event, the owning `MatchActor` writes a compact JSON checkpoint (`match:state:{matchId}`, 24h TTL, containing core `GameState` + `repetitionCounts` + last `50` `MatchDelta`s + `clocks` + `idempotencyCache`). If Pod A crashes, the lease expires in `<= 15s`; the next incoming request or reconnect acquires a new lease, hydrates `MatchActor` from Redis (or falls back to MySQL `match_snapshots` + tail `match_moves` replay), and re-arms the clock timer.

## 5.3 8-Step Authoritative Move Validation Pipeline

Every `match.submit_action` entering `MatchActor` executes sequentially through an 8-step pipeline:

1. **Auth & Seat Turn Check:** Verify authenticated `userId` owns `white` or `black` seat and `seatColor === state.currentPlayer`.
2. **Version & Schema Guard:** Assert `rulesetVersion === RULESET_VERSION` (`'0.4'`); parse `action` with `@chess12/protocol` Zod schema + `@chess12/engine/verify` `parseAction()` (`MoveAction | DragonAction | CastleAction | ResurrectionAction`).
3. **Lifecycle Guard:** Reject with `MATCH_ENDED` if `matchStatus !== 'active'`.
4. **Idempotency & Sequence Check:**
   - If `idempotencyCache.has(idempotencyKey)` (within last 20 plies), immediately return the cached `match.action_ack` (handles mobile cellular retries safely).
   - If `expectedPly < state.moveHistory.length`, return `STALE_PLY` + emit `match.snapshot` recovery; if `expectedPly > state.moveHistory.length`, return `OUT_OF_ORDER_PLY`.
5. **Rules Execution (`@chess12/engine`):** Call `const nextState = applyAction(state, action)`. If `null`, reject with `ILLEGAL_ACTION` (covers illegal destinations, Shielder frontal blocks, Dragon cone/knight checks, Necromancer quota/occupied spawn, castling across check/fire, missing promotion choice, or post-fire self-check).
6. **Monotonic Clock Debit & Lag Grace:**
   - Capture `nowMonoNs = process.hrtime.bigint()`; compute `elapsedMs = Number(nowMonoNs - clock.turnStartedMonoNs) / 1_000_000`.
   - Apply bounded lag compensation: `graceMs = Math.min(player.halfRttMs, MAX_LAG_GRACE_MS)` where **`MAX_LAG_GRACE_MS = 200`**.
   - `billableMs = Math.max(0, elapsedMs - graceMs)`.
   - If `ply >= 2` and `clock[movingColor] - billableMs <= 0`: trigger **Timeout Adjudication** immediately instead of committing the move.
   - Otherwise (for `ply >= 2`), update `clock[movingColor] = remainingMs + clock.incrementMs`, switch `activeColor = nextState.currentPlayer`, set `turnStartedMonoNs = nowMonoNs`, and re-arm the timeout timer.
7. **Hash, Checkpoint & Queue Flush:** Compute `stateHash(nextState)` (pure-TS SHA-256), clear any `pendingDrawOfferBy = null` (moving declines open draw offers), update Redis checkpoint (`match:state:{matchId}`), and enqueue async MySQL ply insert (flushed synchronously on match end).
8. **Broadcast & Settlement:** Increment `seq += 1`, emit `match.action_ack` (`accepted: true`) to mover, broadcast `match.delta` to `match:{matchId}` and `spectate:{matchId}`. If `nextState.status.kind !== 'active'`, transition `MatchActor` to `terminated`, cancel timers, execute the atomic MySQL settlement + Glicko-2 transaction, and broadcast `match.ended`.

## 5.4 Server-Monotonic Clocks, First-Move Abort & Disconnect Grace

- **Monotonic Timing:** Turn elapsed time is measured strictly via `process.hrtime.bigint()` (immune to NTP wall-clock jumps), while `serverEpochMs` (`Date.now()`) is included in `ClockSnapshot` solely for client UI interpolation.
- **First-Move Abort (`ply 0` & `ply 1`):** Main player clocks do not decrement until both sides have played 1 move. Instead, a per-side `firstMoveAbortMs` timer runs (`15s` Bullet, `20s` Blitz, `30s` Rapid/Classical). Expiry ends the match as `{ kind: 'aborted', reason: 'first_move_timeout' }` with zero rating change.
- **Timeout Enforcement:** A local `setTimeout` (`remainingMs + MAX_LAG_GRACE_MS + 50 ms`) backed by a Redis `clocks:deadlines` sorted set triggers flagfall even if the active player stops sending packets. Because `src/engine/game.ts:28` defines `'bare-kings'` as the sole automatic insufficient-material draw in 12×12 Chess (even `K+N vs K` remains `'active'`), any active-position flagfall resolves cleanly to `{ kind: 'timeout', winner: opposite(activeColor) }`.
- **Disconnect Grace:** When a player has `0` active sockets for `matchId`, `MatchActor` broadcasts `presence.status` (`connected: false`, `graceExpiresAtEpochMs`) and starts a grace timer (`min(remainingMs, graceMs)`, where `graceMs` is `20s` Bullet, `45s` Blitz/Rapid, `90s` Classical). **The player's main chess clock keeps ticking during disconnect** to prevent tactical stalling; if grace expires first, the match ends as `{ kind: 'abandoned', winner: opposite(color) }`.

---

# 6. MySQL 8 Database Schema, Migrations & Data Lifecycle

## 6.1 Engine-to-Database Mapping & InnoDB Design Conventions

Standard chess databases rely on FEN/PGN strings, which **cannot represent 12×12 Tactical Chess (`RULESET_VERSION = '0.4'`)**. `src/engine/model.ts:57–66, 123–137` and `rules.ts:298–321` require persisting:
- **52 identity-bound `Piece` records** (`id` like `"white-E3"`, `baseType` so promoted pawns revive as `'pawn'`, `spawnSquare` for Necromancer revival targeting, and `hasMoved` even while captured in `graveyard`—verified in `src/tests/game.test.ts:100–103`),
- **`resurrectionState` quotas** per color per piece type (`RESURRECTION_LIMIT`),
- **Multi-turn `fireState`** (`currentTurnIndex` and `FireEffect.expiresAfterTurn`), and
- **4 typed `Action` variants** (`move`, `dragon`, `castle`, `resurrect`).

To persist this cleanly in MySQL 8.x (`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`):
1. **Clustered Primary Keys + UUIDv7 Public IDs:** Every table uses `BIGINT UNSIGNED AUTO_INCREMENT` for its internal InnoDB clustered `PRIMARY KEY` (8 bytes, monotonic append, preventing UUIDv4 B-tree page splits), paired with `public_id CHAR(36)` (application-generated UUIDv7) on externally exposed entities (`users`, `custom_rooms`, `matches`).
2. **UTC Millisecond Timestamps:** All temporal columns use `DATETIME(3) NOT NULL` in UTC, avoiding `TIMESTAMP`'s 2038 limit and supporting sub-second move ordering.
3. **Bounded Snapshots ($O(1)$ Size):** Instead of persisting the quadratically growing `GameState.repetitionHistory` string array inside every checkpoint, `match_snapshots` stores `core_state_json` (board, pieces, graveyard, currentPlayer, resurrectionState, fireState, castlingRights, enPassant, halfMoveClock, fullMoveNumber, status) alongside `repetition_counts_json` (`Record<string, number>`), keeping snapshots ~5–8 KB regardless of ply count.
4. **Fixed-Width Hashes:** `initial_state_hash`, `final_state_hash`, `position_hash`, `refresh_token_hash`, and `token_hash` use `BINARY(32)` (SHA-256).

## 6.2 Complete 16-Table InnoDB DDL Specification

### 6.2.1 Identity, Auth & Sessions (`users`, `user_identities`, `user_sessions`)

```sql
CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  username VARCHAR(32) NOT NULL,
  username_normalized VARCHAR(32) GENERATED ALWAYS AS (LOWER(username)) STORED,
  display_name VARCHAR(64) NOT NULL,
  avatar_url VARCHAR(512) NULL,
  account_type ENUM('guest', 'registered') NOT NULL DEFAULT 'guest',
  role ENUM('player', 'moderator', 'admin') NOT NULL DEFAULT 'player',
  status ENUM('active', 'restricted', 'suspended', 'banned', 'deleted') NOT NULL DEFAULT 'active',
  token_version INT UNSIGNED NOT NULL DEFAULT 1,
  color_balance TINYINT NOT NULL DEFAULT 0, -- Clamped [-3, +3] for matchmaking color fairness
  country_code CHAR(2) NULL,
  preferred_locale VARCHAR(16) NOT NULL DEFAULT 'en',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_public_id (public_id),
  UNIQUE KEY uq_users_username_norm (username_normalized),
  KEY idx_users_status_created (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_identities (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('guest', 'email', 'google', 'apple', 'discord') NOT NULL,
  provider_subject VARCHAR(191) NOT NULL, -- OAuth 'sub', normalized email, or guest device UUID
  email VARCHAR(255) NULL,
  email_verified TINYINT(1) NOT NULL DEFAULT 0,
  password_hash VARCHAR(255) NULL,        -- Argon2id hash for 'email' provider
  metadata_json JSON NULL,
  last_used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_identities_provider_sub (provider, provider_subject),
  KEY idx_identities_user (user_id),
  KEY idx_identities_email (email),
  CONSTRAINT fk_identities_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  identity_id BIGINT UNSIGNED NOT NULL,
  token_family_id CHAR(36) NOT NULL,      -- Refresh rotation family for reuse-theft detection
  refresh_token_hash BINARY(32) NOT NULL, -- SHA-256 of opaque refresh token
  platform ENUM('web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux') NOT NULL,
  device_id VARCHAR(128) NOT NULL,
  device_name VARCHAR(128) NULL,
  app_version VARCHAR(32) NULL,
  ip_prefix VARBINARY(16) NULL,
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  revoke_reason VARCHAR(64) NULL,
  last_refreshed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_refresh_hash (refresh_token_hash),
  KEY idx_sessions_user_active (user_id, revoked_at, expires_at),
  KEY idx_sessions_family (token_family_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_sessions_identity FOREIGN KEY (identity_id) REFERENCES user_identities (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 6.2.2 Ratings & Audit (`player_ratings`, `rating_history`)

```sql
CREATE TABLE player_ratings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  rating_pool ENUM('bullet', 'blitz', 'rapid', 'classical', 'correspondence') NOT NULL,
  ruleset_version VARCHAR(16) NOT NULL DEFAULT '0.4',
  elo INT NOT NULL DEFAULT 1500,                      -- Glicko-2 r0 = 1500
  rating_deviation DECIMAL(6,2) NOT NULL DEFAULT 350.00, -- Glicko-2 RD0 = 350.00, clamped [30, 350]
  volatility DECIMAL(8,6) NOT NULL DEFAULT 0.060000,  -- Glicko-2 sigma0 = 0.06
  peak_elo INT NOT NULL DEFAULT 1500,
  games_played INT UNSIGNED NOT NULL DEFAULT 0,
  wins INT UNSIGNED NOT NULL DEFAULT 0,
  losses INT UNSIGNED NOT NULL DEFAULT 0,
  draws INT UNSIGNED NOT NULL DEFAULT 0,
  win_streak SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  provisional TINYINT(1) GENERATED ALWAYS AS (rating_deviation > 110.00 OR games_played < 10) STORED,
  last_match_at DATETIME(3) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_ratings_user_pool_ver (user_id, rating_pool, ruleset_version),
  KEY idx_ratings_leaderboard (rating_pool, ruleset_version, provisional, elo DESC),
  CONSTRAINT fk_ratings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE rating_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  match_id BIGINT UNSIGNED NOT NULL,
  rating_pool ENUM('bullet', 'blitz', 'rapid', 'classical', 'correspondence') NOT NULL,
  ruleset_version VARCHAR(16) NOT NULL,
  elo_before INT NOT NULL,
  elo_after INT NOT NULL,
  elo_delta SMALLINT NOT NULL,
  rd_before DECIMAL(6,2) NOT NULL,
  rd_after DECIMAL(6,2) NOT NULL,
  volatility_after DECIMAL(8,6) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rating_history_user_match (user_id, match_id),
  KEY idx_rating_history_user_time (user_id, rating_pool, created_at DESC),
  CONSTRAINT fk_rh_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  -- fk_rh_match added after matches table is created
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 6.2.3 Custom Rooms & Invitations (`custom_rooms`, `room_invitations`)

```sql
CREATE TABLE custom_rooms (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  room_code CHAR(8) NOT NULL, -- 8-char Crockford Base32 ([0-9A-HJKMNP-TV-Z])
  host_user_id BIGINT UNSIGNED NOT NULL,
  guest_user_id BIGINT UNSIGNED NULL,
  visibility ENUM('public_lobby', 'link_only', 'friends_only', 'password') NOT NULL DEFAULT 'link_only',
  password_hash VARCHAR(255) NULL,
  host_color_pref ENUM('white', 'black', 'random') NOT NULL DEFAULT 'random',
  rating_pool ENUM('bullet', 'blitz', 'rapid', 'classical', 'correspondence') NOT NULL,
  is_rated TINYINT(1) NOT NULL DEFAULT 0,
  allow_spectators TINYINT(1) NOT NULL DEFAULT 1,
  time_control_type ENUM('fischer', 'delay', 'per_move') NOT NULL DEFAULT 'fischer',
  time_control_base_ms INT UNSIGNED NOT NULL,
  time_control_inc_ms INT UNSIGNED NOT NULL DEFAULT 0,
  ruleset_version VARCHAR(16) NOT NULL DEFAULT '0.4',
  status ENUM('waiting', 'matched', 'expired', 'cancelled') NOT NULL DEFAULT 'waiting',
  match_id BIGINT UNSIGNED NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rooms_public_id (public_id),
  UNIQUE KEY uq_rooms_active_code (room_code, status),
  KEY idx_rooms_lobby (status, visibility, rating_pool, created_at DESC),
  KEY idx_rooms_host (host_user_id, status),
  KEY idx_rooms_expires (status, expires_at),
  CONSTRAINT fk_rooms_host FOREIGN KEY (host_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_rooms_guest FOREIGN KEY (guest_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE room_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id BIGINT UNSIGNED NOT NULL,
  inviter_id BIGINT UNSIGNED NOT NULL,
  invitee_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending', 'accepted', 'declined', 'expired', 'cancelled') NOT NULL DEFAULT 'pending',
  expires_at DATETIME(3) NOT NULL,
  responded_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_invite_room_invitee (room_id, invitee_id),
  KEY idx_invite_invitee_pending (invitee_id, status, expires_at),
  KEY idx_invite_inviter (inviter_id, created_at DESC),
  CONSTRAINT fk_invite_room FOREIGN KEY (room_id) REFERENCES custom_rooms (id) ON DELETE CASCADE,
  CONSTRAINT fk_invite_inviter FOREIGN KEY (inviter_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_invite_invitee FOREIGN KEY (invitee_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 6.2.4 Matches, Moves & Snapshots (`matches`, `match_moves`, `match_snapshots`)

```sql
CREATE TABLE matches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  ruleset_version VARCHAR(16) NOT NULL DEFAULT '0.4',
  source_kind ENUM('matchmaking', 'custom_room', 'friend_challenge', 'rematch') NOT NULL,
  custom_room_id BIGINT UNSIGNED NULL,
  white_user_id BIGINT UNSIGNED NOT NULL,
  black_user_id BIGINT UNSIGNED NOT NULL,
  white_platform ENUM('web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux') NOT NULL,
  black_platform ENUM('web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux') NOT NULL,
  white_client_version VARCHAR(32) NULL,
  black_client_version VARCHAR(32) NULL,
  rating_pool ENUM('bullet', 'blitz', 'rapid', 'classical', 'correspondence') NOT NULL,
  is_rated TINYINT(1) NOT NULL DEFAULT 1,
  allow_spectators TINYINT(1) NOT NULL DEFAULT 1,
  time_control_type ENUM('fischer', 'delay', 'per_move') NOT NULL DEFAULT 'fischer',
  time_control_base_ms INT UNSIGNED NOT NULL,
  time_control_inc_ms INT UNSIGNED NOT NULL DEFAULT 0,
  white_time_remaining_ms INT UNSIGNED NOT NULL,
  black_time_remaining_ms INT UNSIGNED NOT NULL,
  white_elo_before INT NULL,
  white_elo_after INT NULL,
  black_elo_before INT NULL,
  black_elo_after INT NULL,
  status ENUM('pending', 'in_progress', 'completed', 'aborted') NOT NULL DEFAULT 'in_progress',
  result ENUM('white_win', 'black_win', 'draw', 'aborted') NULL,
  termination_reason ENUM(
    'checkmate', 'stalemate', 'bare_kings',
    'threefold_claim', 'fivefold_auto',
    'fifty_move_claim', 'seventy_five_move_auto',
    'draw_agreement', 'resignation', 'timeout', 'abandonment', 'aborted'
  ) NULL,
  winner_user_id BIGINT UNSIGNED NULL,
  total_plies SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  initial_state_hash BINARY(32) NOT NULL, -- SHA-256 of canonical stateHash at ply 0
  final_state_hash BINARY(32) NULL,       -- SHA-256 of canonical stateHash at completion
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_move_at DATETIME(3) NULL,
  ended_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_matches_public_id (public_id),
  KEY idx_matches_white_ended (white_user_id, status, ended_at DESC),
  KEY idx_matches_black_ended (black_user_id, status, ended_at DESC),
  KEY idx_matches_status_started (status, started_at),
  KEY idx_matches_room (custom_room_id),
  CONSTRAINT fk_matches_white FOREIGN KEY (white_user_id) REFERENCES users (id),
  CONSTRAINT fk_matches_black FOREIGN KEY (black_user_id) REFERENCES users (id),
  CONSTRAINT fk_matches_winner FOREIGN KEY (winner_user_id) REFERENCES users (id),
  CONSTRAINT fk_matches_room FOREIGN KEY (custom_room_id) REFERENCES custom_rooms (id) ON DELETE SET NULL,
  CONSTRAINT chk_matches_distinct_players CHECK (white_user_id <> black_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE custom_rooms
  ADD CONSTRAINT fk_rooms_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE SET NULL;
ALTER TABLE rating_history
  ADD CONSTRAINT fk_rh_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE CASCADE;

CREATE TABLE match_moves (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id BIGINT UNSIGNED NOT NULL,
  ply_index SMALLINT UNSIGNED NOT NULL,        -- 1-based ply
  full_move_number SMALLINT UNSIGNED NOT NULL, -- Mirrors GameState.fullMoveNumber
  color ENUM('white', 'black') NOT NULL,
  actor_piece_id VARCHAR(16) NOT NULL,         -- e.g. 'white-E3', 'black-G12'
  actor_piece_type ENUM(
    'king', 'queen', 'rook', 'bishop', 'knight', 'pawn', 'necromancer', 'dragon', 'shielder'
  ) NOT NULL,
  action_kind ENUM('move', 'dragon', 'castle', 'resurrect') NOT NULL,
  action_payload JSON NOT NULL,                -- Exact Action object
  from_square VARCHAR(3) NULL,
  to_square VARCHAR(3) NOT NULL,
  notation VARCHAR(48) NOT NULL,
  captured_ids JSON NOT NULL,                  -- TurnRecord.capturedIds: string[]
  fire_events JSON NOT NULL,                   -- TurnRecord.fire: TurnFire
  description VARCHAR(255) NOT NULL,
  position_hash BINARY(32) NOT NULL,           -- SHA-256(stateHash(afterState))
  white_clock_ms INT UNSIGNED NOT NULL,
  black_clock_ms INT UNSIGNED NOT NULL,
  think_time_ms INT UNSIGNED NOT NULL DEFAULT 0,
  played_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_match_moves_match_ply (match_id, ply_index),
  KEY idx_match_moves_hash (match_id, position_hash),
  CONSTRAINT fk_moves_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE match_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id BIGINT UNSIGNED NOT NULL,
  ply_index SMALLINT UNSIGNED NOT NULL,        -- 0 initial, every 20 plies, plus final ply
  ruleset_version VARCHAR(16) NOT NULL DEFAULT '0.4',
  position_hash BINARY(32) NOT NULL,
  core_state_json JSON NOT NULL,               -- Bounded GameState without moveHistory/repetitionHistory
  repetition_counts_json JSON NOT NULL,        -- Map<positionKey, count>
  white_clock_ms INT UNSIGNED NOT NULL,
  black_clock_ms INT UNSIGNED NOT NULL,
  is_final TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_snapshots_match_ply (match_id, ply_index),
  KEY idx_snapshots_match_latest (match_id, ply_index DESC),
  CONSTRAINT fk_snapshots_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 6.2.5 Social, Push, Moderation & Audit (`friendships`, `user_blocks`, `push_tokens`, `player_reports`, `fair_play_cases`, `reports_audit_logs`)

```sql
CREATE TABLE friendships (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  requester_id BIGINT UNSIGNED NOT NULL,
  addressee_id BIGINT UNSIGNED NOT NULL,
  user_low_id BIGINT UNSIGNED GENERATED ALWAYS AS (LEAST(requester_id, addressee_id)) STORED,
  user_high_id BIGINT UNSIGNED GENERATED ALWAYS AS (GREATEST(requester_id, addressee_id)) STORED,
  status ENUM('pending', 'accepted', 'declined') NOT NULL DEFAULT 'pending',
  action_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_friendships_pair (user_low_id, user_high_id),
  KEY idx_friendships_addressee (addressee_id, status),
  KEY idx_friendships_requester (requester_id, status),
  CONSTRAINT fk_friend_req FOREIGN KEY (requester_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_friend_addr FOREIGN KEY (addressee_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_friend_actor FOREIGN KEY (action_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_friendships_no_self CHECK (requester_id <> addressee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_blocks (
  blocker_id BIGINT UNSIGNED NOT NULL,
  blocked_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (blocker_id, blocked_id),
  KEY idx_blocks_blocked (blocked_id),
  CONSTRAINT fk_blocks_blocker FOREIGN KEY (blocker_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_blocks_blocked FOREIGN KEY (blocked_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_blocks_no_self CHECK (blocker_id <> blocked_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE push_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  provider ENUM('fcm', 'apns', 'webpush') NOT NULL,
  platform ENUM('web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux') NOT NULL,
  device_id VARCHAR(128) NOT NULL,
  token_or_endpoint VARCHAR(512) NOT NULL,
  token_hash BINARY(32) NOT NULL,
  webpush_p256dh VARCHAR(128) NULL,
  webpush_auth VARCHAR(64) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  failure_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_delivered_at DATETIME(3) NULL,
  last_failed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_push_token_hash (token_hash),
  KEY idx_push_user_active (user_id, is_active),
  KEY idx_push_user_device (user_id, device_id),
  CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_push_session FOREIGN KEY (session_id) REFERENCES user_sessions (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE player_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reporter_user_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NOT NULL,
  match_id BIGINT UNSIGNED NULL,
  category ENUM('cheating', 'harassment', 'stalling', 'sandbagging', 'inappropriate_name', 'bug_abuse', 'other') NOT NULL,
  description VARCHAR(1000) NULL,
  status ENUM('open', 'triaged', 'resolved_actioned', 'dismissed') NOT NULL DEFAULT 'open',
  assigned_mod_id BIGINT UNSIGNED NULL,
  resolution_note VARCHAR(500) NULL,
  resolved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_report_match_reporter (match_id, reporter_user_id),
  KEY idx_reports_status_created (status, created_at),
  KEY idx_reports_reported (reported_user_id, created_at DESC),
  CONSTRAINT fk_pr_reporter FOREIGN KEY (reporter_user_id) REFERENCES users (id),
  CONSTRAINT fk_pr_reported FOREIGN KEY (reported_user_id) REFERENCES users (id),
  CONSTRAINT fk_pr_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE SET NULL,
  CONSTRAINT fk_pr_mod FOREIGN KEY (assigned_mod_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE fair_play_cases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  trigger_source ENUM('timing_anomaly', 'sandbagging_detector', 'win_trade_cluster', 'player_reports') NOT NULL,
  suspicion_score DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  evidence_json JSON NOT NULL,
  status ENUM('pending', 'investigating', 'cleared', 'confirmed') NOT NULL DEFAULT 'pending',
  reviewer_id BIGINT UNSIGNED NULL,
  resolution ENUM('none', 'warning', 'restricted', 'banned_with_refund') NULL,
  refund_processed TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  resolved_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY idx_fpc_status_score (status, suspicion_score DESC),
  KEY idx_fpc_user_created (user_id, created_at DESC),
  CONSTRAINT fk_fpc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_fpc_reviewer FOREIGN KEY (reviewer_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reports_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id BIGINT UNSIGNED NULL,
  fair_play_case_id BIGINT UNSIGNED NULL,
  actor_user_id BIGINT UNSIGNED NULL,      -- NULL for automated system enforcement
  target_user_id BIGINT UNSIGNED NULL,
  match_id BIGINT UNSIGNED NULL,
  event_category ENUM('report', 'moderation', 'auth_security', 'match_admin', 'rating_adjust') NOT NULL,
  event_action VARCHAR(64) NOT NULL,
  payload_json JSON NOT NULL,
  ip_prefix VARBINARY(16) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_audit_cat_time (event_category, created_at DESC),
  KEY idx_audit_target_time (target_user_id, created_at DESC),
  KEY idx_audit_report (report_id),
  KEY idx_audit_match (match_id),
  CONSTRAINT fk_audit_report FOREIGN KEY (report_id) REFERENCES player_reports (id) ON DELETE SET NULL,
  CONSTRAINT fk_audit_fpc FOREIGN KEY (fair_play_case_id) REFERENCES fair_play_cases (id) ON DELETE SET NULL,
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_audit_target FOREIGN KEY (target_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_audit_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

## 6.3 Drizzle ORM, `mysql2` Pooling & Canonical Lock Ordering

- **Why Drizzle ORM (`drizzle-orm/mysql2`) over Prisma:** Zero Rust sidecar binary overhead; direct native `for('update')` row locking, `INSERT IGNORE` / `onDuplicateKeyUpdate`, `BINARY(32)` hashes, generated columns, and strict `$type<Action>()` / `$type<TurnFire>()` JSON bindings directly importing types from `@chess12/engine`.
- **Pool Sizing & Primary/Replica Split:** Configure `mysql2/promise` with `timezone: 'Z'`, `supportBigNumbers: true`, `bigNumberStrings: true`, `namedPlaceholders: false`, and `connectionLimit: 15` per pod (total connections `< 0.75 * max_connections`, placing ProxySQL or RDS Proxy ahead of MySQL above ~15 pods). Route writes/settlement/auth to the **Primary Pool** and leaderboards (`idx_ratings_leaderboard`), match history, and replay fetches to the **Read-Replica Pool**.
- **Deadlock-Free Canonical Lock Ordering (Match Settlement + Glicko-2):**
  1. `BEGIN;`
  2. `SELECT ... FROM matches WHERE id = ? FOR UPDATE;` — if `status <> 'in_progress'`, `ROLLBACK` immediately (idempotent against timeout vs. resign races).
  3. Flush any remaining buffered Redis plies via `INSERT IGNORE INTO match_moves ...` (`uq_match_moves_match_ply`) and upsert final `match_snapshots` (`is_final = 1`).
  4. If `is_rated = 1`, lock both `player_ratings` rows in **strictly ascending `user_id` order** (`WHERE user_id IN (?, ?) AND rating_pool = ? AND ruleset_version = ? ORDER BY user_id ASC FOR UPDATE`) to eliminate AB-BA deadlocks across concurrent matches, compute Glicko-2 updates, update `player_ratings`, and insert 2 rows into `rating_history`.
  5. Update `matches` (`status = 'completed'`, `result`, `termination_reason`, clocks, Elo deltas, `final_state_hash`, `ended_at`), `COMMIT;`, then purge Redis hot keys and broadcast `match.ended`.
- **Other Critical Transactions:** Custom room join (`SELECT ... FROM custom_rooms WHERE room_code = ? AND status = 'waiting' FOR UPDATE`), Guest-to-Registered upgrade (locking `users` row `FOR UPDATE`), and Refresh Token rotation (`SELECT ... FROM user_sessions WHERE refresh_token_hash = ? FOR UPDATE`, revoking the entire `token_family_id` on reuse detection).

## 6.4 Hot vs. Cold State Split, `RANGE` Partitioning & PITR Backups

| Domain | Redis 7 (Hot — Sub-ms, Recoverable) | MySQL 8.x (Cold — Authoritative Record) |
|---|---|---|
| **Active Match State** | `match:state:{id}` (core state + `repetitionCounts` + 50-ply delta ring, 24h TTL) | `matches` (`status='in_progress'`) + `match_snapshots` (ply `0`, every `20` plies, final) |
| **Plies & Moves** | `match:{id}:moves` stream buffer | `match_moves` (flushed every `5–10` plies, on disconnect, and synchronously at end) |
| **Active Clocks** | `match:{id}:clock` + global `clocks:deadlines` ZSET | `white_time_remaining_ms`, `black_time_remaining_ms`, `last_move_at` |
| **Matchmaking & Presence** | `mm:queue:{ver}:{pool}:{rated}` ZSET + `presence:{userId}` hash (`45s` TTL) | Created only once matched (`matches` row) |
| **Accounts, Social, Audit** | Short-TTL read caches (`user:profile:{id}` `60s`, leaderboard `30s`) | Authoritative in `users`, `player_ratings`, `friendships`, `user_blocks`, `fair_play_cases`, `reports_audit_logs` |

- **`RANGE` Partitioning Migration Path (>50M rows):** At 100k matches/day averaging 80 plies, `match_moves` grows ~8M rows/day (~2.9B rows/year). Because **MySQL 8.x forbids `FOREIGN KEY` constraints on partitioned tables (Error 1506)**, launch uses FK-enforced tables above; prior to crossing ~50M rows, a zero-downtime migration drops FKs on `match_moves`, `match_snapshots`, and `reports_audit_logs` and enables `PARTITION BY RANGE (match_id)` (10M `match_id`s per partition) and monthly `RANGE (YEAR(created_at) * 100 + MONTH(created_at))` on `reports_audit_logs` (with `(id, created_at)` PK), enabling $O(1)$ archival drops after exporting 180-day partitions to S3/R2 Parquet/NDJSON.
- **Retention, Online DDL & PITR:** Daily batch purges `user_sessions` (`>30d` expired/revoked), `custom_rooms` (`>14d` unmatched), intermediate `match_snapshots` (`>30d` completed matches keeping `ply 0` and `is_final = 1`), and dead `push_tokens` (`failure_count >= 5`, `>60d`). Use `ALGORITHM=INSTANT` for additive nullable columns and `gh-ost`/`pt-online-schema-change` for index/type changes. Backups run daily snapshots + continuous `ROW` binlogs (7–30 day retention) for **`< 5 min` RPO Point-In-Time Recovery**, verified via automated weekly staging restores.

---

# 7. Network Protocol (`@chess12/protocol`) & Cross-Play Synchronization

## 7.1 Core Wire Contracts (`MatchSnapshot`, `MatchDelta`, `ClockSnapshot`, `MatchTermination`)

All REST and WebSocket payloads are defined once as Zod schemas + inferred TypeScript types in `packages/protocol` (`PROTOCOL_VERSION = 1`, `RULESET_VERSION = '0.4'`). Wrapping pure `GameState` in a compact envelope avoids transmitting $O(N^2)$ `repetitionHistory` arrays on every turn, keeping live `MatchDelta` frames under `1 KB`:

```ts
export const PROTOCOL_VERSION = 1 as const;
export type PlatformKind = 'web' | 'ios' | 'android' | 'desktop';

export interface TimeControl {
  preset: 'bullet_2_1' | 'bullet_3_0' | 'blitz_3_2' | 'blitz_5_3' | 'rapid_10_5' | 'rapid_15_10' | 'classical_30_15' | 'classical_30_20' | 'custom';
  initialMs: number;
  incrementMs: number;
  firstMoveAbortMs: number;      // 15_000 Bullet, 20_000 Blitz, 30_000 Rapid/Classical
  disconnectGraceMs: number;     // 20_000 Bullet, 45_000 Blitz/Rapid, 90_000 Classical
}

export interface ClockSnapshot {
  whiteMs: number;
  blackMs: number;
  activeColor: Color | null;
  firstMoveDeadlineEpochMs: number | null;
  serverEpochMs: number;
}

export type MatchTermination =
  | { kind: 'checkmate'; winner: Color }
  | { kind: 'draw'; reason: DrawReason } // 'threefold'|'fifty-move'|'stalemate'|'bare-kings'|'fivefold'|'seventy-five-move'|'agreement'
  | { kind: 'resignation'; winner: Color; resignedColor: Color }
  | { kind: 'timeout'; winner: Color; timedOutColor: Color }
  | { kind: 'abandoned'; winner: Color; abandonedColor: Color }
  | { kind: 'aborted'; reason: 'first_move_timeout' | 'host_cancelled' };

export interface MatchSnapshot {
  protocolVersion: 1;
  rulesetVersion: '0.4';
  matchId: string;
  roomCode: string | null;
  rated: boolean;
  seq: number;
  ply: number;
  timeControl: TimeControl;
  players: { white: PlayerSummary; black: PlayerSummary };
  spectatorCount: number;
  pendingDrawOfferBy: Color | null;
  pendingRematchBy: Color | null;
  presence: Record<Color, { connected: boolean; graceExpiresAtEpochMs: number | null }>;
  clocks: ClockSnapshot;
  gameState: GameState;
  termination: MatchTermination | null;
  stateHash: string;
}

export interface MatchDelta {
  matchId: string;
  seq: number;
  ply: number;
  action: Action;
  turn: TurnRecord;
  status: GameStatus;
  clocks: ClockSnapshot;
  stateHash: string;
}
```

## 7.2 REST API Specification (`/api/v1`)

| Method & Endpoint | Purpose | Key Payload / Response |
|---|---|---|
| `POST /api/v1/auth/guest` | Zero-friction guest session | `{ displayName?, platform, deviceId }` → `{ accessToken, refreshToken?, user }` |
| `POST /api/v1/auth/register` & `/login` | Email/Argon2id or OAuth2 PKCE login | `{ provider, ... }` → `{ accessToken, refreshToken?, user }` |
| `POST /api/v1/auth/upgrade` | Upgrade Guest to Registered account | `{ method: 'email'\|'oauth', ... }` → `{ accessToken, user }` |
| `POST /api/v1/auth/refresh` | Rotate refresh token (reuse-theft check) | `{ refreshToken }` (or `HttpOnly` cookie on Web) → `{ accessToken, refreshToken? }` |
| `POST /api/v1/ws/ticket` | Single-use 15s WS auth ticket | Bearer JWT → `{ ticket, expiresAtEpochMs }` |
| `POST /api/v1/rooms` | Create private/lobby custom room | `{ timeControl, colorPref, rated, allowSpectators }` → `{ matchId?, roomCode, joinUrl }` |
| `POST /api/v1/rooms/:roomCode/join` | Join 8-char Crockford Base32 room | `{ asSpectator? }` → `{ matchId, role, snapshot }` |
| `GET /api/v1/me/active-match` | Cold-start / mobile foreground rejoin | Bearer JWT → `{ activeMatchId: string \| null, role? }` |
| `GET /api/v1/matches/:matchId` & `/replay` | Match summary & ordered replay | `{ actions, turns, players, termination, clocks }` |
| `GET /api/v1/leaderboard` & `/users/:id` | Ranked standings & player profile | Paginated Glicko-2 stats, tactical counts, recent matches |
| `POST /api/v1/devices/push-token` | Register FCM/APNs/WebPush token | `{ provider, platform, deviceId, tokenOrEndpoint }` |
| `POST /api/v1/reports` | File fair-play/abuse report | `{ matchId, reportedUserId, category, details }` |

## 7.3 WebSocket Event Contract (Socket.IO `/v1/game`)

**Handshake (`socket.handshake.auth`):** `{ ticket: string, protocolVersion: 1, rulesetVersion: '0.4', platform: PlatformKind, clientVersion: string }`. Mismatched `rulesetVersion` or `protocolVersion` is rejected immediately with `{ code: 'UPGRADE_REQUIRED', requiredRuleset: '0.4' }`.

| Direction | Event | Payload & Semantics |
|---|---|---|
| **C → S** | `queue.join` / `queue.leave` | `{ timeControlPreset, rated }` — enters/leaves Redis ELO matchmaking ZSET |
| **C → S** | `match.join` | `{ matchId, lastKnownSeq? }` — joins `match:{id}`; emits missed `MatchDelta[]` or `MatchSnapshot` |
| **C → S** | `match.submit_action` | `{ matchId, expectedPly, idempotencyKey, action }` — authoritative move submission |
| **C → S** | `match.sync_request` | `{ matchId, lastKnownSeq }` — triggered on reconnect, mobile `AppState` resume, or `stateHash` mismatch |
| **C → S** | `clock.ping` | `{ clientTimeMs }` — sent every `5s` in-match (`15s` idle presence heartbeat) for RTT/2 offset |
| **C → S** | `draw.claim` / `offer.draw` / `offer.draw_response` | Claims `threefold`/`fifty-move`, offers mutual draw, or accepts/declines |
| **C → S** | `match.resign` / `offer.rematch` / `offer.rematch_response` | Immediate resignation or post-game color-swapped rematch |
| **C → S** | `spectate.join` / `spectate.leave` | Subscribes/unsubscribes `spectate:{matchId}` |
| **S → C** | `queue.status` / `match.found` | Current search Elo range & matched `{ matchId, seat, opponent, timeControl }` |
| **S → C** | `match.snapshot` / `match.delta` | Full `MatchSnapshot` or `<1 KB` incremental `MatchDelta` |
| **S → C** | `match.action_ack` | `{ matchId, idempotencyKey, accepted, ply, seq, error? }` |
| **S → C** | `clock.pong` / `clock.sync` | RTT calculation + authoritative `ClockSnapshot` sync every `10s` |
| **S → C** | `offer.draw_received` / `_declined` / `match.rematch_created` | Two-party draw and rematch lifecycle events |
| **S → C** | `presence.status` / `spectator.count` / `match.ended` | Disconnect grace countdown, live viewer count, final outcome & rating delta |

## 7.4 Optimistic Client Preview, Rollback & Reconnect Resync Flow

```text
[Player Confirms Action on Web / Desktop / Mobile]
        │
        ▼
1. Local check: next = applyAction(serverGame, action)
   ├─ null ─► Ignore / clear invalid selection
   └─ valid ─► Generate idempotencyKey (UUIDv4)
               Set optimisticGame = next, pendingAction = { idempotencyKey, expectedPly, action }
               Animate piece immediately (240ms slide + BoardVfxCanvas / BoardVfxSkia burst)
               Emit WS: match.submit_action { matchId, expectedPly, idempotencyKey, action }
                     │
        ┌────────────┴────────────┐
        ▼                         ▼
[WS: match.action_ack + delta]  [WS: rejected / timeout / stale_ply]
        │                         │
        ├─ idempotencyKey &       ├─ Clear optimisticGame & pendingAction
        │  stateHash match:       ├─ Snap displayGame back to serverGame
        │  Promote optimisticGame ├─ Call BoardVfxCanvas.clearPendingBursts() (cancels 165ms/175ms delayed particles)
        │  -> serverGame (NO      ├─ Show non-blocking toast & emit match.sync_request if stale_ply
        │  double animation!)     │
        └─ Opponent move or hash mismatch: apply delta or hydrate MatchSnapshot; check queued premove.
```

- **Cross-Device & Mobile Resume Self-Healing:** On socket reconnect or mobile foreground resume (`AppState === 'active'`), `MatchSocketClient` sends `match.sync_request { matchId, lastKnownSeq }`. If `lastKnownSeq` sits within `MatchActor`'s 50-ply ring buffer, the server streams ordered missed `MatchDelta[]` + `clock.sync`; otherwise it sends a full `MatchSnapshot`. Every client computes `stateHash(next)` locally after applying each `MatchDelta` and automatically issues `match.sync_request` if any hash diverges.

---

# 8. Frontend & Cross-Platform UI Architecture

## 8.1 Shared UI Core (`@chess12/ui-core` & `@chess12/ui-dom`)

Refactoring `src/App.tsx` (1,009 lines) splits pure domain-UI mechanics from DOM/Canvas/Native rendering:

1. **`@chess12/ui-core` (Shared across Web, Desktop, Mobile — Zero DOM/CSS/RN deps):**
   - **Theme Tokens (`src/styles.css:1–56`):** Dark (`#121418` bg, `#181b21` surface, `#4c8bf5` accent, `#d8d4ca`/`#6c7785` squares) and Light palettes, plus selectable board themes (`Slate Tactical`, `Classic Walnut`, `Obsidian Ember`, `Arcane Jade`).
   - **Piece Vector Geometry (`src/components/PieceGlyph.tsx:50–161`):** Framework-agnostic SVG path/circle definitions for all 9 `PieceType`s.
   - **Orientation Projection (`boardCoords.ts`):** `toVisualRow(rank, orientation)` and `toVisualCol(file, orientation)` plus orientation-flipped keyboard navigation deltas (`ArrowUp/Down/Left/Right`), replacing hardcoded `(11 - rank)` and `file` math.
   - **Tactical Selection State Machine (`boardSelection.ts`):** Extracts `selection`, Dragon `fireTiming` (`none|before|after`), `hover`, `pending` two-step confirmation, `promotion` modal candidates, `actionFireRisk` guard, and `shielderAxis` from `App.tsx:421–602`. Gates `legalActions(game)` on `canAct = status.kind === 'active' && (localSeat === 'both' || game.currentPlayer === localSeat) && !isSubmitting`.
   - **Move Formatting (`formatMove.ts`):** Extracts `PairedTurn` grouping, notation, `drawNames`, and tactical descriptions from `App.tsx:21–47, 267–356`.
   - **Zustand Stores & `MatchSocketClient`:** `usePreferencesStore`, `useAuthStore` (in-memory JWT only), `useSocketStore` (`latencyMs`, `serverClockOffsetMs`), `useLiveMatchStore` (`serverGame`, `optimisticGame`, `clocks`, `drawOfferFrom`, `opponentPresence`), and `PlatformAdapter` interface (`authStorage`, `notifications`, `deepLinks`, `window`, `updater?`).
2. **`@chess12/ui-dom` (Shared by `apps/web` & `apps/desktop`):**
   - Refactored orientation-aware `Board.tsx` (with memoized `<BoardSquare />` preventing 144-button re-renders on Dragon hover, plus PointerEvents drag-and-drop), `BoardVfxCanvas.tsx` (adding `orientation`, `vfxTier: 'full'|'reduced'|'minimal'`, `visibilitychange` RAF pause, and `clearPendingBursts()`), `PieceGlyph.tsx`, `BoardSeat.tsx` (rating, platform badge, presence dot, isolated `<MatchClock />`), and responsive `styles.css`.
3. **Strict `src/bot/*` Quarantine:** ESLint `no-restricted-imports` forbids any import from `src/bot/*` inside `@chess12/ui-core`, `@chess12/ui-dom`, `apps/mobile`, `apps/server`, and all online routes of `apps/web`/`apps/desktop`.

## 8.2 Web App (`apps/web`)

- **Stack:** Vite 8 + React 19 + `@tanstack/react-router` (type-safe route splitting) + `@tanstack/react-query` (REST/immutable replay cache with `staleTime: Infinity`) + `zustand` + `vite-plugin-pwa` (Workbox `injectManifest`).
- **Routes:** `/` (Play Hub, time-control presets, Active Match Rejoin Banner), `/play/queue`, `/room/new`, `/join/:code` (universal room preview & join), `/match/:matchId`, `/watch` & `/watch/:matchId`, `/history` & `/replay/:matchId` (ply scrubber + `@tanstack/react-virtual` move list + `SpectatorStats`), `/leaderboard`, `/profile/:userId`, `/settings`, `/auth/{login,register,callback}`, and optional lazy-loaded `/practice/bot` (wrapping untouched `src/bot/*` via `BotEngineHost`).
- **12×12 Mobile-Browser Touch UX (`< 768px`, down to `320px`):**
  - Sizes board to `calc(100vw - 16px - 18px rank gutter)` (~26–32px/square) so top nav + opponent seat + 12×12 board + player seat + **Pinned Tactical Action Strip** fit inside the initial `100dvh` viewport without scrolling.
  - On touch, selecting a Dragon pins `[Move only] [Fire first] [Fire after]` directly beneath the board; tapping a destination enters `pending` (highlighting cone + Shielder block + `!` markers) and morphs the strip into `[Confirm Dragon Turn] [Cancel]`.
  - PointerEvents drag (`> 8px` threshold) offsets the dragged sprite `-0.8 * squareSize` vertically on `pointerType === 'touch'` so thumbs never cover target squares.
  - Queues 1 optional premove (enabled by default in Bullet/Blitz) validated against `legalActions(newGameState)` upon `match.delta`.
- **Clock Isolation & VFX Tiers:** `<MatchClock />` subscribes solely to clock state and interpolates locally (showing tenths `< 10s`) so `Board` never re-renders on timer ticks. `vfxTier` offers `Full` (280 particles, 9 flame tongues), `Reduced` (`dpr=1`, 3 tongues, 80 particles), and `Minimal` (static scorched CSS matching `prefers-reduced-motion`).
- **PWA, Web Push & COOP/COEP:** Precache app shell + cache up to 20 replays offline; Web Push (`PushManager.subscribe` + VAPID) alerts backgrounded tabs on `MATCH_FOUND` / `YOUR_TURN`; `<title>` pulses `"● Your move"` when hidden. **COOP/COEP handling:** Replace global `COEP: require-corp` (`vite.config.ts:4–7`) with `COEP: credentialless` (or scope strict isolation exclusively to `/practice/bot` since `src/bot/execute.ts:16–20` already falls back gracefully when `!crossOriginIsolated`) so OAuth redirects, CDN avatars, and PWA assets load without CORP breakage.
- **Storage & WCAG 2.1 AA:** Access token stays strictly in RAM (`useAuthStore`); refresh token uses `HttpOnly; Secure; SameSite=Lax` cookie; preferences use `localStorage['chess12:prefs:v1']`; active match ID uses `sessionStorage`. Preserve `<Dialog>` focus return, orientation-flipped keyboard arrows, `44×44px` mobile hit targets, and `aria-live="polite"` move/clock announcements.

## 8.3 Desktop App (`apps/desktop` — Tauri v2)

### Decision Matrix: Tauri v2 vs. Electron

| Criterion | **Tauri v2 (Recommended)** | Electron |
|---|---|---|
| **Installer / Payload Size** | **~10–15 MB** (`~401.6 KiB` Vite dist + stripped Rust binary) | ~105–130 MB installer (~250–350 MB unpacked) |
| **Idle / Tray Memory** | **~50–85 MB RAM** (OS WebView + Rust host) | ~180–280 MB RAM (multi-process Chromium) |
| **OS Security & Secrets** | Rust capability ACLs + `keyring` v3 (Win Cred Mgr / Keychain / Secret Service) | `safeStorage` + manual `contextIsolation` discipline |
| **Updates & Deep Links** | Official `tauri-plugin-updater` (Ed25519 `latest.json`) + `deep-link` + `single-instance` | `electron-updater` + custom protocol handler |
| **UI & Engine Sharing** | Shares 100% of `@chess12/engine`, `@chess12/protocol`, `@chess12/ui-core`, `@chess12/ui-dom` via `PlatformAdapter` | Identical sharing via `PlatformAdapter` (feasible fallback if Linux WebKitGTK blocks) |

- **Window Sizing (`tauri.conf.json`):** `src/styles.css:154–165, 1032` switches `.game-layout` from 2-column to stacked below `959px`. Setting **default `1200×860`** (`~595px` board = `~49.5px/square` + `380px` console) and **minimum `980×700`** (`>= 435px` board = `~36px/square`) preserves the 2-column desktop workspace and legible `W2`/`B1`/`!` badges at all sizes, persisted via `tauri-plugin-window-state`.
- **Desktop Ergonomics & Tray:** Keyboard shortcuts (`Arrows+Enter`, `Esc`, `1/2/3` Dragon timing, `F` flip, `Alt+1/2/3` console tabs, `Ctrl/Cmd+N` new room, `Ctrl/Cmd+,` settings, `Ctrl/Cmd+M` mute, `F11`/`Ctrl+Cmd+F` fullscreen). System tray (`tray.rs`) provides `"Minimize to Tray"` and focus-aware OS notifications (`tauri-plugin-notification` + taskbar/dock attention flash only when `!isFocused()`).
- **Deep Links, Auth & Auto-Updater:** `tauri-plugin-deep-link` + `tauri-plugin-single-instance` route `chess12://join/<code>`, `chess12://match/<id>`, and `chess12://auth/callback` (OAuth2 PKCE via system browser + loopback/deep link, storing refresh tokens in Rust `keyring`). Background `tauri-plugin-updater` downloads signed updates silently and prompts `"Restart to apply"` only between matches (or enforces `UPGRADE_REQUIRED` if server bumps `RULESET_VERSION`).
- **Bot Isolation & Headers:** `tauri.conf.json` sets strict CSP (`connect-src 'self' https://api... wss://ws... ipc:`) and optional COOP/COEP headers; offline `"Practice vs Bot"` stays lazy-loaded and isolated from online play, with `src/bot/*` untouched.

## 8.4 Mobile App (`apps/mobile` — React Native + Expo SDK 53+ & Skia)

### Framework Selection: Expo SDK 53+ (New Architecture, CNG) vs. Capacitor / Flutter

| Criterion | **Expo SDK 53+ RN + Skia (Recommended)** | Capacitor (WebView) | Flutter |
|---|---|---|---|
| **Code Sharing (`@chess12/*`)** | **100% native TS** on Hermes (JSI) for `@chess12/engine`, `@chess12/protocol`, `@chess12/ui-core` | 100% TS inside WebView | Rewrites 996-line rules engine in Dart (drift risk) |
| **12×12 VFX & Gestures** | **60/120fps GPU Skia (`BlendMode.Plus`)** + UI-thread `RNGH`/`Reanimated` worklets | WebView Canvas `'lighter'` throttling & touch bounce | 60/120fps Impeller, separate non-TS stack |
| **Native Compliance & OTA** | Keychain/Keystore, Apple Sign-In, FCM/APNs, passes App Store 4.2 cleanly, `expo-updates` OTA | WebView eviction on iOS background; higher 4.2 rejection risk | Mature plugins, separate Dart toolchain |

- **Skia Board & `PieceGlyphDefs` Resolution (`BoardVfxSkia.tsx`, `PieceGlyphRN.tsx`):** Because `react-native-svg` cannot share `<PieceGlyphDefs />` global gradient IDs (`#pg-white`) across separate `<Svg>` nodes, pre-rasterize all **18 glyphs (9 types × 2 colors) to Skia `SkImage` textures at `2×/3×` DPR on startup** (and embed local `<Defs>` in `PieceGlyphRN` for bottom sheets). `BoardVfxSkia` ports `BoardVfxCanvas.tsx` (936 lines) using pre-baked `SkSurface.makeImageSnapshot()` sprites, `SkMatrix` flame shear transforms, `BlendMode.Plus` additive blending, a `140`-particle mobile cap (`30fps` idle flames / `60fps` burst), and automatic pause when `AppState !== 'active'` or `ReduceMotion` is active.
- **12×12 Touch Ergonomics (`~26.5–29pt` Squares on `360–390pt` Phones):**
  - **Auto-Flipped Layout:** Player's color always sits at bottom; top `SeatBar` + 12×12 board + bottom `SeatBar` + 1-row Contextual Action Strip + bottom dock fit above the fold.
  - **Finger-Offset Drag Magnifier (`useBoardGestures.ts`):** `Gesture.Pan()` elevates the dragged piece at **`1.65×` scale offset `-42pt` vertically** above the fingertip with a target crosshair reticle directly over the landing square, plus `Gesture.Pinch()` (`1.0×–2.0×`) + two-finger pan for dense endgames.
  - **Two-Step Touch Dragon & `@gorhom/bottom-sheet`:** Tapping a Dragon destination when `fireTiming !== 'none'` stages `pending` (rendering the 4-cell Skia cone + Shielder cancellation + `!` danger badge); tapping `"Confirm Dragon"` or double-tapping the square commits. Necromancer resurrection (`graveyard`, quotas, `resurrectionBlock`, fire-risk badges), `Moves` / `Graveyard`, long-press piece/fire inspector (`350ms`), and `Rules` open in native `@gorhom/bottom-sheet` drawers, paired with `expo-haptics` and preloaded `expo-audio` cues.
- **Mobile Online Lifecycle & Security:**
  - **`AppState` + `NetInfo` Resync:** Backgrounding pauses Skia RAF; foregrounding immediately refreshes JWT via single-flight mutex in `expo-secure-store` (Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` / Android Keystore), reconnects Socket.IO with jittered backoff (`250ms..15s`), and issues `match.sync_request`.
  - **Direct FCM v1 / APNs Push (`expo-notifications`):** Delivers `MATCH_FOUND`, `YOUR_TURN`, `ROOM_INVITE`, and `LOW_TIME_WARNING` (suppressed when viewing `/match/[id]` in foreground).
  - **Universal / App Links & OAuth:** `https://play.chess12.app/join/<code>` (iOS `AASA` + Android `assetlinks.json`) and `chess12://join/<code>` via `expo-router`. Supports **mandatory iOS Apple Sign-In (`expo-apple-authentication`)**, native Google Sign-In, Guest play, and in-app Account Deletion (Guideline 5.1.1(v)).
  - **EAS Build/Submit/Update:** `eas.json` (`development`, `preview`, `production` profiles) with `runtimeVersion: { policy: "appVersion" }` for fast JS/engine OTA fixes via `expo-updates` without violating store binary rules.

---

# 9. Auth, Matchmaking, Rating, Social & Security / Anti-Cheat

## 9.1 Unified Identity, Guest-to-Registered Upgrade & OAuth2 PKCE

Every player across Web, iOS, Android, and Desktop shares a single canonical identity in MySQL (`users.id` + `public_id` + `token_version`).

1. **Instant Guest Onboarding & Atomic Upgrade:**
   - `POST /api/v1/auth/guest` creates an `account_type = 'guest'` user (`Guest_<8hex>`) permitted to join **Casual Matchmaking**, **Friend Rooms**, and local modes immediately. **Ranked Matchmaking** is gated to `'registered'` accounts to deter throwaway smurfing/cheating.
   - `POST /api/v1/auth/upgrade` atomically locks the guest `users` row (`FOR UPDATE`), verifies the target email or OAuth `(provider, provider_subject)` is unclaimed (`409 ACCOUNT_ALREADY_EXISTS` if taken—never silently merging two accounts), binds `user_identities`, promotes `account_type = 'registered'`, preserves all `player_ratings`, `matches`, and `friendships`, and emits `session_upgraded` over the active socket.
2. **Authentication Providers:**
   - **Email + Password:** Argon2id (`m >= 64 MiB`, `t >= 3`, `p = 1`) with CSPRNG salt, 24h SHA-256 verification tokens, password `>= 10` chars + breached-password check, and global session revocation on reset.
   - **Google & Discord OAuth2 (PKCE / OIDC):** Verify `id_token` via JWKS (`email_verified === true` required before linking).
   - **Apple Sign-In (Mandatory on iOS — Guideline 4.8):** Native `expo-apple-authentication` (`ASAuthorizationAppleIDProvider`) on iOS and OIDC PKCE on Web/Desktop. Persist `sub`, handle `@privaterelay.appleid.com`, capture `user.name` on first consent (sent once by Apple), subscribe to Apple revocation webhooks, and expose in-app **Account Deletion** (Guideline 5.1.1(v)).
   - **Web COOP Compatibility (`vite.config.ts:4–7`):** Because `COOP: same-origin` severs `window.opener`, Web OAuth2 uses **full-page Authorization Code + PKCE redirects** (storing `code_verifier` and pending `roomCode` in `sessionStorage` keyed by `state`) to `/auth/callback`.
3. **JWT Access Tokens & Rotating Refresh Tokens:**
   - **Access Token (`EdDSA`/Ed25519 or `ES256`, 15-min TTL):** Claims `{ sub, sid, typ, plat, ver: token_version, jti, iat, exp }`. Verified statelessly via cached JWKS plus a Redis revocation check on `token_version`.
   - **Refresh Token (`rt_<sid>.<32B>`, 30d sliding / 90d max):** Stored as `SHA-256` in `user_sessions` with `token_family_id`. Every `POST /api/v1/auth/refresh` rotates the token inside a MySQL transaction; **presenting a previously rotated token revokes the entire `token_family_id`** (reuse-theft protection) and logs to `reports_audit_logs`.

| Platform | Access Token | Refresh Token | OAuth2 Mechanism |
|---|---|---|---|
| **Web** | RAM (`useAuthStore`) | `HttpOnly; Secure; SameSite=Lax` cookie (`/api/v1/auth`) | Full-page Redirect + PKCE |
| **iOS** | RAM | Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) | `expo-apple-authentication` / `ASWebAuthenticationSession` + Universal Link |
| **Android** | RAM | Keystore / `EncryptedSharedPreferences` | Credential Manager / Chrome Custom Tabs + App Link |
| **Desktop** | RAM | Rust `keyring` v3 (Win Cred Mgr / Keychain / Secret Service) | System browser + PKCE + `chess12://auth/callback` / RFC 8252 loopback |

## 9.2 Cross-Platform Friends, Presence & Universal `/join/<code>` Invites

- **Friends & Blocks:** `friendships` enforces canonical undirected pair uniqueness (`user_low_id < user_high_id`). `user_blocks` prevents friend requests, custom room joins, direct challenges, chat, and rated/casual matchmaking pairing.
- **Multi-Device Presence:** Redis `presence:{userId}` maps active socket IDs to `{ platform: 'web'|'ios'|'android'|'desktop', state, matchId? }` (`45s` TTL, refreshed by `15s` WS heartbeats) and aggregates across devices using `in_game > queuing > online > away > offline`, exposing platform badges (`[Web]`, `[Mobile]`, `[Desktop]`) with `1–2s` fan-out debouncing.
- **Universal Room Invites (`/join/<code>`):** Rooms generate an **8-character Crockford Base32** code (`[0-9A-HJKMNP-TV-Z]`, excluding `I/L/O/U`, 30-min idle TTL). Sharing `https://play.chess12.app/join/K7M9P2XQ`:
  - **iOS (`/.well-known/apple-app-site-association`)** & **Android (`/.well-known/assetlinks.json`)** launch `apps/mobile` directly if installed.
  - **Browsers** render match settings (host, platform, time control, `RULESET_VERSION = '0.4'`) with instant **"Play in Browser"** (including 1-click Guest join) and **"Open in Desktop App"** (`chess12://join/K7M9P2XQ`).

## 9.3 12×12 Time Controls, Expanding-Window Matchmaking & Glicko-2

1. **12×12-Calibrated Time Controls:** With 52 pieces on 144 squares, Dragon cone previews, and Necromancer revivals (`README.md:37` caps self-play at 160 plies), ultra-bullet (`1+0`) creates excessive pointer travel latency. Standard pools are:
   - **Bullet:** `2+1`, `3+0`
   - **Blitz:** `3+2`, `5+3` (flagship Blitz)
   - **Rapid:** **`10+5` (default queue)**, `15+10`
   - **Classical:** `30+15`, `30+20`
   - **Custom:** Base `60s–3600s`, Inc `0s–60s` (`fischer` | `delay` | `per_move`), default unrated.
2. **Expanding-Window Redis Matchmaking:**
   - Partitioned by `(ruleset_version: '0.4', rating_pool, preset, rated)` in `mm:queue:*` Redis ZSETs across **all platforms unified** for maximum liquidity.
   - Matchmaker ticks every `1000 ms`: initial radius $\Delta_0 = 75 + \min(175, 0.5 \times RD)$, expanding by `50` every `5s` up to `600`: $\Delta(t) = \min(600, \Delta_0 + 50 \lfloor t / 5 \rfloor)$.
   - Compatibility checks $|r_A - r_B| \le \min(\Delta_A(t_A), \Delta_B(t_B))$, zero `user_blocks`, and no ranked rematch between $(A, B)$ within the past 5 minutes (anti-sniping). Color assignment balances `users.color_balance` (`[-3, +3]`, CSPRNG tie-break). An atomic Lua script pops both tickets, writes `matches`, and emits `match.found`.
3. **Glicko-2 Rating System (`r0 = 1500, RD0 = 350, sigma0 = 0.06`):**
   - Calibrated for a brand-new variant where every player begins uncalibrated: $r_0 = 1500$, $RD_0 = 350$ (clamped `[30, 350]`), $\sigma_0 = 0.06$, $\tau = 0.5$, rating floor `100`.
   - **Provisional Flag:** `RD > 110 OR games_played < 10` (stored generated column in `player_ratings`, displayed as `1542?`, excluded from public top-N leaderboards).
   - **Settlement:** Before updating, inflate $RD$ for elapsed inactivity since `last_match_at`; compute single-match `glicko2Step` inside the canonical `user_id ASC` settlement transaction (`Section 6.3`).
4. **Abort, Draw & Rematch Protections:** Repeated no-move aborts (`>= 3` in `30 min`) trigger escalating queue cooldowns (`2m → 5m → 15m`). Draw offers (`pendingDrawOfferBy`) auto-clear on move or decline; threefold/fifty-move claims verify `state.status.claimable` server-side. Post-game rematches (`30s` TTL) swap colors and cap rated rematches at **3 consecutive games/hour** per pair (subsequent rematches become unrated to block boosting).

## 9.4 Security Hardening & Fair-Play / Anti-Cheat Pipeline

- **WS Auth Tickets & CSWSH Defense:** Clients never pass JWTs in WS query strings; Web/native clients exchange a Bearer JWT for a single-use `15s` ticket via `POST /api/v1/ws/ticket`. Socket upgrades validate `Origin` against the allowed Web origin list to block Cross-Site WebSocket Hijacking.
- **Rate Limits:** REST auth (`5 req/min/IP`, `10 req/15min/account` + exponential backoff), Guest mint (`10 req/hour/IP` + Turnstile on burst), Room creation (`10 req/min/user`); Socket.IO (`20 frames/sec` burst `40`, `16 KB` max payload, max `3` concurrent sockets per `userId`, `64`-frame slow-consumer cap).
- **Input & Transport Hardening:** Mandatory TLS 1.3 (`HTTPS`/`WSS` + `HSTS`), Zod bounds validation (`0 <= file, rank < 12`), NFKC normalization + confusable check on usernames, parameterized Drizzle SQL only, strict CSP.
- **Anti-Cheat Telemetry & Fair-Play Review (Zero `src/bot/*` Changes):**
  - Live matches log per-ply `think_time_ms` (`billableMs`), `action_kind`, and privacy-safe aggregate focus counts (`tabBlurCount`, `appBackgroundMs`).
  - Asynchronous post-game workers (completely independent of `src/bot/*`) flag robotic timing uniformity, sub-`120ms` non-premove complex turns, rapid `<10`-ply sandbagging resignations, and IP/device win-trading clusters into `fair_play_cases`.
  - `POST /api/v1/reports` (1 per match per reporter, max `5/day`) feeds `player_reports`. Confirmed cheat/boost bans (`fair_play_cases.status = 'confirmed'`) set `users.status = 'banned'`, increment `token_version` to sever all sessions, and run **Fair-Play Rating Refunds** restoring points lost by affected opponents over the past 30 days.

---

# 10. Comprehensive Testing & QA Strategy

## 10.1 9-Layer Automated Verification Matrix

| Layer | Tooling | Scope, Targets & Acceptance Gates | Execution Cadence |
|---|---|---|---|
| **1. Engine Unit & Property Tests** | Vitest + `fast-check` | All 5 files in `packages/engine` + `verify.ts`: Dragon `none/before/after`, Shielder frontal guard & cone cancellation, Necromancer quotas & promoted-pawn revival, 12×12 castling across fire, `enPassant`, 5-fold/75-move/bare-kings. **Property tests:** 1,000+ random games verifying `JSON.parse(JSON.stringify(state))` round-trips, `parseAction` fuzzing, and `replayMatch` `stateHash` invariance. | Every PR (Turbo cached) |
| **2. Untouched Bot Parity Guard** | Vitest | Run unmodified `fastBoardParity.test.ts` (1,500+ random plies), `bot.test.ts`, `botStrengthAndTactics.test.ts`, `selfPlay*.test.ts` against `src/engine/*` shims to prove zero bot regressions. | Every PR touching `packages/engine` |
| **3. Protocol Contract Tests** | Vitest + Zod | Validate every REST/WS schema in `@chess12/protocol`: invalid `Square` bounds, invalid `fireTiming`, `rulesetVersion !== '0.4'` `UPGRADE_REQUIRED`, `MatchDelta` & `MatchSnapshot` round-trips. | Every PR |
| **4. Server & MySQL/Redis Integration** | Vitest + Docker MySQL 8 + Redis 7 | Clean & forward Drizzle migrations; Guest upgrade; atomic `MatchActor` move + `user_id ASC` Glicko-2 settlement; duplicate `idempotencyKey`; `STALE_PLY` recovery; token reuse theft revocation; **mid-match pod kill & Redis/MySQL failover recovery**. | Every PR touching `apps/server` or `protocol` |
| **5. Headless Cross-Play WS Matrix** | Vitest + `socket.io-client` | Simulated `web`, `mobile`, `desktop` clients playing full 12×12 matches (`Web ↔ Mobile`, `Web ↔ Desktop`, `Mobile ↔ Desktop`): verifies lag-compensated clocks, draw claims/offers, disconnect grace abandonment, and 100% `stateHash` match against MySQL replay. | Every PR + Nightly |
| **6. Web E2E & Web-vs-Peer** | Playwright (Chromium, Firefox, WebKit) | Drive `apps/web` against live `apps/server` with a headless opponent: click & pointer-drag, Dragon `'after'` preview & confirmation, Necromancer sheet, Promotion dialog, `page.reload()` resync, `375×812` mobile viewport tap precision. | PR Smoke + `main` merge |
| **7. Desktop E2E** | `tauri-driver` + WebdriverIO | Launch compiled Tauri v2 app (`apps/desktop`): verify `1200×860` / `980×700` layout, `chess12://join/<code>` deep link, OS `keyring` session persistence, `F` flip shortcut, and live cross-play vs headless Web peer. | Release / `cd-desktop.yml` |
| **8. Mobile E2E** | Maestro (iOS Sim & Android Emu) | Guest login → queue → cross-play match vs headless Web peer → `1.65×` `-42pt` drag magnifier → Dragon timing strip & confirm → Necromancer bottom sheet → 10s background + foreground `AppState` resync → push/Universal Link entry. | Nightly + `cd-mobile.yml` |
| **9. Load, Concurrency & Soak** | `k6` (WS/HTTP) | (a) **2,000+ concurrent WS connections** (1,000 active matches, 1 move/5s); (b) **25% reconnect storm** within 10s; (c) **2-hour memory/FD soak**. **SLOs:** p95 move broadcast `< 100 ms`, server `applyAction` `< 5 ms`, MySQL pool wait `< 10 ms`, `0` dropped turns, `0` leaks. | Weekly + Pre-release |

## 10.2 Cross-Platform Parity & Ergonomics QA Gates

- **Cross-Runtime Hash Vector Suite:** Execute identical 500-ply tactical test vectors (including Dragon burns and Necromancer revivals) across **Node.js 24 (V8)**, **WebKit (JSC)**, and **React Native (Hermes)** verifying bit-identical `stateHash(state)` (UTF-16 codepoint sort) and `positionKey(state)` (confirming no `localeCompare` divergence).
- **12×12 Mobile Touch & Thermal Benchmark:** Verify on mid-tier Android and iPhone SE (`375pt`) that `BoardVfxSkia` sustains `>= 55 fps` with 6 active burning squares + Dragon breath burst, and `1.65×` `-42pt` drag magnifier achieves `< 2%` mis-drop rate on adjacent `28pt` squares.
- **Linux WebKitGTK Verification:** Validate `BoardVfxCanvas` `'lighter'` additive blending and `<dialog>` focus traps on Ubuntu/Fedora X11 and Wayland (confirming whether `WEBKIT_DISABLE_DMABUF_RENDERER=1` fallback is required on specific GPU drivers).

---

# 11. CI/CD Pipelines, Cloud Infrastructure & Observability

## 11.1 Cloud Production Topology & Edge Configuration

- **Edge / CDN / WSS Proxy:** Cloudflare or AWS CloudFront + ALB / Nginx / Caddy terminating TLS 1.3 (`HTTPS`/`WSS` + `HSTS`). Serves `apps/web` static assets from S3/Cloudflare R2 (`Cache-Control: max-age=31536000, immutable` for hashed assets; `no-cache` for `index.html` and `sw.js`) plus `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`. Configure WebSocket proxy `proxy_read_timeout 3600s` / `proxy_send_timeout 3600s` paired with `15s` app heartbeats so mobile carrier NATs do not drop idle connections. Serve `COEP: credentialless` (or scope strict `require-corp` to `/practice/bot`) with `Cross-Origin-Resource-Policy: cross-origin` on CDN assets.
- **Backend Compute (`apps/server`):** Multi-stage `node:24-alpine` non-root Docker container exposing `/healthz` (liveness), `/readyz` (MySQL + Redis readiness), and `/metrics`. Deployed on AWS ECS Fargate, Cloud Run, or Kubernetes behind ALB with graceful `SIGTERM` draining (flushing active `MatchActor` checkpoints to Redis/MySQL before pod exit).
- **Managed Data Stores:** Multi-AZ RDS MySQL 8.0/8.4 (InnoDB, continuous `ROW` binlogs for `<5 min` RPO PITR, ProxySQL/RDS Proxy above 15 pods) + Managed Redis 7 cluster (`AOF` + replication for matchmaking/presence/actor checkpoints).
- **Artifact Hosting:** Desktop signed installers (`.msi`/`.exe` via Azure Trusted Signing, notarized `.dmg`, `.AppImage`/`.deb`) + Ed25519-signed `latest.json` on S3/R2 CDN; Mobile builds via EAS Build/Submit to Apple App Store (TestFlight) and Google Play Console, plus `expo-updates` OTA channel hosting.

## 11.2 GitHub Actions Workflows (`ci-pr.yml` & 4 `cd-*.yml`)

| Workflow | Trigger | Pipeline Steps & Guards |
|---|---|---|
| **`.github/workflows/ci-pr.yml`** | Every PR | (1) **Bot-Untouched Guard:** Fail PR if `git diff --name-only origin/main -- 'src/bot/**'` is non-empty; (2) `pnpm turbo run typecheck lint test --filter=...[origin/main]` with MySQL 8 + Redis 7 service containers; (3) Playwright Web-vs-Simulated-Peer smoke test. |
| **`.github/workflows/cd-server.yml`** | Merge to `main` / `server-v*` | Build & Trivy-scan Docker image → push to ECR/GHCR → run Drizzle MySQL pre-deploy migrations on Staging → rolling deploy Staging → WS cross-play smoke → manual gate → Production deploy. |
| **`.github/workflows/cd-web.yml`** | Merge to `main` | `pnpm --filter @chess12/web build` → sync `dist/` to S3/R2 → invalidate CDN → Playwright production preview smoke. |
| **`.github/workflows/cd-desktop.yml`** | Tag `desktop-v*` | Matrix `[windows-latest, macos-latest, ubuntu-latest]` via `tauri-apps/tauri-action` + `Swatinem/rust-cache` → OS code sign & notarize → publish installers + Ed25519-signed `latest.json`. |
| **`.github/workflows/cd-mobile.yml`** | Tag `mobile-v*` / release | Run mobile unit + Maestro smoke tests → `eas build --platform all --non-interactive` → `eas submit` to TestFlight & Play Internal Track (or `eas update` for JS-only hotfixes). |

## 11.3 Observability, Alerting & SLOs

- **Structured Logging (`pino`):** JSON logs with `timestamp`, `level`, `traceId`, `matchId`, `userId`, `platform` (`web|ios|android|desktop`), `appVersion`, `rulesetVersion`, `event`, `latencyMs` (strictly redacting passwords, JWTs, refresh tokens, and cookies).
- **Metrics & Tracing (`@opentelemetry/sdk-node` + Prometheus + Grafana):** Track active WS connections by platform, active matches, matchmaking wait p50/p95, `applyAction` CPU duration (`<5ms` target), WS broadcast p95 (`<100ms` SLO), reconnect resync success rate, Redis lease failovers, MySQL connection pool saturation (`<75%`), and HTTP/WS error codes.
- **Crash & Error Tracking (Sentry):** Unified release/source-map tagging across `apps/server` (Node), `apps/web` (Browser), `apps/desktop` (WebView JS + Rust panic hook), and `apps/mobile` (Hermes JS + iOS dSYM / Android ProGuard symbols).

---

# 12. Phased Implementation Roadmap & Risk Register

## 12.1 15-Week Phased Execution Plan (Phases 0–4)

| Phase | Timeline | Key Deliverables & Workstreams | Exit Gate / Verification Criteria |
|---|---|---|---|
| **Phase 0: Monorepo & Engine Extraction** | **Weeks 1–2** | Initialize `pnpm` + Turborepo + `tsconfig.base.json`; extract `@chess12/engine` + `verify.ts`; add 1-line shims in `src/engine/*.ts` keeping `src/bot/*` untouched; create `@chess12/protocol` & `@chess12/ui-core` / `@chess12/ui-dom`; configure `ci-pr.yml` with bot-untouched guard. | All 110 existing Vitest tests (incl. `fastBoardParity.test.ts`) + property tests pass; `git diff -- src/bot/` is empty; `apps/web` builds cleanly. |
| **Phase 1: Backend, MySQL, Redis & Web Online MVP** | **Weeks 3–6** | Build `apps/server` (Fastify 5, Socket.IO v4, single-writer `MatchActor`, monotonic lag-compensated clocks, Redis ZSET matchmaking, 16-table Drizzle/MySQL 8 schema & migrations, Guest + Email/OAuth2 PKCE, Glicko-2); upgrade `apps/web` with orientation flip, Pinned Tactical Action Strip, `<MatchClock />`, `/join/:code`, replays, PWA; deploy Staging. | MySQL/Redis integration & crash-failover tests pass; Playwright Web-vs-Peer full 12×12 match passes; Staging live on `wss://` + TLS 1.3. |
| **Phase 2: Cross-Play Desktop App (`apps/desktop`)** | **Weeks 7–8** | Scaffold Tauri v2 wrapping `@chess12/ui-dom` via `PlatformAdapter`; enforce `1200×860` (`min 980×700`) bounds; implement Rust `keyring`, system tray, focus-aware OS notifications, keyboard shortcuts, `chess12://` deep links, Ed25519 `tauri-plugin-updater`, and `cd-desktop.yml`. | `tauri-driver` E2E passes on Win/macOS/Linux; live cross-play match **Desktop vs Web** completes with Dragon/Shielder/Necromancer moves and MySQL settlement. |
| **Phase 3: Cross-Play Mobile App (`apps/mobile`)** | **Weeks 9–12** | Scaffold Expo SDK 53+ (New Arch, CNG); build Skia `BoardVfxSkia` + pre-rasterized 18 piece `SkImage` textures; implement `1.65×` `-42pt` drag magnifier, two-step Dragon `pending` strip, `@gorhom/bottom-sheet` Necromancer/Inspector drawers, `AppState` resync, FCM/APNs push, Universal/App Links, `expo-secure-store`, Apple + Google Sign-In; configure `cd-mobile.yml` (TestFlight / Play Internal). | Maestro iOS & Android flows pass; `>= 55fps` Skia benchmark; **3-way live cross-play (Mobile ↔ Web ↔ Desktop)** passes end-to-end. |
| **Phase 4: Hardening, Scale, Observability & Launch** | **Weeks 13–15** | Execute `k6` load & 2h soak tests (2,000+ WS, 25% reconnect storm); stand up Grafana/OTel/Prometheus/Sentry dashboards; run security/rate-limit & anti-cheat pipeline audit; execute automated MySQL PITR restore drill; complete Apple App Store & Google Play production review and public launch. | All `k6` SLOs met (`<100ms` p95 broadcast, `0` dropped turns, `0` leaks); PITR `<5 min` RPO verified; Web, Desktop, iOS & Android live in production. |

## 12.2 Technical, UX & Operational Risk Register

| ID | Risk Description | Likelihood | Impact | Concrete Mitigation Strategy |
|---|---|---|---|---|
| **R-01** | **12×12 Mobile Touch Density (`~26–29pt` squares on `360–390pt` screens)** causing mis-taps on Dragon/Necromancer turns | High | High | Mobile `1.65×` `-42pt` finger-offset drag magnifier with target crosshair; Pinned Tactical Action Strip; two-step `pending` Dragon preview; optional pinch-to-zoom; Maestro tap-precision QA at `375pt`. |
| **R-02** | **Server CPU Spike from `evaluateStatus` / `positionKey` Under Load** (`src/engine/game.ts:12–25, 61`) on 52-piece boards | Medium | High | `applyAction` pre-filters candidates before `transition()`; shard matches across pods via single-writer `MatchActor` Redis leases; benchmark worst-case checkmate scans in `k6` (`<5ms` budget). |
| **R-03** | **Cross-Runtime Determinism Drift** (`localeCompare` in `rules.ts:307, 312` across V8, JSC, Hermes) | Low | High | Keep `positionKey()` intact for bot parity while using deterministic UTF-16 codepoint sort (`a < b ? -1 : a > b ? 1 : 0`) inside `@chess12/engine/verify.ts` `stateHash`; run cross-runtime hash parity tests. |
| **R-04** | **WebSocket Split-Brain / Clock & Reconnect Races** | Medium | High | Single-writer Redis lease with fencing token (`SET NX PX 15000`); monotonic `expectedPly` + `idempotencyKey` deduplication; `process.hrtime.bigint()` clocks with `MAX_LAG_GRACE_MS = 200`. |
| **R-05** | **Mobile Backgrounding & Wi-Fi ↔ 4G/5G Handoff Drops** | High | Medium | `AppState` + `NetInfo` auto-reconnect with jittered backoff (`250ms..15s`); `match.sync_request` streams missed `MatchDelta[]` or `MatchSnapshot`; `20s–90s` disconnect grace; FCM/APNs push alerts. |
| **R-06** | **Client Protocol / Ruleset Version Skew** (App Store/Play review lag vs. instant Web deploys) | High | Medium | Handshake stamps `protocolVersion` & `rulesetVersion` (`'0.4'`); maintain additive backward-compatibility in `@chess12/protocol` for `N-1` releases; use `expo-updates` OTA for JS fixes and `UPGRADE_REQUIRED` gate on breaking bumps. |
| **R-07** | **COOP/COEP (`vite.config.ts:4–7`) Breaking Web OAuth Popups & CDN Assets** | Medium | Medium | Use full-page OAuth2 + PKCE redirects on Web (no `window.opener`); switch global `COEP` to `credentialless` or scope strict `require-corp` to lazy `/practice/bot` (`execute.ts` falls back gracefully when `!crossOriginIsolated`). |
| **R-08** | **Accidental Edits to Untouched Chess AI Bot (`src/bot/*`)** | Low | High | Quarantine `src/bot/*` behind 1-line `src/engine/*.ts` re-export shims; enforce ESLint `no-restricted-imports`, `ci-pr.yml` diff-guard on `src/bot/**`, and unmodified `fastBoardParity.test.ts` on every PR. |
| **R-09** | **App Store / Play Store Rejection or Code-Signing Delays** (Apple 4.2/4.8/5.1.1(v), Linux WebKitGTK) | Medium | Medium | Begin Apple Developer, Google Play, and Windows Authenticode enrollment in Phase 1; include native Skia UX, mandatory iOS Apple Sign-In, and Account Deletion from day 1; QA Linux WebKitGTK Canvas 2D early in Phase 2. |
