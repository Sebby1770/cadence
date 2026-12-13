import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui'

export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <section role="alert" className="card-base mx-auto max-w-lg space-y-3 p-6">
      <h1 className="font-display text-3xl">This page couldn’t load</h1>
      <p className="text-sm text-muted-foreground">Reload to get the latest version of Cadence, or choose another page from the menu.</p>
      <Button onClick={() => window.location.reload()}>Reload page</Button>
    </section>
  }
}
