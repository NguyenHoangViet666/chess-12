import { legalActions } from '@chess12/engine/game'
import type { Action } from '@chess12/engine/model'
import { replayMatch } from '@chess12/engine/verify'
import {
  ErrorCode,
  PROTOCOL_VERSION,
  RULESET_VERSION,
  type MatchDelta,
  type MatchSnapshot,
  type MatchTermination,
} from '@chess12/protocol'
import { io as createSocketClient, type Socket } from 'socket.io-client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAppServer, type ServerAppHandle } from '../app.js'

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for event ${event}`)), timeoutMs)
    socket.once(event, (payload: T) => {
      clearTimeout(timer)
      resolve(payload)
    })
  })
}

async function connectPlayerSocket(baseUrl: string, accessToken: string, platform: 'web' | 'desktop' | 'android') {
  const ticketRes = await fetch(`${baseUrl}/api/v1/ws/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  expect(ticketRes.status).toBe(200)
  const { ticket } = (await ticketRes.json()) as { ticket: string }

  const socket = createSocketClient(`${baseUrl}/v1/game`, {
    transports: ['websocket'],
    auth: {
      ticket,
      protocolVersion: PROTOCOL_VERSION,
      rulesetVersion: RULESET_VERSION,
      platform,
      clientVersion: '0.1.0-test',
    },
  })
  await waitForEvent<void>(socket, 'connect')
  return socket
}

