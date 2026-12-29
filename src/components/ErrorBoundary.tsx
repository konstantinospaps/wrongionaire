import { Component, type ReactNode } from 'react'
import { t } from '../copy'
import { Button } from './Button'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    console.error(error)
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="gutter grid min-h-dvh place-content-center justify-items-center gap-4 text-center" role="alert">
        <h1 className="font-display text-3xl font-bold">{t.crash.title}</h1>
        <p className="text-haze">{t.crash.text}</p>
        <Button onClick={() => location.reload()}>{t.crash.reload}</Button>
      </main>
    )
  }
}
