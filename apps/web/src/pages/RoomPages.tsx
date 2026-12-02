import { TIME_CONTROL_PRESETS, type TimeControlPreset } from '@chess12/protocol'
import type { RoomSummary } from '@chess12/ui-core'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

const PRESET_LIST = Object.keys(TIME_CONTROL_PRESETS) as Array<Exclude<TimeControlPreset, 'custom'>>

export function QueuePage() {
  const { socket } = useClient()
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { preset?: string; rated?: boolean }

  useEffect(() => {
    const unsub = socket.onMatchFound(matchId => {
      void navigate({ to: '/match/$matchId', params: { matchId } })
    })
    return unsub
  }, [socket, navigate])

  return (
    <div className="card-panel" style={{ maxWidth: 480, margin: '40px auto', textAlign: 'center' }}>
      <h2>Searching Cross-Play Queue...</h2>
      <p style={{ color: 'var(--ui-muted)', margin: 0 }}>
        Time control: <strong>{search.preset ?? 'rapid_10_5'}</strong> · {search.rated ? 'Rated' : 'Casual'}
      </p>
      <p style={{ color: 'var(--ui-muted)', fontSize: 13 }}>
        Widening Elo window automatically at 15s and 30s across Web, Desktop, and Mobile players.
      </p>
      <button
        type="button"
        className="secondary-btn"
        onClick={() => {
          socket.leaveQueue()
          void navigate({ to: '/' })
        }}
      >
        Cancel Queue
      </button>
    </div>
  )
}

export function NewRoomPage() {
  const { api, socket } = useClient()
  const navigate = useNavigate()

  const [preset, setPreset] = useState<Exclude<TimeControlPreset, 'custom'>>('rapid_10_5')
  const [hostColorPref, setHostColorPref] = useState<'white' | 'black' | 'random'>('random')
  const [visibility, setVisibility] = useState<'public_lobby' | 'link_only'>('public_lobby')
  const [rated, setRated] = useState(false)
  const [allowSpectators, setAllowSpectators] = useState(true)
  const [createdRoom, setCreatedRoom] = useState<RoomSummary | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      await api.ensureGuestSession()
      await socket.connect()
      const room = await api.createRoom({ preset, hostColorPref, visibility, rated, allowSpectators })
      setCreatedRoom(room)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room')
    }
  }

  useEffect(() => {
    if (!createdRoom) return
    const timer = window.setInterval(async () => {
      try {
        const latest = await api.getRoom(createdRoom.roomCode)
        if (latest.status === 'matched' && latest.matchId) {
          window.clearInterval(timer)
          void navigate({ to: '/match/$matchId', params: { matchId: latest.matchId } })
        }
      } catch {
        // keep polling cleanly
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [createdRoom, api, navigate])

  if (createdRoom) {
    const shareUrl = `${window.location.origin}/join/${createdRoom.roomCode}`
    const nativeUri = `chess12://join/${createdRoom.roomCode}`
    return (
      <div className="card-panel" style={{ maxWidth: 520, margin: '24px auto' }}>
        <h2>Room Ready: <code>{createdRoom.roomCode}</code></h2>
        <p style={{ margin: 0, color: 'var(--ui-muted)' }}>
          Share this Crockford code or invite link with a friend on Web, Desktop, or Mobile. You will enter automatically once they join.
        </p>
        <div className="form-row">
          <label>Invite URL</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="text-input" readOnly value={shareUrl} />
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(shareUrl)
                setCopied(true)
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
        <div className="form-row">
          <label>Native App Deep Link</label>
          <input className="text-input" readOnly value={nativeUri} />
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={e => void handleCreate(e)} className="card-panel" style={{ maxWidth: 500, margin: '24px auto' }}>
      <h2>Create Custom Room</h2>
      {error && <div className="banner-alert">{error}</div>}
      <div className="form-row">
        <label>Time Control</label>
        <select className="select-input" value={preset} onChange={e => setPreset(e.target.value as Exclude<TimeControlPreset, 'custom'>)}>
          {PRESET_LIST.map(p => (
            <option key={p} value={p}>{TIME_CONTROL_PRESETS[p].label}</option>
          ))}
        </select>
      </div>
      <div className="form-row">
        <label>Your Side</label>
        <select className="select-input" value={hostColorPref} onChange={e => setHostColorPref(e.target.value as 'white' | 'black' | 'random')}>
          <option value="random">Random</option>
          <option value="white">White</option>
          <option value="black">Black</option>
        </select>
      </div>
      <div className="form-row">
        <label>Visibility</label>
        <select className="select-input" value={visibility} onChange={e => setVisibility(e.target.value as 'public_lobby' | 'link_only')}>
          <option value="public_lobby">Public Lobby</option>
          <option value="link_only">Invite Link / Code Only</option>
        </select>
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
        <input type="checkbox" checked={rated} onChange={e => setRated(e.target.checked)} />
        Rated (Glicko-2)
      </label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
        <input type="checkbox" checked={allowSpectators} onChange={e => setAllowSpectators(e.target.checked)} />
        Allow Spectators
      </label>
      <button type="submit" className="primary-btn">Create Room & Get Code</button>
    </form>
  )
}

export function JoinRoomPage() {
  const { api } = useClient()
  const navigate = useNavigate()
  const { code } = useParams({ strict: false }) as { code: string }

  const [room, setRoom] = useState<RoomSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)

  useEffect(() => {
    let active = true
    void api.getRoom(code)
      .then(res => { if (active) setRoom(res) })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : 'Room not found') })
    return () => { active = false }
  }, [api, code])

  async function handleJoin(asSpectator: boolean) {
    setJoining(true)
    setError(null)
    try {
      await api.ensureGuestSession()
      const res = await api.joinRoom(code, asSpectator)
      void navigate({
        to: asSpectator ? '/watch/$matchId' : '/match/$matchId',
        params: { matchId: res.matchId },
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room')
      setJoining(false)
    }
  }

  return (
    <div className="card-panel" style={{ maxWidth: 480, margin: '24px auto' }}>
      <h2>Room Invitation: <code>{code.toUpperCase()}</code></h2>
      {error && <div className="banner-alert">{error}</div>}
      {room ? (
        <>
          <p style={{ margin: 0, color: 'var(--ui-muted)' }}>
            Host: <strong>{room.hostDisplayName}</strong> · Time: <strong>{room.preset}</strong> · {room.rated ? 'Rated' : 'Casual'}
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="primary-btn" style={{ flex: 1 }} disabled={joining} onClick={() => void handleJoin(false)}>
              {room.status === 'matched' ? 'Re-enter Match' : 'Join & Play'}
            </button>
            {room.allowSpectators && room.status === 'matched' && (
              <button type="button" className="secondary-btn" disabled={joining} onClick={() => void handleJoin(true)}>
                Spectate
              </button>
            )}
          </div>
          <a href={`chess12://join/${room.roomCode}`} className="secondary-btn">
            Open in Desktop / Mobile App
          </a>
        </>
      ) : !error ? (
        <p style={{ color: 'var(--ui-muted)' }}>Loading room details...</p>
      ) : null}
    </div>
  )
}
