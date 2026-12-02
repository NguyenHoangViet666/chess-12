import { ChessApiClient, MatchSocketClient, type PlatformAdapter } from '@chess12/ui-core'
import { createContext, useContext } from 'react'

export interface MobileClientServices {
  adapter: PlatformAdapter
  api: ChessApiClient
  socket: MatchSocketClient
}

export const MobileClientContext = createContext<MobileClientServices | null>(null)

export function useMobileClient(): MobileClientServices {
  const ctx = useContext(MobileClientContext)
  if (!ctx) throw new Error('useMobileClient must be used inside MobileClientContext.Provider')
  return ctx
}
