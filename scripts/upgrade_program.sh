#!/usr/bin/env bash
set -euo pipefail
export PATH="/home/photon/.local/share/solana/install/active_release/bin:/home/photon/.local/share/solana/install/releases/3.1.10/solana-release/bin:/home/photon/.cargo/bin:/home/photon/.avm/bin:$PATH"

cd /tmp/dark-candle-build
cp "/mnt/d/project 2/magicblock 11/programs/dark_candle/src/lib.rs" /tmp/dark-candle-build/programs/dark_candle/src/

echo "=== Incremental sBPFv3 rebuild (avatar_id + send_emote!) ==="
/home/photon/.local/share/solana/install/releases/3.1.10/solana-release/bin/cargo-build-sbf --tools-version v1.58 --arch v3 --manifest-path programs/dark_candle/Cargo.toml --sbf-out-dir /tmp/dark-candle-deploy

echo "=== Upgrading LIVE Devnet Program 6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H ==="
/home/photon/.local/share/solana/install/active_release/bin/solana program deploy \
  /tmp/dark-candle-deploy/dark_candle.so \
  --program-id /tmp/dark-candle-deploy/dark_candle-keypair.json \
  --url https://rpc.magicblock.app/devnet \
  --with-compute-unit-price 5000

echo "=== Verifying Upgraded Program ==="
/home/photon/.local/share/solana/install/active_release/bin/solana program show 6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H --url https://rpc.magicblock.app/devnet
