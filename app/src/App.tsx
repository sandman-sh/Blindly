import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  Lock,
  Minimize2,
  Minus,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Shield,
  Square,
  Sun,
  TrendingDown,
  TrendingUp,
  Trophy,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { AsciiBackdrop } from './components/AsciiBackdrop';
import { CandleChart } from './components/CandleChart';
import { Modals } from './components/Modals';
import { EMOTE_DEFS, PlayerAvatar } from './components/PlayerAvatar';
import { sound } from './lib/audio';
import { runGenieMinimize, runGenieRestore } from './lib/genie';
import { fetchCoinGeckoMarkets, fetchRealCandles, subscribeRealCandleStream } from './lib/prices';
import {
  BrowserWallet,
  DetectedWallet,
  MAGICBLOCK_ER_RPC,
  SOLANA_DEVNET_RPC,
  buildCreateRoundIx,
  buildDelegatePositionIx,
  buildJoinRoundIx,
  buildSendEmoteIx,
  buildSettleAndClaimIxs,
  buildUpdatePositionIx,
  checkProgramDeployed,
  connectBrowserWalletProvider,
  detectBrowserWallets,
  explorerTxUrl,
  fetchAllOnchainPositions,
  fetchAllOnchainRounds,
  getBalanceSol,
  getOrCreateSessionKeypair,
  requestTeeAuth,
  sendWithBrowserWallet,
  sendWithSessionKey,
} from './lib/solana';
import {
  BLUFF_LABELS,
  BluffTag,
  Candle,
  MARKETS,
  ModalView,
  OnchainPosition,
  OnchainRound,
  PositionSide,
  ProofRecord,
  SIDE_LABELS,
  formatPrice,
  formatSol,
} from './lib/types';

const ROUND_DURATION = 60;
const CIPHER_GLYPHS = '#%@x=+-:';

type WindowId = 'arena' | 'briefing';

interface WinRect {
  x: number;
  y: number;
  w: number;
  h: number;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
}

function makeCipher(seed: number): string {
  let out = '';
  for (let i = 0; i < 8; i++) out += CIPHER_GLYPHS[(seed + i * 7) % CIPHER_GLYPHS.length];
  return out;
}

