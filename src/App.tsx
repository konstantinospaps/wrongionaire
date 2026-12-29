import { useCallback, useEffect, useState } from 'react'
import { inviteCode } from './party/useParty'
import { DailyGame } from './screens/DailyGame'
import { Landing } from './screens/Landing'
import { PartyApp } from './screens/party/PartyApp'
import { SoloGame } from './screens/SoloGame'

type Screen = 'landing' | 'solo' | 'party' | 'daily'

export function App() {
  const [screen, setScreen] = useState<Screen>(() => (inviteCode() ? 'party' : 'landing'))
  const go = useCallback((next: Screen) => {
    setScreen(next)
    window.scrollTo(0, 0)
  }, [])

  // An invite link opened in a tab that already shows the game.
  useEffect(() => {
    const onHash = () => inviteCode() && setScreen('party')
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  switch (screen) {
    case 'landing': return <Landing onSolo={() => go('solo')} onParty={() => go('party')} onDaily={() => go('daily')} />
    case 'solo': return <SoloGame onHome={() => go('landing')} />
    case 'daily': return <DailyGame onHome={() => go('landing')} onSolo={() => go('solo')} />
    case 'party': return <PartyApp onHome={() => go('landing')} onSolo={() => go('solo')} />
  }
}
