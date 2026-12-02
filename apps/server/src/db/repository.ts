import { createHash } from 'node:crypto'
import type { Action, Color, GameState, TurnRecord } from '@chess12/engine/model'
import {
  RULESET_VERSION,
  classifyRatingPool,
  type MatchTermination,
  type PlatformKind,
  type PlayerSummary,
  type RatingPool,
  type SessionPlatform,
  type TimeControl,
} from '@chess12/protocol'
import { and, asc, desc, eq, gt, inArray, isNull, or } from 'drizzle-orm'
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2'
import mysql, { type Pool } from 'mysql2/promise'
import { generateRoomCode } from '../auth/roomCode.js'
import { generateUuid } from '../auth/tokens.js'
import { isProvisional, settleHeadToHeadGlicko2 } from '../rating/glicko2.js'
import * as schema from './schema.js'

export interface UserRecord {
  id: number
  publicId: string
  username: string
  displayName: string
  avatarUrl?: string | null
  countryCode?: string | null
  accountType: 'guest' | 'registered'
  role: 'player' | 'moderator' | 'admin'
  status: 'active' | 'restricted' | 'suspended' | 'banned' | 'deleted'
  tokenVersion: number
  colorBalance: number
  preferredLocale: string
  createdAt: Date
}

export interface IdentityRecord {
  id: number
  userId: number
  provider: 'guest' | 'email' | 'google' | 'apple' | 'discord'
  providerSubject: string
  email: string | null
  passwordHash: string | null
}

export interface SessionRecord {
  id: number
  userId: number
  identityId: number
  tokenFamilyId: string
  refreshTokenHashHex: string
  platform: SessionPlatform
  deviceId: string
  expiresAt: Date
  revokedAt: Date | null
  revokeReason: string | null
}

export interface RatingRecord {
  userId: number
  ratingPool: RatingPool
  rulesetVersion: string
  elo: number
  rd: number
  volatility: number
  peakElo: number
  gamesPlayed: number
  wins: number
  losses: number
  draws: number
  winStreak: number
  provisional: boolean
}

export interface RoomRecord {
  id: number
  publicId: string
  roomCode: string
  hostUserId: number
  hostPlatform: PlatformKind
  guestUserId: number | null
  visibility: 'public_lobby' | 'link_only' | 'friends_only' | 'password'
  passwordHash: string | null
  hostColorPref: 'white' | 'black' | 'random'
  ratingPool: RatingPool
  isRated: boolean
  allowSpectators: boolean
  timeControlBaseMs: number
  timeControlIncMs: number
  rulesetVersion: string
  status: 'waiting' | 'matched' | 'expired' | 'cancelled'
  matchPublicId: string | null
  expiresAt: Date
  createdAt: Date
}

export interface RecoverableMatchRecord {
  match: MatchRecord
  roomCode: string | null
  whitePlayer: PlayerSummary
  blackPlayer: PlayerSummary
  coreState: Omit<GameState, 'moveHistory' | 'repetitionHistory'>
  moves: Array<{ plyIndex: number; action: Action; whiteClockMs: number; blackClockMs: number }>
  whiteClockMs: number
  blackClockMs: number
}

export interface MatchRecord {
  id: number
  publicId: string
  rulesetVersion: string
  sourceKind: 'matchmaking' | 'custom_room' | 'friend_challenge' | 'rematch'
  customRoomId: number | null
  whiteUserId: number
  blackUserId: number
  whitePlatform: SessionPlatform
  blackPlatform: SessionPlatform
  ratingPool: RatingPool
  isRated: boolean
  allowSpectators: boolean
  timeControl: TimeControl
  whiteTimeRemainingMs: number
  blackTimeRemainingMs: number
  whiteEloBefore: number | null
  whiteEloAfter: number | null
  blackEloBefore: number | null
  blackEloAfter: number | null
  status: 'pending' | 'in_progress' | 'completed' | 'aborted'
  result: 'white_win' | 'black_win' | 'draw' | 'aborted' | null
  terminationReason: string | null
  winnerUserId: number | null
  totalPlies: number
  initialStateHashHex: string
  finalStateHashHex: string | null
  startedAt: Date
  endedAt: Date | null
}

export interface PersistedMoveInput {
  matchId: number
  plyIndex: number
  turn: TurnRecord
  action: Action
  notation: string
  positionHashHex: string
  whiteClockMs: number
  blackClockMs: number
  thinkTimeMs: number
  playedAt: Date
}

export interface PersistedSnapshotInput {
  matchId: number
  plyIndex: number
  positionHashHex: string
  coreState: Omit<GameState, 'moveHistory' | 'repetitionHistory'>
  repetitionCounts: Record<string, number>
  whiteClockMs: number
  blackClockMs: number
  isFinal: boolean
}

export interface SettleMatchInput {
  matchId: number
  whiteUserId: number
  blackUserId: number
  ratingPool: RatingPool
  isRated: boolean
  termination: MatchTermination
  totalPlies: number
  whiteClockMs: number
  blackClockMs: number
  finalStateHashHex: string
}

export function toSessionPlatform(platform: PlatformKind): SessionPlatform {
  return platform === 'desktop' ? 'desktop_win' : platform
}

export function fromSessionPlatform(platform: SessionPlatform): PlatformKind {
  if (platform.startsWith('desktop_')) return 'desktop'
  return platform as PlatformKind
}

export function terminationToColumns(t: MatchTermination, whiteUserId: number, blackUserId: number): {
  status: 'completed' | 'aborted'
  result: 'white_win' | 'black_win' | 'draw' | 'aborted'
  terminationReason: string
  winnerUserId: number | null
} {
  switch (t.kind) {
    case 'checkmate':
    case 'resignation':
    case 'timeout':
    case 'abandoned':
      return {
        status: 'completed',
        result: t.winner === 'white' ? 'white_win' : 'black_win',
        terminationReason: t.kind === 'abandoned' ? 'abandonment' : t.kind,
        winnerUserId: t.winner === 'white' ? whiteUserId : blackUserId,
      }
    case 'draw': {
      const map: Record<string, string> = {
        stalemate: 'stalemate',
        'bare-kings': 'bare_kings',
        threefold: 'threefold_claim',
        fivefold: 'fivefold_auto',
        'fifty-move': 'fifty_move_claim',
        'seventy-five-move': 'seventy_five_move_auto',
        agreement: 'draw_agreement',
      }
      return {
        status: 'completed',
        result: 'draw',
        terminationReason: map[t.reason] ?? 'draw_agreement',
        winnerUserId: null,
      }
    }
    case 'aborted':
      return {
        status: 'aborted',
        result: 'aborted',
        terminationReason: 'aborted',
        winnerUserId: null,
      }
  }
}

export interface Repository {
  createGuestUser(displayName?: string): Promise<{ user: UserRecord; identity: IdentityRecord }>
  registerUser(opts: {
    username: string
    displayName: string
    email: string
    passwordHash: string
  }): Promise<{ user: UserRecord; identity: IdentityRecord }>
  findIdentityByEmailOrUsername(emailOrUsername: string): Promise<{ user: UserRecord; identity: IdentityRecord } | null>
  upgradeGuestUser(opts: {
    userId: number
    username: string
    email: string
    passwordHash: string
  }): Promise<UserRecord>
  getUserById(userId: number): Promise<UserRecord | null>
  getUserByPublicId(publicId: string): Promise<UserRecord | null>
  getUserByUsername(username: string): Promise<UserRecord | null>
  updateUserProfile(userId: number, opts: {
    displayName?: string
    avatarUrl?: string | null
    countryCode?: string | null
    preferredLocale?: string
  }): Promise<UserRecord | null>
  softDeleteUser(userId: number): Promise<void>
  createSession(opts: {
    userId: number
    identityId: number
    tokenFamilyId: string
    refreshTokenHash: Buffer
    platform: SessionPlatform
    deviceId: string
    expiresAt: Date
  }): Promise<SessionRecord>
  rotateRefreshSession(opts: {
    oldTokenHash: Buffer
    newTokenHash: Buffer
    expiresAt: Date
  }): Promise<{ user: UserRecord; session: SessionRecord } | { reuseDetected: true; userId: number } | null>
  revokeSessionByHash(tokenHash: Buffer, reason: string): Promise<void>
  revokeAllUserSessions(userId: number, reason: string): Promise<void>
  getOrCreateRating(userId: number, pool: RatingPool): Promise<RatingRecord>
  getUserRatingsAllPools(userId: number): Promise<Record<'bullet' | 'blitz' | 'rapid' | 'classical', RatingRecord>>
  getRatingHistory(userId: number, pool: RatingPool, limit?: number): Promise<Array<{ matchId: number; eloBefore: number; eloAfter: number; eloDelta: number; createdAt: Date }>>
  getPlayerSummary(userId: number, pool: RatingPool, platform: PlatformKind): Promise<PlayerSummary>
  createRoom(opts: {
    hostUserId: number
    hostPlatform?: PlatformKind
    visibility: 'public_lobby' | 'link_only' | 'friends_only' | 'password'
    passwordHash: string | null
    hostColorPref: 'white' | 'black' | 'random'
    ratingPool: RatingPool
    isRated: boolean
    allowSpectators: boolean
    timeControlBaseMs: number
    timeControlIncMs: number
  }): Promise<RoomRecord>
  getRoomByCode(roomCode: string): Promise<RoomRecord | null>
  cancelRoom(roomCode: string, hostUserId: number): Promise<boolean>
  listPublicRooms(): Promise<Array<RoomRecord & { hostDisplayName: string }>>
  createMatch(opts: {
    publicId: string
    sourceKind: 'matchmaking' | 'custom_room' | 'friend_challenge' | 'rematch'
    customRoomId: number | null
    whiteUserId: number
    blackUserId: number
    whitePlatform: SessionPlatform
    blackPlatform: SessionPlatform
    ratingPool: RatingPool
    isRated: boolean
    allowSpectators: boolean
    timeControl: TimeControl
    initialStateHashHex: string
    initialCoreState: Omit<GameState, 'moveHistory' | 'repetitionHistory'>
  }): Promise<MatchRecord>
  markRoomMatched(roomId: number, guestUserId: number, matchId: number, matchPublicId: string): Promise<boolean>
  recordMove(input: PersistedMoveInput): Promise<void>
  recordSnapshot(input: PersistedSnapshotInput): Promise<void>
  settleMatch(input: SettleMatchInput): Promise<MatchRecord | null>
  getMatchByPublicId(publicId: string): Promise<MatchRecord | null>
  getMatchMoves(matchId: number): Promise<Array<{ plyIndex: number; action: Action; whiteClockMs: number; blackClockMs: number; notation: string; positionHashHex: string }>>
  listUserMatches(userId: number, limit?: number, offset?: number): Promise<MatchRecord[]>
  listUserMatchesEnriched(userId: number, limit?: number, offset?: number): Promise<{
    matches: Array<{
      matchId: string
      status: string
      result: string | null
      terminationReason: string | null
      rated: boolean
      ratingPool: RatingPool
      totalPlies: number
      myColor: Color
      opponent: { userId: string; username: string; displayName: string }
      eloDelta: number | null
      startedAt: string
      endedAt: string | null
    }>
    hasMore: boolean
  }>
  listRecoverableMatches(): Promise<RecoverableMatchRecord[]>
  sendFriendRequest(requesterId: number, addresseeId: number): Promise<{ ok: boolean; status: string }>
  respondFriendRequest(friendshipId: number, responderId: number, accept: boolean): Promise<boolean>
  removeFriend(userA: number, userB: number): Promise<void>
  listFriendsOverview(userId: number): Promise<{
    friends: Array<{ userId: string; username: string; displayName: string; elo: number; status: string }>
    incoming: Array<{ friendshipId: number; userId: string; username: string; displayName: string }>
    outgoing: Array<{ friendshipId: number; userId: string; username: string; displayName: string }>
  }>
  areFriends(userA: number, userB: number): Promise<boolean>
  blockUser(blockerId: number, blockedId: number, reason?: string): Promise<void>
  unblockUser(blockerId: number, blockedId: number): Promise<void>
  listBlocked(blockerId: number): Promise<Array<{ userId: string; username: string; displayName: string; reason: string | null }>>
  isBlockedEitherWay(userA: number, userB: number): Promise<boolean>
  createRoomInvitation(roomId: number, inviterId: number, inviteeId: number): Promise<number>
  respondRoomInvitation(inviteId: number, inviteeId: number, accept: boolean): Promise<{ roomCode: string; inviterId: number } | null>
  listInvitations(inviteeId: number): Promise<Array<{ id: number; roomCode: string; inviterDisplayName: string; inviterUserId: string; preset: string; rated: boolean; createdAt: string }>>
  logAuditEvent(opts: {
    actorUserId?: number | null
    targetUserId?: number | null
    matchId?: number | null
    eventCategory: 'report' | 'moderation' | 'auth_security' | 'match_admin' | 'rating_adjust'
    eventAction: string
    payload: Record<string, unknown>
  }): Promise<void>
  listLeaderboard(pool: RatingPool, limit?: number): Promise<Array<{ userId: string; username: string; displayName: string; elo: number; rd: number; gamesPlayed: number; wins: number; provisional: boolean }>>
  upsertPushToken(opts: {
    userId: number
    provider: 'fcm' | 'apns' | 'webpush'
    platform: SessionPlatform
    deviceId: string
    tokenOrEndpoint: string
    webpushP256dh?: string
    webpushAuth?: string
  }): Promise<void>
  createReport(opts: {
    reporterUserId: number
    reportedUserId: number
    matchId: number | null
    category: 'cheating' | 'harassment' | 'stalling' | 'sandbagging' | 'inappropriate_name' | 'bug_abuse' | 'other'
    description?: string
  }): Promise<void>
  recordFairPlayCase(opts: {
    userId: number
    triggerSource: 'timing_anomaly' | 'sandbagging_detector' | 'win_trade_cluster' | 'player_reports'
    suspicionScore: number
    evidence: Record<string, unknown>
  }): Promise<void>
  close(): Promise<void>
}

