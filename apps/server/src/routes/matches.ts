import { replayMatch, type TurnEvent } from '@chess12/engine/verify'
import { ErrorCode } from '@chess12/protocol'
import type { FastifyInstance } from 'fastify'
import type { Repository } from '../db/repository.js'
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
    const replayed = replayMatch(events)

    return {
      matchId: match.publicId,
      rulesetVersion: match.rulesetVersion,
      status: match.status,
      result: match.result,
      terminationReason: match.terminationReason,
      initialStateHash: match.initialStateHashHex,
      finalStateHash: match.finalStateHashHex,
      verifiedFinalHash: replayed.ok ? replayed.finalHash : null,
      moves,
      finalState: replayed.ok ? replayed.state : null,
    }
  })
}
