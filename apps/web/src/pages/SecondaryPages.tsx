import { applyAction, createGame } from '@chess12/engine/game'
import type { Action } from '@chess12/engine/model'
import type { MatchEndedRatingDeltas, PlayerSummary, RatingPool } from '@chess12/protocol'
import {
  EMPTY_AXIS,
  useAuthStore,
  usePreferencesStore,
  type BoardOrientation,
  type BoardThemeId,
  type ThemeMode,
  type VfxTier,
} from '@chess12/ui-core'
import { Board, BoardSeat, Dialog, History, Icon } from '@chess12/ui-dom'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

const EMPTY_MAP = new Map<string, { captures: boolean; fireRisk: boolean }>()

export function WatchListPage() {
  const { api } = useClient()
  const [matches, setMatches] = useState<Array<{
    matchId: string
    ply: number
    rated: boolean
    spectatorCount: number
    players: { white: { displayName: string; elo: number }; black: { displayName: string; elo: number } }
  }>>([])

  useEffect(() => {
    void api.listLiveMatches().then(res => setMatches(res.matches as typeof matches)).catch(() => undefined)
  }, [api])

  return (
    <div className="card-panel">
      <h2><Icon name="eye" /> Live Cross-Play Matches</h2>
      {matches.length === 0 ? (
        <p className="muted-text" style={{ margin: 0 }}>No public live matches running at the moment.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>White</th>
              <th>Black</th>
              <th>Ply</th>
              <th>Mode</th>
              <th>Spectators</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {matches.map(m => (
              <tr key={m.matchId}>
                <td>{m.players.white.displayName} ({m.players.white.elo})</td>
                <td>{m.players.black.displayName} ({m.players.black.elo})</td>
                <td className="mono-code">{m.ply}</td>
                <td>{m.rated ? 'Rated' : 'Casual'}</td>
                <td className="mono-code">{m.spectatorCount}</td>
                <td><Link to="/watch/$matchId" params={{ matchId: m.matchId }} className="secondary-btn">Watch</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

interface EnrichedMatchRow {
  matchId: string
  status: string
  result: string | null
  terminationReason: string | null
  ratingPool: string
  totalPlies: number
  myColor: 'white' | 'black'
  opponent: { userId: string; username: string; displayName: string }
  eloDelta: number | null
  startedAt: string
}

export function HistoryPage() {
  const { api } = useClient()
  const [matches, setMatches] = useState<EnrichedMatchRow[]>([])
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const limit = 20

  useEffect(() => {
    void api.ensureGuestSession()
      .then(() => api.getMyMatches(limit, offset))
      .then(res => {
        setMatches(res.matches as EnrichedMatchRow[])
        setHasMore(Boolean(res.hasMore))
      })
      .catch(() => undefined)
  }, [api, offset])

  return (
    <div className="card-panel">
      <div className="replay-toolbar">
        <h2><Icon name="book" /> Match History</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="secondary-btn" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - limit))}>
            Previous
          </button>
          <button type="button" className="secondary-btn" disabled={!hasMore} onClick={() => setOffset(o => o + limit)}>
            Next
          </button>
        </div>
      </div>

      {matches.length === 0 ? (
        <p className="muted-text" style={{ margin: 0 }}>No completed or active matches yet.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Opponent</th>
              <th>Side</th>
              <th>Pool</th>
              <th>Result</th>
              <th>Elo</th>
              <th>Plies</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {matches.map(m => (
              <tr key={m.matchId}>
                <td>
                  <Link to="/profile/$userId" params={{ userId: m.opponent.userId }}>
                    {m.opponent.displayName}
                  </Link>
                </td>
                <td>{m.myColor}</td>
                <td>{m.ratingPool}</td>
                <td>{m.result ?? m.status} {m.terminationReason ? `(${m.terminationReason})` : ''}</td>
                <td className={m.eloDelta == null ? 'muted-text' : m.eloDelta >= 0 ? 'elo-delta-pos' : 'elo-delta-neg'}>
                  {m.eloDelta == null ? '—' : m.eloDelta >= 0 ? `+${m.eloDelta}` : `${m.eloDelta}`}
                </td>
                <td className="mono-code">{m.totalPlies}</td>
                <td><Link to="/replay/$matchId" params={{ matchId: m.matchId }} className="secondary-btn">Replay</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function ReplayPage() {
  const { matchId } = useParams({ strict: false }) as { matchId: string }
  const { api } = useClient()
  const [moves, setMoves] = useState<Array<{ plyIndex: number; action: Action }>>([])
  const [players, setPlayers] = useState<{ white: PlayerSummary; black: PlayerSummary } | null>(null)
  const [deltas, setDeltas] = useState<MatchEndedRatingDeltas | null>(null)
  const [ply, setPly] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [finalHash, setFinalHash] = useState<string | null>(null)
  const [verifiedHash, setVerifiedHash] = useState<string | null>(null)

  useEffect(() => {
    void api.getMatchReplay(matchId).then((raw: unknown) => {
      const data = raw as {
        moves: Array<{ plyIndex: number; action: Action }>
        finalStateHash: string | null
        verifiedFinalHash: string | null
        players?: { white: PlayerSummary; black: PlayerSummary }
        ratingDeltas?: MatchEndedRatingDeltas | null
      }
      setMoves(data.moves)
      setPly(data.moves.length)
      setFinalHash(data.finalStateHash)
      setVerifiedHash(data.verifiedFinalHash)
      if (data.players) setPlayers(data.players)
      setDeltas(data.ratingDeltas ?? null)
    }).catch(() => undefined)
  }, [api, matchId])

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      setPly(prev => {
        if (prev >= moves.length) {
          setPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, 900)
    return () => window.clearInterval(timer)
  }, [playing, moves.length])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') setPly(p => Math.max(0, p - 1))
      if (e.key === 'ArrowRight') setPly(p => Math.min(moves.length, p + 1))
      if (e.key === 'f' || e.key === 'F') setFlipped(v => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moves.length])

  const fullReplayGame = useMemo(() => {
    let cur = createGame()
    for (const m of moves) {
      const next = applyAction(cur, m.action)
      if (!next) break
      cur = next
    }
    return cur
  }, [moves])

  const boardAtPly = useMemo(() => {
    let cur = createGame()
    for (let i = 0; i < Math.min(ply, moves.length); i++) {
      const next = applyAction(cur, moves[i]!.action)
      if (!next) break
      cur = next
    }
    return cur
  }, [moves, ply])

  const orientation: BoardOrientation = flipped ? 'black' : 'white'
  const topColor = orientation === 'white' ? 'black' : 'white'
  const bottomColor = orientation
  const hashVerified = Boolean(finalHash && verifiedHash && finalHash === verifiedHash)

  return (
    <div className="game-layout">
      <div className="board-stage">
        <div className="board-area">
          <BoardSeat color={topColor} game={boardAtPly} player={players?.[topColor]} connected />
          <Board
            game={boardAtPly}
            orientation={orientation}
            destinations={EMPTY_MAP}
            axis={EMPTY_AXIS}
            onSquare={() => undefined}
          />
          <BoardSeat color={bottomColor} game={boardAtPly} player={players?.[bottomColor]} connected />

          <div className="replay-toolbar card-panel" style={{ marginTop: 8, padding: 10 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button type="button" className="secondary-btn" onClick={() => { setPlaying(false); setPly(0) }}>|&lt;</button>
              <button type="button" className="secondary-btn" onClick={() => { setPlaying(false); setPly(p => Math.max(0, p - 1)) }}>&lt;</button>
              <button type="button" className="primary-btn" onClick={() => setPlaying(v => !v)}>
                <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : 'Play'}
              </button>
              <button type="button" className="secondary-btn" onClick={() => { setPlaying(false); setPly(p => Math.min(moves.length, p + 1)) }}>&gt;</button>
              <button type="button" className="secondary-btn" onClick={() => { setPlaying(false); setPly(moves.length) }}>&gt;|</button>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className="mono-code" style={{ fontSize: 13 }}>Ply {ply} / {moves.length}</span>
              <button type="button" className="secondary-btn" onClick={() => setFlipped(v => !v)}>
                <Icon name="flip" /> Flip
              </button>
            </div>
          </div>
        </div>
      </div>

      <aside className="console-column">
        <div className="console-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Replay Verification</h3>
            {verifiedHash && (
              <span className="online-brand-badge">
                {hashVerified ? 'VERIFIED SHA-256' : 'REPLAY HASH'}
              </span>
            )}
          </div>
          <p className="muted-text mono-code" style={{ fontSize: 11.5, wordBreak: 'break-all', margin: '6px 0 0' }}>
            {verifiedHash ?? 'Computing deterministic state hash...'}
          </p>
          {deltas && (
            <div style={{ display: 'flex', gap: 12, marginTop: 8, fontSize: 12.5 }}>
              <span>White: <strong className={deltas.white.delta >= 0 ? 'elo-delta-pos' : 'elo-delta-neg'}>{deltas.white.delta >= 0 ? `+${deltas.white.delta}` : deltas.white.delta}</strong></span>
              <span>Black: <strong className={deltas.black.delta >= 0 ? 'elo-delta-pos' : 'elo-delta-neg'}>{deltas.black.delta >= 0 ? `+${deltas.black.delta}` : deltas.black.delta}</strong></span>
            </div>
          )}
        </div>
        <div className="console-tabpanel">
          <History
            game={fullReplayGame}
            activePly={ply > 0 ? ply - 1 : -1}
            onSelectPly={idx => {
              setPlaying(false)
              setPly(idx + 1)
            }}
          />
        </div>
      </aside>
    </div>
  )
}

export function LeaderboardPage() {
  const { api } = useClient()
  const [pool, setPool] = useState<RatingPool>('rapid')
  const [entries, setEntries] = useState<Array<{ userId: string; displayName: string; username: string; elo: number; gamesPlayed: number; wins: number; provisional: boolean }>>([])

  useEffect(() => {
    void api.getLeaderboard(pool).then(r => setEntries(r.entries as typeof entries)).catch(() => undefined)
  }, [api, pool])

  return (
    <div className="card-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2><Icon name="trophy" /> Global Leaderboard</h2>
        <select className="select-input" style={{ width: 160 }} value={pool} onChange={e => setPool(e.target.value as RatingPool)}>
          <option value="bullet">Bullet</option>
          <option value="blitz">Blitz</option>
          <option value="rapid">Rapid</option>
          <option value="classical">Classical</option>
        </select>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            <th>Elo</th>
            <th>Games</th>
            <th>Wins</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, idx) => (
            <tr key={entry.userId}>
              <td className="mono-code">{idx + 1}</td>
              <td><Link to="/profile/$userId" params={{ userId: entry.userId }}>{entry.displayName}</Link></td>
              <td className="mono-code">{entry.elo}{entry.provisional ? '?' : ''}</td>
              <td className="mono-code">{entry.gamesPlayed}</td>
              <td className="mono-code">{entry.wins}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface ProfilePoolStats {
  elo: number
  rd: number
  gamesPlayed: number
  wins: number
  losses: number
  draws: number
}

export function ProfilePage() {
  const { userId } = useParams({ strict: false }) as { userId: string }
  const { api } = useClient()
  const currentUser = useAuthStore(s => s.user)

  const [profile, setProfile] = useState<{
    displayName: string
    username: string
    countryCode?: string | null
    accountType: string
    ratings: Record<RatingPool, ProfilePoolStats>
  } | null>(null)
  const [pool, setPool] = useState<RatingPool>('rapid')
  const [history, setHistory] = useState<Array<{ matchId: number; eloBefore: number; eloAfter: number; eloDelta: number; createdAt: string }>>([])
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  useEffect(() => {
    void api.getProfile(userId).then(r => setProfile(r as typeof profile)).catch(() => undefined)
  }, [api, userId])

  useEffect(() => {
    void api.getRatingHistory(userId, pool).then(r => setHistory(r.history as typeof history)).catch(() => undefined)
  }, [api, userId, pool])

  if (!profile) return <div className="card-panel"><p className="muted-text">Loading player profile...</p></div>

  const isMe = currentUser?.userId === userId

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2>
              <Icon name="user" /> {profile.displayName} (@{profile.username})
              {profile.countryCode ? ` · ${profile.countryCode}` : ''}
            </h2>
            <p className="muted-text" style={{ margin: '4px 0 0' }}>Account type: {profile.accountType}</p>
          </div>
          {!isMe && currentUser && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="primary-btn"
                onClick={async () => {
                  try {
                    const res = await api.sendFriendRequest(profile.username)
                    setActionMsg(`Friend request ${res.status}.`)
                  } catch (err) {
                    setActionMsg(err instanceof Error ? err.message : 'Unable to send friend request')
                  }
                }}
              >
                Add Friend
              </button>
              <button
                type="button"
                className="secondary-btn is-danger"
                onClick={async () => {
                  await api.blockUser(userId)
                  setActionMsg(`Blocked ${profile.displayName}.`)
                }}
              >
                Block Player
              </button>
            </div>
          )}
        </div>

        {actionMsg && <div className="banner-alert is-info"><span>{actionMsg}</span></div>}

        <div className="preset-grid">
          {(Object.entries(profile.ratings) as Array<[RatingPool, ProfilePoolStats]>).map(([p, stat]) => (
            <div key={p} className="preset-btn" style={{ cursor: 'pointer', borderColor: pool === p ? 'var(--accent)' : undefined }} onClick={() => setPool(p)}>
              <strong>{p.toUpperCase()}: {stat.elo}</strong>
              <span>RD {stat.rd} · {stat.wins}W / {stat.losses}L / {stat.draws}D</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card-panel">
        <h3><Icon name="trophy" /> Recent {pool.toUpperCase()} Rating History</h3>
        {history.length === 0 ? (
          <p className="muted-text" style={{ margin: 0 }}>No rated games in this pool yet.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Before</th>
                <th>After</th>
                <th>Delta</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h, i) => (
                <tr key={`${h.matchId}-${i}`}>
                  <td className="mono-code">{h.eloBefore}</td>
                  <td className="mono-code">{h.eloAfter}</td>
                  <td className={h.eloDelta >= 0 ? 'elo-delta-pos' : 'elo-delta-neg'}>
                    {h.eloDelta >= 0 ? `+${h.eloDelta}` : h.eloDelta}
                  </td>
                  <td className="muted-text">{new Date(h.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

export function SettingsPage() {
  const { api, adapter } = useClient()
  const navigate = useNavigate()
  const user = useAuthStore(s => s.user)
  const prefs = usePreferencesStore()

  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [countryCode, setCountryCode] = useState(user?.countryCode ?? '')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName)
      setCountryCode(user.countryCode ?? '')
    }
  }, [user])

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault()
    try {
      await api.updateProfile({
        displayName: displayName.trim() || undefined,
        countryCode: countryCode.trim() ? countryCode.trim().toUpperCase().slice(0, 2) : null,
      })
      setMsg('Profile details saved cleanly.')
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Profile update failed')
    }
  }

  async function handleUpgrade(e: React.FormEvent) {
    e.preventDefault()
    try {
      await api.upgradeGuest(username, email, password)
      setMsg('Guest account upgraded cleanly! Your Elo & match history are preserved.')
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Upgrade failed')
    }
  }

  return (
    <div className="hub-grid">
      <section className="card-panel">
        <h2><Icon name="settings" /> Visual, Audio & Controls</h2>
        <div className="form-row">
          <label>UI Theme</label>
          <select
            className="select-input"
            value={prefs.theme}
            onChange={e => {
              const v = e.target.value as ThemeMode
              prefs.setTheme(v)
              void adapter.setPref('theme', v)
            }}
          >
            <option value="dark">Obsidian Dark</option>
            <option value="light">Parchment Light</option>
          </select>
        </div>

        <div className="form-row">
          <label>Board Palette</label>
          <select
            className="select-input"
            value={prefs.boardTheme}
            onChange={e => {
              const v = e.target.value as BoardThemeId
              prefs.setBoardTheme(v)
              void adapter.setPref('boardTheme', v)
            }}
          >
            <option value="slate">Slate</option>
            <option value="walnut">Walnut</option>
            <option value="obsidian">Obsidian</option>
            <option value="jade">Jade</option>
          </select>
        </div>

        <div className="form-row">
          <label>Fire & Particle VFX Tier</label>
          <select
            className="select-input"
            value={prefs.vfxTier}
            onChange={e => {
              const v = e.target.value as VfxTier
              prefs.setVfxTier(v)
              void adapter.setPref('vfxTier', v)
            }}
          >
            <option value="full">Full Particles</option>
            <option value="reduced">Reduced</option>
            <option value="minimal">Minimal</option>
          </select>
        </div>

        <label className="switch-row">
          <span>Move & Tactical Sound Effects</span>
          <input
            type="checkbox"
            checked={prefs.soundEnabled}
            onChange={e => {
              prefs.setSoundEnabled(e.target.checked)
              void adapter.setPref('soundEnabled', String(e.target.checked))
            }}
          />
        </label>

        <label className="switch-row">
          <span>Enable Single-Move Premoves</span>
          <input
            type="checkbox"
            checked={prefs.premoveEnabled}
            onChange={e => {
              prefs.setPremoveEnabled(e.target.checked)
              void adapter.setPref('premoveEnabled', String(e.target.checked))
            }}
          />
        </label>
      </section>

      <section className="card-panel">
        <h2><Icon name="user" /> Account ({user?.accountType ?? 'guest'})</h2>
        {msg && <div className="banner-alert is-info"><span>{msg}</span></div>}

        {user && (
          <form onSubmit={e => void handleSaveProfile(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="form-row">
              <label>Display Name</label>
              <input className="text-input" minLength={2} maxLength={48} value={displayName} onChange={e => setDisplayName(e.target.value)} />
            </div>
            <div className="form-row">
              <label>Country Code (2-letter ISO, optional)</label>
              <input className="text-input mono-code" maxLength={2} placeholder="VN" value={countryCode} onChange={e => setCountryCode(e.target.value.toUpperCase())} />
            </div>
            <button type="submit" className="secondary-btn">Save Profile</button>
          </form>
        )}

        {user?.accountType === 'guest' && (
          <form onSubmit={e => void handleUpgrade(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <h3>Upgrade Guest Account</h3>
            <div className="form-row">
              <label>Choose Username</label>
              <input className="text-input" value={username} onChange={e => setUsername(e.target.value)} required />
            </div>
            <div className="form-row">
              <label>Email</label>
              <input className="text-input" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            </div>
            <div className="form-row">
              <label>Password (min 10 chars)</label>
              <input className="text-input" type="password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} required />
            </div>
            <button type="submit" className="primary-btn">Upgrade Guest Account</button>
          </form>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <button type="button" className="secondary-btn" onClick={() => void api.logout().then(() => navigate({ to: '/auth/login' }))}>
            Sign Out
          </button>
          {user && (
            <button type="button" className="secondary-btn is-danger" onClick={() => setDeleteDialogOpen(true)}>
              Delete Account
            </button>
          )}
        </div>
      </section>

      {deleteDialogOpen && (
        <Dialog title="Delete Account?" onClose={() => setDeleteDialogOpen(false)}>
          <p className="muted-text" style={{ marginTop: 0 }}>
            This permanently anonymizes your account and signs you out. This action cannot be undone.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="secondary-btn" onClick={() => setDeleteDialogOpen(false)}>Cancel</button>
            <button
              type="button"
              className="secondary-btn is-danger"
              onClick={() => {
                setDeleteDialogOpen(false)
                void api.deleteAccount().then(() => navigate({ to: '/' }))
              }}
            >
              Delete Forever
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

export function LoginPage() {
  const { api } = useClient()
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    try {
      await api.login(identifier, password)
      void navigate({ to: '/' })
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Login failed')
    }
  }

  return (
    <form onSubmit={e => void onSubmit(e)} className="card-panel" style={{ maxWidth: 420, margin: '32px auto' }}>
      <h2>Sign In</h2>
      {err && <div className="banner-alert is-danger"><span>{err}</span></div>}
      <div className="form-row">
        <label>Email or Username</label>
        <input className="text-input" value={identifier} onChange={e => setIdentifier(e.target.value)} required />
      </div>
      <div className="form-row">
        <label>Password</label>
        <input className="text-input" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
      </div>
      <button type="submit" className="primary-btn">Sign In</button>
      <Link to="/auth/register" className="secondary-btn">Create Registered Account</Link>
    </form>
  )
}

export function RegisterPage() {
  const { api } = useClient()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    try {
      await api.register(username, email, password)
      void navigate({ to: '/' })
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Registration failed')
    }
  }

  return (
    <form onSubmit={e => void onSubmit(e)} className="card-panel" style={{ maxWidth: 420, margin: '32px auto' }}>
      <h2>Create Account</h2>
      {err && <div className="banner-alert is-danger"><span>{err}</span></div>}
      <div className="form-row">
        <label>Username</label>
        <input className="text-input" value={username} onChange={e => setUsername(e.target.value)} required />
      </div>
      <div className="form-row">
        <label>Email</label>
        <input className="text-input" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
      </div>
      <div className="form-row">
        <label>Password (min 10 chars)</label>
        <input className="text-input" type="password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} required />
      </div>
      <button type="submit" className="primary-btn">Register</button>
    </form>
  )
}

export function AuthCallbackPage() {
  const navigate = useNavigate()
  useEffect(() => {
    void navigate({ to: '/' })
  }, [navigate])
  return <div className="card-panel"><p>Completing sign-in...</p></div>
}
