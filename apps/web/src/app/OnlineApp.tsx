import {
  ChessApiClient,
  MatchSocketClient,
  useAuthStore,
  usePreferencesStore,
  useSocketStore,
  type BoardThemeId,
  type PlatformAdapter,
  type ThemeMode,
  type VfxTier,
} from '@chess12/ui-core'
import { Icon, PieceGlyphDefs } from '@chess12/ui-dom'
import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState,
} from '@tanstack/react-router'
import { Suspense, useEffect, useMemo, useState, type ComponentType } from 'react'
import { ClientContext, useClient } from './ClientContext.js'
import { HubPage } from '../pages/HubPage.js'
import { MatchPage } from '../pages/MatchPage.js'
import { JoinRoomPage, NewRoomPage, QueuePage } from '../pages/RoomPages.js'
import {
  AuthCallbackPage,
  HistoryPage,
  LeaderboardPage,
  LoginPage,
  ProfilePage,
  RegisterPage,
  ReplayPage,
  SettingsPage,
  WatchListPage,
} from '../pages/SecondaryPages.js'
import { SocialPage } from '../pages/SocialPage.js'

function ShellLayout() {
  const { adapter } = useClient()
  const theme = usePreferencesStore(s => s.theme)
  const boardTheme = usePreferencesStore(s => s.boardTheme)
  const soundEnabled = usePreferencesStore(s => s.soundEnabled)
  const setSoundEnabled = usePreferencesStore(s => s.setSoundEnabled)
  const user = useAuthStore(s => s.user)
  const socketStatus = useSocketStore(s => s.status)
  const pathname = useRouterState({ select: s => s.location.pathname })
  const [drawerOpen, setDrawerOpen] = useState(false)

  const isPractice = pathname === '/practice/bot'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.boardTheme = boardTheme
  }, [theme, boardTheme])

  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  const navLinks = (
    <>
      <Link to="/" className="online-nav-link"><Icon name="play" /> Play</Link>
      <Link to="/room/new" className="online-nav-link"><Icon name="spark" /> Create Room</Link>
      <Link to="/watch" className="online-nav-link"><Icon name="eye" /> Watch</Link>
      <Link to="/leaderboard" className="online-nav-link"><Icon name="trophy" /> Leaderboard</Link>
      <Link to="/friends" className="online-nav-link"><Icon name="user" /> Friends</Link>
      <Link to="/history" className="online-nav-link"><Icon name="book" /> History</Link>
      <Link to="/settings" className="online-nav-link"><Icon name="settings" /> Settings</Link>
    </>
  )

  return (
    <div className="online-shell">
      <PieceGlyphDefs />

      {!isPractice ? (
        <>
          <header className="online-nav">
            <Link to="/" className="online-brand">
              <Icon name="brand" />
              <span>12×12 Tactical Chess</span>
              <span className="online-brand-badge">CROSS-PLAY</span>
            </Link>

            <nav className="online-nav-links" aria-label="Primary navigation">
              {navLinks}
            </nav>

            <div className="online-nav-right">
              <button
                type="button"
                className="icon-btn-sm"
                title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
                aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
                onClick={() => {
                  const next = !soundEnabled
                  setSoundEnabled(next)
                  void adapter.setPref('soundEnabled', String(next))
                }}
              >
                {soundEnabled ? '🔊' : '🔇'}
              </button>

              {user ? (
                <Link
                  to="/profile/$userId"
                  params={{ userId: user.userId }}
                  className="online-user-pill"
                  title="Open profile"
                >
                  <span className={`online-status-dot ${socketStatus}`} title={`Realtime: ${socketStatus}`} />
                  <span>{user.displayName}{user.elo ? ` · ${user.elo}` : ''}</span>
                </Link>
              ) : (
                <span className="online-user-pill">
                  <span className={`online-status-dot ${socketStatus}`} title={`Realtime: ${socketStatus}`} />
                  <span>Connecting...</span>
                </span>
              )}

              {(!user || user.accountType === 'guest') && (
                <Link to="/auth/login" className="secondary-btn">Sign In</Link>
              )}

              <button
                type="button"
                className="nav-toggle"
                aria-label="Toggle navigation menu"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen(v => !v)}
              >
                {drawerOpen ? <Icon name="close" /> : '☰'}
              </button>
            </div>
          </header>

          {drawerOpen && (
            <nav className="mobile-nav-drawer" aria-label="Mobile navigation">
              {navLinks}
            </nav>
          )}
        </>
      ) : (
        <div className="practice-exit-bar">
          <span>Offline Bot Practice Arena (Isolated local engine)</span>
          <Link to="/" className="secondary-btn">← Back to Online Arena</Link>
        </div>
      )}

      <main className={`online-main${isPractice ? ' is-practice' : ''}`}>
        <Outlet />
      </main>
    </div>
  )
}

