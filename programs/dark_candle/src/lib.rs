use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};
use ephemeral_rollups_sdk::access_control::instructions::CreatePermissionCpiBuilder;
use ephemeral_rollups_sdk::access_control::structs::{
    Member, MembersArgs, ACCOUNT_SIGNATURES_FLAG, AUTHORITY_FLAG, TX_BALANCES_FLAG, TX_LOGS_FLAG,
    TX_MESSAGE_FLAG,
};
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral};
use ephemeral_rollups_sdk::consts::PERMISSION_PROGRAM_ID;
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;

declare_id!("6udE954LckukwNeyHqJayZqTqqQrudu99cZWFarGAU2H");

pub const ROUND_SEED: &[u8] = b"round";
pub const VAULT_SEED: &[u8] = b"vault";
pub const POSITION_SEED: &[u8] = b"position";

pub const STATUS_OPEN: u8 = 0;
pub const STATUS_ACTIVE: u8 = 1;
pub const STATUS_SETTLED: u8 = 2;

pub const SIDE_NONE: u8 = 0;
pub const SIDE_LONG: u8 = 1;
pub const SIDE_SHORT: u8 = 2;
pub const SIDE_SHIELD: u8 = 3;

#[ephemeral]
#[program]
pub mod dark_candle {
    use super::*;

    /// Create a new live multiplayer Blindly round on Solana L1.
    pub fn create_round(
        ctx: Context<CreateRound>,
        round_id: u64,
        market: [u8; 8],
        duration_secs: i64,
        entry_stake_lamports: u64,
        start_price_e6: i64,
        is_private: bool,
    ) -> Result<()> {
        require!(duration_secs >= 15 && duration_secs <= 3600, DarkCandleError::InvalidDuration);
        require!(start_price_e6 > 0, DarkCandleError::InvalidPrice);
        require!(entry_stake_lamports >= 1_000_000, DarkCandleError::StakeTooLow);

        let clock = Clock::get()?;
        let round = &mut ctx.accounts.round;
        round.round_id = round_id;
        round.creator = ctx.accounts.creator.key();
        round.market = market;
        round.entry_stake_lamports = entry_stake_lamports;
        round.total_pot_lamports = 0;
        round.start_price_e6 = start_price_e6;
        round.end_price_e6 = start_price_e6;
        round.start_ts = clock.unix_timestamp;
        round.end_ts = clock.unix_timestamp.saturating_add(duration_secs);
        round.duration_secs = duration_secs;
        round.player_count = 0;
        round.status = STATUS_OPEN;
        round.is_private = is_private;
        round.shock_triggered = false;
        round.shock_bps = 0;
        round.vrf_seed = [0u8; 32];
        round.vault_bump = ctx.bumps.vault;
        round.bump = ctx.bumps.round;
        Ok(())
    }

