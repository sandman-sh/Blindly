import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  TransactionInstruction,
  SystemProgram,
} from '@solana/web3.js';
import {
  getAuthToken,
  verifyTeeRpcIntegrity,
} from '@magicblock-labs/ephemeral-rollups-sdk';
import { Buffer } from 'buffer';
import bs58 from 'bs58';
import { BluffTag, OnchainPosition, OnchainRound, PositionSide } from './types';

// LIVE Upgraded Blindly Anchor Program on Solana Devnet (sBPFv3 / SIMD-0500)
export const PROGRAM_ID = new PublicKey('6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H');

// Live MagicBlock Devnet endpoints & validator identities
export const SOLANA_DEVNET_RPC = 'https://rpc.magicblock.app/devnet';
export const MAGICBLOCK_ER_RPC = 'https://devnet.magicblock.app';
export const MAGICBLOCK_TEE_RPC = 'https://devnet-tee.magicblock.app';
export const MAGICBLOCK_TEE_VALIDATOR = new PublicKey('MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo');
export const MAGICBLOCK_ER_VALIDATOR = new PublicKey('MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57');
export const DELEGATION_PROGRAM_ID = new PublicKey('DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh');
export const PERMISSION_PROGRAM_ID = new PublicKey('ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1');

const ROUND_SEED = Buffer.from('round');
const VAULT_SEED = Buffer.from('vault');
const POSITION_SEED = Buffer.from('position');

function u64LE(n: bigint | number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n), 0);
  return b;
}

function i64LE(n: bigint | number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(Math.round(Number(n))), 0);
  return b;
}

function i32LE(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeInt32LE(Math.round(n), 0);
  return b;
}

async function anchorDiscriminator(name: string): Promise<Buffer> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`global:${name}`));
  return Buffer.from(new Uint8Array(hash).slice(0, 8));
}

async function accountDiscriminator(name: string): Promise<Buffer> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`account:${name}`));
  return Buffer.from(new Uint8Array(hash).slice(0, 8));
}

export function deriveRoundPda(roundId: number): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([ROUND_SEED, u64LE(roundId)], PROGRAM_ID);
}

export function deriveVaultPda(roundId: number): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([VAULT_SEED, u64LE(roundId)], PROGRAM_ID);
}

export function derivePositionPda(roundId: number, player: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [POSITION_SEED, u64LE(roundId), player.toBuffer()],
    PROGRAM_ID
  );
}

export function deriveDelegateBufferPda(pda: PublicKey, ownerProgram: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('buffer'), pda.toBuffer()], ownerProgram)[0];
}

export function deriveDelegationRecordPda(pda: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('delegation'), pda.toBuffer()],
    DELEGATION_PROGRAM_ID
  )[0];
}

export function deriveDelegationMetadataPda(pda: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('delegation-metadata'), pda.toBuffer()],
    DELEGATION_PROGRAM_ID
  )[0];
}

export function explorerTxUrl(sig: string, layer: 'L1' | 'ER' | 'TEE' | 'VRF'): string {
  if (layer === 'ER') {
    return `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(MAGICBLOCK_ER_RPC)}`;
  }
  if (layer === 'TEE') {
    return `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(MAGICBLOCK_TEE_RPC)}`;
  }
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function explorerAddressUrl(address: string): string {
  return `https://explorer.solana.com/address/${address}?cluster=devnet`;
}

// Persistent local ephemeral session keypair for zero-popup flips & emotes (player's wallet still owns funds & settles!)
const SESSION_STORAGE_KEY = 'blindly_session_kp_v1';

export function getOrCreateSessionKeypair(): Keypair {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) return Keypair.fromSecretKey(bs58.decode(raw));
  } catch {
    // ignore
  }
  const kp = Keypair.generate();
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, bs58.encode(kp.secretKey));
  } catch {
    // ignore
  }
  return kp;
}

