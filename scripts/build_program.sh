#!/usr/bin/env bash
set -euo pipefail
export PATH="/home/photon/.local/share/solana/install/active_release/bin:/home/photon/.cargo/bin:/home/photon/.avm/bin:$PATH"

cd /tmp/dark-candle-build
cp "/mnt/d/project 2/magicblock 11/programs/dark_candle/src/lib.rs" /tmp/dark-candle-build/programs/dark_candle/src/

rm -rf /tmp/dark-candle-build/target/sbpf* /tmp/dark-candle-build/target/deploy
echo "=== Building dark_candle.so with cached v1.58 (--arch v3, sBPFv3) ==="
cargo-build-sbf --tools-version v1.58 --arch v3 --manifest-path programs/dark_candle/Cargo.toml --sbf-out-dir /tmp/dark-candle-deploy

echo "=== Verifying ELF e_flags (must be 3) ==="
python3 - <<'PY'
import struct, os
p = "/tmp/dark-candle-deploy/dark_candle.so"
b = open(p, "rb").read(64)
print("NEW e_flags:", struct.unpack("<I", b[48:52])[0], "size:", os.path.getsize(p))
PY

echo "=== Deploying LIVE to Solana Devnet via MagicBlock RPC ==="
solana program deploy \
  /tmp/dark-candle-deploy/dark_candle.so \
  --program-id /tmp/dark-candle-deploy/dark_candle-keypair.json \
  --url https://rpc.magicblock.app/devnet \
  --with-compute-unit-price 5000

echo "=== Verifying LIVE Program on Devnet ==="
solana program show 6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H --url https://rpc.magicblock.app/devnet
