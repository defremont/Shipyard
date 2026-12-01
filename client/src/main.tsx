import React, { Component, type ReactNode } from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'sonner'
import App from './App'
import '@fontsource-variable/inter'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Without a staleTime, every Alt-Tab back into the app refetches every
      // active query at once. Most of these are already on a poll, so a short
      // freshness window collapses the focus stampede without making the UI
      // feel stale.
      staleTime: 3000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
})

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (this.state.error) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: '12px', fontFamily: 'system-ui, sans-serif', color: '#D6D3CD' }}>
          <div style={{ fontSize: '14px', color: '#CF7169' }}>Something went wrong</div>
          <div style={{ fontSize: '12px', color: '#88857F', maxWidth: '400px', textAlign: 'center' }}>{(this.state.error as Error).message}</div>
          <button onClick={() => window.location.reload()} style={{ marginTop: '8px', padding: '6px 16px', background: '#1E1E22', border: '1px solid #2D2D32', borderRadius: '6px', color: '#D6D3CD', cursor: 'pointer', fontSize: '13px' }}>
            Reload
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
          <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: 'hsl(var(--popover))', color: 'hsl(var(--popover-foreground))', border: '1px solid hsl(var(--border))' } }} />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
