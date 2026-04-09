import React, { createContext, useContext, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useWebSocket } from './hooks/useWebSocket'
import Sidebar from './components/layout/Sidebar'
import TopBar from './components/layout/TopBar'
import AlertBanner from './components/events/AlertBanner'
import CorridorDashboard from './pages/CorridorDashboard'
import SignalDrilldown from './pages/SignalDrilldown'
import HistoricalAnalytics from './pages/HistoricalAnalytics'
import AlertManagement from './pages/AlertManagement'
import SystemObservability from './pages/SystemObservability'

// ── Global live-state context ─────────────────────────────────────────────────
export const LiveContext = createContext(null)
export const useLive = () => useContext(LiveContext)

export default function App() {
  const { state: wsState, status } = useWebSocket()
  const [dismissedAlerts, setDismissedAlerts] = useState(new Set())

  const activeAlerts = wsState?.active_alerts?.filter(
    a => a.status === 'ACTIVE' && !dismissedAlerts.has(a.alert_id)
  ) ?? []

  const topAlert = activeAlerts[0] ?? null

  return (
    <LiveContext.Provider value={{ wsState, wsStatus: status }}>
      <BrowserRouter>
        <div className="app-layout">
          <Sidebar />
          <TopBar wsStatus={status} metrics={wsState?.metrics} />

          {/* Critical alert banner */}
          {topAlert && (
            <AlertBanner
              alert={topAlert}
              onDismiss={() =>
                setDismissedAlerts(prev => new Set([...prev, topAlert.alert_id]))
              }
            />
          )}

          <main className="main-content" style={{ paddingTop: topAlert ? 40 : 0 }}>
            <Routes>
              <Route path="/"          element={<CorridorDashboard />} />
              <Route path="/drilldown" element={<SignalDrilldown />} />
              <Route path="/analytics" element={<HistoricalAnalytics />} />
              <Route path="/alerts"    element={<AlertManagement />} />
              <Route path="/system"    element={<SystemObservability />} />
              <Route path="*"          element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </BrowserRouter>
    </LiveContext.Provider>
  )
}
