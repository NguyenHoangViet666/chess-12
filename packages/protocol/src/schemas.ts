import {
  BOARD_SIZE, PROMOTION_TYPES, RULESET_VERSION,
  type Action, type GameState, type TurnRecord,
} from '@chess12/engine/model'
import { z } from 'zod'
import { PROTOCOL_VERSION } from './constants.js'

export const PlatformKindSchema = z.enum(['web', 'ios', 'android', 'desktop'])
export type PlatformKind = z.infer<typeof PlatformKindSchema>

export const SessionPlatformSchema = z.enum([
  'web', 'ios', 'android', 'desktop_win', 'desktop_mac', 'desktop_linux',
])
export type SessionPlatform = z.infer<typeof SessionPlatformSchema>

export const ColorSchema = z.enum(['white', 'black'])
export const RatingPoolSchema = z.enum(['bullet', 'blitz', 'rapid', 'classical', 'correspondence'])

export const TimeControlPresetSchema = z.enum([
  'bullet_2_1', 'bullet_3_0',
  'blitz_3_2', 'blitz_5_3',
  'rapid_10_5', 'rapid_15_10',
  'classical_30_15', 'classical_30_20',
  'custom',
])

export const SquareSchema = z.object({
  file: z.number().int().min(0).max(BOARD_SIZE - 1),
  rank: z.number().int().min(0).max(BOARD_SIZE - 1),
}).strict()

export const MoveActionSchema = z.object({
  kind: z.literal('move'),
  pieceId: z.string().min(1).max(48),
  destination: SquareSchema,
  promotion: z.enum(PROMOTION_TYPES).optional(),
}).strict()

export const DragonActionSchema = z.object({
  kind: z.literal('dragon'),
  pieceId: z.string().min(1).max(48),
  destination: SquareSchema,
  fireTiming: z.enum(['none', 'before', 'after']),
}).strict()

export const CastleActionSchema = z.object({
  kind: z.literal('castle'),
  side: z.enum(['kingSide', 'queenSide']),
}).strict()

export const ResurrectionActionSchema = z.object({
  kind: z.literal('resurrect'),
  necromancerId: z.string().min(1).max(48),
  revivedPieceId: z.string().min(1).max(48),
}).strict()

export const ActionSchema: z.ZodType<Action> = z.discriminatedUnion('kind', [
  MoveActionSchema,
  DragonActionSchema,
  CastleActionSchema,
  ResurrectionActionSchema,
])

export const TimeControlSchema = z.object({
  preset: TimeControlPresetSchema,
  initialMs: z.number().int().min(60_000).max(3_600_000),
  incrementMs: z.number().int().min(0).max(60_000),
  firstMoveAbortMs: z.number().int().min(5_000).max(120_000),
  disconnectGraceMs: z.number().int().min(5_000).max(300_000),
}).strict()
export type TimeControl = z.infer<typeof TimeControlSchema>

export const ClockSnapshotSchema = z.object({
  whiteMs: z.number().int().min(0),
  blackMs: z.number().int().min(0),
  activeColor: ColorSchema.nullable(),
  firstMoveDeadlineEpochMs: z.number().int().nullable(),
  serverEpochMs: z.number().int(),
}).strict()
export type ClockSnapshot = z.infer<typeof ClockSnapshotSchema>

export const ClaimableDrawReasonSchema = z.enum(['threefold', 'fifty-move'])
export const DrawReasonSchema = z.enum([
  'threefold', 'fifty-move', 'stalemate', 'bare-kings', 'fivefold', 'seventy-five-move', 'agreement',
])

export const MatchTerminationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('checkmate'), winner: ColorSchema }).strict(),
  z.object({ kind: z.literal('draw'), reason: DrawReasonSchema }).strict(),
  z.object({ kind: z.literal('resignation'), winner: ColorSchema, resignedColor: ColorSchema }).strict(),
  z.object({ kind: z.literal('timeout'), winner: ColorSchema, timedOutColor: ColorSchema }).strict(),
  z.object({ kind: z.literal('abandoned'), winner: ColorSchema, abandonedColor: ColorSchema }).strict(),
  z.object({ kind: z.literal('aborted'), reason: z.enum(['first_move_timeout', 'host_cancelled']) }).strict(),
])
export type MatchTermination = z.infer<typeof MatchTerminationSchema>

export const PlayerSummarySchema = z.object({
  userId: z.string(),
  username: z.string(),
  displayName: z.string(),
  accountType: z.enum(['guest', 'registered']),
  platform: PlatformKindSchema,
  elo: z.number().int(),
  provisional: z.boolean(),
}).strict()
export type PlayerSummary = z.infer<typeof PlayerSummarySchema>

export interface MatchSnapshot {
  protocolVersion: typeof PROTOCOL_VERSION
  rulesetVersion: typeof RULESET_VERSION
  matchId: string
  roomCode: string | null
  rated: boolean
  seq: number
  ply: number
  timeControl: TimeControl
  players: { white: PlayerSummary; black: PlayerSummary }
  spectatorCount: number
  pendingDrawOfferBy: 'white' | 'black' | null
  pendingRematchBy: 'white' | 'black' | null
  presence: Record<'white' | 'black', { connected: boolean; graceExpiresAtEpochMs: number | null }>
  clocks: ClockSnapshot
  gameState: GameState
  termination: MatchTermination | null
  stateHash: string
}

export interface MatchDelta {
  matchId: string
  seq: number
  ply: number
  action: Action
  turn: TurnRecord
  status: GameState['status']
  clocks: ClockSnapshot
  stateHash: string
}

