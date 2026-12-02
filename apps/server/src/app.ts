import { createServer } from 'node:http'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import Fastify, { type FastifyInstance } from 'fastify'
import { Server as SocketIOServer } from 'socket.io'
import { createCoordinator, type Coordinator } from './coord/coordinator.js'
import { createRepository, type Repository } from './db/repository.js'
import { FairPlayTelemetryTracker } from './fairplay/telemetry.js'
import { MatchManager } from './match/MatchManager.js'
import { Matchmaker } from './matchmaking/matchmaker.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerMatchRoutes } from './routes/matches.js'
import { registerRoomRoutes } from './routes/rooms.js'
import { registerSocialRoutes } from './routes/social.js'
import { registerUserRoutes } from './routes/users.js'
import { attachGameGateway } from './ws/gameGateway.js'

export interface ServerAppHandle {
  app: FastifyInstance
  io: SocketIOServer
  repo: Repository
  coord: Coordinator
  matchManager: MatchManager
  matchmaker: Matchmaker
  listen(port?: number, host?: string): Promise<string>
  close(): Promise<void>
}

export async function createAppServer(opts?: {
  databaseUrl?: string
  redisUrl?: string
  matchmakerIntervalMs?: number
}): Promise<ServerAppHandle> {
  const repo = createRepository(opts?.databaseUrl)
  const coord = createCoordinator(opts?.redisUrl)
  const telemetry = new FairPlayTelemetryTracker()

  let httpServer!: ReturnType<typeof createServer>
  const app = Fastify({
    logger: false,
    trustProxy: true,
    serverFactory(handler) {
      httpServer = createServer(handler)
      return httpServer
    },
  })

  await app.register(cors, {
    origin: true,
    credentials: true,
  })
  await app.register(cookie)
  await app.register(helmet, { contentSecurityPolicy: false })
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
  })

  const io = new SocketIOServer(httpServer, {
    cors: { origin: true, credentials: true },
    transports: ['websocket', 'polling'],
  })

  const matchManager = new MatchManager({
    repo,
    coord,
    telemetry,
    callbacks: {
      onDelta: () => undefined,
      onEnded: () => undefined,
      onPresence: () => undefined,
      onDrawOffer: () => undefined,
      onRematchOffer: () => undefined,
      onRematchDeclined: () => undefined,
      onSettled: () => undefined,
    },
  })

  const gameNsp = attachGameGateway({ io, repo, coord, matchManager })
  await matchManager.recoverActiveMatches()

  const matchmaker = new Matchmaker({
    coord,
    matchManager,
    onMatchCreated: (matchId, [a, b]) => {
      gameNsp.to(`user:${a.publicId}`).emit('match.found', { matchId })
      gameNsp.to(`user:${b.publicId}`).emit('match.found', { matchId })
    },
    onQueueStatus: (entry, status) => {
      gameNsp.to(`user:${entry.publicId}`).emit('queue.status', status)
    },
  })
  matchmaker.start(opts?.matchmakerIntervalMs ?? 250)

  app.get('/health', async () => ({ ok: true, rulesetVersion: '0.4' }))

  registerAuthRoutes(app, { repo, coord })
  registerRoomRoutes(app, {
    repo,
    matchManager,
    notifyHostMatched: (hostPublicId, roomCode, matchId) => {
      gameNsp.to(`user:${hostPublicId}`).emit('room.matched', { roomCode, matchId })
      gameNsp.to(`user:${hostPublicId}`).emit('match.found', { matchId })
    },
  })
  registerMatchRoutes(app, { repo, matchManager })
  registerUserRoutes(app, { repo, coord })
  registerSocialRoutes(app, {
    repo,
    emitSocialEvent: (userPublicId, kind, data) => {
      gameNsp.to(`user:${userPublicId}`).emit('social.event', { kind, data })
    },
  })

  await app.ready()

  return {
    app,
    io,
    repo,
    coord,
    matchManager,
    matchmaker,
    async listen(port = Number(process.env.PORT ?? 3001), host = process.env.HOST ?? '0.0.0.0') {
      await new Promise<void>(resolve => {
        httpServer.listen(port, host, () => resolve())
      })
      const addr = httpServer.address()
      const boundPort = typeof addr === 'object' && addr ? addr.port : port
      return `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${boundPort}`
    },
    async close() {
      matchmaker.stop()
      matchManager.closeAll()
      await new Promise<void>(resolve => io.close(() => resolve()))
      await app.close()
      if (httpServer.listening) {
        await new Promise<void>(resolve => httpServer.close(() => resolve()))
      }
      await coord.close()
      await repo.close()
    },
  }
}