export default function App() {
  const [dark, setDark] = useState(false);
  const [motion, setMotion] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [beatPlaying, setBeatPlaying] = useState(false);
  const [modal, setModal] = useState<ModalView>(null);
  const [minimizedModals, setMinimizedModals] = useState<Record<string, boolean>>({});
  const [modalClosing, setModalClosing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [clock, setClock] = useState('');
  const [cipherTick, setCipherTick] = useState(0);
  const [busy, setBusy] = useState(false);

  // Refs for glitch-free macOS Genie minimize/restore
  const arenaWinRef = useRef<HTMLElement | null>(null);
  const briefingWinRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dockArenaRef = useRef<HTMLButtonElement | null>(null);
  const dockBriefingRef = useRef<HTMLButtonElement | null>(null);
  const dockLobbyRef = useRef<HTMLButtonElement | null>(null);
  const dockCatalogRef = useRef<HTMLButtonElement | null>(null);
  const dockProofRef = useRef<HTMLButtonElement | null>(null);
  const dockBoardRef = useRef<HTMLButtonElement | null>(null);
  const dockRulesRef = useRef<HTMLButtonElement | null>(null);
  const walletBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingRestoreRef = useRef<WindowId | 'modal' | null>(null);
  const lastModalTargetRef = useRef<HTMLElement | null>(null);

  const getModalDockTarget = useCallback((m: Exclude<ModalView, null>): HTMLElement | null => {
    if (m === 'lobby') return dockLobbyRef.current;
    if (m === 'catalog') return dockCatalogRef.current;
    if (m === 'proof') return dockProofRef.current;
    if (m === 'leaderboard') return dockBoardRef.current;
    if (m === 'rules') return dockRulesRef.current;
    if (m === 'vault') return walletBtnRef.current;
    return dockBriefingRef.current;
  }, []);

  const openModal = useCallback(
    (m: Exclude<ModalView, null>) => {
      sound.click(620);
      setMinimizedModals((prev) => ({ ...prev, [m]: false }));
      setModalClosing(false);
      lastModalTargetRef.current = getModalDockTarget(m);
      pendingRestoreRef.current = 'modal';
      setModal(m);
    },
    [getModalDockTarget]
  );

  const minimizeModal = useCallback(
    (m: Exclude<ModalView, null>, el: HTMLElement | null) => {
      sound.click(480);
      const target = getModalDockTarget(m);
      setModalClosing(true);
      runGenieMinimize(el, target, !motion, () => {
        setModalClosing(false);
        setModal(null);
        setMinimizedModals((prev) => ({ ...prev, [m]: true }));
      });
    },
    [getModalDockTarget, motion]
  );

  // Draggable & resizable desktop windows
  const [wins, setWins] = useState<Record<WindowId, WinRect>>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
    const wsW = Math.max(640, vw - 64);
    const wsH = Math.max(500, vh - 48);
    const briefW = Math.min(276, Math.max(230, Math.round(wsW * 0.21)));
    const arenaW = Math.min(920, Math.max(560, wsW - briefW - 68));
    const arenaH = Math.min(545, Math.max(430, wsH - 118));
    const arenaX = Math.max(16, Math.min(wsW - arenaW - 18, briefW + 40));
    return {
      briefing: { x: 20, y: 22, w: briefW, h: 336, open: true, minimized: false, maximized: false },
      arena: { x: arenaX, y: 22, w: arenaW, h: arenaH, open: true, minimized: false, maximized: false },
    };
  });
  const [zOrder, setZOrder] = useState<WindowId[]>(['briefing', 'arena']);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const winActionRef = useRef<{
    id: WindowId;
    mode: 'drag' | 'resize-r' | 'resize-b' | 'resize-l' | 'resize-se';
    startX: number;
    startY: number;
    orig: WinRect;
  } | null>(null);

  const focusWin = useCallback((id: WindowId) => {
    setZOrder((prev) => [...prev.filter((w) => w !== id), id]);
  }, []);

  const toggleDockWindow = useCallback(
    (id: WindowId) => {
      sound.click(620);
      const cur = wins[id];
      const winEl = id === 'arena' ? arenaWinRef.current : briefingWinRef.current;
      const dockEl = id === 'arena' ? dockArenaRef.current : dockBriefingRef.current;
      if (!cur.open || cur.minimized) {
        pendingRestoreRef.current = id;
        focusWin(id);
        setWins((prev) => ({ ...prev, [id]: { ...prev[id], open: true, minimized: false } }));
        return;
      }
      if (zOrder[zOrder.length - 1] === id) {
        runGenieMinimize(winEl, dockEl, !motion, () => {
          setWins((prev) => ({ ...prev, [id]: { ...prev[id], minimized: true } }));
        });
        return;
      }
      focusWin(id);
    },
    [focusWin, wins, zOrder, motion]
  );

  const minimizeWin = (id: WindowId) => {
    sound.click(480);
    const winEl = id === 'arena' ? arenaWinRef.current : briefingWinRef.current;
    const dockEl = id === 'arena' ? dockArenaRef.current : dockBriefingRef.current;
    runGenieMinimize(winEl, dockEl, !motion, () => {
      setWins((prev) => ({ ...prev, [id]: { ...prev[id], minimized: true } }));
    });
  };

  useEffect(() => {
    if (pendingRestoreRef.current === 'arena' && arenaWinRef.current) {
      pendingRestoreRef.current = null;
      runGenieRestore(arenaWinRef.current, dockArenaRef.current, !motion);
    } else if (pendingRestoreRef.current === 'briefing' && briefingWinRef.current) {
      pendingRestoreRef.current = null;
      runGenieRestore(briefingWinRef.current, dockBriefingRef.current, !motion);
    } else if (pendingRestoreRef.current === 'modal' && dialogRef.current) {
      pendingRestoreRef.current = null;
      runGenieRestore(dialogRef.current, lastModalTargetRef.current, !motion);
    }
  }, [wins.arena.minimized, wins.arena.open, wins.briefing.minimized, wins.briefing.open, modal, motion]);

  const toggleMaxWin = (id: WindowId) => {
    sound.click(720);
    focusWin(id);
    setWins((prev) => ({ ...prev, [id]: { ...prev[id], maximized: !prev[id].maximized } }));
  };

  const closeWin = (id: WindowId) => {
    sound.click(440);
    setWins((prev) => ({ ...prev, [id]: { ...prev[id], open: false, minimized: false } }));
  };

  const startWinAction = (
    e: React.PointerEvent,
    id: WindowId,
    mode: 'drag' | 'resize-r' | 'resize-b' | 'resize-l' | 'resize-se'
  ) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (wins[id].maximized) return;
    e.stopPropagation();
    focusWin(id);
    winActionRef.current = { id, mode, startX: e.clientX, startY: e.clientY, orig: { ...wins[id] } };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onWinPointerMove = (e: React.PointerEvent) => {
    const act = winActionRef.current;
    if (!act) return;
    const dx = e.clientX - act.startX;
    const dy = e.clientY - act.startY;
    const ws = workspaceRef.current;
    const maxW = ws ? ws.clientWidth : window.innerWidth - 64;
    const maxH = ws ? ws.clientHeight : window.innerHeight - 48;
    const minW = act.id === 'arena' ? 460 : 220;
    const minH = act.id === 'arena' ? 360 : 220;

    setWins((prev) => {
      const next = { ...prev[act.id] };
      if (act.mode === 'drag') {
        next.x = Math.max(0, Math.min(maxW - 140, act.orig.x + dx));
        next.y = Math.max(0, Math.min(maxH - 80, act.orig.y + dy));
      } else if (act.mode === 'resize-r') {
        next.w = Math.max(minW, Math.min(maxW - act.orig.x - 8, act.orig.w + dx));
      } else if (act.mode === 'resize-b') {
        next.h = Math.max(minH, Math.min(maxH - act.orig.y - 8, act.orig.h + dy));
      } else if (act.mode === 'resize-l') {
        const w = Math.max(minW, Math.min(act.orig.x + act.orig.w - 8, act.orig.w - dx));
        next.x = act.orig.x + (act.orig.w - w);
        next.w = w;
      } else if (act.mode === 'resize-se') {
        next.w = Math.max(minW, Math.min(maxW - act.orig.x - 8, act.orig.w + dx));
        next.h = Math.max(minH, Math.min(maxH - act.orig.y - 8, act.orig.h + dy));
      }
      return { ...prev, [act.id]: next };
    });
  };

  // Real Market Data (Binance real klines + live WebSocket + CoinGecko logos)
  const [marketIdx, setMarketIdx] = useState(0);
  const market = MARKETS[marketIdx];
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});
  const [tokenImages, setTokenImages] = useState<Record<string, string>>({});
  const [candles, setCandles] = useState<Candle[]>([]);

  // Real Browser Wallet ONLY (Phantom / Solflare / Backpack)
  const sessionKp = useMemo(() => getOrCreateSessionKeypair(), []);
  const [detectedWallets, setDetectedWallets] = useState<DetectedWallet[]>([]);
  const [wallet, setWallet] = useState<BrowserWallet | null>(null);
  const [walletLabel, setWalletLabel] = useState<string | null>(null);
  const [walletPubkey, setWalletPubkey] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState(0);
  const [avatarId, setAvatarId] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('blindly_avatar_id') || '0') % 8;
    } catch {
      return 0;
    }
  });

  // Real Onchain Solana Devnet + MagicBlock ER State (ZERO DB, ZERO MOCKS!)
  const [programDeployed, setProgramDeployed] = useState(false);
  const [teeToken, setTeeToken] = useState<string | null>(null);
  const [teeVerified, setTeeVerified] = useState(false);
  const [onchainRounds, setOnchainRounds] = useState<OnchainRound[]>([]);
  const [allPositions, setAllPositions] = useState<OnchainPosition[]>([]);
  const [activeRoundId, setActiveRoundId] = useState<number | null>(() => {
    const param = new URLSearchParams(window.location.search).get('room');
    const n = param ? Number(param) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  });
  const [roomPositions, setRoomPositions] = useState<OnchainPosition[]>([]);
  const [proofs, setProofs] = useState<ProofRecord[]>([]);

  // Trading controls
  const [selectedSide, setSelectedSide] = useState<PositionSide>(1);
  const [leverage, setLeverage] = useState<number>(10);
  const [bluffTag, setBluffTag] = useState<BluffTag>(1);
  const [peekSelf, setPeekSelf] = useState(true);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  }, []);

  const addProof = useCallback((label: string, layer: 'L1' | 'ER' | 'TEE' | 'VRF', signature: string) => {
    setProofs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        layer,
        signature,
        explorerUrl: explorerTxUrl(signature, layer),
        timestamp: Date.now(),
      },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const refreshChain = useCallback(async () => {
    const [deployed, rounds, positions] = await Promise.all([
      checkProgramDeployed(),
      fetchAllOnchainRounds(),
      fetchAllOnchainPositions(),
    ]);
    setProgramDeployed(deployed);
    setOnchainRounds(rounds);
    setAllPositions(positions);
    if (activeRoundId !== null) {
      // Merge L1 + ER positions so delegated real-time updates show immediately!
      const l1Pos = positions.filter((p) => p.roundId === activeRoundId);
      const erPos = await fetchAllOnchainPositions(activeRoundId, MAGICBLOCK_ER_RPC);
      const merged = new Map<string, OnchainPosition>();
      for (const p of l1Pos) merged.set(p.player, p);
      for (const p of erPos) merged.set(p.player, p);
      setRoomPositions(Array.from(merged.values()));
    } else if (rounds.length > 0) {
      setActiveRoundId(rounds[0].roundId);
    }
    if (wallet?.publicKey) {
      getBalanceSol(wallet.publicKey).then(setWalletBalance).catch(() => {});
    }
  }, [activeRoundId, wallet]);

  // Detect browser wallets on load (and again after extension inject delay)
  useEffect(() => {
    setDetectedWallets(detectBrowserWallets());
    const t = window.setTimeout(() => setDetectedWallets(detectBrowserWallets()), 800);
    return () => window.clearTimeout(t);
  }, []);

  // Poll real onchain Devnet + ER accounts every 4s (zero database!)
  useEffect(() => {
    refreshChain();
    const id = window.setInterval(refreshChain, 4000);
    return () => window.clearInterval(id);
  }, [refreshChain]);

  // Clock & countdown tick
  useEffect(() => {
    const tick = () => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
      setNowSec(Math.floor(Date.now() / 1000));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!motion) return;
    const id = window.setInterval(() => setCipherTick((t) => t + 1), 160);
    return () => window.clearInterval(id);
  }, [motion]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModal(null);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // CoinGecko logos + spot prices
  useEffect(() => {
    let active = true;
    const pull = async () => {
      const feed = await fetchCoinGeckoMarkets();
      if (!active) return;
      if (Object.keys(feed.images).length > 0) setTokenImages((prev) => ({ ...prev, ...feed.images }));
      if (Object.keys(feed.prices).length > 0) setLivePrices((prev) => ({ ...prev, ...feed.prices }));
    };
    pull();
    const id = window.setInterval(pull, 30000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // REAL Binance historical 1m klines + live WebSocket stream (zero fake random walk!)
  useEffect(() => {
    let cancelled = false;
    setCandles([]);
    fetchRealCandles(market, 40).then((rows) => {
      if (!cancelled && rows.length > 0) setCandles(rows);
    });
    const unsub = subscribeRealCandleStream(market, (liveCandle) => {
      setLivePrices((prev) => ({ ...prev, [market.id]: liveCandle.c }));
      setCandles((prev) => {
        if (prev.length === 0) return [liveCandle];
        const last = prev[prev.length - 1];
        if (last.t === liveCandle.t) {
          return [...prev.slice(0, -1), liveCandle];
        }
        return [...prev.slice(-39), liveCandle];
      });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [market]);

  const currentPrice = candles[candles.length - 1]?.c ?? livePrices[market.id] ?? 0;
  const openCandlePrice = candles[0]?.o ?? currentPrice;
  const pctChange = openCandlePrice > 0 ? ((currentPrice - openCandlePrice) / openCandlePrice) * 100 : 0;

  const activeRound = useMemo(
    () => onchainRounds.find((r) => r.roundId === activeRoundId) || null,
    [onchainRounds, activeRoundId]
  );

  const myPosition = useMemo(
    () => (walletPubkey ? roomPositions.find((p) => p.player === walletPubkey) || null : null),
    [roomPositions, walletPubkey]
  );

  const timeLeft = activeRound ? Math.max(0, activeRound.endTs - nowSec) : 0;

  // Browser Wallet Connect / Disconnect (supports Phantom, Solflare, Backpack & cross-bundle PublicKey)
  const handleConnectWallet = async (dw: DetectedWallet) => {
    try {
      const pubkey = await connectBrowserWalletProvider(dw.provider);
      const pk = pubkey.toBase58();
      const wrapped: BrowserWallet = {
        name: dw.label,
        publicKey: pubkey,
        isConnected: true,
        connect: () => dw.provider.connect(),
        disconnect: () => dw.provider.disconnect(),
        signTransaction: (tx) => dw.provider.signTransaction(tx),
        signMessage: dw.provider.signMessage
          ? (msg, display) => dw.provider.signMessage!(msg, display)
          : undefined,
      };
      setWallet(wrapped);
      setWalletLabel(dw.label);
      setWalletPubkey(pk);
      setModal(null);
      showToast(`Connected ${dw.label}: ${pk.slice(0, 4)}..${pk.slice(-4)}`);
      getBalanceSol(pubkey).then(setWalletBalance).catch(() => setWalletBalance(0));
      refreshChain();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Wallet connection failed';
      console.error('[Blindly] Wallet connect error:', err);
      showToast(msg.slice(0, 88));
    }
  };

  const handleDisconnect = async () => {
    try {
      await wallet?.disconnect();
    } catch {
      // ignore
    }
    setWallet(null);
    setWalletLabel(null);
    setWalletPubkey(null);
    setWalletBalance(0);
    setTeeToken(null);
    setTeeVerified(false);
    showToast('Wallet disconnected');
  };

  const handlePickAvatar = (id: number) => {
    setAvatarId(id);
    try {
      localStorage.setItem('blindly_avatar_id', String(id));
    } catch {
      // ignore
    }
    showToast(`Avatar updated`);
  };

  const handleRequestTeeAuth = async () => {
    if (!wallet || !wallet.publicKey || !wallet.signMessage) {
      openModal('vault');
      showToast('Connect a browser wallet with signMessage first');
      return;
    }
    const signFn = async (msg: Uint8Array) => {
      const res = await wallet.signMessage!(msg);
      return res instanceof Uint8Array ? res : res.signature;
    };
    const res = await requestTeeAuth(wallet.publicKey, signFn);
    if (res.ok && res.token) {
      setTeeToken(res.token);
      setTeeVerified(Boolean(res.verified));
      showToast(res.verified ? 'TEE hardware quote verified!' : 'TEE auth token issued');
    } else {
      showToast(res.error || 'TEE auth failed');
    }
  };

  // REAL Onchain Actions (ZERO simulation!)
  const handleCreateAndJoin = async () => {
    if (!wallet || !wallet.publicKey) {
      openModal('vault');
      showToast('Connect Phantom / Solflare on Devnet first');
      return;
    }
    if (currentPrice <= 0) {
      showToast('Waiting for live market price...');
      return;
    }
    setBusy(true);
    try {
      const newRoundId = Math.floor(Date.now() / 1000);
      const conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
      const ixs = [
        await buildCreateRoundIx({
          roundId: newRoundId,
          market: market.symbol,
          durationSecs: ROUND_DURATION,
          stakeLamports: Math.round(market.stakeSol * LAMPORTS_PER_SOL),
          startPriceE6: Math.max(1, Math.round(currentPrice * 1_000_000)),
          isPrivate: true,
          creator: wallet.publicKey,
        }),
        await buildJoinRoundIx({
          roundId: newRoundId,
          side: selectedSide,
          leverage,
          bluffTag,
          sessionKey: sessionKp.publicKey,
          avatarId,
          player: wallet.publicKey,
        }),
        await buildDelegatePositionIx({
          roundId: newRoundId,
          player: wallet.publicKey,
          payer: wallet.publicKey,
        }),
      ];
      const sig = await sendWithBrowserWallet(conn, wallet, ixs);
      addProof(`Create + join + delegate #${String(newRoundId).slice(-5)}`, 'L1', sig);
      setActiveRoundId(newRoundId);
      sound.click(720);
      showToast(`Live round #${String(newRoundId).slice(-5)} created on Devnet!`);
      await refreshChain();
    } catch (err) {
      showToast(err instanceof Error ? err.message.slice(0, 72) : 'Transaction failed');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinExisting = async () => {
    if (!wallet || !wallet.publicKey || !activeRound) {
      openModal('vault');
      return;
    }
    setBusy(true);
    try {
      const conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
      const ixs = [
        await buildJoinRoundIx({
          roundId: activeRound.roundId,
          side: selectedSide,
          leverage,
          bluffTag,
          sessionKey: sessionKp.publicKey,
          avatarId,
          player: wallet.publicKey,
        }),
        await buildDelegatePositionIx({
          roundId: activeRound.roundId,
          player: wallet.publicKey,
          payer: wallet.publicKey,
        }),
      ];
      const sig = await sendWithBrowserWallet(conn, wallet, ixs);
      addProof(`Join & delegate #${String(activeRound.roundId).slice(-5)}`, 'L1', sig);
      sound.click(700);
      showToast('Joined room & delegated to MagicBlock ER!');
      await refreshChain();
    } catch (err) {
      showToast(err instanceof Error ? err.message.slice(0, 72) : 'Join failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFlipInER = async () => {
    if (!wallet || !wallet.publicKey || !activeRound || !myPosition) return;
    setBusy(true);
    try {
      const erConn = new Connection(MAGICBLOCK_ER_RPC, 'confirmed');
      const ix = await buildUpdatePositionIx({
        roundId: activeRound.roundId,
        player: wallet.publicKey,
        authority: sessionKp.publicKey,
        side: selectedSide,
        leverage,
        bluffTag,
        priceE6: Math.max(1, Math.round(currentPrice * 1_000_000)),
      });
      const sig = await sendWithSessionKey(erConn, sessionKp, [ix]);
      addProof(`Flip ${SIDE_LABELS[selectedSide]} ${leverage}x (0 popup)`, 'ER', sig);
      sound.flip(selectedSide);
      showToast(`Flipped on MagicBlock ER!`);
      await refreshChain();
    } catch (err) {
      showToast(err instanceof Error ? err.message.slice(0, 72) : 'ER flip failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSendEmote = async (emoteId: number) => {
    if (!wallet || !wallet.publicKey || !activeRound || !myPosition) {
      showToast('Join a live round to broadcast onchain emotes');
      return;
    }
    try {
      const erConn = new Connection(MAGICBLOCK_ER_RPC, 'confirmed');
      const ix = await buildSendEmoteIx({
        roundId: activeRound.roundId,
        player: wallet.publicKey,
        authority: sessionKp.publicKey,
        emote: emoteId,
      });
      const sig = await sendWithSessionKey(erConn, sessionKp, [ix]);
      addProof(`Emote #${emoteId} broadcast`, 'ER', sig);
      sound.click(820);
      await refreshChain();
    } catch {
      // Fallback to L1 via browser wallet if position wasn't delegated
      try {
        const l1Conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
        const ix = await buildSendEmoteIx({
          roundId: activeRound.roundId,
          player: wallet.publicKey,
          authority: wallet.publicKey,
          emote: emoteId,
        });
        const sig = await sendWithBrowserWallet(l1Conn, wallet, [ix]);
        addProof(`Emote #${emoteId} (L1)`, 'L1', sig);
        await refreshChain();
      } catch (err) {
        showToast(err instanceof Error ? err.message.slice(0, 64) : 'Emote tx failed');
      }
    }
  };

  const handleSettleAndClaim = async () => {
    if (!wallet || !wallet.publicKey || !activeRound) return;
    setBusy(true);
    try {
      const conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
      const ixs = await buildSettleAndClaimIxs({
        roundId: activeRound.roundId,
        player: wallet.publicKey,
        exitPriceE6: Math.max(1, Math.round(currentPrice * 1_000_000)),
      });
      const sig = await sendWithBrowserWallet(conn, wallet, ixs);
      addProof(`Settle & claim #${String(activeRound.roundId).slice(-5)}`, 'L1', sig);
      sound.reveal(true);
      showToast('Round settled & payout claimed on Solana Devnet!');
      await refreshChain();
    } catch (err) {
      showToast(err instanceof Error ? err.message.slice(0, 72) : 'Settle failed');
    } finally {
      setBusy(false);
    }
  };

  const toggleBeat = () => {
    if (beatPlaying) {
      sound.stopBeat();
      setBeatPlaying(false);
    } else {
      if (!soundOn) {
        setSoundOn(true);
        sound.setEnabled(true);
      }
      sound.startBeat();
      setBeatPlaying(true);
    }
  };

  const topWin = zOrder[zOrder.length - 1];
  const arenaZ = 20 + zOrder.indexOf('arena');
  const briefZ = 20 + zOrder.indexOf('briefing');
  const activeImg = tokenImages[market.id];
  const entryPrice = myPosition ? myPosition.entryPriceE6 / 1_000_000 : null;

  return (
    <div
      className={`surface ${dark ? 'dark' : ''} ${motion ? '' : 'still'}`}
      onClick={() => {
        if (menuOpen) setMenuOpen(false);
      }}
    >
      {/* Top Bar */}
      <header className="dc-header">
        <button className="dc-logo" onClick={() => setModal(null)} aria-label="Blindly home">
          <img src="/assets/logo-mark.png" alt="Blindly" className="dc-logo-img" />
          <span>Blindly</span>
        </button>

        <nav className="dc-nav" aria-label="Primary navigation">
          <button
            className="dc-nav-btn"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((m) => !m);
            }}
          >
            Markets <ChevronDown size={14} />
          </button>
          <button className="dc-nav-btn" onClick={() => openModal('lobby')}>
            Rooms ({onchainRounds.length})
          </button>
          <button className="dc-nav-btn" onClick={() => openModal('proof')}>
            Proof
          </button>
          <button className="dc-nav-btn" onClick={() => openModal('leaderboard')}>
            Board
          </button>
          <button className="dc-nav-btn" onClick={() => openModal('rules')}>
            Rules
          </button>
        </nav>

        <button className={`dc-tee-pill ${programDeployed ? 'live' : ''}`} onClick={() => openModal('proof')}>
          <span className="dc-tee-pulse" />
          {teeToken ? 'PER · TDX Verified' : programDeployed ? 'Devnet · Live Onchain' : 'Connecting Devnet...'}
        </button>

        <div className="dc-tools">
          <button className="dc-icon-btn" onClick={() => openModal('catalog')} aria-label="Search markets">
            <Search size={17} />
          </button>
          <button className="dc-icon-btn" onClick={() => openModal('proof')} aria-label="Proof ledger">
            <Lock size={16} />
            {proofs.length > 0 && <span className="dc-dot-badge" />}
          </button>
          <button
            className="dc-icon-btn"
            onClick={() => {
              sound.click(560);
              setDark((d) => !d);
            }}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <span className="dc-divider" />
          <button
            ref={walletBtnRef}
            className={`dc-wallet-btn ${walletPubkey ? 'connected' : ''}`}
            onClick={() => openModal('vault')}
          >
            {walletPubkey ? (
              <PlayerAvatar avatarId={avatarId} size={20} pubkey={walletPubkey} />
            ) : (
              <Wallet size={15} />
            )}
            <span>
              {walletPubkey ? `${walletPubkey.slice(0, 4)}..${walletPubkey.slice(-4)}` : 'Connect Wallet'}
            </span>
          </button>
        </div>
      </header>

      {/* Ubuntu Left Dock + Freeform Resizable Workspace */}
      <div className="dc-shell">
        <aside className="dc-dock" aria-label="Workspace dock">
          <button
            ref={dockArenaRef}
            className={`dc-dock-item ${wins.arena.open ? 'open' : ''} ${wins.arena.minimized ? 'minimized' : ''} ${topWin === 'arena' && !wins.arena.minimized && wins.arena.open ? 'focused' : ''}`}
            onClick={() => toggleDockWindow('arena')}
            aria-label="Trading Arena"
          >
            <span className="dc-dock-pip" />
            <img src="/assets/dock-arena.jpg" alt="Arena" />
            <span className="dc-dock-tooltip">Arena Chart{wins.arena.minimized ? ' (minimized)' : ''}</span>
          </button>

          <button
            ref={dockBriefingRef}
            className={`dc-dock-item ${wins.briefing.open ? 'open' : ''} ${wins.briefing.minimized ? 'minimized' : ''} ${topWin === 'briefing' && !wins.briefing.minimized && wins.briefing.open ? 'focused' : ''}`}
            onClick={() => toggleDockWindow('briefing')}
            aria-label="Session Briefing"
          >
            <span className="dc-dock-pip" />
            <FileText size={21} />
            <span className="dc-dock-tooltip">Briefing{wins.briefing.minimized ? ' (minimized)' : ''}</span>
          </button>

          <div className="dc-dock-sep" />

          <button
            ref={dockLobbyRef}
            className={`dc-dock-item ${modal === 'lobby' ? 'open focused' : ''} ${minimizedModals.lobby ? 'open minimized' : ''}`}
            onClick={() => openModal('lobby')}
            aria-label="Live Rooms"
          >
            <span className="dc-dock-pip" />
            <Users size={20} />
            <span className="dc-dock-tooltip">Live Rooms ({onchainRounds.length})</span>
          </button>

          <button
            ref={dockCatalogRef}
            className={`dc-dock-item ${modal === 'catalog' ? 'open focused' : ''} ${minimizedModals.catalog ? 'open minimized' : ''}`}
            onClick={() => openModal('catalog')}
            aria-label="Markets"
          >
            <span className="dc-dock-pip" />
            <img src="/assets/dock-markets.jpg" alt="Markets" />
            <span className="dc-dock-tooltip">Markets (8)</span>
          </button>

          <button
            ref={dockProofRef}
            className={`dc-dock-item ${modal === 'proof' ? 'open focused' : ''} ${minimizedModals.proof ? 'open minimized' : ''}`}
            onClick={() => openModal('proof')}
            aria-label="Onchain Proof"
          >
            <span className="dc-dock-pip" />
            <img src="/assets/dock-tee.jpg" alt="Proof" />
            <span className="dc-dock-tooltip">TEE Proof &amp; Ledger</span>
          </button>

          <button
            ref={dockBoardRef}
            className={`dc-dock-item ${modal === 'leaderboard' ? 'open focused' : ''} ${minimizedModals.leaderboard ? 'open minimized' : ''}`}
            onClick={() => openModal('leaderboard')}
            aria-label="Leaderboard"
          >
            <span className="dc-dock-pip" />
            <Trophy size={19} />
            <span className="dc-dock-tooltip">Leaderboard</span>
          </button>

          <button
            ref={dockRulesRef}
            className={`dc-dock-item ${modal === 'rules' ? 'open focused' : ''} ${minimizedModals.rules ? 'open minimized' : ''}`}
            onClick={() => openModal('rules')}
            aria-label="Rules"
          >
            <span className="dc-dock-pip" />
            <HelpCircle size={19} />
            <span className="dc-dock-tooltip">Rules &amp; Help</span>
          </button>

          <div className="dc-dock-bottom">
            <button className={`dc-dock-mini ${beatPlaying ? 'on' : ''}`} onClick={toggleBeat} aria-label="Toggle beat">
              <Play size={14} fill={beatPlaying ? 'currentColor' : 'none'} />
            </button>
            <button className={`dc-dock-mini ${motion ? 'on' : ''}`} onClick={() => setMotion((m) => !m)} aria-label="Toggle motion">
              <Activity size={14} />
            </button>
            <button
              className={`dc-dock-mini ${soundOn ? 'on' : ''}`}
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                sound.setEnabled(next);
                if (!next) setBeatPlaying(false);
              }}
              aria-label="Toggle sound"
            >
              {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <div className="dc-dock-clock">{clock}</div>
          </div>
        </aside>

        <main
          ref={workspaceRef}
          className="dc-workspace"
          onPointerMove={onWinPointerMove}
          onPointerUp={() => {
            winActionRef.current = null;
          }}
        >
          <AsciiBackdrop dark={dark} motion={motion} volatility={0.003} shockActive={Boolean(activeRound?.shockTriggered)} />

          {/* Window 1: Briefing */}
          {wins.briefing.open && !wins.briefing.minimized && (
            <section
              ref={briefingWinRef}
              className={`dc-win ${wins.briefing.maximized ? 'maximized' : ''} ${topWin === 'briefing' ? 'focused' : ''}`}
              style={{ left: wins.briefing.x, top: wins.briefing.y, width: wins.briefing.w, height: wins.briefing.h, zIndex: briefZ }}
              onMouseDown={() => focusWin('briefing')}
              aria-label="Session Briefing"
            >
              <div
                className="dc-win-bar"
                onPointerDown={(e) => startWinAction(e, 'briefing', 'drag')}
                onDoubleClick={() => toggleMaxWin('briefing')}
              >
                <span className="dc-win-title">
                  <FileText size={13} /> session.overview
                </span>
                <div className="dc-win-controls">
                  <button className="dc-wc-btn" onClick={() => minimizeWin('briefing')} aria-label="Minimize briefing">
                    <Minus size={13} />
                  </button>
                  <button className="dc-wc-btn" onClick={() => toggleMaxWin('briefing')} aria-label="Maximize briefing">
                    {wins.briefing.maximized ? <Minimize2 size={12} /> : <Square size={11} />}
                  </button>
                  <button className="dc-wc-btn close" onClick={() => closeWin('briefing')} aria-label="Close briefing">
                    <X size={13} />
                  </button>
                </div>
              </div>
              <div className="dc-win-content">
                <div className="dc-briefing-body">
                  <div className="dc-briefing-brand">
                    <img src="/assets/logo-mark.png" alt="Blindly" />
                    <div>
                      <h2>Blindly</h2>
                      <span>100% Onchain · Zero DB</span>
                    </div>
                  </div>
                  <p>
                    Real Solana Devnet multiplayer trading poker. Every player seat, avatar, emote, and sealed position lives in MagicBlock ER/TEE PDAs.
                  </p>
                  <div className="dc-stat-grid">
                    <div className="dc-stat-box">
                      <span>Live Rooms</span>
                      <strong>{onchainRounds.length}</strong>
                    </div>
                    <div className="dc-stat-box">
                      <span>Positions</span>
                      <strong>{allPositions.length}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <button className="dc-link-arrow" onClick={() => openModal('lobby')}>
                      Browse live rooms ↗
                    </button>
                    <button className="dc-link-arrow" style={{ color: 'var(--copper)' }} onClick={() => openModal('proof')}>
                      Verified Devnet proofs ↗
                    </button>
                  </div>
                </div>
              </div>
              {!wins.briefing.maximized && (
                <>
                  <div className="dc-resize-r" onPointerDown={(e) => startWinAction(e, 'briefing', 'resize-r')} />
                  <div className="dc-resize-b" onPointerDown={(e) => startWinAction(e, 'briefing', 'resize-b')} />
                  <div className="dc-resize-se" onPointerDown={(e) => startWinAction(e, 'briefing', 'resize-se')} />
                </>
              )}
            </section>
          )}

          {/* Window 2: Live Arena Chart & Real Multiplayer Table */}
          {wins.arena.open && !wins.arena.minimized && (
            <section
              ref={arenaWinRef}
              className={`dc-win ${wins.arena.maximized ? 'maximized' : ''} ${topWin === 'arena' ? 'focused' : ''}`}
              style={{ left: wins.arena.x, top: wins.arena.y, width: wins.arena.w, height: wins.arena.h, zIndex: arenaZ }}
              onMouseDown={() => focusWin('arena')}
              aria-label="Blindly Arena Chart"
            >
              <div
                className="dc-win-bar"
                onPointerDown={(e) => startWinAction(e, 'arena', 'drag')}
                onDoubleClick={() => toggleMaxWin('arena')}
              >
                <span className="dc-win-title">
                  {activeImg ? (
                    <img src={activeImg} alt="" className="dc-token-img" />
                  ) : (
                    <img src="/assets/dock-arena.jpg" alt="" className="dc-token-img" />
                  )}
                  {market.symbol} · {activeRound ? `room #${String(activeRound.roundId).slice(-5)}` : 'no active room'}
                </span>
                <div className="dc-win-controls">
                  {activeRound && (
                    <button
                      className="dc-wc-btn"
                      onClick={() => {
                        navigator.clipboard?.writeText(`${window.location.origin}?room=${activeRound.roundId}`).catch(() => {});
                        showToast('Shareable room invite copied!');
                      }}
                      title="Copy invite URL"
                    >
                      <Share2 size={12} />
                    </button>
                  )}
                  <button className="dc-wc-btn" onClick={refreshChain} title="Sync onchain accounts">
                    <RefreshCw size={12} />
                  </button>
                  <button className="dc-wc-btn" onClick={() => minimizeWin('arena')} aria-label="Minimize chart">
                    <Minus size={13} />
                  </button>
                  <button className="dc-wc-btn" onClick={() => toggleMaxWin('arena')} aria-label="Maximize chart">
                    {wins.arena.maximized ? <Minimize2 size={12} /> : <Square size={11} />}
                  </button>
                  <button className="dc-wc-btn close" onClick={() => closeWin('arena')} aria-label="Close chart">
                    <X size={13} />
                  </button>
                </div>
              </div>

              <div className="dc-win-content">
                <div className="dc-arena-header">
                  <div className="dc-pair-cluster">
                    {activeImg ? (
                      <img src={activeImg} alt={market.ticker} className="dc-token-img-lg" />
                    ) : (
                      <span className="dc-token-fallback" style={{ width: 28, height: 28, background: market.accent, color: '#fff' }}>
                        {market.ticker}
                      </span>
                    )}
                    <div>
                      <div className="dc-pair-title">{market.symbol}</div>
                      <div className="dc-pair-sub">
                        {activeRound
                          ? `Pot ${(activeRound.totalPotLamports / 1e9).toFixed(3)} SOL · ${roomPositions.length} player${roomPositions.length === 1 ? '' : 's'}`
                          : `Stake ${market.stakeSol} SOL · Create live room`}
                      </div>
                    </div>
                  </div>

                  <div className="dc-price-cluster">
                    <span className="dc-live-price">{currentPrice > 0 ? formatPrice(currentPrice, market.decimals) : 'Loading...'}</span>
                    <span className={`dc-delta ${pctChange >= 0 ? 'up' : 'down'}`}>
                      {pctChange >= 0 ? '+' : ''}
                      {pctChange.toFixed(2)}%
                    </span>
                    <span className={`dc-timer-chip ${activeRound && activeRound.status !== 2 && timeLeft <= 12 ? 'urgent' : ''}`}>
                      <Activity size={12} />
                      {activeRound
                        ? activeRound.status === 2
                          ? 'SETTLED'
                          : timeLeft > 0
                          ? `00:${String(timeLeft).padStart(2, '0')}`
                          : 'ENDED'
                        : 'LIVE FEED'}
                    </span>
                  </div>
                </div>

                {/* Live Binance Candlestick Chart */}
                <div className="dc-chart-wrap">
                  <CandleChart
                    candles={candles}
                    market={market}
                    entryPrice={entryPrice}
                    side={myPosition?.side ?? selectedSide}
                    sealed={Boolean(myPosition?.sealed && !peekSelf)}
                    dark={dark}
                    shockBps={activeRound?.shockBps ?? 0}
                  />
                  <div className="dc-chart-overlay-tl">
                    <span className="dc-tag emerald">
                      <Lock size={10} /> Binance Live WS
                    </span>
                    {activeRound && (
                      <span className="dc-tag">Room #{String(activeRound.roundId).slice(-5)}</span>
                    )}
                    {myPosition && (
                      <span className={`dc-tag ${myPosition.side === 1 ? 'long' : myPosition.side === 2 ? 'short' : 'shield'}`}>
                        {peekSelf ? `${SIDE_LABELS[myPosition.side]} ${myPosition.leverage}x` : 'SEALED'}
                      </span>
                    )}
                  </div>
                </div>

                {/* REAL Onchain Multiplayer Seats with Avatars & Live Emotes! */}
                <div className="dc-opponents-strip">
                  {roomPositions.length === 0 ? (
                    <div
                      style={{
                        gridColumn: '1 / -1',
                        textAlign: 'center',
                        padding: '12px 10px',
                        color: 'var(--soft)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11.5,
                      }}
                    >
                      No players seated yet in this room. Connect your browser wallet and click <strong>Create &amp; Seal</strong> to take seat #1.
                    </div>
                  ) : (
                    roomPositions.slice(0, 4).map((p) => {
                      const isYou = p.player === walletPubkey;
                      const hidePos = p.sealed && (!isYou || !peekSelf) && activeRound?.status !== 2;
                      const recentEmote = p.emote > 0 && nowSec - p.emoteTs < 12;
                      const pnlSol = p.pnlLamports / 1e9;
                      return (
                        <div key={p.address} className={`dc-seat ${isYou ? 'you' : ''} ${p.claimed && p.pnlLamports > 0 ? 'winner' : ''}`}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <PlayerAvatar
                              avatarId={p.avatarId}
                              size={32}
                              pubkey={p.player}
                              activeEmote={p.emote}
                              showEmote={recentEmote}
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="dc-seat-top" style={{ marginBottom: 1 }}>
                                <span className="dc-seat-name">
                                  {isYou ? 'You' : `${p.player.slice(0, 4)}..${p.player.slice(-3)}`}
                                </span>
                                <span>{p.flipCount}×</span>
                              </div>
                              <div className="dc-seat-state">
                                {hidePos ? (
                                  <span className="dc-seat-cipher">
                                    <Lock size={10} style={{ display: 'inline', marginRight: 3 }} />
                                    {makeCipher(cipherTick + p.player.charCodeAt(0))}
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      color:
                                        p.side === 1 ? 'var(--long)' : p.side === 2 ? 'var(--short)' : 'var(--shield)',
                                    }}
                                  >
                                    {SIDE_LABELS[p.side]} {p.leverage}x
                                  </span>
                                )}
                              </div>
                              <div className={`dc-seat-pnl ${p.claimed ? (pnlSol >= 0 ? 'pos' : 'neg') : ''}`}>
                                {p.claimed ? formatSol(pnlSol) : `“${BLUFF_LABELS[p.bluffTag]}”`}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Single-Row Execution + Emote Bar */}
                <div className="dc-controls-bar">
                  <div className="dc-side-seg">
                    <button
                      className={`dc-side-btn ${selectedSide === 1 ? 'active-long' : ''}`}
                      onClick={() => setSelectedSide(1)}
                    >
                      <TrendingUp size={13} /> Long
                    </button>
                    <button
                      className={`dc-side-btn ${selectedSide === 2 ? 'active-short' : ''}`}
                      onClick={() => setSelectedSide(2)}
                    >
                      <TrendingDown size={13} /> Short
                    </button>
                    <button
                      className={`dc-side-btn ${selectedSide === 3 ? 'active-shield' : ''}`}
                      onClick={() => setSelectedSide(3)}
                    >
                      <Shield size={13} /> Shield
                    </button>
                  </div>

                  <select className="dc-lev-select" value={leverage} onChange={(e) => setLeverage(Number(e.target.value))}>
                    {[2, 5, 10, 15, 20].map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}x
                      </option>
                    ))}
                  </select>

                  <button
                    className={`dc-flat-btn ${peekSelf ? 'active' : ''}`}
                    onClick={() => setPeekSelf((v) => !v)}
                    aria-label="Toggle self peek"
                  >
                    {peekSelf ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>

                  {/* Real-time onchain Emote Bar */}
                  <div className="dc-emote-bar" role="group" aria-label="Broadcast emote onchain">
                    {EMOTE_DEFS.map((em) => (
                      <button
                        key={em.id}
                        className="dc-emote-btn"
                        onClick={() => handleSendEmote(em.id)}
                        title={`Send ${em.label} emote onchain`}
                      >
                        {em.emoji}
                      </button>
                    ))}
                  </div>

                  <div style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
                    {activeRound && myPosition && activeRound.status !== 2 && (
                      <button className="dc-secondary-btn" disabled={busy} onClick={handleSettleAndClaim}>
                        <Unlock size={14} /> Settle
                      </button>
                    )}

                    {!walletPubkey ? (
                      <button className="dc-primary-btn" onClick={() => openModal('vault')}>
                        <Wallet size={14} /> Connect Wallet
                      </button>
                    ) : myPosition && activeRound?.status !== 2 ? (
                      <button className="dc-primary-btn" disabled={busy} onClick={handleFlipInER}>
                        <Zap size={14} /> {busy ? 'Signing...' : 'Flip in ER'}
                      </button>
                    ) : activeRound && activeRound.status !== 2 && !myPosition ? (
                      <button className="dc-primary-btn" disabled={busy} onClick={handleJoinExisting}>
                        <Plus size={15} /> {busy ? 'Signing...' : 'Join & Seal'}
                      </button>
                    ) : (
                      <button className="dc-primary-btn" disabled={busy} onClick={handleCreateAndJoin}>
                        <Plus size={15} /> {busy ? 'Signing...' : 'Create & Seal'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {!wins.arena.maximized && (
                <>
                  <div className="dc-resize-l" onPointerDown={(e) => startWinAction(e, 'arena', 'resize-l')} />
                  <div className="dc-resize-r" onPointerDown={(e) => startWinAction(e, 'arena', 'resize-r')} />
                  <div className="dc-resize-b" onPointerDown={(e) => startWinAction(e, 'arena', 'resize-b')} />
                  <div className="dc-resize-se" onPointerDown={(e) => startWinAction(e, 'arena', 'resize-se')} />
                </>
              )}
            </section>
          )}

          {/* Floating Market Switcher with Official CoinGecko Logos */}
          <div className="dc-market-float" role="tablist" aria-label="Switch market">
            {MARKETS.map((m, idx) => {
              const img = tokenImages[m.id];
              return (
                <button
                  key={m.id}
                  role="tab"
                  aria-selected={idx === marketIdx}
                  className={`dc-mf-btn ${idx === marketIdx ? 'active' : ''}`}
                  onClick={() => {
                    sound.click(680 + idx * 14);
                    setMarketIdx(idx);
                    if (!wins.arena.open || wins.arena.minimized) {
                      pendingRestoreRef.current = 'arena';
                      setWins((prev) => ({ ...prev, arena: { ...prev.arena, open: true, minimized: false } }));
                      focusWin('arena');
                    }
                  }}
                >
                  {img ? <img src={img} alt={m.ticker} className="dc-token-img" /> : <span className="dc-token-fallback">{m.ticker.slice(0, 1)}</span>}
                  {m.ticker}
                </button>
              );
            })}
          </div>
        </main>
      </div>

      {/* Markets Dropdown */}
      {menuOpen && (
        <div className="dc-popup" role="menu" style={{ top: 54, left: 140 }} onClick={(e) => e.stopPropagation()}>
          <button
            className="dc-popup-item"
            onClick={() => {
              openModal('catalog');
              setMenuOpen(false);
            }}
          >
            All markets <small>{MARKETS.length}</small>
          </button>
          {MARKETS.slice(0, 5).map((m, i) => (
            <button
              key={m.id}
              className="dc-popup-item"
              onClick={() => {
                setMarketIdx(i);
                setMenuOpen(false);
              }}
            >
              {tokenImages[m.id] && <img src={tokenImages[m.id]} alt="" className="dc-token-img" />}
              {m.symbol} <small>{m.stakeSol} SOL</small>
            </button>
          ))}
        </div>
      )}

      {/* Modals */}
      <Modals
        modal={modal}
        onClose={() => setModal(null)}
        onMinimize={minimizeModal}
        dialogRef={dialogRef}
        backdropClosing={modalClosing}
        selectedMarketId={market.id}
        onSelectMarket={(id) => {
          const i = MARKETS.findIndex((m) => m.id === id);
          if (i >= 0) setMarketIdx(i);
        }}
        prices={livePrices}
        tokenImages={tokenImages}
        proofs={proofs}
        detectedWallets={detectedWallets}
        walletPubkey={walletPubkey}
        walletLabel={walletLabel}
        walletBalance={walletBalance}
        sessionKeyPubkey={sessionKp.publicKey.toBase58()}
        avatarId={avatarId}
        onPickAvatar={handlePickAvatar}
        teeToken={teeToken}
        teeVerified={teeVerified}
        programDeployed={programDeployed}
        onchainRounds={onchainRounds}
        allPositions={allPositions}
        activeRoundId={activeRoundId}
        onJoinRound={(r) => {
          setActiveRoundId(r.roundId);
          const mIdx = MARKETS.findIndex((m) => m.symbol === r.market);
          if (mIdx >= 0) setMarketIdx(mIdx);
          if (!wins.arena.open || wins.arena.minimized) {
            pendingRestoreRef.current = 'arena';
            setWins((prev) => ({ ...prev, arena: { ...prev.arena, open: true, minimized: false } }));
            focusWin('arena');
          }
          showToast(`Opened Room #${String(r.roundId).slice(-5)}`);
        }}
        onRefreshChain={refreshChain}
        onConnectWallet={handleConnectWallet}
        onDisconnect={handleDisconnect}
        onRequestTeeAuth={handleRequestTeeAuth}
        onCopy={(text, msg) => {
          navigator.clipboard?.writeText(text).catch(() => {});
          showToast(msg);
        }}
      />

      {toast && <div className="dc-toast">{toast}</div>}
    </div>
  );
}