export class InMemoryRepository implements Repository {
  private seq = 1
  private readonly users = new Map<number, UserRecord>()
  private readonly identities = new Map<number, IdentityRecord>()
  private readonly sessions = new Map<string, SessionRecord>()
  private readonly ratings = new Map<string, RatingRecord>()
  private readonly ratingHistoryList: Array<{ userId: number; matchId: number; ratingPool: RatingPool; eloBefore: number; eloAfter: number; eloDelta: number; createdAt: Date }> = []
  private readonly rooms = new Map<number, RoomRecord>()
  private readonly matches = new Map<number, MatchRecord>()
  private readonly moves = new Map<number, Array<{ plyIndex: number; action: Action; whiteClockMs: number; blackClockMs: number; notation: string; positionHashHex: string }>>()
  private readonly snapshots = new Map<number, Array<{ plyIndex: number; coreState: Omit<GameState, 'moveHistory' | 'repetitionHistory'>; whiteClockMs: number; blackClockMs: number; isFinal: boolean }>>()
  private readonly friendships = new Map<number, { id: number; requesterId: number; addresseeId: number; status: 'pending' | 'accepted' | 'declined' }>()
  private readonly blocks = new Map<string, { blockerId: number; blockedId: number; reason: string | null }>()
  private readonly invites = new Map<number, { id: number; roomId: number; inviterId: number; inviteeId: number; status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: Date }>()
  private readonly auditLogs: Array<Record<string, unknown>> = []
  private readonly reports: Array<Record<string, unknown>> = []
  private readonly fairPlayCases: Array<Record<string, unknown>> = []
  private readonly pushTokens = new Map<string, Record<string, unknown>>()

  private nextId(): number {
    return this.seq++
  }

  async createGuestUser(displayName?: string): Promise<{ user: UserRecord; identity: IdentityRecord }> {
    const id = this.nextId()
    const suffix = Math.random().toString(36).slice(2, 8)
    const user: UserRecord = {
      id,
      publicId: generateUuid(),
      username: `guest_${id}_${suffix}`,
      displayName: displayName?.trim() || `Guest_${id}`,
      accountType: 'guest',
      role: 'player',
      status: 'active',
      tokenVersion: 1,
      colorBalance: 0,
      preferredLocale: 'en',
      createdAt: new Date(),
    }
    const identity: IdentityRecord = {
      id: this.nextId(),
      userId: id,
      provider: 'guest',
      providerSubject: `guest:${user.publicId}`,
      email: null,
      passwordHash: null,
    }
    this.users.set(id, user)
    this.identities.set(identity.id, identity)
    return { user, identity }
  }

  async registerUser(opts: { username: string; displayName: string; email: string; passwordHash: string }) {
    const normUser = opts.username.toLowerCase()
    const normEmail = opts.email.toLowerCase()
    for (const u of this.users.values()) {
      if (u.username.toLowerCase() === normUser && u.status !== 'deleted') {
        throw new Error('ACCOUNT_ALREADY_EXISTS')
      }
    }
    for (const i of this.identities.values()) {
      if (i.provider === 'email' && i.providerSubject === normEmail) {
        throw new Error('ACCOUNT_ALREADY_EXISTS')
      }
    }
    const id = this.nextId()
    const user: UserRecord = {
      id,
      publicId: generateUuid(),
      username: opts.username,
      displayName: opts.displayName,
      accountType: 'registered',
      role: 'player',
      status: 'active',
      tokenVersion: 1,
      colorBalance: 0,
      preferredLocale: 'en',
      createdAt: new Date(),
    }
    const identity: IdentityRecord = {
      id: this.nextId(),
      userId: id,
      provider: 'email',
      providerSubject: normEmail,
      email: normEmail,
      passwordHash: opts.passwordHash,
    }
    this.users.set(id, user)
    this.identities.set(identity.id, identity)
    return { user, identity }
  }

  async findIdentityByEmailOrUsername(emailOrUsername: string) {
    const needle = emailOrUsername.trim().toLowerCase()
    for (const identity of this.identities.values()) {
      if (identity.provider === 'email' && identity.providerSubject === needle) {
        const user = this.users.get(identity.userId)
        if (user && user.status !== 'deleted') return { user, identity }
      }
    }
    for (const user of this.users.values()) {
      if (user.username.toLowerCase() === needle && user.status !== 'deleted') {
        const identity = [...this.identities.values()].find(i => i.userId === user.id && i.provider === 'email')
        if (identity) return { user, identity }
      }
    }
    return null
  }

  async upgradeGuestUser(opts: { userId: number; username: string; email: string; passwordHash: string }): Promise<UserRecord> {
    const user = this.users.get(opts.userId)
    if (!user) throw new Error('NOT_FOUND')
    const normUser = opts.username.toLowerCase()
    const normEmail = opts.email.toLowerCase()
    for (const u of this.users.values()) {
      if (u.id !== opts.userId && u.username.toLowerCase() === normUser && u.status !== 'deleted') {
        throw new Error('ACCOUNT_ALREADY_EXISTS')
      }
    }
    for (const i of this.identities.values()) {
      if (i.provider === 'email' && i.providerSubject === normEmail && i.userId !== opts.userId) {
        throw new Error('ACCOUNT_ALREADY_EXISTS')
      }
    }
    user.username = opts.username
    user.displayName = opts.username
    user.accountType = 'registered'
    const identity: IdentityRecord = {
      id: this.nextId(),
      userId: user.id,
      provider: 'email',
      providerSubject: normEmail,
      email: normEmail,
      passwordHash: opts.passwordHash,
    }
    this.identities.set(identity.id, identity)
    return user
  }

  async getUserById(userId: number) {
    const u = this.users.get(userId)
    return u && u.status !== 'deleted' ? u : null
  }

  async getUserByPublicId(publicId: string) {
    for (const u of this.users.values()) {
      if (u.publicId === publicId && u.status !== 'deleted') return u
    }
    return null
  }

  async getUserByUsername(username: string) {
    const needle = username.trim().toLowerCase()
    for (const u of this.users.values()) {
      if (u.username.toLowerCase() === needle && u.status !== 'deleted') return u
    }
    return null
  }

  async updateUserProfile(
    userId: number,
    opts: { displayName?: string; avatarUrl?: string | null; countryCode?: string | null; preferredLocale?: string },
  ) {
    const u = await this.getUserById(userId)
    if (!u) return null
    if (opts.displayName !== undefined) u.displayName = opts.displayName
    if (opts.avatarUrl !== undefined) u.avatarUrl = opts.avatarUrl
    if (opts.countryCode !== undefined) u.countryCode = opts.countryCode
    if (opts.preferredLocale !== undefined) u.preferredLocale = opts.preferredLocale
    return u
  }

  async softDeleteUser(userId: number) {
    const u = this.users.get(userId)
    if (u) {
      u.status = 'deleted'
      u.username = `deleted_${u.id}_${Date.now().toString(36)}`
      u.displayName = 'Deleted Player'
    }
    await this.revokeAllUserSessions(userId, 'account_deleted')
  }

  async createSession(opts: {
    userId: number
    identityId: number
    tokenFamilyId: string
    refreshTokenHash: Buffer
    platform: SessionPlatform
    deviceId: string
    expiresAt: Date
  }) {
    const hex = opts.refreshTokenHash.toString('hex')
    const rec: SessionRecord = {
      id: this.nextId(),
      userId: opts.userId,
      identityId: opts.identityId,
      tokenFamilyId: opts.tokenFamilyId,
      refreshTokenHashHex: hex,
      platform: opts.platform,
      deviceId: opts.deviceId,
      expiresAt: opts.expiresAt,
      revokedAt: null,
      revokeReason: null,
    }
    this.sessions.set(hex, rec)
    return rec
  }

  async rotateRefreshSession(opts: { oldTokenHash: Buffer; newTokenHash: Buffer; expiresAt: Date }) {
    const oldHex = opts.oldTokenHash.toString('hex')
    const existing = this.sessions.get(oldHex)
    if (!existing) return null
    if (existing.revokedAt) {
      // Reuse of a rotated/revoked refresh token -> compromise! Revoke whole token family!
      for (const s of this.sessions.values()) {
        if (s.tokenFamilyId === existing.tokenFamilyId && !s.revokedAt) {
          s.revokedAt = new Date()
          s.revokeReason = 'refresh_reuse_detected'
        }
      }
      return { reuseDetected: true as const, userId: existing.userId }
    }
    if (existing.expiresAt.getTime() < Date.now()) return null
    existing.revokedAt = new Date()
    existing.revokeReason = 'rotated'
    const user = await this.getUserById(existing.userId)
    if (!user) return null
    const next = await this.createSession({
      userId: existing.userId,
      identityId: existing.identityId,
      tokenFamilyId: existing.tokenFamilyId,
      refreshTokenHash: opts.newTokenHash,
      platform: existing.platform,
      deviceId: existing.deviceId,
      expiresAt: opts.expiresAt,
    })
    return { user, session: next }
  }

  async revokeSessionByHash(tokenHash: Buffer, reason: string) {
    const s = this.sessions.get(tokenHash.toString('hex'))
    if (s && !s.revokedAt) {
      s.revokedAt = new Date()
      s.revokeReason = reason
    }
  }

