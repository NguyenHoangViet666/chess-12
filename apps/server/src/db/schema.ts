import type { Action, GameState, TurnFire } from '@chess12/engine/model'
import { sql } from 'drizzle-orm'
import {
  bigint,
  char,
  customType,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  smallint,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core'

const binary32 = (name: string) =>
  customType<{ data: Buffer; driverData: Buffer }>({
    dataType() {
      return 'binary(32)'
    },
    toDriver(value: Buffer) {
      return value
    },
    fromDriver(value: Buffer | string) {
      return typeof value === 'string' ? Buffer.from(value, 'binary') : Buffer.from(value)
    },
  })(name)

const varbinary16 = (name: string) =>
  customType<{ data: Buffer; driverData: Buffer }>({
    dataType() {
      return 'varbinary(16)'
    },
    toDriver(value: Buffer) {
      return value
    },
    fromDriver(value: Buffer | string) {
      return typeof value === 'string' ? Buffer.from(value, 'binary') : Buffer.from(value)
    },
  })(name)

export const users = mysqlTable(
  'users',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    publicId: char('public_id', { length: 36 }).notNull(),
    username: varchar('username', { length: 32 }).notNull(),
    usernameNormalized: varchar('username_normalized', { length: 32 }).generatedAlwaysAs(
      () => sql`LOWER(username)`,
      { mode: 'stored' },
    ),
    displayName: varchar('display_name', { length: 64 }).notNull(),
    avatarUrl: varchar('avatar_url', { length: 512 }),
    accountType: mysqlEnum('account_type', ['guest', 'registered']).notNull().default('guest'),
    role: mysqlEnum('role', ['player', 'moderator', 'admin']).notNull().default('player'),
    status: mysqlEnum('status', ['active', 'restricted', 'suspended', 'banned', 'deleted']).notNull().default('active'),
    tokenVersion: int('token_version', { unsigned: true }).notNull().default(1),
    colorBalance: tinyint('color_balance').notNull().default(0),
    countryCode: char('country_code', { length: 2 }),
    preferredLocale: varchar('preferred_locale', { length: 16 }).notNull().default('en'),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    deletedAt: datetime('deleted_at', { fsp: 3 }),
  },
  t => [
    uniqueIndex('uq_users_public_id').on(t.publicId),
    uniqueIndex('uq_users_username_norm').on(t.usernameNormalized),
    index('idx_users_status_created').on(t.status, t.createdAt),
  ],
)

export const userIdentities = mysqlTable(
  'user_identities',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(),
    provider: mysqlEnum('provider', ['guest', 'email', 'google', 'apple', 'discord']).notNull(),
    providerSubject: varchar('provider_subject', { length: 191 }).notNull(),
    email: varchar('email', { length: 255 }),
    emailVerified: tinyint('email_verified').notNull().default(0),
    passwordHash: varchar('password_hash', { length: 255 }),
    metadataJson: json('metadata_json').$type<Record<string, unknown> | null>(),
    lastUsedAt: datetime('last_used_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_identities_provider_sub').on(t.provider, t.providerSubject),
    index('idx_identities_user').on(t.userId),
    index('idx_identities_email').on(t.email),
  ],
)

export const userSessions = mysqlTable(
  'user_sessions',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(),
    identityId: bigint('identity_id', { mode: 'number', unsigned: true }).notNull(),
    tokenFamilyId: char('token_family_id', { length: 36 }).notNull(),
    refreshTokenHash: binary32('refresh_token_hash').notNull(),
    platform: mysqlEnum('platform', ['web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux']).notNull(),
    deviceId: varchar('device_id', { length: 128 }).notNull(),
    deviceName: varchar('device_name', { length: 128 }),
    appVersion: varchar('app_version', { length: 32 }),
    ipPrefix: varbinary16('ip_prefix'),
    userAgent: varchar('user_agent', { length: 255 }),
    expiresAt: datetime('expires_at', { fsp: 3 }).notNull(),
    revokedAt: datetime('revoked_at', { fsp: 3 }),
    revokeReason: varchar('revoke_reason', { length: 64 }),
    lastRefreshedAt: datetime('last_refreshed_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_sessions_refresh_hash').on(t.refreshTokenHash),
    index('idx_sessions_user_active').on(t.userId, t.revokedAt, t.expiresAt),
    index('idx_sessions_family').on(t.tokenFamilyId),
    index('idx_sessions_expires').on(t.expiresAt),
  ],
)