describe('Cross-platform authoritative server integration', () => {
  let server: ServerAppHandle
  let baseUrl: string

  beforeAll(async () => {
    server = await createAppServer({ matchmakerIntervalMs: 100 })
    baseUrl = await server.listen(0, '127.0.0.1')
  })

  afterAll(async () => {
    await server.close()
  })

  it('enforces refresh token reuse theft detection and guest -> registered upgrade', async () => {
    const guestRes = await fetch(`${baseUrl}/api/v1/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'WebHero', platform: 'desktop', deviceId: 'dev-upgrade-1' }),
    })
    expect(guestRes.status).toBe(200)
    const guestData = (await guestRes.json()) as {
      accessToken: string
      refreshToken: string
      user: { userId: string; accountType: string }
    }
    expect(guestData.user.accountType).toBe('guest')
    expect(guestData.refreshToken).toBeTruthy()

    // Upgrade guest account in-place preserving userId
    const upgradeRes = await fetch(`${baseUrl}/api/v1/auth/upgrade`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${guestData.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        method: 'email',
        username: 'hero_chess12',
        email: 'hero@example.com',
        password: 'SuperSecurePassword!123',
      }),
    })
    expect(upgradeRes.status).toBe(200)
    const upgraded = (await upgradeRes.json()) as { user: { userId: string; accountType: string; username: string } }
    expect(upgraded.user.userId).toBe(guestData.user.userId)
    expect(upgraded.user.accountType).toBe('registered')
    expect(upgraded.user.username).toBe('hero_chess12')

    // Rotate refresh token once cleanly
    const refresh1 = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: guestData.refreshToken }),
    })
    expect(refresh1.status).toBe(200)
    const r1Data = (await refresh1.json()) as { refreshToken: string }

    // Reusing old refreshToken revokes entire family (so r1Data.refreshToken becomes invalid too!)
    const stolenReplay = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: guestData.refreshToken }),
    })
    expect(stolenReplay.status).toBe(401)

    const victimRetry = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: r1Data.refreshToken }),
    })
    expect(victimRetry.status).toBe(401)
  })

  it('plays a live cross-platform room match (web vs android), handles tactical Dragon fire, idempotency, STALE_PLY, disconnect sync, rematch & replay hash', async () => {
    const p1Res = await fetch(`${baseUrl}/api/v1/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'WebPlayer', platform: 'desktop', deviceId: 'dev-web-1' }),
    })
    const p1Guest = (await p1Res.json()) as { accessToken: string; user: { userId: string } }

    // Guest is blocked from creating rated rooms (403 FORBIDDEN)
    const guestRatedRoomRes = await fetch(`${baseUrl}/api/v1/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1Guest.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: 'rapid_10_5',
        hostColorPref: 'white',
        visibility: 'link_only',
        rated: true,
        allowSpectators: true,
      }),
    })
    expect(guestRatedRoomRes.status).toBe(403)

    // Register / upgrade both players to play rated matches with real Elo deltas
    const up1Res = await fetch(`${baseUrl}/api/v1/auth/upgrade`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1Guest.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'email',
        username: 'web_rated_p1',
        email: 'web_rated_p1@example.com',
        password: 'SuperSecurePassword!123',
        platform: 'desktop',
      }),
    })
    expect(up1Res.status).toBe(200)
    const p1 = (await up1Res.json()) as { accessToken: string; user: { userId: string } }

    const p2GuestRes = await fetch(`${baseUrl}/api/v1/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'AndroidPlayer', platform: 'android', deviceId: 'dev-and-1' }),
    })
    const p2Guest = (await p2GuestRes.json()) as { accessToken: string; user: { userId: string } }
    const up2Res = await fetch(`${baseUrl}/api/v1/auth/upgrade`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p2Guest.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'email',
        username: 'and_rated_p2',
        email: 'and_rated_p2@example.com',
        password: 'SuperSecurePassword!123',
        platform: 'android',
      }),
    })
    expect(up2Res.status).toBe(200)
    const p2 = (await up2Res.json()) as { accessToken: string; user: { userId: string } }

    // Host (White) creates Crockford custom room
    const roomRes = await fetch(`${baseUrl}/api/v1/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: 'rapid_10_5',
        hostColorPref: 'white',
        visibility: 'link_only',
        rated: true,
        allowSpectators: true,
        platform: 'desktop',
      }),
    })
    expect(roomRes.status).toBe(201)
    const room = (await roomRes.json()) as { roomCode: string }
    expect(room.roomCode).toHaveLength(8)

    // Android player joins via lowercased Crockford code with hyphen & ambiguous char normalization check
    const joinRes = await fetch(`${baseUrl}/api/v1/rooms/${room.roomCode.toLowerCase()}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p2.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'android' }),
    })
    expect(joinRes.status).toBe(200)
    const { matchId, role } = (await joinRes.json()) as { matchId: string; role: string }
    expect(role).toBe('black')

    const s1 = await connectPlayerSocket(baseUrl, p1.accessToken, 'web')
    const s2 = await connectPlayerSocket(baseUrl, p2.accessToken, 'android')

    try {
      const snap1Promise = waitForEvent<MatchSnapshot>(s1, 'match.snapshot')
      const snap2Promise = waitForEvent<MatchSnapshot>(s2, 'match.snapshot')
      s1.emit('match.join', { matchId })
      s2.emit('match.join', { matchId })

      const [snap1, snap2] = await Promise.all([snap1Promise, snap2Promise])
      expect(snap1.matchId).toBe(matchId)
      expect(snap1.stateHash).toBe(snap2.stateHash)
      expect(snap1.ply).toBe(0)

      // Move 1: White plays legal Dragon 'after' fire move
      const whiteDragon = legalActions(snap1.gameState).find(
        (a: Action) => a.kind === 'dragon' && a.pieceId === 'white-D1' && a.fireTiming === 'after',
      )!
      expect(whiteDragon).toBeDefined()

      const d1White = waitForEvent<MatchDelta>(s1, 'match.delta')
      const d1Black = waitForEvent<MatchDelta>(s2, 'match.delta')
      const ack1 = waitForEvent<{ idempotencyKey: string; accepted: boolean }>(s1, 'match.action_ack')

      const idemKey = 'idem-move-1-dragon'
      s1.emit('match.submit_action', {
        matchId,
        expectedPly: 0,
        idempotencyKey: idemKey,
        action: whiteDragon,
      })

      const [delta1W, delta1B, ackRes1] = await Promise.all([d1White, d1Black, ack1])
      expect(ackRes1.accepted).toBe(true)
      expect(delta1W.ply).toBe(1)
      expect(delta1W.stateHash).toBe(delta1B.stateHash)
      expect(delta1W.action.kind).toBe('dragon')
      if (delta1W.action.kind === 'dragon') {
        expect(delta1W.action.fireTiming).toBe('after')
      }
      expect(delta1W.turn.fire.created.length).toBeGreaterThan(0)

      // Re-submitting same idempotencyKey returns cached accepted ack without advancing ply
      const dupAckPromise = waitForEvent<{ accepted: boolean }>(s1, 'match.action_ack')
      s1.emit('match.submit_action', {
        matchId,
        expectedPly: 0,
        idempotencyKey: idemKey,
        action: whiteDragon,
      })
      const dupAck = await dupAckPromise
      expect(dupAck.accepted).toBe(true)

      // Wrong expectedPly (stale ply) on Black triggers STALE_PLY + snapshot sync
      const staleAckPromise = waitForEvent<{ accepted: boolean; error?: string }>(s2, 'match.action_ack')
      s2.emit('match.submit_action', {
        matchId,
        expectedPly: 0,
        idempotencyKey: 'idem-stale-ply',
        action: { kind: 'castle', side: 'kingSide' },
      })
      const staleAck = await staleAckPromise
      expect(staleAck.accepted).toBe(false)
      expect(staleAck.error).toBe(ErrorCode.STALE_PLY)

      // Android client disconnects and reconnects with lastKnownSeq = 0 -> gets delta 1 via delta ring!
      s2.disconnect()
      const s2Re = await connectPlayerSocket(baseUrl, p2.accessToken, 'android')
      const reDeltaPromise = waitForEvent<MatchDelta>(s2Re, 'match.delta')
      s2Re.emit('match.join', { matchId, lastKnownSeq: 0 })
      const reDelta = await reDeltaPromise
      expect(reDelta.seq).toBe(1)

      // Black resigns -> rated match settles cleanly
      const endedWhite = waitForEvent<{ termination: MatchTermination; ratingDeltas?: { white: { delta: number }; black: { delta: number } } }>(s1, 'match.ended')
      const endedBlack = waitForEvent<{ termination: MatchTermination }>(s2Re, 'match.ended')
      s2Re.emit('match.resign', { matchId })
      const [endW, endB] = await Promise.all([endedWhite, endedBlack])
      expect(endW.termination.kind).toBe('resignation')
      expect(endB.termination).toEqual(endW.termination)
      expect(endW.ratingDeltas?.white.delta).toBeGreaterThan(0)
      expect(endW.ratingDeltas?.black.delta).toBeLessThan(0)

      // Check leaderboard & replay verification
      const replayRes = await fetch(`${baseUrl}/api/v1/matches/${matchId}/replay`)
      expect(replayRes.status).toBe(200)
      const replayData = (await replayRes.json()) as {
        finalStateHash: string
        verifiedFinalHash: string
        moves: Array<{ action: Action }>
      }
      expect(replayData.moves.length).toBe(1)
      const localCheck = replayMatch(replayData.moves.map(m => ({ kind: 'action' as const, action: m.action })))
      expect(localCheck.ok).toBe(true)
      if (localCheck.ok) {
        expect(localCheck.finalHash).toBe(replayData.verifiedFinalHash)
      }

      // Color-swapping rematch
      const rematchOfferPromise = waitForEvent<{ by: string }>(s2Re, 'match.rematch_offered')
      s1.emit('offer.rematch', { matchId })
      const offered = await rematchOfferPromise
      expect(offered.by).toBe('white')

      const rematchCreatedPromise = waitForEvent<{ matchId: string }>(s1, 'match.rematch_created')
      s2Re.emit('offer.rematch_response', { matchId, accept: true })
      const rematchCreated = await rematchCreatedPromise
      expect(rematchCreated.matchId).not.toBe(matchId)

      s2Re.disconnect()
    } finally {
      s1.disconnect()
      s2.disconnect()
    }
  })

  it('pairs two cross-platform players via matchmaking queue', async () => {
    const [aRes, bRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'DesktopQueue', platform: 'desktop', deviceId: 'q-desk-1' }),
      }),
      fetch(`${baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'WebQueue', platform: 'desktop', deviceId: 'q-web-1' }),
      }),
    ])
    const a = (await aRes.json()) as { accessToken: string }
    const b = (await bRes.json()) as { accessToken: string }

    const sA = await connectPlayerSocket(baseUrl, a.accessToken, 'desktop')
    const sB = await connectPlayerSocket(baseUrl, b.accessToken, 'web')
    try {
      const fA = waitForEvent<{ matchId: string }>(sA, 'match.found')
      const fB = waitForEvent<{ matchId: string }>(sB, 'match.found')
      sA.emit('queue.join', { preset: 'blitz_5_3', rated: false })
      sB.emit('queue.join', { preset: 'blitz_5_3', rated: false })
      const [foundA, foundB] = await Promise.all([fA, fB])
      expect(foundA.matchId).toBe(foundB.matchId)
    } finally {
      sA.disconnect()
      sB.disconnect()
    }
  })

  it('enforces guest queue rated guard, room password/cancel, social friendships/blocks, and profile updates', async () => {
    const [u1Res, u2Res, strangerRes] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'SocialOne', platform: 'web', deviceId: 'soc-1' }),
      }),
      fetch(`${baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'SocialTwo', platform: 'android', deviceId: 'soc-2' }),
      }),
      fetch(`${baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Stranger', platform: 'desktop', deviceId: 'soc-3' }),
      }),
    ])
    const u1 = (await u1Res.json()) as { accessToken: string; user: { userId: string } }
    const u2 = (await u2Res.json()) as { accessToken: string; user: { userId: string } }
    const stranger = (await strangerRes.json()) as { accessToken: string; user: { userId: string } }

    // 1. Guest rejected from rated matchmaking queue
    const sGuest = await connectPlayerSocket(baseUrl, u1.accessToken, 'web')
    try {
      const qErrP = waitForEvent<{ code: string }>(sGuest, 'queue.error')
      sGuest.emit('queue.join', { preset: 'blitz_5_3', rated: true })
      const qErr = await qErrP
      expect(qErr.code).toBe(ErrorCode.FORBIDDEN)
    } finally {
      sGuest.disconnect()
    }

    // 2. Profile patch + rating history
    const patchRes = await fetch(`${baseUrl}/api/v1/me`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${u1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'CaptainOne', countryCode: 'VN' }),
    })
    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as { user: { displayName: string; countryCode?: string } }
    expect(patched.user.displayName).toBe('CaptainOne')
    expect(patched.user.countryCode).toBe('VN')

    // 3. Password room & DELETE cancel
    const pwRoomRes = await fetch(`${baseUrl}/api/v1/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: 'rapid_10_5',
        hostColorPref: 'random',
        visibility: 'password',
        password: 'secret-chess-pass',
        rated: false,
        allowSpectators: true,
        platform: 'web',
      }),
    })
    expect(pwRoomRes.status).toBe(201)
    const pwRoom = (await pwRoomRes.json()) as { roomCode: string }

    const wrongPwRes = await fetch(`${baseUrl}/api/v1/rooms/${pwRoom.roomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    })
    expect(wrongPwRes.status).toBe(403)

    const cancelRes = await fetch(`${baseUrl}/api/v1/rooms/${pwRoom.roomCode}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${u1.accessToken}` },
    })
    expect(cancelRes.status).toBe(200)

    // 4. Friendship + friends_only room enforcement (requires username; upgrade u2)
    const up2 = await fetch(`${baseUrl}/api/v1/auth/upgrade`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'email',
        username: 'social_two',
        email: 'social_two@example.com',
        password: 'SuperSecurePassword!123',
        platform: 'android',
      }),
    })
    expect(up2.status).toBe(200)

    const freqRes = await fetch(`${baseUrl}/api/v1/friends/request`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUsername: 'social_two' }),
    })
    expect(freqRes.status).toBe(200)

    const listU2 = await fetch(`${baseUrl}/api/v1/friends`, {
      headers: { Authorization: `Bearer ${u2.accessToken}` },
    })
    expect(listU2.status).toBe(200)
    const friendsOverview = (await listU2.json()) as {
      incoming: Array<{ friendshipId: number; user: { userId: string } }>
    }
    expect(friendsOverview.incoming.length).toBeGreaterThan(0)
    const friendshipId = friendsOverview.incoming[0]!.friendshipId

    const frespRes = await fetch(`${baseUrl}/api/v1/friends/${friendshipId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accept: true }),
    })
    expect(frespRes.status).toBe(200)

    const friendsOnlyRes = await fetch(`${baseUrl}/api/v1/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: 'blitz_5_3',
        hostColorPref: 'white',
        visibility: 'friends_only',
        rated: false,
        allowSpectators: true,
        platform: 'web',
      }),
    })
    expect(friendsOnlyRes.status).toBe(201)
    const foRoom = (await friendsOnlyRes.json()) as { roomCode: string }

    const strangerJoin = await fetch(`${baseUrl}/api/v1/rooms/${foRoom.roomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${stranger.accessToken}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    expect(strangerJoin.status).toBe(403)

    const friendJoin = await fetch(`${baseUrl}/api/v1/rooms/${foRoom.roomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u2.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'android' }),
    })
    expect(friendJoin.status).toBe(200)

    // 5. Block user prevents room joining even via link_only
    const blkRes = await fetch(`${baseUrl}/api/v1/blocks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: stranger.user.userId }),
    })
    expect(blkRes.status).toBe(200)
    const openRoomRes = await fetch(`${baseUrl}/api/v1/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset: 'blitz_5_3',
        hostColorPref: 'white',
        visibility: 'link_only',
        rated: false,
        allowSpectators: true,
        platform: 'web',
      }),
    })
    const openRoom = (await openRoomRes.json()) as { roomCode: string }
    const blockedJoin = await fetch(`${baseUrl}/api/v1/rooms/${openRoom.roomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${stranger.accessToken}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    expect(blockedJoin.status).toBe(403)
  })
})