export function OnlineApp({
  adapter,
  botPracticeComponent: BotPracticeComponent,
  initialPath,
}: {
  adapter: PlatformAdapter
  botPracticeComponent?: ComponentType
  initialPath?: string
}) {
  const services = useMemo(() => {
    const api = new ChessApiClient(adapter)
    const socket = new MatchSocketClient(adapter, api)
    return { adapter, api, socket }
  }, [adapter])

  const router = useMemo(() => {
    const rootRoute = createRootRoute({ component: ShellLayout })
    const hubRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => <HubPage hasBotPractice={Boolean(BotPracticeComponent)} />,
    })
    const queueRoute = createRoute({ getParentRoute: () => rootRoute, path: '/play/queue', component: QueuePage })
    const newRoomRoute = createRoute({ getParentRoute: () => rootRoute, path: '/room/new', component: NewRoomPage })
    const joinRoute = createRoute({ getParentRoute: () => rootRoute, path: '/join/$code', component: JoinRoomPage })
    const matchRoute = createRoute({ getParentRoute: () => rootRoute, path: '/match/$matchId', component: () => <MatchPage /> })
    const watchListRoute = createRoute({ getParentRoute: () => rootRoute, path: '/watch', component: WatchListPage })
    const watchMatchRoute = createRoute({ getParentRoute: () => rootRoute, path: '/watch/$matchId', component: () => <MatchPage spectateOnly /> })
    const historyRoute = createRoute({ getParentRoute: () => rootRoute, path: '/history', component: HistoryPage })
    const replayRoute = createRoute({ getParentRoute: () => rootRoute, path: '/replay/$matchId', component: ReplayPage })
    const leaderboardRoute = createRoute({ getParentRoute: () => rootRoute, path: '/leaderboard', component: LeaderboardPage })
    const friendsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/friends', component: SocialPage })
    const profileRoute = createRoute({ getParentRoute: () => rootRoute, path: '/profile/$userId', component: ProfilePage })
    const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage })
    const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/login', component: LoginPage })
    const registerRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/register', component: RegisterPage })
    const callbackRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/callback', component: AuthCallbackPage })

    const children = [
      hubRoute, queueRoute, newRoomRoute, joinRoute, matchRoute,
      watchListRoute, watchMatchRoute, historyRoute, replayRoute,
      leaderboardRoute, friendsRoute, profileRoute, settingsRoute,
      loginRoute, registerRoute, callbackRoute,
    ]

    if (BotPracticeComponent) {
      const PracticeComp = BotPracticeComponent
      children.push(
        createRoute({
          getParentRoute: () => rootRoute,
          path: '/practice/bot',
          component: () => (
            <Suspense fallback={<div className="card-panel">Loading offline bot arena...</div>}>
              <PracticeComp />
            </Suspense>
          ),
        }) as unknown as typeof hubRoute,
      )
    }

    const routeTree = rootRoute.addChildren(children)
    return createRouter({ routeTree })
  }, [BotPracticeComponent])

  useEffect(() => {
    if (initialPath) {
      void router.navigate({ to: initialPath as '/' })
    }
  }, [initialPath, router])

  useEffect(() => {
    let active = true
    void (async () => {
      const prefs = usePreferencesStore.getState()
      const [theme, boardTheme, vfxTier, soundEnabled, premoveEnabled] = await Promise.all([
        adapter.getPref('theme'),
        adapter.getPref('boardTheme'),
        adapter.getPref('vfxTier'),
        adapter.getPref('soundEnabled'),
        adapter.getPref('premoveEnabled'),
      ])
      if (!active) return
      if (theme === 'dark' || theme === 'light') prefs.setTheme(theme as ThemeMode)
      if (boardTheme === 'slate' || boardTheme === 'walnut' || boardTheme === 'obsidian' || boardTheme === 'jade') {
        prefs.setBoardTheme(boardTheme as BoardThemeId)
      }
      if (vfxTier === 'full' || vfxTier === 'reduced' || vfxTier === 'minimal') {
        prefs.setVfxTier(vfxTier as VfxTier)
      }
      if (soundEnabled === 'true' || soundEnabled === 'false') {
        prefs.setSoundEnabled(soundEnabled === 'true')
      }
      if (premoveEnabled === 'true' || premoveEnabled === 'false') {
        prefs.setPremoveEnabled(premoveEnabled === 'true')
      }
    })()

    if (!window.location.pathname.startsWith('/auth/')) {
      void services.api.ensureGuestSession().catch(() => undefined)
    }

    return () => {
      active = false
      services.socket.disconnect()
    }
  }, [adapter, services])

  return (
    <ClientContext.Provider value={services}>
      <RouterProvider router={router} />
    </ClientContext.Provider>
  )
}