  async revokeAllUserSessions(userId: number, reason: string) {
    for (const s of this.sessions.values()) {
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = new Date()
        s.revokeReason = reason
      }
    }
  }

  async getOrCreateRating(userId: number, pool: RatingPool): Promise<RatingRecord> {
    const key = `${userId}:${pool}:${RULESET_VERSION}`
    const existing = this.ratings.get(key)
    if (existing) return existing
    const rec: RatingRecord = {
      userId,
      ratingPool: pool,
      rulesetVersion: RULESET_VERSION,
      elo: 1500,
      rd: 350,
      volatility: 0.06,
      peakElo: 1500,
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      provisional: true,
    }
    this.ratings.set(key, rec)
    return rec
  }

  async getUserRatingsAllPools(userId: number) {
    const [bullet, blitz, rapid, classical] = await Promise.all([
      this.getOrCreateRating(userId, 'bullet'),
      this.getOrCreateRating(userId, 'blitz'),
      this.getOrCreateRating(userId, 'rapid'),
      this.getOrCreateRating(userId, 'classical'),
    ])
    return { bullet, blitz, rapid, classical }
  }

  async getRatingHistory(userId: number, pool: RatingPool, limit = 30) {
    return this.ratingHistoryList
      .filter(h => h.userId === userId && h.ratingPool === pool)
      .slice(-limit)
      .reverse()
  }

  async getPlayerSummary(userId: number, pool: RatingPool, platform: PlatformKind): Promise<PlayerSummary> {
    const u = (await this.getUserById(userId))!
    const r = await this.getOrCreateRating(userId, pool)
    return {
      userId: u.publicId,
      username: u.username,
      displayName: u.displayName,
      accountType: u.accountType,
      platform,
      elo: r.elo,
      provisional: r.provisional,
    }
  }

  async createRoom(opts: {
    hostUserId: number
    hostPlatform?: PlatformKind
    visibility: 'public_lobby' | 'link_only' | 'friends_only' | 'password'
    passwordHash: string | null
    hostColorPref: 'white' | 'black' | 'random'
    ratingPool: RatingPool
    isRated: boolean
    allowSpectators: boolean
    timeControlBaseMs: number
    timeControlIncMs: number
  }): Promise<RoomRecord> {
    const id = this.nextId()
    let roomCode = generateRoomCode()
    while ([...this.rooms.values()].some(r => r.status === 'waiting' && r.roomCode === roomCode)) {
      roomCode = generateRoomCode()
    }
    const rec: RoomRecord = {
      id,
      publicId: generateUuid(),
      roomCode,
      hostUserId: opts.hostUserId,
      hostPlatform: opts.hostPlatform ?? 'web',
      guestUserId: null,
      visibility: opts.visibility,
      passwordHash: opts.passwordHash,
      hostColorPref: opts.hostColorPref,
      ratingPool: opts.ratingPool,
      isRated: opts.isRated,
      allowSpectators: opts.allowSpectators,
      timeControlBaseMs: opts.timeControlBaseMs,
      timeControlIncMs: opts.timeControlIncMs,
      rulesetVersion: RULESET_VERSION,
      status: 'waiting',
      matchPublicId: null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      createdAt: new Date(),
    }
    this.rooms.set(id, rec)
    return rec
  }

  async getRoomByCode(roomCode: string) {
    const found = [...this.rooms.values()].filter(r => r.roomCode === roomCode).pop()
    return found ?? null
  }

  async cancelRoom(roomCode: string, hostUserId: number): Promise<boolean> {
    const r = await this.getRoomByCode(roomCode)
    if (!r || r.hostUserId !== hostUserId || r.status !== 'waiting') return false
    r.status = 'cancelled'
    return true
  }

  async listPublicRooms() {
    const out: Array<RoomRecord & { hostDisplayName: string }> = []
    for (const r of this.rooms.values()) {
      if (r.status === 'waiting' && r.visibility === 'public_lobby' && r.expiresAt.getTime() > Date.now()) {
        const host = this.users.get(r.hostUserId)
        out.push({ ...r, hostDisplayName: host?.displayName ?? 'Player' })
      }
    }
    return out.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  }

  async createMatch(opts: {
    publicId: string
    sourceKind: 'matchmaking' | 'custom_room' | 'friend_challenge' | 'rematch'
    customRoomId: number | null
    whiteUserId: number
    blackUserId: number
    whitePlatform: SessionPlatform
    blackPlatform: SessionPlatform
    ratingPool: RatingPool
    isRated: boolean
    allowSpectators: boolean
    timeControl: TimeControl
    initialStateHashHex: string
    initialCoreState: Omit<GameState, 'moveHistory' | 'repetitionHistory'>
  }) {
    const whiteRating = await this.getOrCreateRating(opts.whiteUserId, opts.ratingPool)
    const blackRating = await this.getOrCreateRating(opts.blackUserId, opts.ratingPool)
    const id = this.nextId()
    const match: MatchRecord = {
      id,
      publicId: opts.publicId,
      rulesetVersion: RULESET_VERSION,
      sourceKind: opts.sourceKind,
      customRoomId: opts.customRoomId,
      whiteUserId: opts.whiteUserId,
      blackUserId: opts.blackUserId,
      whitePlatform: opts.whitePlatform,
      blackPlatform: opts.blackPlatform,
      ratingPool: opts.ratingPool,
      isRated: opts.isRated,
      allowSpectators: opts.allowSpectators,
      timeControl: opts.timeControl,
      whiteTimeRemainingMs: opts.timeControl.initialMs,
      blackTimeRemainingMs: opts.timeControl.initialMs,
      whiteEloBefore: whiteRating.elo,
      whiteEloAfter: null,
      blackEloBefore: blackRating.elo,
      blackEloAfter: null,
      status: 'in_progress',
      result: null,
      terminationReason: null,
      winnerUserId: null,
      totalPlies: 0,
      initialStateHashHex: opts.initialStateHashHex,
      finalStateHashHex: null,
      startedAt: new Date(),
      endedAt: null,
    }
    this.matches.set(id, match)
    this.moves.set(id, [])
    return match
  }

  async markRoomMatched(roomId: number, guestUserId: number, _matchId: number, matchPublicId: string): Promise<boolean> {
    const r = this.rooms.get(roomId)
    if (!r || r.status !== 'waiting') return false
    r.status = 'matched'
    r.guestUserId = guestUserId
    r.matchPublicId = matchPublicId
    return true
  }

  async recordMove(input: PersistedMoveInput) {
    const list = this.moves.get(input.matchId) ?? []
    list.push({
      plyIndex: input.plyIndex,
      action: input.action,
      whiteClockMs: input.whiteClockMs,
      blackClockMs: input.blackClockMs,
      notation: input.notation,
      positionHashHex: input.positionHashHex,
    })
    this.moves.set(input.matchId, list)
    const m = this.matches.get(input.matchId)
    if (m) {
      m.totalPlies = input.plyIndex
      m.whiteTimeRemainingMs = input.whiteClockMs
      m.blackTimeRemainingMs = input.blackClockMs
    }
  }

  async recordSnapshot(input: PersistedSnapshotInput) {
    const arr = this.snapshots.get(input.matchId) ?? []
    arr.push({
      plyIndex: input.plyIndex,
      coreState: input.coreState,
      whiteClockMs: input.whiteClockMs,
      blackClockMs: input.blackClockMs,
      isFinal: input.isFinal,
    })
    this.snapshots.set(input.matchId, arr)
  }

  async settleMatch(input: SettleMatchInput): Promise<MatchRecord | null> {
    const match = this.matches.get(input.matchId)
    if (!match || match.status !== 'in_progress') return match ?? null
    const cols = terminationToColumns(input.termination, input.whiteUserId, input.blackUserId)
    match.status = cols.status
    match.result = cols.result
    match.terminationReason = cols.terminationReason
    match.winnerUserId = cols.winnerUserId
    match.totalPlies = input.totalPlies
    match.whiteTimeRemainingMs = input.whiteClockMs
    match.blackTimeRemainingMs = input.blackClockMs
    match.finalStateHashHex = input.finalStateHashHex
    match.endedAt = new Date()

    const whiteUser = this.users.get(input.whiteUserId)
    const blackUser = this.users.get(input.blackUserId)
    if (whiteUser && blackUser && cols.result !== 'aborted') {
      whiteUser.colorBalance = Math.max(-3, Math.min(3, whiteUser.colorBalance + 1))
      blackUser.colorBalance = Math.max(-3, Math.min(3, blackUser.colorBalance - 1))
    }

    if (input.isRated && (cols.result === 'white_win' || cols.result === 'black_win' || cols.result === 'draw')) {
      const rw = await this.getOrCreateRating(input.whiteUserId, input.ratingPool)
      const rb = await this.getOrCreateRating(input.blackUserId, input.ratingPool)
      const settled = settleHeadToHeadGlicko2(
        { elo: rw.elo, rd: rw.rd, volatility: rw.volatility },
        { elo: rb.elo, rd: rb.rd, volatility: rb.volatility },
        cols.result,
      )
      match.whiteEloBefore = rw.elo
      match.blackEloBefore = rb.elo
      match.whiteEloAfter = settled.white.elo
      match.blackEloAfter = settled.black.elo

      rw.elo = settled.white.elo
      rw.rd = settled.white.rd
      rw.volatility = settled.white.volatility
      rw.peakElo = Math.max(rw.peakElo, rw.elo)
      rw.gamesPlayed += 1
      if (cols.result === 'white_win') { rw.wins += 1; rw.winStreak += 1 }
      else if (cols.result === 'black_win') { rw.losses += 1; rw.winStreak = 0 }
      else { rw.draws += 1; rw.winStreak = 0 }
      rw.provisional = isProvisional(rw.rd, rw.gamesPlayed)

      rb.elo = settled.black.elo
      rb.rd = settled.black.rd
      rb.volatility = settled.black.volatility
      rb.peakElo = Math.max(rb.peakElo, rb.elo)
      rb.gamesPlayed += 1
      if (cols.result === 'black_win') { rb.wins += 1; rb.winStreak += 1 }
      else if (cols.result === 'white_win') { rb.losses += 1; rb.winStreak = 0 }
      else { rb.draws += 1; rb.winStreak = 0 }
      rb.provisional = isProvisional(rb.rd, rb.gamesPlayed)

      this.ratingHistoryList.push(
        {
          userId: input.whiteUserId,
          matchId: input.matchId,
          ratingPool: input.ratingPool,
          eloBefore: match.whiteEloBefore,
          eloAfter: settled.white.elo,
          eloDelta: settled.white.elo - match.whiteEloBefore,
          createdAt: new Date(),
        },
        {
          userId: input.blackUserId,
          matchId: input.matchId,
          ratingPool: input.ratingPool,
          eloBefore: match.blackEloBefore,
          eloAfter: settled.black.elo,
          eloDelta: settled.black.elo - match.blackEloBefore,
          createdAt: new Date(),
        },
      )
    }
    return match
  }

  async getMatchByPublicId(publicId: string) {
    for (const m of this.matches.values()) {
      if (m.publicId === publicId) return m
    }
    return null
  }

  async getMatchMoves(matchId: number) {
    return this.moves.get(matchId) ?? []
  }

  async listUserMatches(userId: number, limit = 30, offset = 0) {
    return [...this.matches.values()]
      .filter(m => m.whiteUserId === userId || m.blackUserId === userId)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .slice(offset, offset + limit)
  }

  async listUserMatchesEnriched(userId: number, limit = 20, offset = 0) {
    const all = [...this.matches.values()]
      .filter(m => m.whiteUserId === userId || m.blackUserId === userId)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    const slice = all.slice(offset, offset + limit)
    return {
      matches: slice.map(m => {
        const isWhite = m.whiteUserId === userId
        const oppId = isWhite ? m.blackUserId : m.whiteUserId
        const opp = this.users.get(oppId)
        const before = isWhite ? m.whiteEloBefore : m.blackEloBefore
        const after = isWhite ? m.whiteEloAfter : m.blackEloAfter
        return {
          matchId: m.publicId,
          status: m.status,
          result: m.result,
          terminationReason: m.terminationReason,
          rated: m.isRated,
          ratingPool: m.ratingPool,
          totalPlies: m.totalPlies,
          myColor: isWhite ? ('white' as const) : ('black' as const),
          opponent: {
            userId: opp?.publicId ?? '',
            username: opp?.username ?? 'player',
            displayName: opp?.displayName ?? 'Opponent',
          },
          eloDelta: before != null && after != null ? after - before : null,
          startedAt: m.startedAt.toISOString(),
          endedAt: m.endedAt ? m.endedAt.toISOString() : null,
        }
      }),
      hasMore: offset + limit < all.length,
    }
  }

  async listRecoverableMatches(): Promise<RecoverableMatchRecord[]> {
    const out: RecoverableMatchRecord[] = []
    for (const m of this.matches.values()) {
      if (m.status !== 'in_progress') continue
      const snap = (this.snapshots.get(m.id) ?? []).at(-1)
      if (!snap) continue
      const whitePlayer = await this.getPlayerSummary(m.whiteUserId, m.ratingPool, fromSessionPlatform(m.whitePlatform))
      const blackPlayer = await this.getPlayerSummary(m.blackUserId, m.ratingPool, fromSessionPlatform(m.blackPlatform))
      const moves = (this.moves.get(m.id) ?? []).map(mv => ({
        plyIndex: mv.plyIndex,
        action: mv.action,
        whiteClockMs: mv.whiteClockMs,
        blackClockMs: mv.blackClockMs,
      }))
      const room = m.customRoomId ? this.rooms.get(m.customRoomId) : null
      out.push({
        match: m,
        roomCode: room?.roomCode ?? null,
        whitePlayer,
        blackPlayer,
        coreState: snap.coreState,
        moves,
        whiteClockMs: m.whiteTimeRemainingMs,
        blackClockMs: m.blackTimeRemainingMs,
      })
    }
    return out
  }

  async sendFriendRequest(requesterId: number, addresseeId: number) {
    if (requesterId === addresseeId) return { ok: false, status: 'self' }
    if (await this.isBlockedEitherWay(requesterId, addresseeId)) return { ok: false, status: 'blocked' }
    for (const f of this.friendships.values()) {
      const samePair =
        (f.requesterId === requesterId && f.addresseeId === addresseeId) ||
        (f.requesterId === addresseeId && f.addresseeId === requesterId)
      if (samePair) {
        if (f.status === 'accepted') return { ok: true, status: 'already_friends' }
        if (f.requesterId === addresseeId && f.status === 'pending') {
          f.status = 'accepted'
          return { ok: true, status: 'accepted' }
        }
        return { ok: true, status: f.status }
      }
    }
    const id = this.nextId()
    this.friendships.set(id, { id, requesterId, addresseeId, status: 'pending' })
    return { ok: true, status: 'pending' }
  }

  async respondFriendRequest(friendshipId: number, responderId: number, accept: boolean) {
    const f = this.friendships.get(friendshipId)
    if (!f || f.addresseeId !== responderId || f.status !== 'pending') return false
    f.status = accept ? 'accepted' : 'declined'
    return true
  }

  async removeFriend(userA: number, userB: number) {
    for (const [id, f] of this.friendships.entries()) {
      if ((f.requesterId === userA && f.addresseeId === userB) || (f.requesterId === userB && f.addresseeId === userA)) {
        this.friendships.delete(id)
      }
    }
  }

  async listFriendsOverview(userId: number) {
    const friends: Array<{ userId: string; username: string; displayName: string; elo: number; status: string }> = []
    const incoming: Array<{ friendshipId: number; userId: string; username: string; displayName: string }> = []
    const outgoing: Array<{ friendshipId: number; userId: string; username: string; displayName: string }> = []
    for (const f of this.friendships.values()) {
      if (f.requesterId !== userId && f.addresseeId !== userId) continue
      const otherId = f.requesterId === userId ? f.addresseeId : f.requesterId
      const u = await this.getUserById(otherId)
      if (!u) continue
      if (f.status === 'accepted') {
        const r = await this.getOrCreateRating(otherId, 'rapid')
        friends.push({ userId: u.publicId, username: u.username, displayName: u.displayName, elo: r.elo, status: 'online' })
      } else if (f.status === 'pending') {
        if (f.addresseeId === userId) incoming.push({ friendshipId: f.id, userId: u.publicId, username: u.username, displayName: u.displayName })
        else outgoing.push({ friendshipId: f.id, userId: u.publicId, username: u.username, displayName: u.displayName })
      }
    }
    return { friends, incoming, outgoing }
  }

  async areFriends(userA: number, userB: number) {
    for (const f of this.friendships.values()) {
      if (
        f.status === 'accepted' &&
        ((f.requesterId === userA && f.addresseeId === userB) || (f.requesterId === userB && f.addresseeId === userA))
      ) {
        return true
      }
    }
    return false
  }

  async blockUser(blockerId: number, blockedId: number, reason?: string) {
    await this.removeFriend(blockerId, blockedId)
    this.blocks.set(`${blockerId}:${blockedId}`, { blockerId, blockedId, reason: reason ?? null })
  }

  async unblockUser(blockerId: number, blockedId: number) {
    this.blocks.delete(`${blockerId}:${blockedId}`)
  }

  async listBlocked(blockerId: number) {
    const out: Array<{ userId: string; username: string; displayName: string; reason: string | null }> = []
    for (const b of this.blocks.values()) {
      if (b.blockerId !== blockerId) continue
      const u = await this.getUserById(b.blockedId)
      if (u) out.push({ userId: u.publicId, username: u.username, displayName: u.displayName, reason: b.reason })
    }
    return out
  }

  async isBlockedEitherWay(userA: number, userB: number) {
    return this.blocks.has(`${userA}:${userB}`) || this.blocks.has(`${userB}:${userA}`)
  }

  async createRoomInvitation(roomId: number, inviterId: number, inviteeId: number) {
    const id = this.nextId()
    this.invites.set(id, { id, roomId, inviterId, inviteeId, status: 'pending', createdAt: new Date() })
    return id
  }

  async respondRoomInvitation(inviteId: number, inviteeId: number, accept: boolean) {
    const inv = this.invites.get(inviteId)
    if (!inv || inv.inviteeId !== inviteeId || inv.status !== 'pending') return null
    inv.status = accept ? 'accepted' : 'declined'
    const room = this.rooms.get(inv.roomId)
    if (!room) return null
    return { roomCode: room.roomCode, inviterId: inv.inviterId }
  }

  async listInvitations(inviteeId: number) {
    const out: Array<{ id: number; roomCode: string; inviterDisplayName: string; inviterUserId: string; preset: string; rated: boolean; createdAt: string }> = []
    for (const inv of this.invites.values()) {
      if (inv.inviteeId !== inviteeId || inv.status !== 'pending') continue
      const room = this.rooms.get(inv.roomId)
      const inviter = await this.getUserById(inv.inviterId)
      if (!room || room.status !== 'waiting' || !inviter) continue
      out.push({
        id: inv.id,
        roomCode: room.roomCode,
        inviterDisplayName: inviter.displayName,
        inviterUserId: inviter.publicId,
        preset: `${Math.round(room.timeControlBaseMs / 60_000)}+${Math.round(room.timeControlIncMs / 1000)}`,
        rated: room.isRated,
        createdAt: inv.createdAt.toISOString(),
      })
    }
    return out
  }

  async logAuditEvent(opts: {
    actorUserId?: number | null
    targetUserId?: number | null
    matchId?: number | null
    eventCategory: 'report' | 'moderation' | 'auth_security' | 'match_admin' | 'rating_adjust'
    eventAction: string
    payload: Record<string, unknown>
  }) {
    this.auditLogs.push({ ...opts, createdAt: new Date() })
  }

  async listLeaderboard(pool: RatingPool, limit = 50) {
    const out: Array<{ userId: string; username: string; displayName: string; elo: number; rd: number; gamesPlayed: number; wins: number; provisional: boolean }> = []
    for (const r of this.ratings.values()) {
      if (r.ratingPool !== pool) continue
      const u = this.users.get(r.userId)
      if (!u || u.status === 'deleted') continue
      out.push({
        userId: u.publicId,
        username: u.username,
        displayName: u.displayName,
        elo: r.elo,
        rd: r.rd,
        gamesPlayed: r.gamesPlayed,
        wins: r.wins,
        provisional: r.provisional,
      })
    }
    return out.sort((a, b) => Number(a.provisional) - Number(b.provisional) || b.elo - a.elo).slice(0, limit)
  }

  async upsertPushToken(opts: {
    userId: number
    provider: 'fcm' | 'apns' | 'webpush'
    platform: SessionPlatform
    deviceId: string
    tokenOrEndpoint: string
    webpushP256dh?: string
    webpushAuth?: string
  }) {
    const hash = createHash('sha256').update(opts.tokenOrEndpoint, 'utf8').digest('hex')
    this.pushTokens.set(hash, { ...opts, tokenHashHex: hash, updatedAt: new Date() })
  }

  async createReport(opts: {
    reporterUserId: number
    reportedUserId: number
    matchId: number | null
    category: 'cheating' | 'harassment' | 'stalling' | 'sandbagging' | 'inappropriate_name' | 'bug_abuse' | 'other'
    description?: string
  }) {
    this.reports.push({ ...opts, createdAt: new Date() })
  }

  async recordFairPlayCase(opts: {
    userId: number
    triggerSource: 'timing_anomaly' | 'sandbagging_detector' | 'win_trade_cluster' | 'player_reports'
    suspicionScore: number
    evidence: Record<string, unknown>
  }) {
    this.fairPlayCases.push({ ...opts, createdAt: new Date() })
  }

  async close() {
    // nothing to close
  }
}