export interface BrowserWallet {
  name?: string;
  publicKey: PublicKey | null;
  isConnected?: boolean;
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: PublicKey } | boolean | void>;
  disconnect: () => Promise<void>;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
  signMessage?: (msg: Uint8Array, display?: string) => Promise<{ signature: Uint8Array } | Uint8Array>;
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
}

export interface DetectedWallet {
  id: 'phantom' | 'solflare' | 'backpack' | 'solana';
  label: string;
  provider: BrowserWallet;
}

export function detectBrowserWallets(): DetectedWallet[] {
  const out: DetectedWallet[] = [];
  const seen = new Set<object>();
  const add = (id: DetectedWallet['id'], label: string, provider?: BrowserWallet | null) => {
    if (!provider || typeof provider.connect !== 'function' || seen.has(provider)) return;
    seen.add(provider);
    out.push({ id, label, provider });
  };
  const w = window as unknown as {
    phantom?: { solana?: BrowserWallet };
    solflare?: BrowserWallet;
    backpack?: { solana?: BrowserWallet } | BrowserWallet;
    solana?: BrowserWallet;
  };
  if (w.phantom?.solana) add('phantom', 'Phantom', w.phantom.solana);
  if (w.solflare) add('solflare', 'Solflare', w.solflare);
  const bp = w.backpack as { solana?: BrowserWallet } & BrowserWallet | undefined;
  if (bp?.solana) add('backpack', 'Backpack', bp.solana);
  else if (bp && typeof bp.connect === 'function') add('backpack', 'Backpack', bp);
  if (w.solana && out.length === 0) {
    const label = w.solana.isPhantom
      ? 'Phantom'
      : w.solana.isSolflare
      ? 'Solflare'
      : w.solana.isBackpack
      ? 'Backpack'
      : 'Solana Wallet';
    add('solana', label, w.solana);
  }
  return out;
}

// Safely extract and normalize a PublicKey from any Solana browser wallet response
export function normalizeWalletPublicKey(raw: unknown): PublicKey | null {
  if (!raw) return null;
  try {
    if (typeof raw === 'string') return new PublicKey(raw);
    const obj = raw as { toBase58?: () => string; toString?: () => string; toBytes?: () => Uint8Array };
    if (typeof obj.toBase58 === 'function') return new PublicKey(obj.toBase58());
    if (typeof obj.toBytes === 'function') return new PublicKey(obj.toBytes());
    if (typeof obj.toString === 'function') {
      const s = obj.toString();
      if (s && s !== '[object Object]') return new PublicKey(s);
    }
  } catch {
    return null;
  }
  return null;
}

export async function connectBrowserWalletProvider(provider: BrowserWallet): Promise<PublicKey> {
  // Already connected? Reuse existing key cleanly without failing
  if (provider.isConnected && provider.publicKey) {
    const existing = normalizeWalletPublicKey(provider.publicKey);
    if (existing) return existing;
  }

  let resp: unknown;
  try {
    resp = await provider.connect();
  } catch (err) {
    const e = err as { code?: number; message?: string };
    if (e?.code === 4001) {
      throw new Error('Connection cancelled in wallet popup');
    }
    // Solflare/some providers throw if called twice while pending/connected — check provider.publicKey
    if (provider.isConnected) {
      const fallback = normalizeWalletPublicKey(provider.publicKey);
      if (fallback) return fallback;
    }
    throw new Error(e?.message || 'Wallet failed to connect');
  }

  // Phantom returns { publicKey }; Solflare returns true; Backpack may return void and populate provider.publicKey
  const fromResp =
    resp && typeof resp === 'object' && 'publicKey' in resp
      ? normalizeWalletPublicKey((resp as { publicKey?: unknown }).publicKey)
      : null;
  const pk = fromResp || normalizeWalletPublicKey(provider.publicKey);
  if (!pk) {
    throw new Error('Wallet connected, but did not return a public key. Unlock wallet and retry.');
  }
  return pk;
}

export async function getBalanceSol(pubkey: PublicKey): Promise<number> {
  const conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
  const lamports = await conn.getBalance(pubkey);
  return lamports / LAMPORTS_PER_SOL;
}