export const playerRatings = mysqlTable(
  'player_ratings',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(),
    ratingPool: mysqlEnum('rating_pool', ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']).notNull(),
    rulesetVersion: varchar('ruleset_version', { length: 16 }).notNull().default('0.4'),
    elo: int('elo').notNull().default(1500),
    ratingDeviation: decimal('rating_deviation', { precision: 6, scale: 2 }).notNull().default('350.00'),
    volatility: decimal('volatility', { precision: 8, scale: 6 }).notNull().default('0.060000'),
    peakElo: int('peak_elo').notNull().default(1500),
    gamesPlayed: int('games_played', { unsigned: true }).notNull().default(0),
    wins: int('wins', { unsigned: true }).notNull().default(0),
    losses: int('losses', { unsigned: true }).notNull().default(0),
    draws: int('draws', { unsigned: true }).notNull().default(0),
    winStreak: smallint('win_streak', { unsigned: true }).notNull().default(0),
    provisional: tinyint('provisional').generatedAlwaysAs(
      () => sql`rating_deviation > 110.00 OR games_played < 10`,
      { mode: 'stored' },
    ),
    lastMatchAt: datetime('last_match_at', { fsp: 3 }),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_ratings_user_pool_ver').on(t.userId, t.ratingPool, t.rulesetVersion),
    index('idx_ratings_leaderboard').on(t.ratingPool, t.rulesetVersion, t.provisional, t.elo),
  ],
)

export const ratingHistory = mysqlTable(
  'rating_history',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(),
    matchId: bigint('match_id', { mode: 'number', unsigned: true }).notNull(),
    ratingPool: mysqlEnum('rating_pool', ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']).notNull(),
    rulesetVersion: varchar('ruleset_version', { length: 16 }).notNull(),
    eloBefore: int('elo_before').notNull(),
    eloAfter: int('elo_after').notNull(),
    eloDelta: smallint('elo_delta').notNull(),
    rdBefore: decimal('rd_before', { precision: 6, scale: 2 }).notNull(),
    rdAfter: decimal('rd_after', { precision: 6, scale: 2 }).notNull(),
    volatilityAfter: decimal('volatility_after', { precision: 8, scale: 6 }).notNull(),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_rating_history_user_match').on(t.userId, t.matchId),
    index('idx_rating_history_user_time').on(t.userId, t.ratingPool, t.createdAt),
  ],
)

export const customRooms = mysqlTable(
  'custom_rooms',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    publicId: char('public_id', { length: 36 }).notNull(),
    roomCode: char('room_code', { length: 8 }).notNull(),
    hostUserId: bigint('host_user_id', { mode: 'number', unsigned: true }).notNull(),
    guestUserId: bigint('guest_user_id', { mode: 'number', unsigned: true }),
    visibility: mysqlEnum('visibility', ['public_lobby', 'link_only', 'friends_only', 'password']).notNull().default('link_only'),
    passwordHash: varchar('password_hash', { length: 255 }),
    hostColorPref: mysqlEnum('host_color_pref', ['white', 'black', 'random']).notNull().default('random'),
    ratingPool: mysqlEnum('rating_pool', ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']).notNull(),
    isRated: tinyint('is_rated').notNull().default(0),
    allowSpectators: tinyint('allow_spectators').notNull().default(1),
    timeControlType: mysqlEnum('time_control_type', ['fischer', 'delay', 'per_move']).notNull().default('fischer'),
    timeControlBaseMs: int('time_control_base_ms', { unsigned: true }).notNull(),
    timeControlIncMs: int('time_control_inc_ms', { unsigned: true }).notNull().default(0),
    rulesetVersion: varchar('ruleset_version', { length: 16 }).notNull().default('0.4'),
    status: mysqlEnum('status', ['waiting', 'matched', 'expired', 'cancelled']).notNull().default('waiting'),
    matchId: bigint('match_id', { mode: 'number', unsigned: true }),
    expiresAt: datetime('expires_at', { fsp: 3 }).notNull(),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_rooms_public_id').on(t.publicId),
    uniqueIndex('uq_rooms_active_code').on(t.roomCode, t.status),
    index('idx_rooms_lobby').on(t.status, t.visibility, t.ratingPool, t.createdAt),
    index('idx_rooms_host').on(t.hostUserId, t.status),
    index('idx_rooms_expires').on(t.status, t.expiresAt),
  ],
)

