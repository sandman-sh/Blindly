import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ExternalLink,
  FolderOpen,
  HelpCircle,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  MARKETS,
  MarketDef,
  ModalView,
  OnchainPosition,
  OnchainRound,
  ProofRecord,
  formatPrice,
} from '../lib/types';
import {
  DetectedWallet,
  MAGICBLOCK_ER_RPC,
  MAGICBLOCK_ER_VALIDATOR,
  MAGICBLOCK_TEE_RPC,
  MAGICBLOCK_TEE_VALIDATOR,
  PERMISSION_PROGRAM_ID,
  PROGRAM_ID,
  explorerAddressUrl,
} from '../lib/solana';
import { AVATAR_DEFS, PlayerAvatar } from './PlayerAvatar';

interface Props {
  modal: ModalView;
  onClose: () => void;
  onMinimize: (modal: Exclude<ModalView, null>, dialogEl: HTMLElement | null) => void;
  dialogRef: React.RefObject<HTMLDivElement>;
  backdropClosing?: boolean;
  selectedMarketId: string;
  onSelectMarket: (id: string) => void;
  prices: Record<string, number>;
  tokenImages: Record<string, string>;
  proofs: ProofRecord[];
  detectedWallets: DetectedWallet[];
  walletPubkey: string | null;
  walletLabel: string | null;
  walletBalance: number;
  sessionKeyPubkey: string;
  avatarId: number;
  onPickAvatar: (id: number) => void;
  teeToken: string | null;
  teeVerified: boolean;
  programDeployed: boolean;
  onchainRounds: OnchainRound[];
  allPositions: OnchainPosition[];
  activeRoundId: number | null;
  onJoinRound: (round: OnchainRound) => void;
  onRefreshChain: () => void;
  onConnectWallet: (w: DetectedWallet) => void;
  onDisconnect: () => void;
  onRequestTeeAuth: () => void;
  onCopy: (text: string, msg: string) => void;
}

