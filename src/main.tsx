import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import './index.css'

// Single shared cache used by every page. Per Layer 3 plan:
// - staleTime: 5 min — pages re-use the same data across navigation;
//   after 5 min any new mount triggers a background refetch.
// - refetchOnWindowFocus: when the user comes back to the tab, the data
//   is silently re-validated.
// - retries: 1 — Mongo-backed reads should be reliable; one bounce is
//   plenty if the backend hiccups.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: 1,
    },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>,
)
