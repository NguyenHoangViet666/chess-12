import { replayMatch, type TurnEvent } from '@chess12/engine/verify'
import { ErrorCode } from '@chess12/protocol'
import type { FastifyInstance } from 'fastify'
import { fromSessionPlatform, type Repository } from '../db/repository.js'
import type { MatchManager } from '../match/MatchManager.js'

export function registerMatchRoutes(
  app: FastifyInstance,
  opts: { repo: Repository; matchManager: MatchManager },
) {
  app.get('/api/v1/matches/live', async () => {
    const snapshots = opts.matchManager.listLiveSnapshots()
    return {
      matches: snapshots.map(s => ({
        matchId: s.matchId,
        ply: s.ply,
        rated: s.rated,
        spectatorCount: s.spectatorCount,
        players: s.players,
        clocks: s.clocks,
      })),
    }
  })

  app.get<{ Params: { id: string } }>('/api/v1/matches/:id/replay', async (request, reply) => {
    const match = await opts.repo.getMatchByPublicId(request.params.id)
    if (!match) {
      return reply.status(404).send({ code: ErrorCode.ROOM_NOT_FOUND, message: 'Match not found' })
    }
    const moves = await opts.repo.getMatchMoves(match.id)
    const events: TurnEvent[] = moves.map(m => ({ kind: 'action', action: m.action }))
    if (match.terminationReason === 'draw_agreement') {
      events.push({ kind: 'agree-draw' })
    } else if (match.terminationReason === 'threefold_claim') {
      events.push({ kind: 'claim-draw', reason: 'threefold' })
    } else if (match.terminationReason === 'fifty_move_claim') {
      events.push({ kind: 'claim-draw', reason: 'fifty-move' })
    }
    const replayed = replayMatch(events)

    const [whitePlayer, blackPlayer] = await Promise.all([
      opts.repo.getPlayerSummary(match.whiteUserId, match.ratingPool, fromSessionPlatform(match.whitePlatform)),
      opts.repo.getPlayerSummary(match.blackUserId, match.ratingPool, fromSessionPlatform(match.blackPlatform)),
    ])

    return {
      matchId: match.publicId,
      rulesetVersion: match.rulesetVersion,
      status: match.status,
      result: match.result,
      terminationReason: match.terminationReason,
      rated: match.isRated,
      players: { white: whitePlayer, black: blackPlayer },
      ratingDeltas:
        match.whiteEloBefore != null &&
        match.whiteEloAfter != null &&
        match.blackEloBefore != null &&
        match.blackEloAfter != null
          ? {
              white: { before: match.whiteEloBefore, after: match.whiteEloAfter, delta: match.whiteEloAfter - match.whiteEloBefore },
              black: { before: match.blackEloBefore, after: match.blackEloAfter, delta: match.blackEloAfter - match.blackEloBefore },
            }
          : null,
      initialStateHash: match.initialStateHashHex,
      finalStateHash: match.finalStateHashHex,
      verifiedFinalHash: replayed.ok ? replayed.finalHash : null,
      moves,
      events,
      finalState: replayed.ok ? replayed.state : null,
    }
  })
}