export const roomInvitations = mysqlTable(
  'room_invitations',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    roomId: bigint('room_id', { mode: 'number', unsigned: true }).notNull(),
    inviterId: bigint('inviter_id', { mode: 'number', unsigned: true }).notNull(),
    inviteeId: bigint('invitee_id', { mode: 'number', unsigned: true }).notNull(),
    status: mysqlEnum('status', ['pending', 'accepted', 'declined', 'expired', 'cancelled']).notNull().default('pending'),
    expiresAt: datetime('expires_at', { fsp: 3 }).notNull(),
    respondedAt: datetime('responded_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_invite_room_invitee').on(t.roomId, t.inviteeId),
    index('idx_invite_invitee_pending').on(t.inviteeId, t.status, t.expiresAt),
    index('idx_invite_inviter').on(t.inviterId, t.createdAt),
  ],
)

export const matches = mysqlTable(
  'matches',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    publicId: char('public_id', { length: 36 }).notNull(),
    rulesetVersion: varchar('ruleset_version', { length: 16 }).notNull().default('0.4'),
    sourceKind: mysqlEnum('source_kind', ['matchmaking', 'custom_room', 'friend_challenge', 'rematch']).notNull(),
    customRoomId: bigint('custom_room_id', { mode: 'number', unsigned: true }),
    whiteUserId: bigint('white_user_id', { mode: 'number', unsigned: true }).notNull(),
    blackUserId: bigint('black_user_id', { mode: 'number', unsigned: true }).notNull(),
    whitePlatform: mysqlEnum('white_platform', ['web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux']).notNull(),
    blackPlatform: mysqlEnum('black_platform', ['web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux']).notNull(),
    whiteClientVersion: varchar('white_client_version', { length: 32 }),
    blackClientVersion: varchar('black_client_version', { length: 32 }),
    ratingPool: mysqlEnum('rating_pool', ['bullet', 'blitz', 'rapid', 'classical', 'correspondence']).notNull(),
    isRated: tinyint('is_rated').notNull().default(1),
    allowSpectators: tinyint('allow_spectators').notNull().default(1),
    timeControlType: mysqlEnum('time_control_type', ['fischer', 'delay', 'per_move']).notNull().default('fischer'),
    timeControlBaseMs: int('time_control_base_ms', { unsigned: true }).notNull(),
    timeControlIncMs: int('time_control_inc_ms', { unsigned: true }).notNull().default(0),
    whiteTimeRemainingMs: int('white_time_remaining_ms', { unsigned: true }).notNull(),
    blackTimeRemainingMs: int('black_time_remaining_ms', { unsigned: true }).notNull(),
    whiteEloBefore: int('white_elo_before'),
    whiteEloAfter: int('white_elo_after'),
    blackEloBefore: int('black_elo_before'),
    blackEloAfter: int('black_elo_after'),
    status: mysqlEnum('status', ['pending', 'in_progress', 'completed', 'aborted']).notNull().default('in_progress'),
    result: mysqlEnum('result', ['white_win', 'black_win', 'draw', 'aborted']),
    terminationReason: mysqlEnum('termination_reason', [
      'checkmate', 'stalemate', 'bare_kings',
      'threefold_claim', 'fivefold_auto',
      'fifty_move_claim', 'seventy_five_move_auto',
      'draw_agreement', 'resignation', 'timeout', 'abandonment', 'aborted',
    ]),
    winnerUserId: bigint('winner_user_id', { mode: 'number', unsigned: true }),
    totalPlies: smallint('total_plies', { unsigned: true }).notNull().default(0),
    initialStateHash: binary32('initial_state_hash').notNull(),
    finalStateHash: binary32('final_state_hash'),
    startedAt: datetime('started_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    lastMoveAt: datetime('last_move_at', { fsp: 3 }),
    endedAt: datetime('ended_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_matches_public_id').on(t.publicId),
    index('idx_matches_white_ended').on(t.whiteUserId, t.status, t.endedAt),
    index('idx_matches_black_ended').on(t.blackUserId, t.status, t.endedAt),
    index('idx_matches_status_started').on(t.status, t.startedAt),
    index('idx_matches_room').on(t.customRoomId),
  ],
)

