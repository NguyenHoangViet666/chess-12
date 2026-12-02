import { useAuthStore } from '@chess12/ui-core'
import { Icon } from '@chess12/ui-dom'
import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

type FriendsOverview = Awaited<ReturnType<ReturnType<typeof useClient>['api']['listFriends']>>
type BlockedList = Awaited<ReturnType<ReturnType<typeof useClient>['api']['listBlocked']>>['blocked']
type InvitationsList = Awaited<ReturnType<ReturnType<typeof useClient>['api']['listInvitations']>>['invitations']

export function SocialPage() {
  const { api, socket } = useClient()
  const user = useAuthStore(s => s.user)
  const navigate = useNavigate()

  const [overview, setOverview] = useState<FriendsOverview>({ friends: [], incoming: [], outgoing: [] })
  const [blocked, setBlocked] = useState<BlockedList>([])
  const [invitations, setInvitations] = useState<InvitationsList>([])
  const [targetUsername, setTargetUsername] = useState('')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setError(null)
    try {
      await api.ensureGuestSession()
      const [fr, bl, inv] = await Promise.all([
        api.listFriends(),
        api.listBlocked(),
        api.listInvitations(),
      ])
      setOverview(fr)
      setBlocked(bl.blocked)
      setInvitations(inv.invitations)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load social directory')
    } finally {
      setLoading(false)
    }
  }, [api])

  useEffect(() => {
    void refresh()
    const unsub = socket.onSocialEvent(() => {
      void refresh()
    })
    return unsub
  }, [refresh, socket])

  async function handleSendRequest(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const clean = targetUsername.trim()
    if (!clean) return
    try {
      const res = await api.sendFriendRequest(clean)
      setTargetUsername('')
      setNotice(`Friend request ${res.status} for @${clean}.`)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send friend request')
    }
  }

  async function handleRespondFriend(friendshipId: number, accept: boolean) {
    setError(null)
    try {
      await api.respondFriendRequest(friendshipId, accept)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update friend request')
    }
  }

  async function handleRemoveFriend(userId: string) {
    setError(null)
    try {
      await api.removeFriend(userId)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove friend')
    }
  }

  async function handleRespondInvite(inviteId: number, accept: boolean) {
    setError(null)
    try {
      const res = await api.respondRoomInvite(inviteId, accept)
      if (accept && res.matchId) {
        void navigate({ to: '/match/$matchId', params: { matchId: res.matchId } })
        return
      }
      if (accept && res.roomCode) {
        void navigate({ to: '/join/$code', params: { code: res.roomCode } })
        return
      }
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not respond to invitation')
    }
  }

  async function handleUnblock(userId: string) {
    setError(null)
    try {
      await api.unblockUser(userId)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unblock user')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {error && <div className="banner-alert is-danger"><span>{error}</span></div>}
      {notice && <div className="banner-alert is-info"><span>{notice}</span></div>}

      <div className="social-grid">
        <section className="card-panel">
          <h2><Icon name="user" /> Friends & Requests</h2>
          {user?.accountType === 'guest' && (
            <p className="muted-text" style={{ margin: 0 }}>
              Note: Guests can add registered friends by username; upgrade your account in{' '}
              <Link to="/settings">Settings</Link> so others can find your username easily.
            </p>
          )}
          <form onSubmit={e => void handleSendRequest(e)} className="chat-form">
            <input
              className="text-input"
              placeholder="Add friend by exact username..."
              value={targetUsername}
              onChange={e => setTargetUsername(e.target.value)}
            />
            <button type="submit" className="primary-btn">Send Request</button>
          </form>

          {loading ? (
            <p className="muted-text">Loading friends...</p>
          ) : (
            <>
              {overview.incoming.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <h3>Incoming Requests ({overview.incoming.length})</h3>
                  {overview.incoming.map(req => (
                    <div key={req.friendshipId} className="switch-row">
                      <span>
                        <strong>{req.displayName}</strong> <span className="muted-text">@{req.username}</span>
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="primary-btn" onClick={() => void handleRespondFriend(req.friendshipId, true)}>
                          Accept
                        </button>
                        <button type="button" className="secondary-btn" onClick={() => void handleRespondFriend(req.friendshipId, false)}>
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {overview.outgoing.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <h3>Pending Sent ({overview.outgoing.length})</h3>
                  {overview.outgoing.map(req => (
                    <div key={req.friendshipId} className="switch-row">
                      <span>{req.displayName} (@{req.username})</span>
                      <span className="muted-text">Pending</span>
                    </div>
                  ))}
                </div>
              )}

              {overview.friends.length === 0 ? (
                <p className="muted-text" style={{ margin: 0 }}>No accepted friends yet.</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Rapid Elo</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {overview.friends.map(fr => (
                      <tr key={fr.userId}>
                        <td>
                          <Link to="/profile/$userId" params={{ userId: fr.userId }}>
                            {fr.displayName}
                          </Link>{' '}
                          <span className="muted-text">@{fr.username}</span>
                        </td>
                        <td className="mono-code">{fr.elo}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button type="button" className="secondary-btn is-danger" onClick={() => void handleRemoveFriend(fr.userId)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card-panel">
            <h2><Icon name="globe" /> Room Invitations ({invitations.length})</h2>
            {invitations.length === 0 ? (
              <p className="muted-text" style={{ margin: 0 }}>No active room invitations.</p>
            ) : (
              invitations.map(inv => (
                <div key={inv.id} className="switch-row">
                  <div>
                    <strong>{inv.inviterDisplayName}</strong> invited you to{' '}
                    <code className="mono-code">{inv.roomCode}</code>
                    <div className="muted-text">{inv.preset} · {inv.rated ? 'Rated' : 'Casual'}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="primary-btn" onClick={() => void handleRespondInvite(inv.id, true)}>
                      Join
                    </button>
                    <button type="button" className="secondary-btn" onClick={() => void handleRespondInvite(inv.id, false)}>
                      Decline
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="card-panel">
            <h2><Icon name="flag" /> Blocked Players ({blocked.length})</h2>
            {blocked.length === 0 ? (
              <p className="muted-text" style={{ margin: 0 }}>You have not blocked any players.</p>
            ) : (
              blocked.map(b => (
                <div key={b.userId} className="switch-row">
                  <div>
                    <strong>{b.displayName}</strong> <span className="muted-text">@{b.username}</span>
                    {b.reason && <div className="muted-text">{b.reason}</div>}
                  </div>
                  <button type="button" className="secondary-btn" onClick={() => void handleUnblock(b.userId)}>
                    Unblock
                  </button>
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
