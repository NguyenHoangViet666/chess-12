import { randomBytes } from 'node:crypto'
import type { Color } from '@chess12/engine/model'
import type { PlatformKind, TimeControlPreset } from '@chess12/protocol'
import { Redis } from 'ioredis'

export interface WsTicketRecord {
  userId: number
  publicId: string
  username: string
  displayName: string
  accountType: 'guest' | 'registered'
  role: 'player' | 'moderator' | 'admin'
  expiresAtMs: number
}

export interface QueueEntry {
  userId: number
  publicId: string
  username: string
  displayName: string
  accountType: 'guest' | 'registered'
  platform: PlatformKind
  clientVersion: string
  elo: number
  provisional: boolean
  colorBalance: number
  preset: Exclude<TimeControlPreset, 'custom'>
  rated: boolean
  enqueuedAtMs: number
  socketId: string
}

export interface Coordinator {
  createWsTicket(record: Omit<WsTicketRecord, 'expiresAtMs'>, ttlMs?: number): Promise<{ ticket: string; expiresAtEpochMs: number }>
  consumeWsTicket(ticket: string): Promise<WsTicketRecord | null>
  setActiveMatch(userPublicId: string, matchId: string, role: Color | 'spectator'): Promise<void>
  getActiveMatch(userPublicId: string): Promise<{ activeMatchId: string; role: Color | 'spectator' } | null>
  clearActiveMatch(userPublicId: string, matchId: string): Promise<void>
  enqueue(entry: QueueEntry): Promise<void>
  removeFromQueue(userId: number): Promise<void>
  listQueue(preset: Exclude<TimeControlPreset, 'custom'>, rated: boolean): Promise<QueueEntry[]>
  setPresence(matchId: string, color: Color, connected: boolean): Promise<void>
  close(): Promise<void>
}

export class MemoryCoordinator implements Coordinator {
  private readonly tickets = new Map<string, WsTicketRecord>()
  private readonly activeMatches = new Map<string, { activeMatchId: string; role: Color | 'spectator' }>()
  private readonly queue = new Map<number, QueueEntry>()
  private readonly presence = new Map<string, boolean>()

  async createWsTicket(record: Omit<WsTicketRecord, 'expiresAtMs'>, ttlMs = 30_000) {
    const ticket = randomBytes(24).toString('base64url')
    const expiresAtMs = Date.now() + ttlMs
    this.tickets.set(ticket, { ...record, expiresAtMs })
    return { ticket, expiresAtEpochMs: expiresAtMs }
  }

  async consumeWsTicket(ticket: string): Promise<WsTicketRecord | null> {
    const entry = this.tickets.get(ticket)
    if (!entry) return null
    this.tickets.delete(ticket)
    if (Date.now() > entry.expiresAtMs) return null
    return entry
  }

  async setActiveMatch(userPublicId: string, matchId: string, role: Color | 'spectator'): Promise<void> {
    this.activeMatches.set(userPublicId, { activeMatchId: matchId, role })
  }

  async getActiveMatch(userPublicId: string): Promise<{ activeMatchId: string; role: Color | 'spectator' } | null> {
    return this.activeMatches.get(userPublicId) ?? null
  }

  async clearActiveMatch(userPublicId: string, matchId: string): Promise<void> {
    const cur = this.activeMatches.get(userPublicId)
    if (cur && cur.activeMatchId === matchId) {
      this.activeMatches.delete(userPublicId)
    }
  }

  async enqueue(entry: QueueEntry): Promise<void> {
    this.queue.set(entry.userId, entry)
  }

  async removeFromQueue(userId: number): Promise<void> {
    this.queue.delete(userId)
  }

  async listQueue(preset: Exclude<TimeControlPreset, 'custom'>, rated: boolean): Promise<QueueEntry[]> {
    const out: QueueEntry[] = []
    for (const entry of this.queue.values()) {
      if (entry.preset === preset && entry.rated === rated) {
        out.push(entry)
      }
    }
    return out.sort((a, b) => a.enqueuedAtMs - b.enqueuedAtMs)
  }

