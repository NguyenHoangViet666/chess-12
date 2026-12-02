import { TIME_CONTROL_PRESETS, type TimeControlPreset } from '@chess12/protocol'
import { useAuthStore, type RoomSummary } from '@chess12/ui-core'
import { Icon } from '@chess12/ui-dom'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

const PRESET_LIST = Object.keys(TIME_CONTROL_PRESETS) as Array<Exclude<TimeControlPreset, 'custom'>>

export function QueuePage() {
  const { socket } = useClient()
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { preset?: string; rated?: boolean }
  const matchedRef = useRef(false)

  const [elapsedSec, setElapsedSec] = useState(0)
  const [ratingWindow, setRatingWindow] = useState(150)

  useEffect(() => {
    const timer = window.setInterval(() => setElapsedSec(v => v + 1), 1000)
    const unsubMatch = socket.onMatchFound(matchId => {
      matchedRef.current = true
      void navigate({ to: '/match/$matchId', params: { matchId } })
    })
    const unsubStatus = socket.onQueueStatus(status => {
      setRatingWindow(status.ratingWindow)
    })
    return () => {
      window.clearInterval(timer)
      unsubMatch()
      unsubStatus()
      if (!matchedRef.current) {
        socket.leaveQueue()
      }
    }
  }, [socket, navigate])

  const mins = Math.floor(elapsedSec / 60).toString().padStart(2, '0')
  const secs = (elapsedSec % 60).toString().padStart(2, '0')

  return (
    <div className="card-panel" style={{ maxWidth: 480, margin: '40px auto', textAlign: 'center' }}>
      <h2><Icon name="spark" /> Searching Cross-Play Queue...</h2>
      <div className="mono-code" style={{ fontSize: 28, fontWeight: 700, color: 'var(--accent-ink)' }}>
        {mins}:{secs}
      </div>
      <p className="muted-text" style={{ margin: 0 }}>
        Time control: <strong>{search.preset ?? 'rapid_10_5'}</strong> · {search.rated ? 'Rated (Glicko-2)' : 'Casual'} · Elo window ±{ratingWindow}
      </p>
      <p className="muted-text" style={{ fontSize: 12.5, margin: 0 }}>
        Widening Elo window automatically across Web, Desktop, and Mobile players.
      </p>
      <button
        type="button"
        className="secondary-btn"
        onClick={() => {
          matchedRef.current = true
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
  const user = useAuthStore(s => s.user)
  const isGuest = !user || user.accountType === 'guest'

  const [preset, setPreset] = useState<TimeControlPreset>('rapid_10_5')
  const [customMinutes, setCustomMinutes] = useState(10)
  const [customIncSeconds, setCustomIncSeconds] = useState(5)
  const [hostColorPref, setHostColorPref] = useState<'white' | 'black' | 'random'>('random')
  const [visibility, setVisibility] = useState<'public_lobby' | 'link_only' | 'friends_only' | 'password'>('public_lobby')
  const [password, setPassword] = useState('')
  const [rated, setRated] = useState(false)
  const [allowSpectators, setAllowSpectators] = useState(true)
  const [createdRoom, setCreatedRoom] = useState<RoomSummary | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [friends, setFriends] = useState<Array<{ userId: string; displayName: string; username: string }>>([])
  const [inviteStatus, setInviteStatus] = useState<string | null>(null)

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    try {
      await api.ensureGuestSession()
      await socket.connect()
      const room = await api.createRoom({
        preset,
        ...(preset === 'custom'
          ? {
              customInitialMs: Math.max(1, Math.min(60, customMinutes)) * 60_000,
              customIncrementMs: Math.max(0, Math.min(60, customIncSeconds)) * 1_000,
            }
          : {}),
        hostColorPref,
        visibility,
        ...(visibility === 'password' ? { password } : {}),
        rated: isGuest ? false : rated,
        allowSpectators,
      })
      setCreatedRoom(room)
      void api.listFriends().then(r => setFriends(r.friends)).catch(() => undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room')
    }
  }

  useEffect(() => {
    if (!createdRoom) return
    const unsubRoom = socket.onRoomMatched(payload => {
      if (payload.roomCode === createdRoom.roomCode) {
        void navigate({ to: '/match/$matchId', params: { matchId: payload.matchId } })
      }
    })
    const unsubMatch = socket.onMatchFound(matchId => {
      void navigate({ to: '/match/$matchId', params: { matchId } })
    })
    const timer = window.setInterval(async () => {
      try {
        const latest = await api.getRoom(createdRoom.roomCode)
        if (latest.status === 'matched' && latest.matchId) {
          window.clearInterval(timer)
          void navigate({ to: '/match/$matchId', params: { matchId: latest.matchId } })
        }
      } catch {
        // keep polling as fallback
      }
    }, 2000)
    return () => {
      unsubRoom()
      unsubMatch()
      window.clearInterval(timer)
    }
  }, [createdRoom, api, socket, navigate])

  async function handleCancelRoom() {
    if (!createdRoom) return
    try {
      await api.cancelRoom(createdRoom.roomCode)
      setCreatedRoom(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel room')
    }
  }

  async function handleInviteFriend(friendUserId: string, friendName: string) {
    if (!createdRoom) return
    try {
      await api.sendRoomInvite(createdRoom.roomCode, friendUserId)
      setInviteStatus(`Sent room invite to ${friendName}.`)
    } catch (err) {
      setInviteStatus(err instanceof Error ? err.message : 'Failed to send invite')
    }
  }

  if (createdRoom) {
    const webOrigin = typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? window.location.origin
      : 'http://127.0.0.1:4180'
    const shareUrl = `${webOrigin}/join/${createdRoom.roomCode}`
    const nativeUri = `chess12://join/${createdRoom.roomCode}`
    return (
      <div className="card-panel" style={{ maxWidth: 540, margin: '24px auto' }}>
        <h2><Icon name="spark" /> Room Ready: <code className="mono-code">{createdRoom.roomCode}</code></h2>
        <p className="muted-text" style={{ margin: 0 }}>
          Share this Crockford code or invite link with a friend on Web, Desktop, or Mobile. You will enter automatically once they join.
        </p>
        {error && <div className="banner-alert is-danger"><span>{error}</span></div>}
        <div className="form-row">
          <label>Invite URL</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="text-input mono-code" readOnly value={shareUrl} />
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(shareUrl)
                setCopied(true)
              }}
            >
              <Icon name="copy" /> {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
        <div className="form-row">
          <label>Native App Deep Link</label>
          <input className="text-input mono-code" readOnly value={nativeUri} />
        </div>

        {friends.length > 0 && (
          <div className="form-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
            <label>Invite an Online Friend</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {friends.map(fr => (
                <button
                  key={fr.userId}
                  type="button"
                  className="secondary-btn"
                  onClick={() => void handleInviteFriend(fr.userId, fr.displayName)}
                >
                  Invite {fr.displayName}
                </button>
              ))}
            </div>
            {inviteStatus && <span className="muted-text">{inviteStatus}</span>}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" className="secondary-btn is-danger" onClick={() => void handleCancelRoom()}>
            Cancel Room
          </button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={e => void handleCreate(e)} className="card-panel" style={{ maxWidth: 500, margin: '24px auto' }}>
      <h2><Icon name="globe" /> Create Custom Room</h2>
      {error && <div className="banner-alert is-danger"><span>{error}</span></div>}

      <div className="form-row">
        <label>Time Control</label>
        <select className="select-input" value={preset} onChange={e => setPreset(e.target.value as TimeControlPreset)}>
          {PRESET_LIST.map(p => (
            <option key={p} value={p}>{TIME_CONTROL_PRESETS[p].label}</option>
          ))}
          <option value="custom">Custom Clocks</option>
        </select>
      </div>

      {preset === 'custom' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="form-row">
            <label>Minutes (1–60)</label>
            <input
              type="number"
              min={1}
              max={60}
              className="text-input"
              value={customMinutes}
              onChange={e => setCustomMinutes(Number(e.target.value) || 10)}
            />
          </div>
          <div className="form-row">
            <label>Increment sec (0–60)</label>
            <input
              type="number"
              min={0}
              max={60}
              className="text-input"
              value={customIncSeconds}
              onChange={e => setCustomIncSeconds(Number(e.target.value) || 0)}
            />
          </div>
        </div>
      )}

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
        <select className="select-input" value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)}>
          <option value="public_lobby">Public Lobby</option>
          <option value="link_only">Invite Link / Code Only</option>
          <option value="friends_only">Friends Only</option>
          <option value="password">Password Protected</option>
        </select>
      </div>

      {visibility === 'password' && (
        <div className="form-row">
          <label>Room Password (min 3 chars)</label>
          <input
            type="password"
            minLength={3}
            maxLength={64}
            required
            className="text-input"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
        </div>
      )}

      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5, opacity: isGuest ? 0.65 : 1 }}>
        <input
          type="checkbox"
          disabled={isGuest}
          checked={!isGuest && rated}
          onChange={e => setRated(e.target.checked)}
        />
        Rated (Glicko-2){isGuest ? ' — Sign in / Upgrade required' : ''}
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
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)

  useEffect(() => {
    let active = true
    void api.getRoom(code)
      .then(res => {
        if (!active) return
        setRoom(res)
        if (res.visibility === 'password') setNeedsPassword(true)
      })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : 'Room not found') })
    return () => { active = false }
  }, [api, code])

  async function handleJoin(asSpectator: boolean) {
    setJoining(true)
    setError(null)
    try {
      await api.ensureGuestSession()
      const res = await api.joinRoom(code, asSpectator, password || undefined)
      void navigate({
        to: asSpectator ? '/watch/$matchId' : '/match/$matchId',
        params: { matchId: res.matchId },
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to join room'
      if (msg.toLowerCase().includes('password')) {
        setNeedsPassword(true)
      }
      setError(msg)
      setJoining(false)
    }
  }

  return (
    <div className="card-panel" style={{ maxWidth: 480, margin: '24px auto' }}>
      <h2>Room Invitation: <code className="mono-code">{code.toUpperCase()}</code></h2>
      {error && <div className="banner-alert is-danger"><span>{error}</span></div>}
      {room ? (
        <>
          <p className="muted-text" style={{ margin: 0 }}>
            Host: <strong>{room.hostDisplayName}</strong> · Time: <strong>{room.preset}</strong> · {room.rated ? 'Rated' : 'Casual'} · {room.visibility}
          </p>

          {needsPassword && (
            <div className="form-row">
              <label>Room Password</label>
              <input
                type="password"
                className="text-input"
                placeholder="Enter room password..."
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
          )}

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
        <p className="muted-text">Loading room details...</p>
      ) : null}
    </div>
  )
}
