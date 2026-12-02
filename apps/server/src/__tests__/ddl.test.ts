import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const EXPECTED_TABLES = [
  'users',
  'user_identities',
  'user_sessions',
  'player_ratings',
  'rating_history',
  'custom_rooms',
  'room_invitations',
  'matches',
  'match_moves',
  'match_snapshots',
  'friendships',
  'user_blocks',
  'push_tokens',
  'player_reports',
  'fair_play_cases',
  'reports_audit_logs',
]

describe('MySQL 16-table InnoDB schema DDL', () => {
  it('defines all 16 InnoDB utf8mb4_unicode_ci tables and key constraints', () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const ddl = readFileSync(resolve(dir, '../../drizzle/0000_initial.sql'), 'utf8')

    for (const table of EXPECTED_TABLES) {
      expect(ddl).toContain(`CREATE TABLE IF NOT EXISTS ${table} `)
    }
    const tableCount = [...ddl.matchAll(/CREATE TABLE IF NOT EXISTS /g)].length
    expect(tableCount).toBe(16)

    const engineCount = [...ddl.matchAll(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci/g)].length
    expect(engineCount).toBe(16)

    expect(ddl).toContain('username_normalized VARCHAR(32) GENERATED ALWAYS AS (LOWER(username)) STORED')
    expect(ddl).toContain('provisional TINYINT(1) GENERATED ALWAYS AS (rating_deviation > 110.00 OR games_played < 10) STORED')
    expect(ddl).toContain('CONSTRAINT fk_rooms_match FOREIGN KEY (match_id) REFERENCES matches (id)')
    expect(ddl).toContain('CONSTRAINT fk_rh_match FOREIGN KEY (match_id) REFERENCES matches (id)')
    expect(ddl).toContain('CONSTRAINT chk_matches_distinct_players CHECK (white_user_id <> black_user_id)')
  })
})