/* REST Request / Response Schemas */
export const GuestAuthRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(32).optional(),
  platform: PlatformKindSchema.default('web'),
  deviceId: z.string().min(4).max(128),
}).strict()

export const RegisterRequestSchema = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,24}$/),
  displayName: z.string().trim().min(2).max(48).optional(),
  email: z.string().trim().email().max(255),
  password: z.string().min(10).max(128),
  platform: PlatformKindSchema.default('web'),
  deviceId: z.string().min(4).max(128),
}).strict()

export const LoginRequestSchema = z.object({
  emailOrUsername: z.string().trim().min(2).max(255),
  password: z.string().min(1).max(128),
  platform: PlatformKindSchema.default('web'),
  deviceId: z.string().min(4).max(128),
}).strict()

export const UpgradeAccountRequestSchema = z.object({
  method: z.enum(['email', 'google', 'apple', 'discord']),
  username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,24}$/).optional(),
  email: z.string().trim().email().max(255).optional(),
  password: z.string().min(10).max(128).optional(),
  oauthToken: z.string().min(4).max(2048).optional(),
  platform: PlatformKindSchema.optional(),
}).strict()

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(10).max(512).optional(),
}).strict()

export const CreateRoomRequestSchema = z.object({
  preset: TimeControlPresetSchema.default('rapid_10_5'),
  customInitialMs: z.number().int().min(60_000).max(3_600_000).optional(),
  customIncrementMs: z.number().int().min(0).max(60_000).optional(),
  hostColorPref: z.enum(['white', 'black', 'random']).default('random'),
  visibility: z.enum(['public_lobby', 'link_only', 'friends_only', 'password']).default('link_only'),
  password: z.string().min(3).max(64).optional(),
  rated: z.boolean().default(false),
  allowSpectators: z.boolean().default(true),
  platform: PlatformKindSchema.optional(),
}).strict()

export const JoinRoomRequestSchema = z.object({
  asSpectator: z.boolean().optional(),
  password: z.string().max(64).optional(),
  platform: PlatformKindSchema.optional(),
}).strict()

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(2).max(48).optional(),
  avatarUrl: z.string().trim().url().max(512).nullable().optional(),
  countryCode: z.string().trim().length(2).toUpperCase().nullable().optional(),
  preferredLocale: z.string().trim().min(2).max(16).optional(),
}).strict()

export const FriendRequestSchema = z.object({
  targetUsername: z.string().trim().min(2).max(32),
}).strict()

export const RespondFriendSchema = z.object({
  accept: z.boolean(),
}).strict()

export const BlockUserSchema = z.object({
  targetUserId: z.string().min(1).max(64),
  reason: z.string().trim().max(255).optional(),
}).strict()

export const SendRoomInviteSchema = z.object({
  inviteeUserId: z.string().min(1).max(64),
}).strict()

export const MatchChatSchema = z.object({
  matchId: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(200),
}).strict()

export interface MatchEndedRatingDeltas {
  white: { before: number; after: number; delta: number }
  black: { before: number; after: number; delta: number }
}

export interface QueueStatusPayload {
  preset: Exclude<z.infer<typeof TimeControlPresetSchema>, 'custom'>
  rated: boolean
  elapsedMs: number
  ratingWindow: number
}

export interface MatchChatPayload {
  matchId: string
  userId: string
  displayName: string
  color: 'white' | 'black' | 'spectator'
  text: string
  sentAtEpochMs: number
}

export const RegisterPushTokenSchema = z.object({
  provider: z.enum(['fcm', 'apns', 'webpush']),
  platform: PlatformKindSchema,
  deviceId: z.string().min(4).max(128),
  tokenOrEndpoint: z.string().min(8).max(512),
  webpushP256dh: z.string().max(128).optional(),
  webpushAuth: z.string().max(64).optional(),
}).strict()

export const FileReportSchema = z.object({
  matchId: z.string().min(1).max(64),
  reportedUserId: z.string().min(1).max(64),
  category: z.enum(['cheating', 'harassment', 'stalling', 'sandbagging', 'inappropriate_name', 'bug_abuse', 'other']),
  description: z.string().trim().max(1000).optional(),
}).strict()

/* Socket.IO Handshake & Event Payloads */
export const WsHandshakeAuthSchema = z.object({
  ticket: z.string().min(8),
  protocolVersion: z.number().int(),
  rulesetVersion: z.string(),
  platform: PlatformKindSchema,
  clientVersion: z.string().min(1).max(32),
}).strict()

export const QueueJoinSchema = z.object({
  preset: TimeControlPresetSchema.exclude(['custom']),
  rated: z.boolean(),
}).strict()

export const MatchJoinSchema = z.object({
  matchId: z.string().min(1).max(64),
  lastKnownSeq: z.number().int().min(0).optional(),
}).strict()

export const SubmitActionSchema = z.object({
  matchId: z.string().min(1).max(64),
  expectedPly: z.number().int().min(0),
  idempotencyKey: z.string().min(8).max(64),
  action: ActionSchema,
}).strict()

export const SyncRequestSchema = z.object({
  matchId: z.string().min(1).max(64),
  lastKnownSeq: z.number().int().min(0),
}).strict()

export const ClockPingSchema = z.object({
  clientTimeMs: z.number(),
}).strict()

export const DrawClaimSchema = z.object({
  matchId: z.string().min(1).max(64),
  reason: ClaimableDrawReasonSchema,
}).strict()

export const MatchIdOnlySchema = z.object({
  matchId: z.string().min(1).max(64),
}).strict()

export const OfferResponseSchema = z.object({
  matchId: z.string().min(1).max(64),
  accept: z.boolean(),
}).strict()