export async function checkProgramDeployed(): Promise<boolean> {
  try {
    const conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
    const info = await conn.getAccountInfo(PROGRAM_ID);
    return Boolean(info && info.executable);
  } catch {
    return false;
  }
}

export interface TeeAuthResult {
  ok: boolean;
  token?: string;
  verified?: boolean;
  error?: string;
}

export async function requestTeeAuth(
  pubkey: PublicKey,
  signMessage: (msg: Uint8Array) => Promise<Uint8Array>
): Promise<TeeAuthResult> {
  try {
    let verified = false;
    try {
      await verifyTeeRpcIntegrity(MAGICBLOCK_TEE_RPC);
      verified = true;
    } catch {
      verified = false;
    }
    const auth = await getAuthToken(MAGICBLOCK_TEE_RPC, pubkey, signMessage);
    const token = typeof auth === 'string' ? auth : auth?.token;
    if (!token) return { ok: false, error: 'Empty auth token from TEE RPC' };
    return { ok: true, token, verified };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'TEE auth failed' };
  }
}

// ---------- Anchor raw account decoders (Zero database!) ----------

export function decodeRound(address: string, data: Buffer): OnchainRound | null {
  try {
    if (data.length < 120) return null;
    let o = 8; // skip Anchor discriminator
    const roundId = Number(data.readBigUInt64LE(o)); o += 8;
    const creator = new PublicKey(data.subarray(o, o + 32)).toBase58(); o += 32;
    const market = data.subarray(o, o + 8).toString('utf8').replace(/\0/g, ''); o += 8;
    const entryStakeLamports = Number(data.readBigUInt64LE(o)); o += 8;
    const totalPotLamports = Number(data.readBigUInt64LE(o)); o += 8;
    const startPriceE6 = Number(data.readBigInt64LE(o)); o += 8;
    const endPriceE6 = Number(data.readBigInt64LE(o)); o += 8;
    const startTs = Number(data.readBigInt64LE(o)); o += 8;
    const endTs = Number(data.readBigInt64LE(o)); o += 8;
    const durationSecs = Number(data.readBigInt64LE(o)); o += 8;
    const playerCount = data.readUInt8(o); o += 1;
    const status = data.readUInt8(o); o += 1;
    const isPrivate = data.readUInt8(o) === 1; o += 1;
    const shockTriggered = data.readUInt8(o) === 1; o += 1;
    const shockBps = data.readInt32LE(o);
    return {
      address,
      roundId,
      creator,
      market,
      entryStakeLamports,
      totalPotLamports,
      startPriceE6,
      endPriceE6,
      startTs,
      endTs,
      durationSecs,
      playerCount,
      status,
      isPrivate,
      shockTriggered,
      shockBps,
    };
  } catch {
    return null;
  }
}

export function decodePosition(address: string, data: Buffer): OnchainPosition | null {
  try {
    if (data.length < 110) return null;
    let o = 8; // skip Anchor discriminator
    const roundId = Number(data.readBigUInt64LE(o)); o += 8;
    const player = new PublicKey(data.subarray(o, o + 32)).toBase58(); o += 32;
    const sessionKey = new PublicKey(data.subarray(o, o + 32)).toBase58(); o += 32;
    const side = Math.max(1, Math.min(3, data.readUInt8(o))) as PositionSide; o += 1;
    const leverage = data.readUInt8(o); o += 1;
    const bluffTag = Math.min(4, data.readUInt8(o)) as BluffTag; o += 1;
    const stakeLamports = Number(data.readBigUInt64LE(o)); o += 8;
    const entryPriceE6 = Number(data.readBigInt64LE(o)); o += 8;
    const exitPriceE6 = Number(data.readBigInt64LE(o)); o += 8;
    const pnlLamports = Number(data.readBigInt64LE(o)); o += 8;
    const flipCount = data.readUInt16LE(o); o += 2;
    const sealed = data.readUInt8(o) === 1; o += 1;
    const claimed = data.readUInt8(o) === 1; o += 1;
    // New fields added in upgraded program (handle older PDAs gracefully)
    let avatarId = 0;
    let emote = 0;
    let emoteTs = 0;
    if (data.length >= o + 10) {
      avatarId = data.readUInt8(o); o += 1;
      emote = data.readUInt8(o); o += 1;
      emoteTs = Number(data.readBigInt64LE(o));
    }
    return {
      address,
      roundId,
      player,
      sessionKey,
      side,
      leverage,
      bluffTag,
      stakeLamports,
      entryPriceE6,
      exitPriceE6,
      pnlLamports,
      flipCount,
      sealed,
      claimed,
      avatarId,
      emote,
      emoteTs,
    };
  } catch {
    return null;
  }
}

