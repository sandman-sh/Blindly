import { Candle, MarketDef, MARKETS } from './types';

export interface MarketFeedResult {
  prices: Record<string, number>;
  images: Record<string, string>;
  changes24h: Record<string, number>;
}

const BINANCE_SYMBOLS: Record<string, string> = {
  sol: 'SOLUSDT',
  btc: 'BTCUSDT',
  jup: 'JUPUSDT',
  bonk: '1000BONKUSDT',
  wif: 'WIFUSDT',
  pyth: 'PYTHUSDT',
  ray: 'RAYUSDT',
  jto: 'JTOUSDT',
};

// Fetch real CoinGecko market spots + official high-res token logos
export async function fetchCoinGeckoMarkets(): Promise<MarketFeedResult> {
  const ids = MARKETS.map((m) => m.coingeckoId).join(',');
  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&price_change_percentage=24h`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return { prices: {}, images: {}, changes24h: {} };
    const data = (await res.json()) as Array<{
      id: string;
      current_price?: number;
      image?: string;
      price_change_percentage_24h?: number;
    }>;
    const prices: Record<string, number> = {};
    const images: Record<string, string> = {};
    const changes24h: Record<string, number> = {};
    for (const m of MARKETS) {
      const row = data.find((r) => r.id === m.coingeckoId);
      if (!row) continue;
      if (typeof row.current_price === 'number' && Number.isFinite(row.current_price) && row.current_price > 0) {
        prices[m.id] = row.current_price;
      }
      if (typeof row.image === 'string' && row.image.startsWith('http')) {
        images[m.id] = row.image;
      }
      if (typeof row.price_change_percentage_24h === 'number' && Number.isFinite(row.price_change_percentage_24h)) {
        changes24h[m.id] = row.price_change_percentage_24h;
      }
    }
    return { prices, images, changes24h };
  } catch {
    return { prices: {}, images: {}, changes24h: {} };
  }
}

// Fetch real historical 1m candlesticks directly from Binance public REST (no fake random walk!)
export async function fetchRealCandles(market: MarketDef, limit = 40): Promise<Candle[]> {
  const sym = BINANCE_SYMBOLS[market.id] || 'SOLUSDT';
  const divisor = market.id === 'bonk' ? 1000 : 1;
  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=1m&limit=${limit}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<[number, string, string, string, string]>;
    return rows.map((r) => ({
      t: Number(r[0]),
      o: parseFloat(r[1]) / divisor,
      h: parseFloat(r[2]) / divisor,
      l: parseFloat(r[3]) / divisor,
      c: parseFloat(r[4]) / divisor,
    }));
  } catch {
    return [];
  }
}

// Open real-time WebSocket 1m kline stream for live sub-second candle updates!
export function subscribeRealCandleStream(
  market: MarketDef,
  onCandle: (candle: Candle, isClosed: boolean) => void
): () => void {
  const sym = (BINANCE_SYMBOLS[market.id] || 'SOLUSDT').toLowerCase();
  const divisor = market.id === 'bonk' ? 1000 : 1;
  let ws: WebSocket | null = null;
  try {
    ws = new WebSocket(`wss://stream.binance.com:9443/ws/${sym}@kline_1m`);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as {
          k?: { t: number; o: string; h: string; l: string; c: string; x: boolean };
        };
        if (!msg.k) return;
        onCandle(
          {
            t: msg.k.t,
            o: parseFloat(msg.k.o) / divisor,
            h: parseFloat(msg.k.h) / divisor,
            l: parseFloat(msg.k.l) / divisor,
            c: parseFloat(msg.k.c) / divisor,
          },
          Boolean(msg.k.x)
        );
      } catch {
        // ignore malformed frame
      }
    };
  } catch {
    // ignore WS error
  }
  return () => {
    try {
      ws?.close();
    } catch {
      // ignore
    }
  };
}