export class MySqlRepository implements Repository {
  private readonly pool: Pool
  private readonly db: MySql2Database<typeof schema>

  constructor(databaseUrl: string) {
    this.pool = mysql.createPool({
      uri: databaseUrl,
      timezone: 'Z',
      supportBigNumbers: true,
      bigNumberStrings: false,
      namedPlaceholders: false,
      connectionLimit: 15,
    })
    this.db = drizzle(this.pool, { schema, mode: 'default' })
  }

  async createGuestUser(displayName?: string): Promise<{ user: UserRecord; identity: IdentityRecord }> {
    const publicId = generateUuid()
    const suffix = Math.random().toString(36).slice(2, 8)
    const username = `guest_${Date.now().toString(36)}_${suffix}`.slice(0, 32)
    const cleanDisplay = displayName?.trim().slice(0, 64) || `Guest_${suffix}`

    return this.db.transaction(async tx => {
      const [userRes] = await tx.insert(schema.users).values({
        publicId,
        username,
        displayName: cleanDisplay,
        accountType: 'guest',
      })
      const userId = Number(userRes.insertId)
      const [idRes] = await tx.insert(schema.userIdentities).values({
        userId,
        provider: 'guest',
        providerSubject: `guest:${publicId}`,
      })
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, userId))
      return {
        user: {
          id: row.id,
          publicId: row.publicId,
          username: row.username,
          displayName: row.displayName,
          accountType: row.accountType,
          role: row.role,
          status: row.status,
          tokenVersion: row.tokenVersion,
          colorBalance: row.colorBalance,
          preferredLocale: row.preferredLocale,
          createdAt: row.createdAt,
        },
        identity: {
          id: Number(idRes.insertId),
          userId,
          provider: 'guest',
          providerSubject: `guest:${publicId}`,
          email: null,
          passwordHash: null,
        },
      }
    })
  }

  async registerUser(opts: { username: string; displayName: string; email: string; passwordHash: string }) {
    const normEmail = opts.email.trim().toLowerCase()
    const publicId = generateUuid()
    try {
      return await this.db.transaction(async tx => {
        const [uRes] = await tx.insert(schema.users).values({
          publicId,
          username: opts.username,
          displayName: opts.displayName,
          accountType: 'registered',
        })
        const userId = Number(uRes.insertId)
        const [iRes] = await tx.insert(schema.userIdentities).values({
          userId,
          provider: 'email',
          providerSubject: normEmail,
          email: normEmail,
          passwordHash: opts.passwordHash,
        })
        const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, userId))
        return {
          user: {
            id: row.id,
            publicId: row.publicId,
            username: row.username,
            displayName: row.displayName,
            accountType: row.accountType,
            role: row.role,
            status: row.status,
            tokenVersion: row.tokenVersion,
            colorBalance: row.colorBalance,
            preferredLocale: row.preferredLocale,
            createdAt: row.createdAt,
          },
          identity: {
            id: Number(iRes.insertId),
            userId,
            provider: 'email' as const,
            providerSubject: normEmail,
            email: normEmail,
            passwordHash: opts.passwordHash,
          },
        }
      })
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        throw new Error('ACCOUNT_ALREADY_EXISTS')
      }
      throw err
    }
  }

  async findIdentityByEmailOrUsername(emailOrUsername: string) {
    const needle = emailOrUsername.trim().toLowerCase()
    const [byEmail] = await this.db
      .select()
      .from(schema.userIdentities)
      .where(and(eq(schema.userIdentities.provider, 'email'), eq(schema.userIdentities.providerSubject, needle)))
    if (byEmail) {
      const user = await this.getUserById(byEmail.userId)
      if (!user) return null
      return {
        user,
        identity: {
          id: byEmail.id,
          userId: byEmail.userId,
          provider: byEmail.provider,
          providerSubject: byEmail.providerSubject,
          email: byEmail.email,
          passwordHash: byEmail.passwordHash,
        },
      }
    }
    const [uRow] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.usernameNormalized, needle))
    if (!uRow || uRow.status === 'deleted') return null
    const [idRow] = await this.db
      .select()
      .from(schema.userIdentities)
      .where(and(eq(schema.userIdentities.userId, uRow.id), eq(schema.userIdentities.provider, 'email')))
    if (!idRow) return null
    return {
      user: {
        id: uRow.id,
        publicId: uRow.publicId,
        username: uRow.username,
        displayName: uRow.displayName,
        accountType: uRow.accountType,
        role: uRow.role,
        status: uRow.status,
        tokenVersion: uRow.tokenVersion,
        colorBalance: uRow.colorBalance,
        preferredLocale: uRow.preferredLocale,
        createdAt: uRow.createdAt,
      },
      identity: {
        id: idRow.id,
        userId: idRow.userId,
        provider: idRow.provider,
        providerSubject: idRow.providerSubject,
        email: idRow.email,
        passwordHash: idRow.passwordHash,
      },
    }
  }

  async upgradeGuestUser(opts: { userId: number; username: string; email: string; passwordHash: string }): Promise<UserRecord> {
    const normEmail = opts.email.trim().toLowerCase()
    try {
      await this.db.transaction(async tx => {
        await tx
          .update(schema.users)
          .set({
            username: opts.username,
            displayName: opts.username,
            accountType: 'registered',
          })
          .where(eq(schema.users.id, opts.userId))
        await tx.insert(schema.userIdentities).values({
          userId: opts.userId,
          provider: 'email',
          providerSubject: normEmail,
          email: normEmail,
          passwordHash: opts.passwordHash,
        })
      })
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'ER_DUP_ENTRY') {
        throw new Error('ACCOUNT_ALREADY_EXISTS')
      }
      throw err
    }
    return (await this.getUserById(opts.userId))!
  }

  async getUserById(userId: number) {
    const [row] = await this.db.select().from(schema.users).where(eq(schema.users.id, userId))
    if (!row || row.status === 'deleted') return null
    return {
      id: row.id,
      publicId: row.publicId,
      username: row.username,
      displayName: row.displayName,
      accountType: row.accountType,
      role: row.role,
      status: row.status,
      tokenVersion: row.tokenVersion,
      colorBalance: row.colorBalance,
      preferredLocale: row.preferredLocale,
      createdAt: row.createdAt,
    }
  }

  async getUserByPublicId(publicId: string) {
    const [row] = await this.db.select().from(schema.users).where(eq(schema.users.publicId, publicId))
    if (!row || row.status === 'deleted') return null
    return {
      id: row.id,
      publicId: row.publicId,
      username: row.username,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      countryCode: row.countryCode,
      accountType: row.accountType,
      role: row.role,
      status: row.status,
      tokenVersion: row.tokenVersion,
      colorBalance: row.colorBalance,
      preferredLocale: row.preferredLocale,
      createdAt: row.createdAt,
    }
  }

  async getUserByUsername(username: string) {
    const [row] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.usernameNormalized, username.trim().toLowerCase()))
    if (!row || row.status === 'deleted') return null
    return {
      id: row.id,
      publicId: row.publicId,
      username: row.username,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      countryCode: row.countryCode,
      accountType: row.accountType,
      role: row.role,
      status: row.status,
      tokenVersion: row.tokenVersion,
      colorBalance: row.colorBalance,
      preferredLocale: row.preferredLocale,
      createdAt: row.createdAt,
    }
  }

  async updateUserProfile(
    userId: number,
    opts: { displayName?: string; avatarUrl?: string | null; countryCode?: string | null; preferredLocale?: string },
  ) {
    const patch: Record<string, unknown> = {}
    if (opts.displayName !== undefined) patch.displayName = opts.displayName
    if (opts.avatarUrl !== undefined) patch.avatarUrl = opts.avatarUrl
    if (opts.countryCode !== undefined) patch.countryCode = opts.countryCode
    if (opts.preferredLocale !== undefined) patch.preferredLocale = opts.preferredLocale
    if (Object.keys(patch).length > 0) {
      await this.db.update(schema.users).set(patch).where(eq(schema.users.id, userId))
    }
    return this.getUserById(userId)
  }

  async softDeleteUser(userId: number) {
    await this.db
      .update(schema.users)
      .set({
        status: 'deleted',
        username: `deleted_${userId}_${Date.now().toString(36)}`,
        displayName: 'Deleted Player',
        deletedAt: new Date(),
      })
      .where(eq(schema.users.id, userId))
    await this.revokeAllUserSessions(userId, 'account_deleted')
  }

  async createSession(opts: {
    userId: number
    identityId: number
    tokenFamilyId: string
    refreshTokenHash: Buffer
    platform: SessionPlatform
    deviceId: string
    expiresAt: Date
  }) {
    const [res] = await this.db.insert(schema.userSessions).values({
      userId: opts.userId,
      identityId: opts.identityId,
      tokenFamilyId: opts.tokenFamilyId,
      refreshTokenHash: opts.refreshTokenHash,
      platform: opts.platform,
      deviceId: opts.deviceId,
      expiresAt: opts.expiresAt,
    })
    return {
      id: Number(res.insertId),
      userId: opts.userId,
      identityId: opts.identityId,
      tokenFamilyId: opts.tokenFamilyId,
      refreshTokenHashHex: opts.refreshTokenHash.toString('hex'),
      platform: opts.platform,
      deviceId: opts.deviceId,
      expiresAt: opts.expiresAt,
      revokedAt: null,
      revokeReason: null,
    }
  }

  async rotateRefreshSession(opts: { oldTokenHash: Buffer; newTokenHash: Buffer; expiresAt: Date }) {
    return this.db.transaction(async tx => {
      const [row] = await tx
        .select()
        .from(schema.userSessions)
        .where(eq(schema.userSessions.refreshTokenHash, opts.oldTokenHash))
        .for('update')
      if (!row) return null
      if (row.revokedAt) {
        await tx
          .update(schema.userSessions)
          .set({ revokedAt: new Date(), revokeReason: 'refresh_reuse_detected' })
          .where(and(eq(schema.userSessions.tokenFamilyId, row.tokenFamilyId), isNull(schema.userSessions.revokedAt)))
        return { reuseDetected: true as const, userId: row.userId }
      }
      if (row.expiresAt.getTime() < Date.now()) return null
      await tx
        .update(schema.userSessions)
        .set({ revokedAt: new Date(), revokeReason: 'rotated' })
        .where(eq(schema.userSessions.id, row.id))
      const [res] = await tx.insert(schema.userSessions).values({
        userId: row.userId,
        identityId: row.identityId,
        tokenFamilyId: row.tokenFamilyId,
        refreshTokenHash: opts.newTokenHash,
        platform: row.platform,
        deviceId: row.deviceId,
        expiresAt: opts.expiresAt,
      })
      const user = await this.getUserById(row.userId)
      if (!user) return null
      return {
        user,
        session: {
          id: Number(res.insertId),
          userId: row.userId,
          identityId: row.identityId,
          tokenFamilyId: row.tokenFamilyId,
          refreshTokenHashHex: opts.newTokenHash.toString('hex'),
          platform: row.platform,
          deviceId: row.deviceId,
          expiresAt: opts.expiresAt,
          revokedAt: null,
          revokeReason: null,
        },
      }
    })
  }

  async revokeSessionByHash(tokenHash: Buffer, reason: string) {
    await this.db
      .update(schema.userSessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(schema.userSessions.refreshTokenHash, tokenHash), isNull(schema.userSessions.revokedAt)))
  }

  async revokeAllUserSessions(userId: number, reason: string) {
    await this.db
      .update(schema.userSessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(schema.userSessions.userId, userId), isNull(schema.userSessions.revokedAt)))
  }

  async getOrCreateRating(userId: number, pool: RatingPool): Promise<RatingRecord> {
    await this.db
      .insert(schema.playerRatings)
      .values({ userId, ratingPool: pool, rulesetVersion: RULESET_VERSION })
      .onDuplicateKeyUpdate({ set: { userId } })
    const [row] = await this.db
      .select()
      .from(schema.playerRatings)
      .where(
        and(
          eq(schema.playerRatings.userId, userId),
          eq(schema.playerRatings.ratingPool, pool),
          eq(schema.playerRatings.rulesetVersion, RULESET_VERSION),
        ),
      )
    return {
      userId: row.userId,
      ratingPool: row.ratingPool,
      rulesetVersion: row.rulesetVersion,
      elo: row.elo,
      rd: Number(row.ratingDeviation),
      volatility: Number(row.volatility),
      peakElo: row.peakElo,
      gamesPlayed: row.gamesPlayed,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      winStreak: row.winStreak,
      provisional: Boolean(row.provisional),
    }
  }

  async getUserRatingsAllPools(userId: number) {
    const [bullet, blitz, rapid, classical] = await Promise.all([
      this.getOrCreateRating(userId, 'bullet'),
      this.getOrCreateRating(userId, 'blitz'),
      this.getOrCreateRating(userId, 'rapid'),
      this.getOrCreateRating(userId, 'classical'),
    ])
    return { bullet, blitz, rapid, classical }
  }

  async getRatingHistory(userId: number, pool: RatingPool, limit = 30) {
    const rows = await this.db
      .select()
      .from(schema.ratingHistory)
      .where(and(eq(schema.ratingHistory.userId, userId), eq(schema.ratingHistory.ratingPool, pool)))
      .orderBy(desc(schema.ratingHistory.createdAt))
      .limit(limit)
    return rows.map(r => ({
      matchId: r.matchId,
      eloBefore: r.eloBefore,
      eloAfter: r.eloAfter,
      eloDelta: r.eloDelta,
      createdAt: r.createdAt,
    }))
  }

  async getPlayerSummary(userId: number, pool: RatingPool, platform: PlatformKind): Promise<PlayerSummary> {
    const user = (await this.getUserById(userId))!
    const r = await this.getOrCreateRating(userId, pool)
    return {
      userId: user.publicId,
      username: user.username,
      displayName: user.displayName,
      accountType: user.accountType,
      platform,
      elo: r.elo,
      provisional: r.provisional,
    }
  }

  async createRoom(opts: {
    hostUserId: number
    hostPlatform?: PlatformKind
    visibility: 'public_lobby' | 'link_only' | 'friends_only' | 'password'
    passwordHash: string | null
    hostColorPref: 'white' | 'black' | 'random'
    ratingPool: RatingPool
    isRated: boolean
    allowSpectators: boolean
    timeControlBaseMs: number
    timeControlIncMs: number
  }): Promise<RoomRecord> {
    const publicId = generateUuid()
    const roomCode = generateRoomCode()
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    const [res] = await this.db.insert(schema.customRooms).values({
      publicId,
      roomCode,
      hostUserId: opts.hostUserId,
      visibility: opts.visibility,
      passwordHash: opts.passwordHash,
      hostColorPref: opts.hostColorPref,
      ratingPool: opts.ratingPool,
      isRated: opts.isRated ? 1 : 0,
      allowSpectators: opts.allowSpectators ? 1 : 0,
      timeControlBaseMs: opts.timeControlBaseMs,
      timeControlIncMs: opts.timeControlIncMs,
      rulesetVersion: RULESET_VERSION,
      status: 'waiting',
      expiresAt,
    })
    return {
      id: Number(res.insertId),
      publicId,
      roomCode,
      hostUserId: opts.hostUserId,
      hostPlatform: opts.hostPlatform ?? 'web',
      guestUserId: null,
      visibility: opts.visibility,
      passwordHash: opts.passwordHash,
      hostColorPref: opts.hostColorPref,
      ratingPool: opts.ratingPool,
      isRated: opts.isRated,
      allowSpectators: opts.allowSpectators,
      timeControlBaseMs: opts.timeControlBaseMs,
      timeControlIncMs: opts.timeControlIncMs,
      rulesetVersion: RULESET_VERSION,
      status: 'waiting',
      matchPublicId: null,
      expiresAt,
      createdAt: new Date(),
    }
  }

  async getRoomByCode(roomCode: string) {
    const [row] = await this.db
      .select()
      .from(schema.customRooms)
      .where(eq(schema.customRooms.roomCode, roomCode))
      .orderBy(desc(schema.customRooms.id))
      .limit(1)
    if (!row) return null
    let matchPublicId: string | null = null
    if (row.matchId) {
      const [m] = await this.db.select({ publicId: schema.matches.publicId }).from(schema.matches).where(eq(schema.matches.id, row.matchId))
      matchPublicId = m?.publicId ?? null
    }
    const [latestSess] = await this.db
      .select({ platform: schema.userSessions.platform })
      .from(schema.userSessions)
      .where(eq(schema.userSessions.userId, row.hostUserId))
      .orderBy(desc(schema.userSessions.id))
      .limit(1)
    return {
      id: row.id,
      publicId: row.publicId,
      roomCode: row.roomCode,
      hostUserId: row.hostUserId,
      hostPlatform: latestSess ? fromSessionPlatform(latestSess.platform) : ('web' as const),
      guestUserId: row.guestUserId,
      visibility: row.visibility,
      passwordHash: row.passwordHash,
      hostColorPref: row.hostColorPref,
      ratingPool: row.ratingPool,
      isRated: Boolean(row.isRated),
      allowSpectators: Boolean(row.allowSpectators),
      timeControlBaseMs: row.timeControlBaseMs,
      timeControlIncMs: row.timeControlIncMs,
      rulesetVersion: row.rulesetVersion,
      status: row.status,
      matchPublicId,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    }
  }

  async cancelRoom(roomCode: string, hostUserId: number): Promise<boolean> {
    const [res] = await this.db
      .update(schema.customRooms)
      .set({ status: 'cancelled' })
      .where(and(eq(schema.customRooms.roomCode, roomCode), eq(schema.customRooms.hostUserId, hostUserId), eq(schema.customRooms.status, 'waiting')))
    return res.affectedRows > 0
  }

  async listPublicRooms() {
    const now = new Date()
    const rows = await this.db
      .select({ room: schema.customRooms, hostDisplayName: schema.users.displayName })
      .from(schema.customRooms)
      .innerJoin(schema.users, eq(schema.users.id, schema.customRooms.hostUserId))
      .where(
        and(
          eq(schema.customRooms.status, 'waiting'),
          eq(schema.customRooms.visibility, 'public_lobby'),
          gt(schema.customRooms.expiresAt, now),
        ),
      )
      .orderBy(desc(schema.customRooms.createdAt))
      .limit(50)
    return rows.map(({ room, hostDisplayName }) => ({
      id: room.id,
      publicId: room.publicId,
      roomCode: room.roomCode,
      hostUserId: room.hostUserId,
      hostPlatform: 'web' as const,
      guestUserId: room.guestUserId,
      visibility: room.visibility,
      passwordHash: room.passwordHash,
      hostColorPref: room.hostColorPref,
      ratingPool: room.ratingPool,
      isRated: Boolean(room.isRated),
      allowSpectators: Boolean(room.allowSpectators),
      timeControlBaseMs: room.timeControlBaseMs,
      timeControlIncMs: room.timeControlIncMs,
      rulesetVersion: room.rulesetVersion,
      status: room.status,
      matchPublicId: null,
      expiresAt: room.expiresAt,
      createdAt: room.createdAt,
      hostDisplayName,
    }))
  }

  async createMatch(opts: {
    publicId: string
    sourceKind: 'matchmaking' | 'custom_room' | 'friend_challenge' | 'rematch'
    customRoomId: number | null
    whiteUserId: number
    blackUserId: number
    whitePlatform: SessionPlatform
    blackPlatform: SessionPlatform
    ratingPool: RatingPool
    isRated: boolean
    allowSpectators: boolean
    timeControl: TimeControl
    initialStateHashHex: string
    initialCoreState: Omit<GameState, 'moveHistory' | 'repetitionHistory'>
  }) {
    const wr = await this.getOrCreateRating(opts.whiteUserId, opts.ratingPool)
    const br = await this.getOrCreateRating(opts.blackUserId, opts.ratingPool)
    const initBuf = Buffer.from(opts.initialStateHashHex, 'hex')
    const [res] = await this.db.insert(schema.matches).values({
      publicId: opts.publicId,
      rulesetVersion: RULESET_VERSION,
      sourceKind: opts.sourceKind,
      customRoomId: opts.customRoomId,
      whiteUserId: opts.whiteUserId,
      blackUserId: opts.blackUserId,
      whitePlatform: opts.whitePlatform,
      blackPlatform: opts.blackPlatform,
      ratingPool: opts.ratingPool,
      isRated: opts.isRated ? 1 : 0,
      allowSpectators: opts.allowSpectators ? 1 : 0,
      timeControlType: 'fischer',
      timeControlBaseMs: opts.timeControl.initialMs,
      timeControlIncMs: opts.timeControl.incrementMs,
      whiteTimeRemainingMs: opts.timeControl.initialMs,
      blackTimeRemainingMs: opts.timeControl.initialMs,
      whiteEloBefore: wr.elo,
      blackEloBefore: br.elo,
      status: 'in_progress',
      initialStateHash: initBuf,
    })
    const matchId = Number(res.insertId)
    await this.db.insert(schema.matchSnapshots).values({
      matchId,
      plyIndex: 0,
      rulesetVersion: RULESET_VERSION,
      positionHash: initBuf,
      coreStateJson: opts.initialCoreState,
      repetitionCountsJson: {},
      whiteClockMs: opts.timeControl.initialMs,
      blackClockMs: opts.timeControl.initialMs,
      isFinal: 0,
    })
    return {
      id: matchId,
      publicId: opts.publicId,
      rulesetVersion: RULESET_VERSION,
      sourceKind: opts.sourceKind,
      customRoomId: opts.customRoomId,
      whiteUserId: opts.whiteUserId,
      blackUserId: opts.blackUserId,
      whitePlatform: opts.whitePlatform,
      blackPlatform: opts.blackPlatform,
      ratingPool: opts.ratingPool,
      isRated: opts.isRated,
      allowSpectators: opts.allowSpectators,
      timeControl: opts.timeControl,
      whiteTimeRemainingMs: opts.timeControl.initialMs,
      blackTimeRemainingMs: opts.timeControl.initialMs,
      whiteEloBefore: wr.elo,
      whiteEloAfter: null,
      blackEloBefore: br.elo,
      blackEloAfter: null,
      status: 'in_progress' as const,
      result: null,
      terminationReason: null,
      winnerUserId: null,
      totalPlies: 0,
      initialStateHashHex: opts.initialStateHashHex,
      finalStateHashHex: null,
      startedAt: new Date(),
      endedAt: null,
    }
  }

  async markRoomMatched(roomId: number, guestUserId: number, matchId: number) {
    const [res] = await this.db
      .update(schema.customRooms)
      .set({ status: 'matched', guestUserId, matchId })
      .where(and(eq(schema.customRooms.id, roomId), eq(schema.customRooms.status, 'waiting')))
    return res.affectedRows > 0
  }

  async recordMove(input: PersistedMoveInput) {
    const fromSq = input.turn.from ? `${String.fromCharCode(65 + input.turn.from.file)}${input.turn.from.rank + 1}` : null
    const toSq = `${String.fromCharCode(65 + input.turn.to.file)}${input.turn.to.rank + 1}`
    const actorId = input.action.kind === 'resurrect'
      ? input.action.necromancerId
      : input.action.kind === 'castle'
        ? `${input.turn.color}-king`
        : input.action.pieceId

    await this.db.insert(schema.matchMoves).values({
      matchId: input.matchId,
      plyIndex: input.plyIndex,
      fullMoveNumber: input.turn.fullMoveNumber,
      color: input.turn.color,
      actorPieceId: actorId.slice(0, 16),
      actorPieceType: input.turn.pieceType,
      actionKind: input.action.kind,
      actionPayload: input.action,
      fromSquare: fromSq,
      toSquare: toSq,
      notation: input.notation.slice(0, 48),
      capturedIds: input.turn.capturedIds,
      fireEvents: input.turn.fire,
      description: input.turn.description.slice(0, 255),
      positionHash: Buffer.from(input.positionHashHex, 'hex'),
      whiteClockMs: input.whiteClockMs,
      blackClockMs: input.blackClockMs,
      thinkTimeMs: input.thinkTimeMs,
      playedAt: input.playedAt,
    })
  }

  async recordSnapshot(input: PersistedSnapshotInput) {
    await this.db
      .insert(schema.matchSnapshots)
      .values({
        matchId: input.matchId,
        plyIndex: input.plyIndex,
        rulesetVersion: RULESET_VERSION,
        positionHash: Buffer.from(input.positionHashHex, 'hex'),
        coreStateJson: input.coreState,
        repetitionCountsJson: input.repetitionCounts,
        whiteClockMs: input.whiteClockMs,
        blackClockMs: input.blackClockMs,
        isFinal: input.isFinal ? 1 : 0,
      })
      .onDuplicateKeyUpdate({ set: { isFinal: input.isFinal ? 1 : 0 } })
  }

  async settleMatch(input: SettleMatchInput): Promise<MatchRecord | null> {
    const lowId = Math.min(input.whiteUserId, input.blackUserId)
    const highId = Math.max(input.whiteUserId, input.blackUserId)
    const cols = terminationToColumns(input.termination, input.whiteUserId, input.blackUserId)

    await this.db.transaction(async tx => {
      const [mRow] = await tx
        .select()
        .from(schema.matches)
        .where(eq(schema.matches.id, input.matchId))
        .for('update')
      if (!mRow || mRow.status !== 'in_progress') return

      // Deadlock-free canonical lock order: users(low->high) then player_ratings(low->high)
      await tx.select().from(schema.users).where(inArray(schema.users.id, [lowId, highId])).orderBy(asc(schema.users.id)).for('update')
      const ratingRows = await tx
        .select()
        .from(schema.playerRatings)
        .where(
          and(
            inArray(schema.playerRatings.userId, [lowId, highId]),
            eq(schema.playerRatings.ratingPool, input.ratingPool),
            eq(schema.playerRatings.rulesetVersion, RULESET_VERSION),
          ),
        )
        .orderBy(asc(schema.playerRatings.userId))
        .for('update')

      let whiteAfterElo = mRow.whiteEloBefore
      let blackAfterElo = mRow.blackEloBefore

      if (input.isRated && (cols.result === 'white_win' || cols.result === 'black_win' || cols.result === 'draw')) {
        const rw = ratingRows.find(r => r.userId === input.whiteUserId)
        const rb = ratingRows.find(r => r.userId === input.blackUserId)
        if (rw && rb) {
          const settled = settleHeadToHeadGlicko2(
            { elo: rw.elo, rd: Number(rw.ratingDeviation), volatility: Number(rw.volatility) },
            { elo: rb.elo, rd: Number(rb.ratingDeviation), volatility: Number(rb.volatility) },
            cols.result,
          )
          whiteAfterElo = settled.white.elo
          blackAfterElo = settled.black.elo

          await tx.update(schema.playerRatings).set({
            elo: settled.white.elo,
            ratingDeviation: settled.white.rd.toFixed(2),
            volatility: settled.white.volatility.toFixed(6),
            peakElo: Math.max(rw.peakElo, settled.white.elo),
            gamesPlayed: rw.gamesPlayed + 1,
            wins: rw.wins + (cols.result === 'white_win' ? 1 : 0),
            losses: rw.losses + (cols.result === 'black_win' ? 1 : 0),
            draws: rw.draws + (cols.result === 'draw' ? 1 : 0),
            winStreak: cols.result === 'white_win' ? rw.winStreak + 1 : 0,
            lastMatchAt: new Date(),
          }).where(eq(schema.playerRatings.id, rw.id))

          await tx.update(schema.playerRatings).set({
            elo: settled.black.elo,
            ratingDeviation: settled.black.rd.toFixed(2),
            volatility: settled.black.volatility.toFixed(6),
            peakElo: Math.max(rb.peakElo, settled.black.elo),
            gamesPlayed: rb.gamesPlayed + 1,
            wins: rb.wins + (cols.result === 'black_win' ? 1 : 0),
            losses: rb.losses + (cols.result === 'white_win' ? 1 : 0),
            draws: rb.draws + (cols.result === 'draw' ? 1 : 0),
            winStreak: cols.result === 'black_win' ? rb.winStreak + 1 : 0,
            lastMatchAt: new Date(),
          }).where(eq(schema.playerRatings.id, rb.id))

          await tx.insert(schema.ratingHistory).values([
            {
              userId: input.whiteUserId,
              matchId: input.matchId,
              ratingPool: input.ratingPool,
              rulesetVersion: RULESET_VERSION,
              eloBefore: rw.elo,
              eloAfter: settled.white.elo,
              eloDelta: settled.white.elo - rw.elo,
              rdBefore: rw.ratingDeviation,
              rdAfter: settled.white.rd.toFixed(2),
              volatilityAfter: settled.white.volatility.toFixed(6),
            },
            {
              userId: input.blackUserId,
              matchId: input.matchId,
              ratingPool: input.ratingPool,
              rulesetVersion: RULESET_VERSION,
              eloBefore: rb.elo,
              eloAfter: settled.black.elo,
              eloDelta: settled.black.elo - rb.elo,
              rdBefore: rb.ratingDeviation,
              rdAfter: settled.black.rd.toFixed(2),
              volatilityAfter: settled.black.volatility.toFixed(6),
            },
          ])
        }
      }

      await tx.update(schema.matches).set({
        status: cols.status,
        result: cols.result,
        terminationReason: cols.terminationReason as typeof schema.matches.$inferInsert['terminationReason'],
        winnerUserId: cols.winnerUserId,
        totalPlies: input.totalPlies,
        whiteTimeRemainingMs: input.whiteClockMs,
        blackTimeRemainingMs: input.blackClockMs,
        whiteEloAfter: whiteAfterElo,
        blackEloAfter: blackAfterElo,
        finalStateHash: Buffer.from(input.finalStateHashHex, 'hex'),
        endedAt: new Date(),
      }).where(eq(schema.matches.id, input.matchId))
    })

    const updated = await this.db.select().from(schema.matches).where(eq(schema.matches.id, input.matchId))
    return updated[0] ? this.mapMatchRow(updated[0]) : null
  }

  private mapMatchRow(row: typeof schema.matches.$inferSelect): MatchRecord {
    const pool = classifyRatingPool(row.timeControlBaseMs, row.timeControlIncMs)
    return {
      id: row.id,
      publicId: row.publicId,
      rulesetVersion: row.rulesetVersion,
      sourceKind: row.sourceKind,
      customRoomId: row.customRoomId,
      whiteUserId: row.whiteUserId,
      blackUserId: row.blackUserId,
      whitePlatform: row.whitePlatform,
      blackPlatform: row.blackPlatform,
      ratingPool: row.ratingPool ?? pool,
      isRated: Boolean(row.isRated),
      allowSpectators: Boolean(row.allowSpectators),
      timeControl: {
        preset: 'custom',
        initialMs: row.timeControlBaseMs,
        incrementMs: row.timeControlIncMs,
        firstMoveAbortMs: 30_000,
        disconnectGraceMs: 45_000,
      },
      whiteTimeRemainingMs: row.whiteTimeRemainingMs,
      blackTimeRemainingMs: row.blackTimeRemainingMs,
      whiteEloBefore: row.whiteEloBefore,
      whiteEloAfter: row.whiteEloAfter,
      blackEloBefore: row.blackEloBefore,
      blackEloAfter: row.blackEloAfter,
      status: row.status,
      result: row.result,
      terminationReason: row.terminationReason,
      winnerUserId: row.winnerUserId,
      totalPlies: row.totalPlies,
      initialStateHashHex: Buffer.from(row.initialStateHash).toString('hex'),
      finalStateHashHex: row.finalStateHash ? Buffer.from(row.finalStateHash).toString('hex') : null,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
    }
  }

  async getMatchByPublicId(publicId: string) {
    const [row] = await this.db.select().from(schema.matches).where(eq(schema.matches.publicId, publicId))
    return row ? this.mapMatchRow(row) : null
  }

  async getMatchMoves(matchId: number) {
    const rows = await this.db
      .select()
      .from(schema.matchMoves)
      .where(eq(schema.matchMoves.matchId, matchId))
      .orderBy(asc(schema.matchMoves.plyIndex))
    return rows.map(r => ({
      plyIndex: r.plyIndex,
      action: r.actionPayload,
      whiteClockMs: r.whiteClockMs,
      blackClockMs: r.blackClockMs,
      notation: r.notation,
      positionHashHex: Buffer.from(r.positionHash).toString('hex'),
    }))
  }

  async listUserMatches(userId: number, limit = 30, offset = 0) {
    const rows = await this.db
      .select()
      .from(schema.matches)
      .where(or(eq(schema.matches.whiteUserId, userId), eq(schema.matches.blackUserId, userId)))
      .orderBy(desc(schema.matches.startedAt))
      .limit(limit)
      .offset(offset)
    return rows.map(r => this.mapMatchRow(r))
  }

  async listUserMatchesEnriched(userId: number, limit = 20, offset = 0) {
    const rows = await this.listUserMatches(userId, limit + 1, offset)
    const hasMore = rows.length > limit
    const page = rows.slice(0, limit)
    const oppIds = [...new Set(page.map(m => (m.whiteUserId === userId ? m.blackUserId : m.whiteUserId)))]
    const oppMap = new Map<number, UserRecord>()
    if (oppIds.length > 0) {
      const oppRows = await this.db.select().from(schema.users).where(inArray(schema.users.id, oppIds))
      for (const u of oppRows) {
        oppMap.set(u.id, {
          id: u.id,
          publicId: u.publicId,
          username: u.username,
          displayName: u.displayName,
          avatarUrl: u.avatarUrl,
          countryCode: u.countryCode,
          accountType: u.accountType,
          role: u.role,
          status: u.status,
          tokenVersion: u.tokenVersion,
          colorBalance: u.colorBalance,
          preferredLocale: u.preferredLocale,
          createdAt: u.createdAt,
        })
      }
    }
    return {
      matches: page.map(m => {
        const isWhite = m.whiteUserId === userId
        const opp = oppMap.get(isWhite ? m.blackUserId : m.whiteUserId)
        const before = isWhite ? m.whiteEloBefore : m.blackEloBefore
        const after = isWhite ? m.whiteEloAfter : m.blackEloAfter
        return {
          matchId: m.publicId,
          status: m.status,
          result: m.result,
          terminationReason: m.terminationReason,
          rated: m.isRated,
          ratingPool: m.ratingPool,
          totalPlies: m.totalPlies,
          myColor: isWhite ? ('white' as const) : ('black' as const),
          opponent: {
            userId: opp?.publicId ?? '',
            username: opp?.username ?? 'player',
            displayName: opp?.displayName ?? 'Opponent',
          },
          eloDelta: before != null && after != null ? after - before : null,
          startedAt: m.startedAt.toISOString(),
          endedAt: m.endedAt ? m.endedAt.toISOString() : null,
        }
      }),
      hasMore,
    }
  }

  async listRecoverableMatches(): Promise<RecoverableMatchRecord[]> {
    const activeRows = await this.db.select().from(schema.matches).where(eq(schema.matches.status, 'in_progress'))
    const out: RecoverableMatchRecord[] = []
    for (const r of activeRows) {
      const m = this.mapMatchRow(r)
      const [snap] = await this.db
        .select()
        .from(schema.matchSnapshots)
        .where(eq(schema.matchSnapshots.matchId, r.id))
        .orderBy(desc(schema.matchSnapshots.plyIndex))
        .limit(1)
      if (!snap) continue
      const moves = await this.getMatchMoves(r.id)
      const whitePlayer = await this.getPlayerSummary(m.whiteUserId, m.ratingPool, fromSessionPlatform(m.whitePlatform))
      const blackPlayer = await this.getPlayerSummary(m.blackUserId, m.ratingPool, fromSessionPlatform(m.blackPlatform))
      out.push({
        match: m,
        roomCode: null,
        whitePlayer,
        blackPlayer,
        coreState: snap.coreStateJson,
        moves: moves.map(mv => ({ plyIndex: mv.plyIndex, action: mv.action, whiteClockMs: mv.whiteClockMs, blackClockMs: mv.blackClockMs })),
        whiteClockMs: r.whiteTimeRemainingMs,
        blackClockMs: r.blackTimeRemainingMs,
      })
    }
    return out
  }

  async sendFriendRequest(requesterId: number, addresseeId: number) {
    if (requesterId === addresseeId) return { ok: false, status: 'self' }
    if (await this.isBlockedEitherWay(requesterId, addresseeId)) return { ok: false, status: 'blocked' }
    const low = Math.min(requesterId, addresseeId)
    const high = Math.max(requesterId, addresseeId)
    const [existing] = await this.db
      .select()
      .from(schema.friendships)
      .where(and(eq(schema.friendships.userLowId, low), eq(schema.friendships.userHighId, high)))
    if (existing) {
      if (existing.status === 'accepted') return { ok: true, status: 'already_friends' }
      if (existing.requesterId === addresseeId && existing.status === 'pending') {
        await this.db.update(schema.friendships).set({ status: 'accepted', actionUserId: requesterId }).where(eq(schema.friendships.id, existing.id))
        return { ok: true, status: 'accepted' }
      }
      return { ok: true, status: existing.status }
    }
    await this.db.insert(schema.friendships).values({
      requesterId,
      addresseeId,
      status: 'pending',
      actionUserId: requesterId,
    })
    return { ok: true, status: 'pending' }
  }

  async respondFriendRequest(friendshipId: number, responderId: number, accept: boolean) {
    const [res] = await this.db
      .update(schema.friendships)
      .set({ status: accept ? 'accepted' : 'declined', actionUserId: responderId })
      .where(and(eq(schema.friendships.id, friendshipId), eq(schema.friendships.addresseeId, responderId), eq(schema.friendships.status, 'pending')))
    return res.affectedRows > 0
  }

  async removeFriend(userA: number, userB: number) {
    const low = Math.min(userA, userB)
    const high = Math.max(userA, userB)
    await this.db.delete(schema.friendships).where(and(eq(schema.friendships.userLowId, low), eq(schema.friendships.userHighId, high)))
  }

  async listFriendsOverview(userId: number) {
    const rows = await this.db
      .select()
      .from(schema.friendships)
      .where(or(eq(schema.friendships.requesterId, userId), eq(schema.friendships.addresseeId, userId)))
    const friends: Array<{ userId: string; username: string; displayName: string; elo: number; status: string }> = []
    const incoming: Array<{ friendshipId: number; userId: string; username: string; displayName: string }> = []
    const outgoing: Array<{ friendshipId: number; userId: string; username: string; displayName: string }> = []
    for (const f of rows) {
      const otherId = f.requesterId === userId ? f.addresseeId : f.requesterId
      const u = await this.getUserById(otherId)
      if (!u) continue
      if (f.status === 'accepted') {
        const r = await this.getOrCreateRating(otherId, 'rapid')
        friends.push({ userId: u.publicId, username: u.username, displayName: u.displayName, elo: r.elo, status: 'online' })
      } else if (f.status === 'pending') {
        if (f.addresseeId === userId) incoming.push({ friendshipId: f.id, userId: u.publicId, username: u.username, displayName: u.displayName })
        else outgoing.push({ friendshipId: f.id, userId: u.publicId, username: u.username, displayName: u.displayName })
      }
    }
    return { friends, incoming, outgoing }
  }

  async areFriends(userA: number, userB: number) {
    const low = Math.min(userA, userB)
    const high = Math.max(userA, userB)
    const [row] = await this.db
      .select()
      .from(schema.friendships)
      .where(and(eq(schema.friendships.userLowId, low), eq(schema.friendships.userHighId, high), eq(schema.friendships.status, 'accepted')))
    return Boolean(row)
  }

  async blockUser(blockerId: number, blockedId: number, reason?: string) {
    await this.removeFriend(blockerId, blockedId)
    await this.db
      .insert(schema.userBlocks)
      .values({ blockerId, blockedId, reason: reason ?? null })
      .onDuplicateKeyUpdate({ set: { reason: reason ?? null } })
  }

  async unblockUser(blockerId: number, blockedId: number) {
    await this.db.delete(schema.userBlocks).where(and(eq(schema.userBlocks.blockerId, blockerId), eq(schema.userBlocks.blockedId, blockedId)))
  }

  async listBlocked(blockerId: number) {
    const rows = await this.db
      .select({ reason: schema.userBlocks.reason, user: schema.users })
      .from(schema.userBlocks)
      .innerJoin(schema.users, eq(schema.users.id, schema.userBlocks.blockedId))
      .where(eq(schema.userBlocks.blockerId, blockerId))
    return rows.map(r => ({
      userId: r.user.publicId,
      username: r.user.username,
      displayName: r.user.displayName,
      reason: r.reason,
    }))
  }

  async isBlockedEitherWay(userA: number, userB: number) {
    const [row] = await this.db
      .select()
      .from(schema.userBlocks)
      .where(
        or(
          and(eq(schema.userBlocks.blockerId, userA), eq(schema.userBlocks.blockedId, userB)),
          and(eq(schema.userBlocks.blockerId, userB), eq(schema.userBlocks.blockedId, userA)),
        ),
      )
      .limit(1)
    return Boolean(row)
  }

  async createRoomInvitation(roomId: number, inviterId: number, inviteeId: number) {
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000)
    const [res] = await this.db
      .insert(schema.roomInvitations)
      .values({ roomId, inviterId, inviteeId, status: 'pending', expiresAt })
      .onDuplicateKeyUpdate({ set: { status: 'pending', expiresAt } })
    return Number(res.insertId)
  }

  async respondRoomInvitation(inviteId: number, inviteeId: number, accept: boolean) {
    const [inv] = await this.db
      .select()
      .from(schema.roomInvitations)
      .where(and(eq(schema.roomInvitations.id, inviteId), eq(schema.roomInvitations.inviteeId, inviteeId), eq(schema.roomInvitations.status, 'pending')))
    if (!inv) return null
    await this.db
      .update(schema.roomInvitations)
      .set({ status: accept ? 'accepted' : 'declined', respondedAt: new Date() })
      .where(eq(schema.roomInvitations.id, inviteId))
    const [room] = await this.db.select().from(schema.customRooms).where(eq(schema.customRooms.id, inv.roomId))
    if (!room) return null
    return { roomCode: room.roomCode, inviterId: inv.inviterId }
  }

  async listInvitations(inviteeId: number) {
    const rows = await this.db
      .select({ inv: schema.roomInvitations, room: schema.customRooms, inviter: schema.users })
      .from(schema.roomInvitations)
      .innerJoin(schema.customRooms, eq(schema.customRooms.id, schema.roomInvitations.roomId))
      .innerJoin(schema.users, eq(schema.users.id, schema.roomInvitations.inviterId))
      .where(and(eq(schema.roomInvitations.inviteeId, inviteeId), eq(schema.roomInvitations.status, 'pending'), eq(schema.customRooms.status, 'waiting')))
      .orderBy(desc(schema.roomInvitations.createdAt))
    return rows.map(r => ({
      id: r.inv.id,
      roomCode: r.room.roomCode,
      inviterDisplayName: r.inviter.displayName,
      inviterUserId: r.inviter.publicId,
      preset: `${Math.round(r.room.timeControlBaseMs / 60_000)}+${Math.round(r.room.timeControlIncMs / 1000)}`,
      rated: Boolean(r.room.isRated),
      createdAt: r.inv.createdAt.toISOString(),
    }))
  }

  async logAuditEvent(opts: {
    actorUserId?: number | null
    targetUserId?: number | null
    matchId?: number | null
    eventCategory: 'report' | 'moderation' | 'auth_security' | 'match_admin' | 'rating_adjust'
    eventAction: string
    payload: Record<string, unknown>
  }) {
    await this.db.insert(schema.reportsAuditLogs).values({
      actorUserId: opts.actorUserId ?? null,
      targetUserId: opts.targetUserId ?? null,
      matchId: opts.matchId ?? null,
      eventCategory: opts.eventCategory,
      eventAction: opts.eventAction,
      payloadJson: opts.payload,
    })
  }

  async listLeaderboard(pool: RatingPool, limit = 50) {
    const rows = await this.db
      .select({ rating: schema.playerRatings, user: schema.users })
      .from(schema.playerRatings)
      .innerJoin(schema.users, eq(schema.users.id, schema.playerRatings.userId))
      .where(and(eq(schema.playerRatings.ratingPool, pool), eq(schema.playerRatings.rulesetVersion, RULESET_VERSION)))
      .orderBy(asc(schema.playerRatings.provisional), desc(schema.playerRatings.elo))
      .limit(limit)
    return rows
      .filter(r => r.user.status !== 'deleted')
      .map(r => ({
        userId: r.user.publicId,
        username: r.user.username,
        displayName: r.user.displayName,
        elo: r.rating.elo,
        rd: Number(r.rating.ratingDeviation),
        gamesPlayed: r.rating.gamesPlayed,
        wins: r.rating.wins,
        provisional: Boolean(r.rating.provisional),
      }))
  }

  async upsertPushToken(opts: {
    userId: number
    provider: 'fcm' | 'apns' | 'webpush'
    platform: SessionPlatform
    deviceId: string
    tokenOrEndpoint: string
    webpushP256dh?: string
    webpushAuth?: string
  }) {
    const tokenHash = createHash('sha256').update(opts.tokenOrEndpoint, 'utf8').digest()
    await this.db
      .insert(schema.pushTokens)
      .values({
        userId: opts.userId,
        provider: opts.provider,
        platform: opts.platform,
        deviceId: opts.deviceId,
        tokenOrEndpoint: opts.tokenOrEndpoint,
        tokenHash,
        webpushP256dh: opts.webpushP256dh ?? null,
        webpushAuth: opts.webpushAuth ?? null,
        isActive: 1,
      })
      .onDuplicateKeyUpdate({
        set: { userId: opts.userId, isActive: 1, failureCount: 0 },
      })
  }

  async createReport(opts: {
    reporterUserId: number
    reportedUserId: number
    matchId: number | null
    category: 'cheating' | 'harassment' | 'stalling' | 'sandbagging' | 'inappropriate_name' | 'bug_abuse' | 'other'
    description?: string
  }) {
    await this.db.insert(schema.playerReports).values({
      reporterUserId: opts.reporterUserId,
      reportedUserId: opts.reportedUserId,
      matchId: opts.matchId,
      category: opts.category,
      description: opts.description?.slice(0, 1000) ?? null,
    })
  }

  async recordFairPlayCase(opts: {
    userId: number
    triggerSource: 'timing_anomaly' | 'sandbagging_detector' | 'win_trade_cluster' | 'player_reports'
    suspicionScore: number
    evidence: Record<string, unknown>
  }) {
    await this.db.insert(schema.fairPlayCases).values({
      userId: opts.userId,
      triggerSource: opts.triggerSource,
      suspicionScore: opts.suspicionScore.toFixed(2),
      evidenceJson: opts.evidence,
    })
  }

  async close() {
    await this.pool.end()
  }
}

export function createRepository(databaseUrl = process.env.DATABASE_URL): Repository {
  if (databaseUrl && databaseUrl.trim().length > 0) {
    return new MySqlRepository(databaseUrl)
  }
  return new InMemoryRepository()
}
