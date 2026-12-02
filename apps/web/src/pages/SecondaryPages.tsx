import { applyAction, createGame } from '@chess12/engine/game'
import type { Action } from '@chess12/engine/model'
import { EMPTY_AXIS, useAuthStore, usePreferencesStore, type BoardThemeId, type ThemeMode, type VfxTier } from '@chess12/ui-core'
import { Board, History } from '@chess12/ui-dom'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

const EMPTY_MAP = new Map<string, { captures: boolean; fireRisk: boolean }>()

export function WatchListPage() {
  const { api } = useClient()
  const [matches, setMatches] = useState<Array<{ matchId: string; ply: number; rated: boolean; spectatorCount: number; players: { white: { displayName: string; elo: number }; black: { displayName: string; elo: number } } }>>([])

  useEffect(() => {
    void api.listLiveMatches().then(res => setMatches(res.matches as typeof matches)).catch(() => undefined)
  }, [api])

  return (
    <div className="card-panel">
      <h2>Live Cross-Play Matches</h2>
      {matches.length === 0 ? (
        <p style={{ color: 'var(--ui-muted)', margin: 0 }}>No public live matches running at the moment.</p>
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
                <td>{m.ply}</td>
                <td>{m.rated ? 'Rated' : 'Casual'}</td>
                <td>{m.spectatorCount}</td>
                <td><Link to="/watch/$matchId" params={{ matchId: m.matchId }} className="secondary-btn">Watch</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function HistoryPage() {
  const { api } = useClient()
  const [matches, setMatches] = useState<Array<{ matchId: string; status: string; result: string | null; terminationReason: string | null; totalPlies: number; startedAt: string }>>([])

  useEffect(() => {
    void api.ensureGuestSession().then(() => api.getMyMatches()).then(res => setMatches(res.matches as typeof matches)).catch(() => undefined)
  }, [api])

  return (
    <div className="card-panel">
      <h2>Match History</h2>
      {matches.length === 0 ? (
        <p style={{ color: 'var(--ui-muted)', margin: 0 }}>No completed or active matches yet.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Match</th>
              <th>Status</th>
              <th>Result</th>
              <th>Reason</th>
              <th>Plies</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {matches.map(m => (
              <tr key={m.matchId}>
                <td><code>{m.matchId.slice(0, 8)}</code></td>
                <td>{m.status}</td>
                <td>{m.result ?? '—'}</td>
                <td>{m.terminationReason ?? '—'}</td>
                <td>{m.totalPlies}</td>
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
  const [ply, setPly] = useState(0)
  const [finalHash, setFinalHash] = useState<string | null>(null)

  useEffect(() => {
    void api.getMatchReplay(matchId).then((raw: unknown) => {
      const data = raw as { moves: Array<{ plyIndex: number; action: Action }>; verifiedFinalHash: string | null }
      setMoves(data.moves)
      setPly(data.moves.length)
      setFinalHash(data.verifiedFinalHash)
    }).catch(() => undefined)
  }, [api, matchId])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') setPly(p => Math.max(0, p - 1))
      if (e.key === 'ArrowRight') setPly(p => Math.min(moves.length, p + 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moves.length])

  const boardAtPly = useMemo(() => {
    let cur = createGame()
    for (let i = 0; i < Math.min(ply, moves.length); i++) {
      const next = applyAction(cur, moves[i].action)
      if (!next) break
      cur = next
    }
    return cur
  }, [moves, ply])

  return (
    <div className="match-layout">
      <div className="match-board-col">
        <Board
          game={boardAtPly}
          destinations={EMPTY_MAP}
          axis={EMPTY_AXIS}
          onSquare={() => undefined}
        />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="secondary-btn" onClick={() => setPly(0)}>|&lt;</button>
          <button type="button" className="secondary-btn" onClick={() => setPly(p => Math.max(0, p - 1))}>&lt;</button>
          <span style={{ fontSize: 13.5 }}>Ply {ply} / {moves.length}</span>
          <button type="button" className="secondary-btn" onClick={() => setPly(p => Math.min(moves.length, p + 1))}>&gt;</button>
          <button type="button" className="secondary-btn" onClick={() => setPly(moves.length)}>&gt;|</button>
        </div>
      </div>
      <div className="card-panel">
        <h3>Replay Verification</h3>
        <span style={{ fontSize: 12, color: 'var(--ui-muted)', wordBreak: 'break-all' }}>
          SHA-256: {finalHash ?? 'computing...'}
        </span>
        <History game={boardAtPly} activePly={ply} onSelectPly={setPly} />
      </div>
    </div>
  )
}

export function LeaderboardPage() {
  const { api } = useClient()
  const [pool, setPool] = useState<'bullet' | 'blitz' | 'rapid' | 'classical'>('rapid')
  const [entries, setEntries] = useState<Array<{ userId: string; displayName: string; username: string; elo: number; gamesPlayed: number; wins: number; provisional: boolean }>>([])

  useEffect(() => {
    void api.getLeaderboard(pool).then(r => setEntries(r.entries as typeof entries)).catch(() => undefined)
  }, [api, pool])

  return (
    <div className="card-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Global Leaderboard</h2>
        <select className="select-input" style={{ width: 160 }} value={pool} onChange={e => setPool(e.target.value as typeof pool)}>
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
              <td>{idx + 1}</td>
              <td><Link to="/profile/$userId" params={{ userId: entry.userId }}>{entry.displayName}</Link></td>
              <td>{entry.elo}{entry.provisional ? '?' : ''}</td>
              <td>{entry.gamesPlayed}</td>
              <td>{entry.wins}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ProfilePage() {
  const { userId } = useParams({ strict: false }) as { userId: string }
  const { api } = useClient()
  const [profile, setProfile] = useState<{ displayName: string; username: string; accountType: string; ratings: Record<string, { elo: number; rd: number; gamesPlayed: number; wins: number }> } | null>(null)

  useEffect(() => {
    void api.getProfile(userId).then(r => setProfile(r as typeof profile)).catch(() => undefined)
  }, [api, userId])

  if (!profile) return <div className="card-panel"><p>Loading player profile...</p></div>
  return (
    <div className="card-panel" style={{ maxWidth: 600 }}>
      <h2>{profile.displayName} (@{profile.username})</h2>
      <p style={{ color: 'var(--ui-muted)', margin: 0 }}>Account: {profile.accountType}</p>
      <div className="preset-grid">
        {Object.entries(profile.ratings).map(([pool, stat]) => (
          <div key={pool} className="preset-btn" style={{ cursor: 'default' }}>
            <strong>{pool.toUpperCase()}: {stat.elo}</strong>
            <span>RD {stat.rd} · {stat.gamesPlayed} games ({stat.wins} wins)</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function SettingsPage() {
  const { api, adapter } = useClient()
  const navigate = useNavigate()
  const user = useAuthStore(s => s.user)
  const prefs = usePreferencesStore()

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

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
        <h2>Visual & Controls</h2>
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
          <select className="select-input" value={prefs.vfxTier} onChange={e => prefs.setVfxTier(e.target.value as VfxTier)}>
            <option value="full">Full Particles</option>
            <option value="reduced">Reduced</option>
            <option value="minimal">Minimal</option>
          </select>
        </div>
      </section>

      <section className="card-panel">
        <h2>Account ({user?.accountType ?? 'guest'})</h2>
        {msg && <div className="banner-alert">{msg}</div>}
        {user?.accountType === 'guest' && (
          <form onSubmit={e => void handleUpgrade(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
            <button type="button" className="secondary-btn" style={{ color: '#f87171' }} onClick={() => void api.deleteAccount().then(() => navigate({ to: '/' }))}>
              Delete Account
            </button>
          )}
        </div>
      </section>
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
      {err && <div className="banner-alert">{err}</div>}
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
      {err && <div className="banner-alert">{err}</div>}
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
