import { ChessApiClient, MatchSocketClient, useAuthStore, usePreferencesStore, useSocketStore, type PlatformAdapter } from '@chess12/ui-core'
import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { Suspense, useEffect, useMemo, type ComponentType } from 'react'
import { ClientContext } from './ClientContext.js'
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

function ShellLayout() {
  const theme = usePreferencesStore(s => s.theme)
  const boardTheme = usePreferencesStore(s => s.boardTheme)
  const user = useAuthStore(s => s.user)
  const socketStatus = useSocketStore(s => s.status)

  return (
    <div className="online-shell" data-theme={theme} data-board={boardTheme}>
      <header className="online-nav">
        <Link to="/" className="online-brand">
          <span>12×12 Tactical Chess</span>
          <span className="online-brand-badge">CROSS-PLAY</span>
        </Link>
        <nav className="online-nav-links">
          <Link to="/" className="online-nav-link">Play</Link>
          <Link to="/room/new" className="online-nav-link">Create Room</Link>
          <Link to="/watch" className="online-nav-link">Watch</Link>
          <Link to="/leaderboard" className="online-nav-link">Leaderboard</Link>
          <Link to="/history" className="online-nav-link">History</Link>
          <Link to="/settings" className="online-nav-link">Settings</Link>
        </nav>
        <div className="online-user-pill">
          <span className={`online-status-dot ${socketStatus}`} title={`Realtime: ${socketStatus}`} />
          <span>{user ? `${user.displayName}${user.elo ? ` · ${user.elo}` : ''}` : 'Guest Ready'}</span>
          {!user && <Link to="/auth/login" className="secondary-btn">Sign In</Link>}
        </div>
      </header>
      <main className="online-main">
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
    const profileRoute = createRoute({ getParentRoute: () => rootRoute, path: '/profile/$userId', component: ProfilePage })
    const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage })
    const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/login', component: LoginPage })
    const registerRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/register', component: RegisterPage })
    const callbackRoute = createRoute({ getParentRoute: () => rootRoute, path: '/auth/callback', component: AuthCallbackPage })

    const children = [
      hubRoute, queueRoute, newRoomRoute, joinRoute, matchRoute,
      watchListRoute, watchMatchRoute, historyRoute, replayRoute,
      leaderboardRoute, profileRoute, settingsRoute, loginRoute,
      registerRoute, callbackRoute,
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
    void services.api.ensureGuestSession().catch(() => undefined)
    return () => {
      services.socket.disconnect()
    }
  }, [services])

  return (
    <ClientContext.Provider value={services}>
      <RouterProvider router={router} />
    </ClientContext.Provider>
  )
}
