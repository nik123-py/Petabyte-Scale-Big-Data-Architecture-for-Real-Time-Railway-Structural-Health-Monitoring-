import { useState, useEffect, useRef, useCallback } from 'react'

const WS_URL = `ws://${window.location.host}/ws`

/**
 * useWebSocket — connects to the backend WS endpoint and returns live state.
 * Reconnects automatically with exponential backoff (cap: 15s).
 */
export function useWebSocket() {
  const [state,    setState]    = useState(null)
  const [status,   setStatus]   = useState('connecting')  // connecting | open | closed | error
  const wsRef     = useRef(null)
  const retryRef  = useRef(0)
  const timerRef  = useRef(null)

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return

    setStatus('connecting')
    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => {
      setStatus('open')
      retryRef.current = 0
    }

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data)
        if (data.type === 'state_update') {
          setState(data)
        }
      } catch { /* malformed frame — ignore */ }
    }

    ws.onclose  = () => {
      setStatus('closed')
      const delay = Math.min(1000 * 2 ** retryRef.current, 15000)
      retryRef.current += 1
      timerRef.current = setTimeout(connect, delay)
    }

    ws.onerror  = () => {
      setStatus('error')
      ws.close()
    }
  }, [])

  useEffect(() => {
    connect()
    return () => {
      clearTimeout(timerRef.current)
      wsRef.current?.close()
    }
  }, [connect])

  return { state, status }
}

export default useWebSocket
