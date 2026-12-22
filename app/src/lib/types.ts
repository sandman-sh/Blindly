export type PositionSide = 1 | 2 | 3; // 1 = Long, 2 = Short, 3 = Shield

export type BluffTag = 0 | 1 | 2 | 3 | 4;

export interface MarketDef {
  id: string;
  symbol: string;
  ticker: string;
  coingeckoId: string;
  category: 'Majors' | 'Memes' | 'DeFi';
  decimals: number;
  stakeSol: number;
  tagline: string;
  accent: string;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface OnchainRound {
  address: string;
  roundId: number;
  creator: string;
  market: string;
  entryStakeLamports: number;
  totalPotLamports: number;
  startPriceE6: number;
  endPriceE6: number;
  startTs: number;
  endTs: number;
  durationSecs: number;
  playerCount: number;
  status: number; // 0=Open, 1=Active, 2=Settled
  isPrivate: boolean;
  shockTriggered: boolean;
  shockBps: number;
}

export interface OnchainPosition {
  address: string;
  roundId: number;
  player: string;
  sessionKey: string;
  side: PositionSide;
  leverage: number;
  bluffTag: BluffTag;
  stakeLamports: number;
  entryPriceE6: number;
  exitPriceE6: number;
  pnlLamports: number;
  flipCount: number;
  sealed: boolean;
  claimed: boolean;
  avatarId: number;
  emote: number;
  emoteTs: number;
}

export interface ProofRecord {
  id: string;
  label: string;
  layer: 'L1' | 'ER' | 'TEE' | 'VRF';
  signature: string;
  explorerUrl: string;
  timestamp: number;
}

export type ModalView =
  | null
  | 'lobby'
  | 'catalog'
  | 'proof'
  | 'rules'
  | 'vault'
  | 'about'
  | 'leaderboard';

export const MARKETS: MarketDef[] = [
  {
    id: 'sol',
    symbol: 'SOL/USD',
    ticker: 'SOL',
    coingeckoId: 'solana',
    category: 'Majors',
    decimals: 2,
    stakeSol: 0.01,
    tagline: 'Flagship high-speed duel room on MagicBlock Private ER.',
    accent: '#0f6b4b',
  },
  {
    id: 'btc',
    symbol: 'BTC/USD',
    ticker: 'BTC',
    coingeckoId: 'bitcoin',
    category: 'Majors',
    decimals: 0,
    stakeSol: 0.02,
    tagline: 'Heavyweight sealed-position macro poker room.',
    accent: '#c26227',
  },
  {
    id: 'jup',
    symbol: 'JUP/USD',
    ticker: 'JUP',
    coingeckoId: 'jupiter-exchange-solana',
    category: 'DeFi',
    decimals: 3,
    stakeSol: 0.01,
    tagline: 'Solana DeFi volatility duel with sub-50ms ER flips.',
    accent: '#187555',
  },
  {
    id: 'bonk',
    symbol: 'BONK/USD',
    ticker: 'BONK',
    coingeckoId: 'bonk',
    category: 'Memes',
    decimals: 7,
    stakeSol: 0.01,
    tagline: 'Ultra-volatile long-tail arena for bluffers and snipers.',
    accent: '#b85020',
  },
  {
    id: 'wif',
    symbol: 'WIF/USD',
    ticker: 'WIF',
    coingeckoId: 'dogwifcoin',
    category: 'Memes',
    decimals: 3,
    stakeSol: 0.01,
    tagline: 'Fast 60s showdown powered by session keys and cranks.',
    accent: '#7a5230',
  },
  {
    id: 'pyth',
    symbol: 'PYTH/USD',
    ticker: 'PYTH',
    coingeckoId: 'pyth-network',
    category: 'DeFi',
    decimals: 3,
    stakeSol: 0.01,
    tagline: 'Long-tail oracle token room with encrypted entries.',
    accent: '#3e534a',
  },
  {
    id: 'ray',
    symbol: 'RAY/USD',
    ticker: 'RAY',
    coingeckoId: 'raydium',
    category: 'DeFi',
    decimals: 3,
    stakeSol: 0.01,
    tagline: 'High-beta DEX token room for aggressive traders.',
    accent: '#23665d',
  },
  {
    id: 'jto',
    symbol: 'JTO/USD',
    ticker: 'JTO',
    coingeckoId: 'jito-governance-token',
    category: 'DeFi',
    decimals: 3,
    stakeSol: 0.01,
    tagline: 'Private ER execution eliminates front-running before reveal.',
    accent: '#2e4a3d',
  },
];

export const BLUFF_LABELS: Record<BluffTag, string> = {
  0: 'Silent',
  1: 'Claims Long',
  2: 'Claims Short',
  3: 'Whale Bluff',
  4: 'Hedged?',
};

export const SIDE_LABELS: Record<PositionSide, string> = {
  1: 'Long',
  2: 'Short',
  3: 'Shield',
};

export const formatPrice = (price: number, decimals: number): string => {
  if (!Number.isFinite(price) || price <= 0) return '—';
  return '$' + price.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export const formatSol = (val: number): string => {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(4)} SOL`;
};