export async function fetchAllOnchainRounds(): Promise<OnchainRound[]> {
  try {
    const conn = new Connection(SOLANA_DEVNET_RPC, 'confirmed');
    const disc = await accountDiscriminator('Round');
    const accts = await conn.getProgramAccounts(PROGRAM_ID, {
      filters: [{ memcmp: { offset: 0, bytes: bs58.encode(disc) } }],
    });
    const list: OnchainRound[] = [];
    for (const a of accts) {
      const r = decodeRound(a.pubkey.toBase58(), Buffer.from(a.account.data));
      if (r) list.push(r);
    }
    return list.sort((a, b) => b.roundId - a.roundId);
  } catch {
    return [];
  }
}

export async function fetchAllOnchainPositions(roundId?: number, rpcUrl = SOLANA_DEVNET_RPC): Promise<OnchainPosition[]> {
  try {
    const conn = new Connection(rpcUrl, 'confirmed');
    const disc = await accountDiscriminator('PlayerPosition');
    const filters: Array<{ memcmp: { offset: number; bytes: string } }> = [
      { memcmp: { offset: 0, bytes: bs58.encode(disc) } },
    ];
    if (typeof roundId === 'number') {
      filters.push({ memcmp: { offset: 8, bytes: bs58.encode(u64LE(roundId)) } });
    }
    const accts = await conn.getProgramAccounts(PROGRAM_ID, { filters });
    const list: OnchainPosition[] = [];
    for (const a of accts) {
      const p = decodePosition(a.pubkey.toBase58(), Buffer.from(a.account.data));
      if (p) list.push(p);
    }
    return list;
  } catch {
    return [];
  }
}

// ---------- Instruction Builders ----------

export async function buildCreateRoundIx(args: {
  roundId: number;
  market: string;
  durationSecs: number;
  stakeLamports: number;
  startPriceE6: number;
  isPrivate: boolean;
  creator: PublicKey;
}): Promise<TransactionInstruction> {
  const disc = await anchorDiscriminator('create_round');
  const marketBuf = Buffer.alloc(8);
  Buffer.from(args.market.slice(0, 8)).copy(marketBuf);
  const [round] = deriveRoundPda(args.roundId);
  const [vault] = deriveVaultPda(args.roundId);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: round, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: args.creator, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([
      disc,
      u64LE(args.roundId),
      marketBuf,
      i64LE(args.durationSecs),
      u64LE(args.stakeLamports),
      i64LE(args.startPriceE6),
      Buffer.from([args.isPrivate ? 1 : 0]),
    ]),
  });
}

export async function buildJoinRoundIx(args: {
  roundId: number;
  side: number;
  leverage: number;
  bluffTag: number;
  sessionKey: PublicKey;
  avatarId: number;
  player: PublicKey;
}): Promise<TransactionInstruction> {
  const disc = await anchorDiscriminator('join_round');
  const [round] = deriveRoundPda(args.roundId);
  const [vault] = deriveVaultPda(args.roundId);
  const [position] = derivePositionPda(args.roundId, args.player);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: round, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: args.player, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([
      disc,
      u64LE(args.roundId),
      Buffer.from([args.side, args.leverage, args.bluffTag]),
      args.sessionKey.toBuffer(),
      Buffer.from([args.avatarId % 8]),
    ]),
  });
}