    /// Escrow stake in the round vault PDA and open the player's position PDA (with avatar_id!).
    pub fn join_round(
        ctx: Context<JoinRound>,
        round_id: u64,
        initial_side: u8,
        leverage: u8,
        bluff_tag: u8,
        session_key: Pubkey,
        avatar_id: u8,
    ) -> Result<()> {
        require!(initial_side >= SIDE_LONG && initial_side <= SIDE_SHIELD, DarkCandleError::InvalidSide);
        require!(leverage >= 1 && leverage <= 20, DarkCandleError::InvalidLeverage);

        let round = &mut ctx.accounts.round;
        require!(round.status != STATUS_SETTLED, DarkCandleError::RoundSettled);

        let stake = round.entry_stake_lamports;
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.player.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                },
            ),
            stake,
        )?;

        let position = &mut ctx.accounts.position;
        position.round_id = round_id;
        position.player = ctx.accounts.player.key();
        position.session_key = session_key;
        position.side = initial_side;
        position.leverage = leverage;
        position.bluff_tag = bluff_tag;
        position.stake_lamports = stake;
        position.entry_price_e6 = round.start_price_e6;
        position.exit_price_e6 = 0;
        position.pnl_lamports = 0;
        position.flip_count = 0;
        position.sealed = round.is_private;
        position.claimed = false;
        position.avatar_id = avatar_id % 8;
        position.emote = 0;
        position.emote_ts = 0;
        position.bump = ctx.bumps.position;

        round.total_pot_lamports = round.total_pot_lamports.saturating_add(stake);
        round.player_count = round.player_count.saturating_add(1);
        round.status = STATUS_ACTIVE;
        Ok(())
    }

    /// Create a MagicBlock Permission Program ACL account for a PlayerPosition PDA
    /// so only the player & their ephemeral session key can read it inside the TEE.
    pub fn create_position_permission(
        ctx: Context<CreatePositionPermission>,
        round_id: u64,
    ) -> Result<()> {
        let player_key = ctx.accounts.player.key();
        let round_bytes = round_id.to_le_bytes();
        let bump = ctx.accounts.position.bump;
        let signer_seeds: &[&[&[u8]]] = &[&[
            POSITION_SEED,
            &round_bytes,
            player_key.as_ref(),
            &[bump],
        ]];

        let full_flags = AUTHORITY_FLAG
            | TX_LOGS_FLAG
            | TX_BALANCES_FLAG
            | TX_MESSAGE_FLAG
            | ACCOUNT_SIGNATURES_FLAG;

        let mut members = vec![Member {
            flags: full_flags,
            pubkey: player_key,
        }];
        let session_key = ctx.accounts.position.session_key;
        if session_key != Pubkey::default() && session_key != player_key {
            members.push(Member {
                flags: full_flags,
                pubkey: session_key,
            });
        }

        CreatePermissionCpiBuilder::new(&ctx.accounts.permission_program.to_account_info())
            .permissioned_account(&ctx.accounts.position.to_account_info())
            .permission(&ctx.accounts.permission.to_account_info())
            .payer(&ctx.accounts.payer.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .args(MembersArgs {
                members: Some(members),
            })
            .invoke_signed(signer_seeds)?;
        Ok(())
    }

    /// Delegate the PlayerPosition PDA to a MagicBlock ER / TEE validator.
    pub fn delegate_position(
        ctx: Context<DelegatePosition>,
        round_id: u64,
        player_key: Pubkey,
    ) -> Result<()> {
        let round_bytes = round_id.to_le_bytes();
        let seeds: &[&[u8]] = &[POSITION_SEED, &round_bytes, player_key.as_ref()];
        ctx.accounts.delegate_position(
            &ctx.accounts.payer,
            seeds,
            DelegateConfig {
                validator: ctx.remaining_accounts.first().map(|acc| acc.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    /// Delegate the Round PDA to a MagicBlock ER / TEE validator.
    pub fn delegate_round(ctx: Context<DelegateRound>, round_id: u64) -> Result<()> {
        let round_bytes = round_id.to_le_bytes();
        let seeds: &[&[u8]] = &[ROUND_SEED, &round_bytes];
        ctx.accounts.delegate_round(
            &ctx.accounts.payer,
            seeds,
            DelegateConfig {
                validator: ctx.remaining_accounts.first().map(|acc| acc.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    /// Zero-fee, sub-50ms position flip inside ER / TEE (player or session key).
    pub fn update_position(
        ctx: Context<UpdatePosition>,
        side: u8,
        leverage: u8,
        bluff_tag: u8,
        current_price_e6: i64,
    ) -> Result<()> {
        require!(side >= SIDE_LONG && side <= SIDE_SHIELD, DarkCandleError::InvalidSide);
        require!(leverage >= 1 && leverage <= 20, DarkCandleError::InvalidLeverage);
        require!(current_price_e6 > 0, DarkCandleError::InvalidPrice);

        let position = &mut ctx.accounts.position;
        let authority = ctx.accounts.authority.key();
        require!(
            authority == position.player || authority == position.session_key,
            DarkCandleError::UnauthorizedSigner
        );
        require!(!position.claimed, DarkCandleError::AlreadyClaimed);

        position.side = side;
        position.leverage = leverage;
        position.bluff_tag = bluff_tag;
        position.entry_price_e6 = current_price_e6;
        position.flip_count = position.flip_count.saturating_add(1);
        position.sealed = true;
        Ok(())
    }

    /// Broadcast a real-time multiplayer emote onchain (zero database!).
    /// Callable by either the player's browser wallet OR their session key in ER/L1.
    pub fn send_emote(ctx: Context<UpdatePosition>, emote: u8) -> Result<()> {
        require!(emote <= 6, DarkCandleError::InvalidEmote);
        let position = &mut ctx.accounts.position;
        let authority = ctx.accounts.authority.key();
        require!(
            authority == position.player || authority == position.session_key,
            DarkCandleError::UnauthorizedSigner
        );
        let clock = Clock::get()?;
        position.emote = emote;
        position.emote_ts = clock.unix_timestamp;
        Ok(())
    }

    /// Record a verifiable mid-round market shock event inside the ER.
    pub fn trigger_vrf_shock(
        ctx: Context<TriggerVrfShock>,
        shock_bps: i32,
        vrf_seed: [u8; 32],
    ) -> Result<()> {
        require!(shock_bps >= -1500 && shock_bps <= 1500, DarkCandleError::InvalidShock);
        let round = &mut ctx.accounts.round;
        require!(round.status != STATUS_SETTLED, DarkCandleError::RoundSettled);
        round.shock_triggered = true;
        round.shock_bps = shock_bps;
        round.vrf_seed = vrf_seed;
        Ok(())
    }

    /// Commit and undelegate the PlayerPosition PDA back to Solana L1.
    pub fn commit_and_undelegate_position(
        ctx: Context<CommitPosition>,
        _round_id: u64,
        _player_key: Pubkey,
    ) -> Result<()> {
        let authority = ctx.accounts.payer.key();
        let pos = &ctx.accounts.position;
        require!(
            authority == pos.player || authority == pos.session_key,
            DarkCandleError::UnauthorizedSigner
        );
        ctx.accounts.position.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.position.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    /// Commit and undelegate the Round PDA back to Solana L1.
    pub fn commit_and_undelegate_round(ctx: Context<CommitRound>, _round_id: u64) -> Result<()> {
        ctx.accounts.round.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.round.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    /// Settle the round on Solana L1 with the final exit spot price.
    pub fn settle_round(ctx: Context<SettleRound>, exit_price_e6: i64) -> Result<()> {
        require!(exit_price_e6 > 0, DarkCandleError::InvalidPrice);
        let round = &mut ctx.accounts.round;
        require!(round.status != STATUS_SETTLED, DarkCandleError::RoundSettled);
        round.end_price_e6 = exit_price_e6;
        round.status = STATUS_SETTLED;
        Ok(())
    }

    /// Unseal the player's position on L1, compute signed PnL, and pay out from the vault PDA.
    pub fn reveal_and_claim(ctx: Context<RevealAndClaim>, round_id: u64) -> Result<()> {
        let round = &ctx.accounts.round;
        require!(round.status == STATUS_SETTLED, DarkCandleError::RoundNotSettled);

        let position = &mut ctx.accounts.position;
        require!(!position.claimed, DarkCandleError::AlreadyClaimed);
        require!(position.entry_price_e6 > 0, DarkCandleError::InvalidPrice);

        let side_sign: i128 = match position.side {
            SIDE_LONG => 1,
            SIDE_SHORT => -1,
            _ => 0,
        };

        let delta = (round.end_price_e6 as i128) - (position.entry_price_e6 as i128);
        let raw_pnl = delta
            .saturating_mul(side_sign)
            .saturating_mul(position.leverage as i128)
            .saturating_mul(position.stake_lamports as i128)
            / (position.entry_price_e6 as i128);

        let shock_pnl = if round.shock_triggered && side_sign != 0 {
            (position.stake_lamports as i128)
                .saturating_mul(round.shock_bps as i128)
                .saturating_mul(side_sign)
                / 10_000
        } else {
            0
        };

        let total_pnl = raw_pnl.saturating_add(shock_pnl);
        let clamped_payout_i128 = (position.stake_lamports as i128).saturating_add(total_pnl).max(0);
        let vault_balance = ctx.accounts.vault.lamports();
        let payout = (clamped_payout_i128 as u64).min(vault_balance);

        position.sealed = false;
        position.claimed = true;
        position.exit_price_e6 = round.end_price_e6;
        position.pnl_lamports = total_pnl.clamp(i64::MIN as i128, i64::MAX as i128) as i64;

        if payout > 0 {
            let round_bytes = round_id.to_le_bytes();
            let signer_seeds: &[&[&[u8]]] = &[&[VAULT_SEED, &round_bytes, &[round.vault_bump]]];
            transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.system_program.key(),
                    Transfer {
                        from: ctx.accounts.vault.to_account_info(),
                        to: ctx.accounts.player.to_account_info(),
                    },
                    signer_seeds,
                ),
                payout,
            )?;
        }
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct CreateRound<'info> {
    #[account(
        init,
        payer = creator,
        space = 8 + Round::INIT_SPACE,
        seeds = [ROUND_SEED, &round_id.to_le_bytes()],
        bump
    )]
    pub round: Account<'info, Round>,
    /// CHECK: System-owned vault PDA holding round SOL stakes
    #[account(mut, seeds = [VAULT_SEED, &round_id.to_le_bytes()], bump)]
    pub vault: UncheckedAccount<'info>,
    #[account(mut)]
    pub creator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct JoinRound<'info> {
    #[account(mut, seeds = [ROUND_SEED, &round_id.to_le_bytes()], bump = round.bump)]
    pub round: Account<'info, Round>,
    /// CHECK: System-owned vault PDA holding round SOL stakes
    #[account(mut, seeds = [VAULT_SEED, &round_id.to_le_bytes()], bump = round.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    #[account(
        init_if_needed,
        payer = player,
        space = 8 + PlayerPosition::INIT_SPACE,
        seeds = [POSITION_SEED, &round_id.to_le_bytes(), player.key().as_ref()],
        bump
    )]
    pub position: Account<'info, PlayerPosition>,
    #[account(mut)]
    pub player: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct CreatePositionPermission<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub player: Signer<'info>,
    #[account(
        seeds = [POSITION_SEED, &round_id.to_le_bytes(), player.key().as_ref()],
        bump = position.bump
    )]
    pub position: Account<'info, PlayerPosition>,
    /// CHECK: Permission PDA validated by MagicBlock Permission Program
    #[account(mut)]
    pub permission: UncheckedAccount<'info>,
    /// CHECK: MagicBlock Permission Program
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(round_id: u64, player_key: Pubkey)]
pub struct DelegatePosition<'info> {
    pub payer: Signer<'info>,
    /// CHECK: PlayerPosition PDA delegated to MagicBlock ER/TEE
    #[account(mut, del, seeds = [POSITION_SEED, &round_id.to_le_bytes(), player_key.as_ref()], bump)]
    pub position: UncheckedAccount<'info>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct DelegateRound<'info> {
    pub payer: Signer<'info>,
    /// CHECK: Round PDA delegated to MagicBlock ER/TEE
    #[account(mut, del, seeds = [ROUND_SEED, &round_id.to_le_bytes()], bump)]
    pub round: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct UpdatePosition<'info> {
    pub authority: Signer<'info>,
    #[account(mut)]
    pub position: Account<'info, PlayerPosition>,
}

#[derive(Accounts)]
pub struct TriggerVrfShock<'info> {
    pub authority: Signer<'info>,
    #[account(mut)]
    pub round: Account<'info, Round>,
}

#[commit]
#[derive(Accounts)]
#[instruction(round_id: u64, player_key: Pubkey)]
pub struct CommitPosition<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [POSITION_SEED, &round_id.to_le_bytes(), player_key.as_ref()], bump = position.bump)]
    pub position: Account<'info, PlayerPosition>,
}

