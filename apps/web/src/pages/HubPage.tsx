import { TIME_CONTROL_PRESETS, type TimeControlPreset } from '@chess12/protocol'
import { useAuthStore, type RoomSummary } from '@chess12/ui-core'
import { Icon } from '@chess12/ui-dom'
import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

const FEATURED_PRESETS: Array<Exclude<TimeControlPreset, 'custom'>> = [
  'bullet_2_1',
  'bullet_3_0',
  'blitz_3_2',
  'blitz_5_3',
  'rapid_10_5',
  'rapid_15_10',
  'classical_30_15',
  'classical_30_20',
]

export function HubPage({ hasBotPractice }: { hasBotPractice: boolean }) {
  const { api, socket } = useClient()
  const user = useAuthStore(s => s.user)
  const navigate = useNavigate()

  const isGuest = !user || user.accountType === 'guest'
  const [rated, setRated] = useState(false)
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([])
  const [roomsLoading, setRoomsLoading] = useState(true)
  const [roomsError, setRoomsError] = useState<string | null>(null)
  const [activeMatch, setActiveMatch] = useState<{ activeMatchId: string | null } | null>(null)

  useEffect(() => {
    if (isGuest) setRated(false)
  }, [isGuest])

  const loadRooms = useCallback(async () => {
    setRoomsLoading(true)
    setRoomsError(null)
    try {
      const { rooms } = await api.listPublicRooms()
      setPublicRooms(rooms)
    } catch (err) {
      setRoomsError(err instanceof Error ? err.message : 'Unable to load public lobby rooms.')
    } finally {
      setRoomsLoading(false)
    }
  }, [api])

  useEffect(() => {
    let active = true
    void loadRooms()
    if (useAuthStore.getState().accessToken) {
      void api.getActiveMatch()
        .then(act => { if (active) setActiveMatch(act) })
        .catch(() => undefined)
    }
    return () => {
      active = false
    }
  }, [api, loadRooms, user])

  async function handleQuickMatch(preset: Exclude<TimeControlPreset, 'custom'>) {
    await socket.connect()
    const effectiveRated = isGuest ? false : rated
    socket.joinQueue(preset, effectiveRated)
    void navigate({ to: '/play/queue', search: { preset, rated: effectiveRated } })
  }

  function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault()
    const clean = joinCode.trim().toUpperCase().replace(/[\s-]+/g, '')
    if (clean.length !== 8) {
      setJoinError('Enter an 8-character Crockford room code.')
      return
    }
    setJoinError(null)
    void navigate({ to: '/join/$code', params: { code: clean } })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {activeMatch?.activeMatchId && (
        <div className="banner-alert">
          <span>You have an active online match in progress.</span>
          <Link to="/match/$matchId" params={{ matchId: activeMatch.activeMatchId }} className="primary-btn">
            Resume Match
          </Link>
        </div>
      )}

      {user?.accountType === 'guest' && (
        <div className="banner-alert is-info">
          <span>
            Playing as guest <strong>{user.displayName}</strong> — upgrade your account to unlock Rated (Glicko-2) matchmaking and persistent identity.
          </span>
          <Link to="/settings" className="secondary-btn">Upgrade Account</Link>
        </div>
      )}

      <div className="hub-grid">
        <section className="card-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2><Icon name="spark" /> Quick Matchmaking</h2>
            <label
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: isGuest ? 'not-allowed' : 'pointer', opacity: isGuest ? 0.65 : 1 }}
              title={isGuest ? 'Sign in or upgrade account to play Rated matches' : 'Play for Glicko-2 Elo rating'}
            >
              <input
                type="checkbox"
                checked={!isGuest && rated}
                disabled={isGuest}
                onChange={e => setRated(e.target.checked)}
              />
              <span>Rated (Glicko-2){isGuest ? ' · Registered Only' : ''}</span>
            </label>
          </div>
          <div className="preset-grid">
            {FEATURED_PRESETS.map(p => {
              const spec = TIME_CONTROL_PRESETS[p]
              return (
                <button
                  key={p}
                  type="button"
                  className="preset-btn"
                  onClick={() => void handleQuickMatch(p)}
                >
                  <strong>{spec.label}</strong>
                  <span>{spec.pool.toUpperCase()}</span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="card-panel">
          <h2><Icon name="globe" /> Custom Room & Cross-Play</h2>
          <p className="muted-text" style={{ margin: 0 }}>
            Create an invite room with custom clocks, password lock, or friends-only access across Web, Desktop, and Mobile.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <Link to="/room/new" className="primary-btn" style={{ flex: 1 }}>
              Create Room
            </Link>
            <Link to="/watch" className="secondary-btn" style={{ flex: 1 }}>
              Spectate Live
            </Link>
          </div>

          <form onSubmit={handleCodeSubmit} className="form-row" style={{ marginTop: 4 }}>
            <label htmlFor="join-code-input">Join by Room Code</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="join-code-input"
                className="text-input mono-code"
                placeholder="e.g. 94K7M2QP"
                maxLength={12}
                value={joinCode}
                onChange={e => setJoinCode(e.target.value)}
              />
              <button type="submit" className="secondary-btn">Join</button>
            </div>
            {joinError && <span style={{ color: 'var(--danger-ink)', fontSize: 12.5 }}>{joinError}</span>}
          </form>

          {hasBotPractice && (
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12, marginTop: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span className="muted-text">Prefer offline solo practice?</span>
              <Link to="/practice/bot" className="secondary-btn">Offline Bot Arena</Link>
            </div>
          )}
        </section>
      </div>

      <section className="card-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3><Icon name="eye" /> Open Public Rooms</h3>
          <button
            type="button"
            className="secondary-btn"
            disabled={roomsLoading}
            onClick={() => void loadRooms()}
          >
            {roomsLoading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {roomsError && (
          <div className="banner-alert is-danger">
            <span>{roomsError}</span>
            <button type="button" className="secondary-btn" onClick={() => void loadRooms()}>Retry</button>
          </div>
        )}

        {!roomsLoading && !roomsError && publicRooms.length === 0 ? (
          <p className="muted-text" style={{ margin: 0 }}>
            No public rooms waiting right now — create one or jump into Quick Match!
          </p>
        ) : publicRooms.length > 0 ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Host</th>
                <th>Time</th>
                <th>Mode</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {publicRooms.map(room => (
                <tr key={room.publicId}>
                  <td><code className="mono-code">{room.roomCode}</code></td>
                  <td>{room.hostDisplayName}</td>
                  <td>{TIME_CONTROL_PRESETS[room.preset as Exclude<TimeControlPreset, 'custom'>]?.label ?? room.preset}</td>
                  <td>{room.rated ? 'Rated' : 'Casual'}</td>
                  <td>
                    <Link to="/join/$code" params={{ code: room.roomCode }} className="secondary-btn">
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </div>
  )
}