export async function buildDelegatePositionIx(args: {
  roundId: number;
  player: PublicKey;
  payer: PublicKey;
  validator?: PublicKey;
}): Promise<TransactionInstruction> {
  const disc = await anchorDiscriminator('delegate_position');
  const [position] = derivePositionPda(args.roundId, args.player);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: args.payer, isSigner: true, isWritable: false },
      { pubkey: deriveDelegateBufferPda(position, PROGRAM_ID), isSigner: false, isWritable: true },
      { pubkey: deriveDelegationRecordPda(position), isSigner: false, isWritable: true },
      { pubkey: deriveDelegationMetadataPda(position), isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: DELEGATION_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: args.validator || MAGICBLOCK_ER_VALIDATOR, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([disc, u64LE(args.roundId), args.player.toBuffer()]),
  });
}

export async function buildUpdatePositionIx(args: {
  roundId: number;
  player: PublicKey;
  authority: PublicKey;
  side: number;
  leverage: number;
  bluffTag: number;
  priceE6: number;
}): Promise<TransactionInstruction> {
  const disc = await anchorDiscriminator('update_position');
  const [position] = derivePositionPda(args.roundId, args.player);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
    ],
    data: Buffer.concat([
      disc,
      Buffer.from([args.side, args.leverage, args.bluffTag]),
      i64LE(args.priceE6),
    ]),
  });
}

export async function buildSendEmoteIx(args: {
  roundId: number;
  player: PublicKey;
  authority: PublicKey;
  emote: number;
}): Promise<TransactionInstruction> {
  const disc = await anchorDiscriminator('send_emote');
  const [position] = derivePositionPda(args.roundId, args.player);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
    ],
    data: Buffer.concat([disc, Buffer.from([args.emote])]),
  });
}

export async function buildTriggerShockIx(args: {
  roundId: number;
  authority: PublicKey;
  shockBps: number;
  seed: Uint8Array;
}): Promise<TransactionInstruction> {
  const disc = await anchorDiscriminator('trigger_vrf_shock');
  const [round] = deriveRoundPda(args.roundId);
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: round, isSigner: false, isWritable: true },
    ],
    data: Buffer.concat([disc, i32LE(args.shockBps), Buffer.from(args.seed.slice(0, 32))]),
  });
}

export async function buildSettleAndClaimIxs(args: {
  roundId: number;
  player: PublicKey;
  exitPriceE6: number;
}): Promise<TransactionInstruction[]> {
  const settleDisc = await anchorDiscriminator('settle_round');
  const claimDisc = await anchorDiscriminator('reveal_and_claim');
  const [round] = deriveRoundPda(args.roundId);
  const [vault] = deriveVaultPda(args.roundId);
  const [position] = derivePositionPda(args.roundId, args.player);
  return [
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: args.player, isSigner: true, isWritable: true },
        { pubkey: round, isSigner: false, isWritable: true },
      ],
      data: Buffer.concat([settleDisc, i64LE(args.exitPriceE6)]),
    }),
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: round, isSigner: false, isWritable: false },
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: position, isSigner: false, isWritable: true },
        { pubkey: args.player, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([claimDisc, u64LE(args.roundId)]),
    }),
  ];
}

export async function sendWithBrowserWallet(
  connection: Connection,
  wallet: BrowserWallet,
  ixs: TransactionInstruction[]
): Promise<string> {
  if (!wallet.publicKey) throw new Error('Wallet not connected');
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const tx = new Transaction({ recentBlockhash: blockhash, feePayer: wallet.publicKey }).add(...ixs);
  const signed = await wallet.signTransaction(tx);
  const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  return sig;
}

export async function sendWithSessionKey(
  connection: Connection,
  sessionKp: Keypair,
  ixs: TransactionInstruction[]
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const tx = new Transaction({ recentBlockhash: blockhash, feePayer: sessionKp.publicKey }).add(...ixs);
  tx.sign(sessionKp);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  return sig;
}
