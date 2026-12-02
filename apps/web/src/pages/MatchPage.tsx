import { PROMOTION_TYPES, type Action, type Color, type Square } from '@chess12/engine/model'
import {
  INITIAL_SELECTION_STATE,
  computeSelectionContext,
  formatTerminationLabel,
  nameOf,
  resolveSquareTap,
  useAuthStore,
  useLiveMatchStore,
  usePreferencesStore,
  useSocketStore,
  type BoardOrientation,
  type BoardSelectionState,
} from '@chess12/ui-core'
import {
  Board,
  BoardSeat,
  Dialog,
  FireNotice,
  Graveyard,
  History,
  Quotas,
  Rules,
  TacticalActionBar,
  type BoardVfxHandle,
} from '@chess12/ui-dom'
import { useNavigate, useParams } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useClient } from '../app/ClientContext.js'

export function MatchPage({ spectateOnly = false }: { spectateOnly?: boolean }) {
  const { matchId } = useParams({ strict: false }) as { matchId: string }
  const { api, socket } = useClient()
  const navigate = useNavigate()

  const user = useAuthStore(s => s.user)
  const vfxTier = usePreferencesStore(s => s.vfxTier)
  const socketStatus = useSocketStore(s => s.status)
  const latencyMs = useSocketStore(s => s.latencyMs)
  const serverClockOffsetMs = useSocketStore(s => s.serverClockOffsetMs)

  const snapshot = useLiveMatchStore(s => s.snapshot)
  const serverGame = useLiveMatchStore(s => s.serverGame)
  const optimisticGame = useLiveMatchStore(s => s.optimisticGame)
  const clocks = useLiveMatchStore(s => s.clocks)
  const premove = useLiveMatchStore(s => s.premove)
  const toast = useLiveMatchStore(s => s.toast)

  const displayGame = optimisticGame ?? serverGame
  const vfxRef = useRef<BoardVfxHandle>(null)

  const myColor: Color | undefined = useMemo(() => {
    if (spectateOnly || !snapshot || !user) return undefined
    if (snapshot.players.white.userId === user.userId) return 'white'
    if (snapshot.players.black.userId === user.userId) return 'black'
    return undefined
  }, [spectateOnly, snapshot, user])

  const [flipped, setFlipped] = useState(false)
  const [selection, setSelection] = useState<BoardSelectionState>(INITIAL_SELECTION_STATE)
  const [sideTab, setSideTab] = useState<'moves' | 'graveyard' | 'quotas'>('moves')
  const [rulesOpen, setRulesOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportCategory, setReportCategory] = useState<'cheating' | 'stalling' | 'harassment' | 'bug_abuse'>('stalling')
  const [reportDesc, setReportDesc] = useState('')
  const [reportSent, setReportSent] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      await socket.connect()
      if (!active) return
      if (spectateOnly) socket.spectateMatch(matchId)
      else socket.joinMatch(matchId)
    })()

    const unsubRematch = socket.onRematchCreated(nextMatchId => {
      void navigate({ to: '/match/$matchId', params: { matchId: nextMatchId } })
    })
    return () => {
      active = false
      unsubRematch()
    }
  }, [matchId, spectateOnly, socket, navigate])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'f' || e.key === 'F') setFlipped(v => !v)
      if (e.key === 'Escape') {
        setSelection(INITIAL_SELECTION_STATE)
        useLiveMatchStore.getState().setPremove(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const orientation: BoardOrientation = useMemo(() => {
    const base: BoardOrientation = myColor === 'black' ? 'black' : 'white'
    if (!flipped) return base
    return base === 'white' ? 'black' : 'white'
  }, [myColor, flipped])

  const canAct = Boolean(
    myColor &&
    snapshot &&
    !snapshot.termination &&
    displayGame.status.kind === 'active' &&
    displayGame.currentPlayer === myColor,
  )

  const ctx = useMemo(
    () => computeSelectionContext(displayGame, selection, canAct, myColor),
    [displayGame, selection, canAct, myColor],
  )

  function commitAction(action: Action) {
    if (!canAct) return
    const ok = socket.submitAction(action)
    if (ok) {
      setSelection(INITIAL_SELECTION_STATE)
    }
  }

  function handleSquare(square: Square) {
    setSelection(prev => resolveSquareTap(displayGame, prev, square, canAct, myColor, commitAction))
  }

  const topColor: Color = orientation === 'white' ? 'black' : 'white'
  const bottomColor: Color = orientation
  const lastTurn = displayGame.moveHistory[displayGame.moveHistory.length - 1]
  const hintSquares = lastTurn ? { from: lastTurn.from, to: lastTurn.to } : null
  const claimable = displayGame.status.kind === 'active' ? displayGame.status.claimable : []
  const termination = snapshot?.termination ?? null

  const opponentUserId = snapshot && myColor
    ? (myColor === 'white' ? snapshot.players.black.userId : snapshot.players.white.userId)
    : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {socketStatus !== 'connected' && (
        <div className="banner-alert">
          <span>Connection: {socketStatus} — attempting seamless resync...</span>
          <button type="button" className="secondary-btn" onClick={() => socket.requestSync()}>Sync Now</button>
        </div>
      )}

      {toast && (
        <div className="banner-alert">
          <span>{toast}</span>
          <button type="button" className="secondary-btn" onClick={() => useLiveMatchStore.getState().clearToast()}>Dismiss</button>
        </div>
      )}

      {snapshot?.pendingDrawOfferBy && snapshot.pendingDrawOfferBy !== myColor && myColor && !termination && (
        <div className="banner-alert" style={{ background: 'rgba(59,130,246,0.14)', borderColor: 'rgba(59,130,246,0.35)', color: '#93c5fd' }}>
          <span>Opponent offered a draw.</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="primary-btn" onClick={() => socket.respondDraw(matchId, true)}>Accept Draw</button>
            <button type="button" className="secondary-btn" onClick={() => socket.respondDraw(matchId, false)}>Decline</button>
          </div>
        </div>
      )}

      {snapshot?.pendingRematchBy && snapshot.pendingRematchBy !== myColor && myColor && termination && (
        <div className="banner-alert" style={{ background: 'rgba(16,185,129,0.14)', borderColor: 'rgba(16,185,129,0.35)', color: '#6ee7b7' }}>
          <span>Opponent wants a rematch (swapped colors).</span>
          <button type="button" className="primary-btn" onClick={() => socket.respondRematch(matchId, true)}>Accept Rematch</button>
        </div>
      )}

      <div className="match-layout">
        <div className="match-board-col">
          <BoardSeat
            color={topColor}
            game={displayGame}
            player={snapshot?.players[topColor]}
            roleText={myColor === topColor ? 'You' : snapshot?.players[topColor]?.platform}
            connected={snapshot?.presence[topColor].connected}
            graceExpiresAtEpochMs={snapshot?.presence[topColor].graceExpiresAtEpochMs}
            clocks={clocks}
            serverClockOffsetMs={serverClockOffsetMs}
            termination={termination}
          />

          <Board
            game={displayGame}
            orientation={orientation}
            selected={ctx.selected?.currentSquare ?? null}
            destinations={ctx.destinations}
            preview={ctx.preview}
            axis={ctx.axis}
            pending={selection.pending?.destination}
            hintSquares={hintSquares}
            premoveSquares={premove && 'destination' in premove && 'pieceId' in premove && displayGame.pieces[premove.pieceId]?.currentSquare
              ? { from: displayGame.pieces[premove.pieceId].currentSquare!, to: premove.destination }
              : null}
            vfxTier={vfxTier}
            vfxRef={vfxRef}
            onSquare={handleSquare}
            onHover={ctx.trackHover ? sq => setSelection(prev => ({ ...prev, hover: sq })) : undefined}
          />

          <BoardSeat
            color={bottomColor}
            game={displayGame}
            player={snapshot?.players[bottomColor]}
            roleText={myColor === bottomColor ? 'You' : snapshot?.players[bottomColor]?.platform}
            connected={snapshot?.presence[bottomColor].connected}
            graceExpiresAtEpochMs={snapshot?.presence[bottomColor].graceExpiresAtEpochMs}
            clocks={clocks}
            serverClockOffsetMs={serverClockOffsetMs}
            termination={termination}
          />

          <TacticalActionBar
            game={displayGame}
            selected={ctx.selected}
            allActions={ctx.allActions}
            timing={selection.timing}
            preview={ctx.preview}
            pending={selection.pending}
            ready={Boolean(ctx.selected?.type === 'dragon' && selection.pending && selection.timing !== 'none')}
            idleText={
              termination
                ? formatTerminationLabel(termination)
                : myColor
                  ? canAct
                    ? 'Select a piece to move, ignite Dragon fire, castle, or resurrect.'
                    : 'Waiting for opponent move...'
                  : `Spectating (${snapshot?.spectatorCount ?? 0} watching)`
            }
            onChangeTiming={timing => setSelection(prev => ({ ...prev, timing }))}
            onConfirmPending={action => commitAction(action)}
            onCancelPending={() => setSelection(prev => ({ ...prev, pending: null }))}
            onTriggerAction={commitAction}
          />
        </div>

        <aside className="match-side-col">
          <div className="card-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 14 }}>
                {termination ? formatTerminationLabel(termination) : snapshot?.rated ? 'Rated Cross-Play' : 'Casual Match'}
              </strong>
              <span style={{ fontSize: 12, color: 'var(--ui-muted)' }}>
                {latencyMs > 0 ? `${latencyMs}ms RTT · ` : ''}{snapshot?.spectatorCount ?? 0} spec
              </span>
            </div>

            <FireNotice game={displayGame} />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="secondary-btn" onClick={() => setFlipped(v => !v)}>Flip (F)</button>
              <button type="button" className="secondary-btn" onClick={() => setRulesOpen(true)}>Rules</button>
              {myColor && !termination && (
                <>
                  <button type="button" className="secondary-btn" onClick={() => socket.offerDraw(matchId)}>Offer Draw</button>
                  {claimable.map(reason => (
                    <button key={reason} type="button" className="primary-btn" onClick={() => socket.claimDraw(matchId, reason)}>
                      Claim {reason}
                    </button>
                  ))}
                  <button type="button" className="secondary-btn" style={{ color: '#f87171' }} onClick={() => socket.resign(matchId)}>
                    Resign
                  </button>
                </>
              )}
              {myColor && termination && (
                <button type="button" className="primary-btn" onClick={() => socket.offerRematch(matchId)}>
                  Rematch
                </button>
              )}
              {opponentUserId && (
                <button type="button" className="secondary-btn" onClick={() => setReportOpen(true)}>
                  Report
                </button>
              )}
            </div>
          </div>

          <div className="card-panel" style={{ minHeight: 380 }}>
            <div className="tab-strip">
              <button type="button" className={`tab-btn ${sideTab === 'moves' ? 'active' : ''}`} onClick={() => setSideTab('moves')}>Moves</button>
              <button type="button" className={`tab-btn ${sideTab === 'graveyard' ? 'active' : ''}`} onClick={() => setSideTab('graveyard')}>Graveyard</button>
              <button type="button" className={`tab-btn ${sideTab === 'quotas' ? 'active' : ''}`} onClick={() => setSideTab('quotas')}>Quotas</button>
            </div>
            {sideTab === 'moves' && <History game={displayGame} />}
            {sideTab === 'graveyard' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Graveyard game={displayGame} color="white" highlightRevivable />
                <Graveyard game={displayGame} color="black" highlightRevivable />
              </div>
            )}
            {sideTab === 'quotas' && <Quotas game={displayGame} />}
          </div>
        </aside>
      </div>

      {selection.promotion.length > 0 && (
        <Dialog title="Choose Promotion Piece" onClose={() => setSelection(prev => ({ ...prev, promotion: [] }))}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {PROMOTION_TYPES.map(pt => {
              const choice = selection.promotion.find(a => a.promotion === pt)
              if (!choice) return null
              return (
                <button key={pt} type="button" className="primary-btn" onClick={() => commitAction(choice)}>
                  {nameOf(pt)}
                </button>
              )
            })}
          </div>
        </Dialog>
      )}

      {selection.riskAction && (
        <Dialog title="Fire Hazard Confirmation" onClose={() => setSelection(prev => ({ ...prev, riskAction: null }))}>
          <p>This square has expiring fire. Moving here will burn the acting piece on expiration.</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                const act = selection.riskAction!
                setSelection(prev => ({ ...prev, riskAction: null }))
                commitAction(act)
              }}
            >
              Confirm Move Anyway
            </button>
            <button type="button" className="secondary-btn" onClick={() => setSelection(prev => ({ ...prev, riskAction: null }))}>
              Cancel
            </button>
          </div>
        </Dialog>
      )}

      {rulesOpen && (
        <Dialog title="12×12 Tactical Chess Rules" wide onClose={() => setRulesOpen(false)}>
          <Rules />
        </Dialog>
      )}

      {reportOpen && opponentUserId && (
        <Dialog title="Report Player" onClose={() => { setReportOpen(false); setReportSent(false) }}>
          {reportSent ? (
            <p>Report submitted to Fair Play moderation queue.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <select className="select-input" value={reportCategory} onChange={e => setReportCategory(e.target.value as 'cheating' | 'stalling' | 'harassment' | 'bug_abuse')}>
                <option value="stalling">Stalling / Abandoning</option>
                <option value="cheating">Suspected Engine / Cheating</option>
                <option value="harassment">Inappropriate Behavior</option>
                <option value="bug_abuse">Bug Exploitation</option>
              </select>
              <textarea
                className="text-input"
                rows={3}
                placeholder="Optional context..."
                value={reportDesc}
                onChange={e => setReportDesc(e.target.value)}
              />
              <button
                type="button"
                className="primary-btn"
                onClick={async () => {
                  await api.fileReport(matchId, opponentUserId, reportCategory, reportDesc)
                  setReportSent(true)
                }}
              >
                Submit Report
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}