#[commit]
#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct CommitRound<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ROUND_SEED, &round_id.to_le_bytes()], bump = round.bump)]
    pub round: Account<'info, Round>,
}

#[derive(Accounts)]
pub struct SettleRound<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut)]
    pub round: Account<'info, Round>,
}

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct RevealAndClaim<'info> {
    #[account(seeds = [ROUND_SEED, &round_id.to_le_bytes()], bump = round.bump)]
    pub round: Account<'info, Round>,
    /// CHECK: System-owned vault PDA
    #[account(mut, seeds = [VAULT_SEED, &round_id.to_le_bytes()], bump = round.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [POSITION_SEED, &round_id.to_le_bytes(), player.key().as_ref()],
        bump = position.bump,
        has_one = player
    )]
    pub position: Account<'info, PlayerPosition>,
    #[account(mut)]
    pub player: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[account]
#[derive(InitSpace)]
pub struct Round {
    pub round_id: u64,
    pub creator: Pubkey,
    pub market: [u8; 8],
    pub entry_stake_lamports: u64,
    pub total_pot_lamports: u64,
    pub start_price_e6: i64,
    pub end_price_e6: i64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub duration_secs: i64,
    pub player_count: u8,
    pub status: u8,
    pub is_private: bool,
    pub shock_triggered: bool,
    pub shock_bps: i32,
    pub vrf_seed: [u8; 32],
    pub vault_bump: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct PlayerPosition {
    pub round_id: u64,
    pub player: Pubkey,
    pub session_key: Pubkey,
    pub side: u8,
    pub leverage: u8,
    pub bluff_tag: u8,
    pub stake_lamports: u64,
    pub entry_price_e6: i64,
    pub exit_price_e6: i64,
    pub pnl_lamports: i64,
    pub flip_count: u16,
    pub sealed: bool,
    pub claimed: bool,
    pub avatar_id: u8,
    pub emote: u8,
    pub emote_ts: i64,
    pub bump: u8,
}

#[error_code]
pub enum DarkCandleError {
    #[msg("Duration must be between 15 and 3600 seconds")]
    InvalidDuration,
    #[msg("Price must be positive")]
    InvalidPrice,
    #[msg("Minimum entry stake is 0.001 SOL")]
    StakeTooLow,
    #[msg("Invalid position side (1=Long, 2=Short, 3=Shield)")]
    InvalidSide,
    #[msg("Leverage must be between 1 and 20")]
    InvalidLeverage,
    #[msg("Round is already settled")]
    RoundSettled,
    #[msg("Round has not settled yet")]
    RoundNotSettled,
    #[msg("Unauthorized signer for this position")]
    UnauthorizedSigner,
    #[msg("Winnings already claimed")]
    AlreadyClaimed,
    #[msg("Shock bps out of range (-1500..=1500)")]
    InvalidShock,
    #[msg("Invalid emote id (0..=6)")]
    InvalidEmote,
}
