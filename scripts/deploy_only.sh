#!/usr/bin/env bash
set -euo pipefail
export PATH="/home/photon/.local/share/solana/install/active_release/bin:/home/photon/.cargo/bin:$PATH"

echo "=== Updating Solana/Agave CLI to v4.5.0 for sBPFv3 (SIMD-0500) ==="
agave-install init v4.5.0
solana --version

echo "=== Deploying LIVE sBPFv3 dark_candle.so to Solana Devnet ==="
solana program deploy \
  /tmp/dark-candle-deploy/dark_candle.so \
  --program-id /tmp/dark-candle-deploy/dark_candle-keypair.json \
  --url https://rpc.magicblock.app/devnet \
  --with-compute-unit-price 5000

echo "=== Verifying LIVE Program on Devnet ==="
solana program show 6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H --url https://rpc.magicblock.app/devnet