export const matchMoves = mysqlTable(
  'match_moves',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    matchId: bigint('match_id', { mode: 'number', unsigned: true }).notNull(),
    plyIndex: smallint('ply_index', { unsigned: true }).notNull(),
    fullMoveNumber: smallint('full_move_number', { unsigned: true }).notNull(),
    color: mysqlEnum('color', ['white', 'black']).notNull(),
    actorPieceId: varchar('actor_piece_id', { length: 16 }).notNull(),
    actorPieceType: mysqlEnum('actor_piece_type', [
      'king', 'queen', 'rook', 'bishop', 'knight', 'pawn', 'necromancer', 'dragon', 'shielder',
    ]).notNull(),
    actionKind: mysqlEnum('action_kind', ['move', 'dragon', 'castle', 'resurrect']).notNull(),
    actionPayload: json('action_payload').$type<Action>().notNull(),
    fromSquare: varchar('from_square', { length: 3 }),
    toSquare: varchar('to_square', { length: 3 }).notNull(),
    notation: varchar('notation', { length: 48 }).notNull(),
    capturedIds: json('captured_ids').$type<string[]>().notNull(),
    fireEvents: json('fire_events').$type<TurnFire>().notNull(),
    description: varchar('description', { length: 255 }).notNull(),
    positionHash: binary32('position_hash').notNull(),
    whiteClockMs: int('white_clock_ms', { unsigned: true }).notNull(),
    blackClockMs: int('black_clock_ms', { unsigned: true }).notNull(),
    thinkTimeMs: int('think_time_ms', { unsigned: true }).notNull().default(0),
    playedAt: datetime('played_at', { fsp: 3 }).notNull(),
  },
  t => [
    uniqueIndex('uq_match_moves_match_ply').on(t.matchId, t.plyIndex),
    index('idx_match_moves_hash').on(t.matchId, t.positionHash),
  ],
)

export const matchSnapshots = mysqlTable(
  'match_snapshots',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    matchId: bigint('match_id', { mode: 'number', unsigned: true }).notNull(),
    plyIndex: smallint('ply_index', { unsigned: true }).notNull(),
    rulesetVersion: varchar('ruleset_version', { length: 16 }).notNull().default('0.4'),
    positionHash: binary32('position_hash').notNull(),
    coreStateJson: json('core_state_json').$type<Omit<GameState, 'moveHistory' | 'repetitionHistory'>>().notNull(),
    repetitionCountsJson: json('repetition_counts_json').$type<Record<string, number>>().notNull(),
    whiteClockMs: int('white_clock_ms', { unsigned: true }).notNull(),
    blackClockMs: int('black_clock_ms', { unsigned: true }).notNull(),
    isFinal: tinyint('is_final').notNull().default(0),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_snapshots_match_ply').on(t.matchId, t.plyIndex),
    index('idx_snapshots_match_latest').on(t.matchId, t.plyIndex),
  ],
)

export const friendships = mysqlTable(
  'friendships',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    requesterId: bigint('requester_id', { mode: 'number', unsigned: true }).notNull(),
    addresseeId: bigint('addressee_id', { mode: 'number', unsigned: true }).notNull(),
    userLowId: bigint('user_low_id', { mode: 'number', unsigned: true }).generatedAlwaysAs(
      () => sql`LEAST(requester_id, addressee_id)`,
      { mode: 'stored' },
    ),
    userHighId: bigint('user_high_id', { mode: 'number', unsigned: true }).generatedAlwaysAs(
      () => sql`GREATEST(requester_id, addressee_id)`,
      { mode: 'stored' },
    ),
    status: mysqlEnum('status', ['pending', 'accepted', 'declined']).notNull().default('pending'),
    actionUserId: bigint('action_user_id', { mode: 'number', unsigned: true }).notNull(),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_friendships_pair').on(t.userLowId, t.userHighId),
    index('idx_friendships_addressee').on(t.addresseeId, t.status),
    index('idx_friendships_requester').on(t.requesterId, t.status),
  ],
)

export const userBlocks = mysqlTable(
  'user_blocks',
  {
    blockerId: bigint('blocker_id', { mode: 'number', unsigned: true }).notNull(),
    blockedId: bigint('blocked_id', { mode: 'number', unsigned: true }).notNull(),
    reason: varchar('reason', { length: 255 }),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('PRIMARY_user_blocks').on(t.blockerId, t.blockedId),
    index('idx_blocks_blocked').on(t.blockedId),
  ],
)