  async setPresence(matchId: string, color: Color, connected: boolean): Promise<void> {
    this.presence.set(`${matchId}:${color}`, connected)
  }

  async close(): Promise<void> {
    this.tickets.clear()
    this.activeMatches.clear()
    this.queue.clear()
    this.presence.clear()
  }
}

export class RedisCoordinator implements Coordinator {
  private readonly redis: Redis

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, { maxRetriesPerRequest: 3 })
  }

  async createWsTicket(record: Omit<WsTicketRecord, 'expiresAtMs'>, ttlMs = 30_000) {
    const ticket = randomBytes(24).toString('base64url')
    const expiresAtMs = Date.now() + ttlMs
    await this.redis.set(
      `ws:ticket:${ticket}`,
      JSON.stringify({ ...record, expiresAtMs }),
      'PX',
      ttlMs,
    )
    return { ticket, expiresAtEpochMs: expiresAtMs }
  }

  async consumeWsTicket(ticket: string): Promise<WsTicketRecord | null> {
    const raw = await this.redis.getdel(`ws:ticket:${ticket}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as WsTicketRecord
    if (Date.now() > parsed.expiresAtMs) return null
    return parsed
  }

  async setActiveMatch(userPublicId: string, matchId: string, role: Color | 'spectator'): Promise<void> {
    await this.redis.set(
      `user:active_match:${userPublicId}`,
      JSON.stringify({ activeMatchId: matchId, role }),
      'EX',
      60 * 60 * 6,
    )
  }

  async getActiveMatch(userPublicId: string): Promise<{ activeMatchId: string; role: Color | 'spectator' } | null> {
    const raw = await this.redis.get(`user:active_match:${userPublicId}`)
    return raw ? (JSON.parse(raw) as { activeMatchId: string; role: Color | 'spectator' }) : null
  }

  async clearActiveMatch(userPublicId: string, matchId: string): Promise<void> {
    const current = await this.getActiveMatch(userPublicId)
    if (current && current.activeMatchId === matchId) {
      await this.redis.del(`user:active_match:${userPublicId}`)
    }
  }

  async enqueue(entry: QueueEntry): Promise<void> {
    const key = `mm:queue:${entry.preset}:${entry.rated ? 'rated' : 'casual'}`
    await this.redis.hset(`mm:entry`, String(entry.userId), JSON.stringify(entry))
    await this.redis.zadd(key, entry.elo, String(entry.userId))
  }

  async removeFromQueue(userId: number): Promise<void> {
    const raw = await this.redis.hget('mm:entry', String(userId))
    if (raw) {
      const entry = JSON.parse(raw) as QueueEntry
      await this.redis.zrem(`mm:queue:${entry.preset}:${entry.rated ? 'rated' : 'casual'}`, String(userId))
    }
    await this.redis.hdel('mm:entry', String(userId))
  }

  async listQueue(preset: Exclude<TimeControlPreset, 'custom'>, rated: boolean): Promise<QueueEntry[]> {
    const key = `mm:queue:${preset}:${rated ? 'rated' : 'casual'}`
    const ids = await this.redis.zrange(key, 0, -1)
    if (ids.length === 0) return []
    const raws = await this.redis.hmget('mm:entry', ...ids)
    const out: QueueEntry[] = []
    for (const r of raws) {
      if (r) out.push(JSON.parse(r) as QueueEntry)
    }
    return out.sort((a, b) => a.enqueuedAtMs - b.enqueuedAtMs)
  }

  async setPresence(matchId: string, color: Color, connected: boolean): Promise<void> {
    await this.redis.set(`match:${matchId}:presence:${color}`, connected ? '1' : '0', 'EX', 3600)
  }

  async close(): Promise<void> {
    await this.redis.quit()
  }
}

export function createCoordinator(redisUrl = process.env.REDIS_URL): Coordinator {
  if (redisUrl && redisUrl.trim().length > 0) {
    return new RedisCoordinator(redisUrl)
  }
  return new MemoryCoordinator()
}
