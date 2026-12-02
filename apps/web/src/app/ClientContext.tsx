import { ChessApiClient, MatchSocketClient, type PlatformAdapter } from '@chess12/ui-core'
import { createContext, useContext } from 'react'

export interface ClientServices {
  adapter: PlatformAdapter
  api: ChessApiClient
  socket: MatchSocketClient
}

export const ClientContext = createContext<ClientServices | null>(null)

export function useClient(): ClientServices {
  const ctx = useContext(ClientContext)
  if (!ctx) throw new Error('useClient must be used inside ClientContext.Provider')
  return ctx
}