export const pushTokens = mysqlTable(
  'push_tokens',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(),
    sessionId: bigint('session_id', { mode: 'number', unsigned: true }),
    provider: mysqlEnum('provider', ['fcm', 'apns', 'webpush']).notNull(),
    platform: mysqlEnum('platform', ['web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux']).notNull(),
    deviceId: varchar('device_id', { length: 128 }).notNull(),
    tokenOrEndpoint: varchar('token_or_endpoint', { length: 512 }).notNull(),
    tokenHash: binary32('token_hash').notNull(),
    webpushP256dh: varchar('webpush_p256dh', { length: 128 }),
    webpushAuth: varchar('webpush_auth', { length: 64 }),
    isActive: tinyint('is_active').notNull().default(1),
    failureCount: tinyint('failure_count', { unsigned: true }).notNull().default(0),
    lastDeliveredAt: datetime('last_delivered_at', { fsp: 3 }),
    lastFailedAt: datetime('last_failed_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_push_token_hash').on(t.tokenHash),
    index('idx_push_user_active').on(t.userId, t.isActive),
    index('idx_push_user_device').on(t.userId, t.deviceId),
  ],
)

export const playerReports = mysqlTable(
  'player_reports',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    reporterUserId: bigint('reporter_user_id', { mode: 'number', unsigned: true }).notNull(),
    reportedUserId: bigint('reported_user_id', { mode: 'number', unsigned: true }).notNull(),
    matchId: bigint('match_id', { mode: 'number', unsigned: true }),
    category: mysqlEnum('category', [
      'cheating', 'harassment', 'stalling', 'sandbagging', 'inappropriate_name', 'bug_abuse', 'other',
    ]).notNull(),
    description: varchar('description', { length: 1000 }),
    status: mysqlEnum('status', ['open', 'triaged', 'resolved_actioned', 'dismissed']).notNull().default('open'),
    assignedModId: bigint('assigned_mod_id', { mode: 'number', unsigned: true }),
    resolutionNote: varchar('resolution_note', { length: 500 }),
    resolvedAt: datetime('resolved_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    uniqueIndex('uq_report_match_reporter').on(t.matchId, t.reporterUserId),
    index('idx_reports_status_created').on(t.status, t.createdAt),
    index('idx_reports_reported').on(t.reportedUserId, t.createdAt),
  ],
)

export const fairPlayCases = mysqlTable(
  'fair_play_cases',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    userId: bigint('user_id', { mode: 'number', unsigned: true }).notNull(),
    triggerSource: mysqlEnum('trigger_source', [
      'timing_anomaly', 'sandbagging_detector', 'win_trade_cluster', 'player_reports',
    ]).notNull(),
    suspicionScore: decimal('suspicion_score', { precision: 5, scale: 2 }).notNull().default('0.00'),
    evidenceJson: json('evidence_json').$type<Record<string, unknown>>().notNull(),
    status: mysqlEnum('status', ['pending', 'investigating', 'cleared', 'confirmed']).notNull().default('pending'),
    reviewerId: bigint('reviewer_id', { mode: 'number', unsigned: true }),
    resolution: mysqlEnum('resolution', ['none', 'warning', 'restricted', 'banned_with_refund']),
    refundProcessed: tinyint('refund_processed').notNull().default(0),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    resolvedAt: datetime('resolved_at', { fsp: 3 }),
  },
  t => [
    index('idx_fpc_status_score').on(t.status, t.suspicionScore),
    index('idx_fpc_user_created').on(t.userId, t.createdAt),
  ],
)

export const reportsAuditLogs = mysqlTable(
  'reports_audit_logs',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    reportId: bigint('report_id', { mode: 'number', unsigned: true }),
    fairPlayCaseId: bigint('fair_play_case_id', { mode: 'number', unsigned: true }),
    actorUserId: bigint('actor_user_id', { mode: 'number', unsigned: true }),
    targetUserId: bigint('target_user_id', { mode: 'number', unsigned: true }),
    matchId: bigint('match_id', { mode: 'number', unsigned: true }),
    eventCategory: mysqlEnum('event_category', [
      'report', 'moderation', 'auth_security', 'match_admin', 'rating_adjust',
    ]).notNull(),
    eventAction: varchar('event_action', { length: 64 }).notNull(),
    payloadJson: json('payload_json').$type<Record<string, unknown>>().notNull(),
    ipPrefix: varbinary16('ip_prefix'),
    createdAt: datetime('created_at', { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  t => [
    index('idx_audit_cat_time').on(t.eventCategory, t.createdAt),
    index('idx_audit_target_time').on(t.targetUserId, t.createdAt),
    index('idx_audit_report').on(t.reportId),
    index('idx_audit_match').on(t.matchId),
  ],
)
