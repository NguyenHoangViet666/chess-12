-- 12x12 Tactical Chess — Initial 16-Table InnoDB Schema (MySQL 8.x+)

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- 6.2.1 Identity, Auth & Sessions

CREATE TABLE IF NOT EXISTS users (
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
  color_balance TINYINT NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS user_identities (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('guest', 'email', 'google', 'apple', 'discord') NOT NULL,
  provider_subject VARCHAR(191) NOT NULL,
  email VARCHAR(255) NULL,
  email_verified TINYINT(1) NOT NULL DEFAULT 0,
  password_hash VARCHAR(255) NULL,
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

CREATE TABLE IF NOT EXISTS user_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  identity_id BIGINT UNSIGNED NOT NULL,
  token_family_id CHAR(36) NOT NULL,
  refresh_token_hash BINARY(32) NOT NULL,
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

-- 6.2.2 Ratings & Audit

CREATE TABLE IF NOT EXISTS player_ratings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  rating_pool ENUM('bullet', 'blitz', 'rapid', 'classical', 'correspondence') NOT NULL,
  ruleset_version VARCHAR(16) NOT NULL DEFAULT '0.4',
  elo INT NOT NULL DEFAULT 1500,
  rating_deviation DECIMAL(6,2) NOT NULL DEFAULT 350.00,
  volatility DECIMAL(8,6) NOT NULL DEFAULT 0.060000,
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

CREATE TABLE IF NOT EXISTS rating_history (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6.2.3 Custom Rooms & Invitations

CREATE TABLE IF NOT EXISTS custom_rooms (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  room_code CHAR(8) NOT NULL,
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

CREATE TABLE IF NOT EXISTS room_invitations (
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

-- 6.2.4 Matches, Moves & Snapshots

CREATE TABLE IF NOT EXISTS matches (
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
  initial_state_hash BINARY(32) NOT NULL,
  final_state_hash BINARY(32) NULL,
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

CREATE TABLE IF NOT EXISTS match_moves (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id BIGINT UNSIGNED NOT NULL,
  ply_index SMALLINT UNSIGNED NOT NULL,
  full_move_number SMALLINT UNSIGNED NOT NULL,
  color ENUM('white', 'black') NOT NULL,
  actor_piece_id VARCHAR(16) NOT NULL,
  actor_piece_type ENUM(
    'king', 'queen', 'rook', 'bishop', 'knight', 'pawn', 'necromancer', 'dragon', 'shielder'
  ) NOT NULL,
  action_kind ENUM('move', 'dragon', 'castle', 'resurrect') NOT NULL,
  action_payload JSON NOT NULL,
  from_square VARCHAR(3) NULL,
  to_square VARCHAR(3) NOT NULL,
  notation VARCHAR(48) NOT NULL,
  captured_ids JSON NOT NULL,
  fire_events JSON NOT NULL,
  description VARCHAR(255) NOT NULL,
  position_hash BINARY(32) NOT NULL,
  white_clock_ms INT UNSIGNED NOT NULL,
  black_clock_ms INT UNSIGNED NOT NULL,
  think_time_ms INT UNSIGNED NOT NULL DEFAULT 0,
  played_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_match_moves_match_ply (match_id, ply_index),
  KEY idx_match_moves_hash (match_id, position_hash),
  CONSTRAINT fk_moves_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS match_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  match_id BIGINT UNSIGNED NOT NULL,
  ply_index SMALLINT UNSIGNED NOT NULL,
  ruleset_version VARCHAR(16) NOT NULL DEFAULT '0.4',
  position_hash BINARY(32) NOT NULL,
  core_state_json JSON NOT NULL,
  repetition_counts_json JSON NOT NULL,
  white_clock_ms INT UNSIGNED NOT NULL,
  black_clock_ms INT UNSIGNED NOT NULL,
  is_final TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_snapshots_match_ply (match_id, ply_index),
  KEY idx_snapshots_match_latest (match_id, ply_index DESC),
  CONSTRAINT fk_snapshots_match FOREIGN KEY (match_id) REFERENCES matches (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6.2.5 Social, Push, Moderation & Audit

CREATE TABLE IF NOT EXISTS friendships (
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

CREATE TABLE IF NOT EXISTS user_blocks (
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

CREATE TABLE IF NOT EXISTS push_tokens (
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

CREATE TABLE IF NOT EXISTS player_reports (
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

CREATE TABLE IF NOT EXISTS fair_play_cases (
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

CREATE TABLE IF NOT EXISTS reports_audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  report_id BIGINT UNSIGNED NULL,
  fair_play_case_id BIGINT UNSIGNED NULL,
  actor_user_id BIGINT UNSIGNED NULL,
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
