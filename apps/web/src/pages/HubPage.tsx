import { TIME_CONTROL_PRESETS, type TimeControlPreset } from '@chess12/protocol'
import { useAuthStore, type RoomSummary } from '@chess12/ui-core'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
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

  const [rated, setRated] = useState(true)
  const [joinCode, setJoinCode] = useState('')
  const [joinError, setJoinError] = useState<string | null>(null)
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([])
  const [activeMatch, setActiveMatch] = useState<{ activeMatchId: string | null } | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [{ rooms }] = await Promise.all([api.listPublicRooms()])
        if (active) setPublicRooms(rooms)
      } catch {
        // ignore transient network errors on initial paint
      }
      if (useAuthStore.getState().accessToken) {
        try {
          const act = await api.getActiveMatch()
          if (active) setActiveMatch(act)
        } catch {
          // ignore
        }
      }
    })()
    return () => {
      active = false
    }
  }, [api, user])

  async function handleQuickMatch(preset: Exclude<TimeControlPreset, 'custom'>) {
    await socket.connect()
    socket.joinQueue(preset, rated)
    void navigate({ to: '/play/queue', search: { preset, rated } })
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
        <div className="banner-alert" style={{ background: 'rgba(59,130,246,0.12)', borderColor: 'rgba(59,130,246,0.3)', color: '#93c5fd' }}>
          <span>Playing as guest <strong>{user.displayName}</strong> — ratings & history are saved cleanly when you upgrade.</span>
          <Link to="/settings" className="secondary-btn">Upgrade Account</Link>
        </div>
      )}

      <div className="hub-grid">
        <section className="card-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2>Quick Matchmaking</h2>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={rated} onChange={e => setRated(e.target.checked)} />
              Rated (Glicko-2)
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
          <h2>Custom Room & Cross-Play</h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ui-muted)' }}>
            Create an invite room with custom time control or enter a friend&apos;s 8-character Crockford code from Web, Desktop, or Mobile.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <Link to="/room/new" className="primary-btn" style={{ textDecoration: 'none', textAlign: 'center', flex: 1 }}>
              Create Room
            </Link>
            <Link to="/watch" className="secondary-btn" style={{ flex: 1 }}>
              Spectate Live
            </Link>
          </div>

          <form onSubmit={handleCodeSubmit} className="form-row" style={{ marginTop: 8 }}>
            <label htmlFor="join-code-input">Join by Room Code</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="join-code-input"
                className="text-input"
                placeholder="e.g. 94K7M2QP"
                maxLength={12}
                value={joinCode}
                onChange={e => setJoinCode(e.target.value)}
              />
              <button type="submit" className="secondary-btn">Join</button>
            </div>
            {joinError && <span style={{ color: '#f87171', fontSize: 12.5 }}>{joinError}</span>}
          </form>

          {hasBotPractice && (
            <div style={{ borderTop: '1px solid var(--ui-line)', paddingTop: 12, marginTop: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: 'var(--ui-muted)' }}>Prefer offline solo practice?</span>
              <Link to="/practice/bot" className="secondary-btn">Offline Bot Arena</Link>
            </div>
          )}
        </section>
      </div>

      <section className="card-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>Open Public Rooms</h3>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void api.listPublicRooms().then(r => setPublicRooms(r.rooms))}
          >
            Refresh
          </button>
        </div>
        {publicRooms.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--ui-muted)', fontSize: 13.5 }}>
            No public rooms waiting right now — create one or jump into Quick Match!
          </p>
        ) : (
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
                  <td><code>{room.roomCode}</code></td>
                  <td>{room.hostDisplayName}</td>
                  <td>{room.preset}</td>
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
        )}
      </section>
    </div>
  )
}