export const Modals: React.FC<Props> = ({
  modal,
  onClose,
  onMinimize,
  dialogRef,
  backdropClosing,
  selectedMarketId,
  onSelectMarket,
  prices,
  tokenImages,
  proofs,
  detectedWallets,
  walletPubkey,
  walletLabel,
  walletBalance,
  sessionKeyPubkey,
  avatarId,
  onPickAvatar,
  teeToken,
  teeVerified,
  programDeployed,
  onchainRounds,
  allPositions,
  activeRoundId,
  onJoinRound,
  onRefreshChain,
  onConnectWallet,
  onDisconnect,
  onRequestTeeAuth,
  onCopy,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | 'Majors' | 'Memes' | 'DeFi'>('All');

  const filteredMarkets = useMemo(() => {
    return MARKETS.filter((m) => {
      if (category !== 'All' && m.category !== category) return false;
      if (query && !`${m.symbol} ${m.tagline} ${m.category}`.toLowerCase().includes(query.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [category, query]);

  // Real onchain leaderboard aggregated directly from PlayerPosition PDAs!
  const leaderboard = useMemo(() => {
    const map = new Map<string, { player: string; avatarId: number; rounds: number; wins: number; pnlLamports: number }>();
    for (const p of allPositions) {
      const cur = map.get(p.player) || { player: p.player, avatarId: p.avatarId, rounds: 0, wins: 0, pnlLamports: 0 };
      cur.rounds += 1;
      cur.avatarId = p.avatarId;
      if (p.claimed) {
        cur.pnlLamports += p.pnlLamports;
        if (p.pnlLamports > 0) cur.wins += 1;
      }
      map.set(p.player, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.pnlLamports - a.pnlLamports);
  }, [allPositions]);

  if (!modal) return null;

  const isWide = modal === 'catalog' || modal === 'proof' || modal === 'leaderboard' || modal === 'lobby';
  const titleMap: Record<Exclude<ModalView, null>, string> = {
    lobby: 'Live Devnet Rooms',
    catalog: 'Market catalog',
    proof: 'TEE proof & ledger',
    rules: 'Rules & help',
    vault: 'Browser wallet & avatar',
    about: 'About Blindly',
    leaderboard: 'Onchain leaderboard',
  };

  const iconMap: Record<Exclude<ModalView, null>, React.ReactNode> = {
    lobby: <Users size={14} />,
    catalog: <FolderOpen size={14} />,
    proof: <ShieldCheck size={14} />,
    rules: <HelpCircle size={14} />,
    vault: <Wallet size={14} />,
    about: <img src="/favicon.svg" alt="" style={{ width: 15, height: 15, borderRadius: 4 }} />,
    leaderboard: <Trophy size={14} />,
  };

  return (
    <div className={`dc-dialog-backdrop ${backdropClosing ? 'closing' : ''}`} onClick={onClose}>
      <div
        ref={dialogRef}
        className={`dc-dialog ${isWide ? '' : 'compact'}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={titleMap[modal]}
      >
        <div className="dc-dialog-bar">
          {iconMap[modal]}
          <span>{titleMap[modal]}</span>
          <div className="dc-win-controls">
            <button
              className="dc-wc-btn"
              onClick={() => onMinimize(modal, dialogRef.current)}
              title="Minimize to dock"
              aria-label={`Minimize ${titleMap[modal]}`}
            >
              <Minus size={14} />
            </button>
            <button className="dc-wc-btn close" onClick={onClose} aria-label="Close window">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="dc-dialog-body">
          {modal === 'lobby' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div>
                  <h2 style={{ marginBottom: 4 }}>Live onchain rooms</h2>
                  <p style={{ color: 'var(--soft)', margin: 0, fontSize: 13 }}>
                    Zero database. Every room is a real Solana Devnet PDA discovered via <code>getProgramAccounts</code>.
                  </p>
                </div>
                <button className="dc-secondary-btn" onClick={onRefreshChain}>
                  <RefreshCw size={14} /> Refresh
                </button>
              </div>

              <div className="dc-receipt">
                {onchainRounds.length === 0 ? (
                  <div style={{ color: 'var(--soft)', padding: '12px 0', textAlign: 'center' }}>
                    No rounds onchain yet. Connect your browser wallet and click <strong>Create &amp; Seal</strong> in the Arena to start the first live room.
                  </div>
                ) : (
                  onchainRounds.slice(0, 15).map((r) => {
                    const statusLabel = r.status === 2 ? 'SETTLED' : r.status === 1 ? 'ACTIVE' : 'OPEN';
                    const statusColor = r.status === 2 ? 'var(--soft)' : r.status === 1 ? 'var(--long)' : 'var(--hilite)';
                    const isCurrent = activeRoundId === r.roundId;
                    return (
                      <div className="dc-receipt-row" key={r.address}>
                        <span>
                          <strong style={{ color: statusColor, marginRight: 8 }}>[{statusLabel}]</strong>
                          <strong>{r.market}</strong> · Round #{String(r.roundId).slice(-5)} ·{' '}
                          {r.playerCount} player{r.playerCount === 1 ? '' : 's'} · Pot{' '}
                          {(r.totalPotLamports / 1e9).toFixed(3)} SOL
                        </span>
                        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                          <button
                            className="dc-secondary-btn"
                            style={{ minHeight: 28, padding: '0 9px', fontSize: 11.5 }}
                            onClick={() =>
                              onCopy(`${window.location.origin}?room=${r.roundId}`, 'Invite link copied!')
                            }
                          >
                            Share
                          </button>
                          <button
                            className="dc-primary-btn"
                            style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                            onClick={() => {
                              onJoinRound(r);
                              onClose();
                            }}
                          >
                            {isCurrent ? 'Viewing' : 'Open'}
                          </button>
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {modal === 'catalog' && (
            <>
              <div className="dc-filter-row">
                <label className="dc-search-box">
                  <Search size={15} style={{ opacity: 0.6 }} />
                  <input
                    placeholder="Search markets (SOL, BONK, JUP...)"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <div className="dc-pill-row">
                {(['All', 'Majors', 'DeFi', 'Memes'] as const).map((cat) => (
                  <button
                    key={cat}
                    className={`dc-filter-pill ${category === cat ? 'active' : ''}`}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="dc-tile-grid">
                {filteredMarkets.map((m: MarketDef) => {
                  const p = prices[m.id];
                  const img = tokenImages[m.id];
                  const active = m.id === selectedMarketId;
                  return (
                    <button
                      key={m.id}
                      className="dc-tile"
                      onClick={() => {
                        onSelectMarket(m.id);
                        onClose();
                      }}
                    >
                      <div
                        className="dc-tile-img"
                        style={active ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px var(--select)' } : undefined}
                      >
                        <span className="dc-tag emerald" style={{ position: 'absolute', top: 8, left: 8, fontSize: 10 }}>
                          <Lock size={9} /> LIVE
                        </span>
                        {img ? (
                          <img src={img} alt={m.ticker} style={{ width: 46, height: 46, borderRadius: '50%' }} />
                        ) : (
                          <div
                            style={{
                              width: 46,
                              height: 46,
                              borderRadius: '50%',
                              background: m.accent,
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                            }}
                          >
                            {m.ticker}
                          </div>
                        )}
                        <span className="mono" style={{ fontSize: 11, color: 'var(--soft)' }}>
                          {m.stakeSol} SOL ante
                        </span>
                      </div>
                      <div>
                        <div className="dc-tile-name">{m.symbol}</div>
                        <div className="dc-tile-sub">{p ? formatPrice(p, m.decimals) : 'Loading...'} · {m.category}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {modal === 'proof' && (
            <>
              <h2>Verified onchain proof</h2>
              <p style={{ color: 'var(--soft)', marginTop: 0, marginBottom: 16 }}>
                Every entry below is a real transaction confirmed on Solana Devnet or MagicBlock ER/TEE. Zero simulated entries.
              </p>

              <div className="dc-receipt">
                <div className="dc-receipt-row">
                  <span>Anchor Program (Devnet)</span>
                  <a href={explorerAddressUrl(PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">
                    {PROGRAM_ID.toBase58().slice(0, 8)}...{PROGRAM_ID.toBase58().slice(-6)} <ExternalLink size={12} />
                  </a>
                </div>
                <div className="dc-receipt-row">
                  <span>Deployment Status</span>
                  <strong style={{ color: programDeployed ? 'var(--long)' : 'var(--copper)' }}>
                    {programDeployed ? 'LIVE ON DEVNET' : 'CHECKING RPC...'}
                  </strong>
                </div>
                <div className="dc-receipt-row">
                  <span>TEE Validator</span>
                  <a href={explorerAddressUrl(MAGICBLOCK_TEE_VALIDATOR.toBase58())} target="_blank" rel="noreferrer">
                    {MAGICBLOCK_TEE_VALIDATOR.toBase58().slice(0, 8)}...{MAGICBLOCK_TEE_VALIDATOR.toBase58().slice(-6)} <ExternalLink size={12} />
                  </a>
                </div>
                <div className="dc-receipt-row">
                  <span>ER Validator</span>
                  <span>{MAGICBLOCK_ER_VALIDATOR.toBase58().slice(0, 8)}...{MAGICBLOCK_ER_VALIDATOR.toBase58().slice(-6)}</span>
                </div>
                <div className="dc-receipt-row">
                  <span>Permission Program</span>
                  <span>{PERMISSION_PROGRAM_ID.toBase58().slice(0, 8)}...{PERMISSION_PROGRAM_ID.toBase58().slice(-6)}</span>
                </div>
                <div className="dc-receipt-row">
                  <span>TEE Auth Token</span>
                  <strong style={{ color: teeToken ? 'var(--long)' : 'var(--soft)' }}>
                    {teeToken ? (teeVerified ? 'VERIFIED (TDX)' : 'ISSUED') : 'NOT AUTHENTICATED'}
                  </strong>
                </div>
                <div className="dc-receipt-row">
                  <span>Endpoints</span>
                  <span>{MAGICBLOCK_TEE_RPC.replace('https://', '')} · {MAGICBLOCK_ER_RPC.replace('https://', '')}</span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
                <button className="dc-primary-btn" onClick={onRequestTeeAuth}>
                  <Lock size={14} /> {teeToken ? 'Refresh TEE Auth' : 'Authenticate with TEE'}
                </button>
                <button className="dc-secondary-btn" onClick={() => onCopy(PROGRAM_ID.toBase58(), 'Program ID copied!')}>
                  Copy Program ID
                </button>
              </div>

              <h3 style={{ fontFamily: 'var(--font-grotesk)', fontSize: 15.5, marginBottom: 8 }}>
                Confirmed session transactions ({proofs.length})
              </h3>
              <div className="dc-receipt">
                {proofs.length === 0 ? (
                  <div style={{ color: 'var(--soft)' }}>
                    No confirmed transactions yet in this browser session. Connect your browser wallet and create or join a round.
                  </div>
                ) : (
                  proofs.map((p) => (
                    <div className="dc-receipt-row" key={p.id}>
                      <span>
                        <strong style={{ color: 'var(--hilite)', marginRight: 6 }}>[{p.layer}]</strong>
                        {p.label}
                      </span>
                      <a href={p.explorerUrl} target="_blank" rel="noreferrer">
                        {p.signature.slice(0, 10)}... <ExternalLink size={11} />
                      </a>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {modal === 'vault' && (
            <>
              <h2>Browser wallet &amp; avatar</h2>
              <p style={{ color: 'var(--soft)', marginTop: 0, marginBottom: 14 }}>
                Connect Phantom, Solflare, or Backpack directly on Solana Devnet. Choose the onchain avatar other players see at the table.
              </p>

              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--soft)', marginBottom: 8 }}>
                PICK YOUR ONCHAIN AVATAR
              </div>
              <div className="dc-avatar-grid">
                {AVATAR_DEFS.map((a) => (
                  <button
                    key={a.id}
                    className={`dc-avatar-choice ${avatarId === a.id ? 'active' : ''}`}
                    onClick={() => onPickAvatar(a.id)}
                  >
                    <PlayerAvatar avatarId={a.id} size={38} pubkey={walletPubkey || a.name} />
                    <span>{a.name}</span>
                  </button>
                ))}
              </div>

              <div className="dc-receipt">
                <div className="dc-receipt-row">
                  <span>Wallet</span>
                  <strong>
                    {walletPubkey
                      ? `${walletPubkey.slice(0, 6)}...${walletPubkey.slice(-5)} (${walletLabel})`
                      : 'Not connected'}
                  </strong>
                </div>
                <div className="dc-receipt-row">
                  <span>Devnet Balance</span>
                  <strong>{walletPubkey ? `${walletBalance.toFixed(4)} SOL` : '—'}</strong>
                </div>
                <div className="dc-receipt-row">
                  <span>Session Key</span>
                  <span>{sessionKeyPubkey.slice(0, 6)}...{sessionKeyPubkey.slice(-5)}</span>
                </div>
              </div>

              {!walletPubkey ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detectedWallets.length === 0 ? (
                    <div className="dc-receipt" style={{ color: 'var(--copper)', marginBottom: 0 }}>
                      No Solana browser wallet extension detected. Install <strong>Phantom</strong>, <strong>Solflare</strong>, or <strong>Backpack</strong> and refresh this page (switch network to <strong>Devnet</strong>).
                    </div>
                  ) : (
                    detectedWallets.map((w) => (
                      <button key={w.id} className="dc-primary-btn" onClick={() => onConnectWallet(w)}>
                        <Wallet size={15} /> Connect {w.label}
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button className="dc-primary-btn" onClick={onRequestTeeAuth}>
                    <Lock size={14} /> Authenticate Private ER (TEE)
                  </button>
                  <button className="dc-secondary-btn" onClick={onDisconnect}>
                    Disconnect wallet
                  </button>
                </div>
              )}
            </>
          )}

          {modal === 'rules' && (
            <>
              <h2>How Blindly works</h2>
              <p style={{ color: 'var(--soft)', marginTop: 0, marginBottom: 14 }}>
                100% onchain real-time multiplayer trading poker on Solana Devnet + MagicBlock ER/TEE. Zero database, zero bots.
              </p>
              <details className="dc-accordion" open>
                <summary>1. Connect browser wallet &amp; pick avatar <Plus size={16} /></summary>
                <div>Connect Phantom, Solflare, or Backpack on <strong>Devnet</strong>. Pick your geometric avatar — it is written onchain to your <code>PlayerPosition</code> PDA when you join a room.</div>
              </details>
              <details className="dc-accordion">
                <summary>2. Create or join a room (shareable link) <Plus size={16} /></summary>
                <div>Create a round to escrow SOL into the onchain vault PDA, then share <code>?room=&lt;id&gt;</code> with friends. All browsers discover each other directly from Solana + MagicBlock ER accounts.</div>
              </details>
              <details className="dc-accordion">
                <summary>3. Real-time flips &amp; emotes <Plus size={16} /></summary>
                <div>Flip sides, bluff, or fire live emoji reactions via <code>send_emote</code> directly onchain. Emotes float right above each player’s avatar for everyone watching the room.</div>
              </details>
              <details className="dc-accordion">
                <summary>4. Settle &amp; claim real SOL on L1 <Plus size={16} /></summary>
                <div>When the round finishes, settle with the live oracle price and claim your realized PnL payout directly from the round vault PDA on Solana Devnet.</div>
              </details>
            </>
          )}

          {modal === 'about' && (
            <div style={{ textAlign: 'center', padding: '12px 6px' }}>
              <img src="/assets/logo-mark.png" alt="Blindly" style={{ width: 62, height: 62, borderRadius: 16, marginBottom: 14, boxShadow: 'var(--shadow)' }} />
              <h2>Blindly</h2>
              <p style={{ color: 'var(--soft)', maxWidth: 380, margin: '0 auto 12px' }}>
                Built for <strong>MagicBlock Solana Blitz v11: Play the Market</strong>. Real browser wallets, real onchain PDAs, zero database, live Binance candles, and MagicBlock TEE privacy.
              </p>
              <button className="dc-primary-btn" style={{ width: '100%' }} onClick={onClose}>
                Return to workspace <ArrowUpRight size={15} />
              </button>
            </div>
          )}

          {modal === 'leaderboard' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div>
                  <h2 style={{ marginBottom: 4 }}>Onchain leaderboard</h2>
                  <p style={{ color: 'var(--soft)', margin: 0, fontSize: 13 }}>
                    Computed live from every settled <code>PlayerPosition</code> PDA on Solana Devnet.
                  </p>
                </div>
                <button className="dc-secondary-btn" onClick={onRefreshChain}>
                  <RefreshCw size={14} /> Refresh
                </button>
              </div>
              <div className="dc-receipt">
                {leaderboard.length === 0 ? (
                  <div style={{ color: 'var(--soft)', padding: '12px 0', textAlign: 'center' }}>
                    No player positions indexed yet on Devnet. Join a live round to claim the #1 spot!
                  </div>
                ) : (
                  leaderboard.slice(0, 15).map((r, i) => (
                    <div className="dc-receipt-row" key={r.player}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                        <strong style={{ color: 'var(--hilite)', width: 24 }}>#{i + 1}</strong>
                        <PlayerAvatar avatarId={r.avatarId} size={26} pubkey={r.player} />
                        <strong>{r.player.slice(0, 5)}..{r.player.slice(-4)}</strong>
                      </span>
                      <span>
                        {r.rounds}R · {r.wins}W ·{' '}
                        <strong style={{ color: r.pnlLamports >= 0 ? 'var(--long)' : 'var(--short)' }}>
                          {r.pnlLamports >= 0 ? '+' : ''}
                          {(r.pnlLamports / 1e9).toFixed(4)} SOL
                        </strong>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
