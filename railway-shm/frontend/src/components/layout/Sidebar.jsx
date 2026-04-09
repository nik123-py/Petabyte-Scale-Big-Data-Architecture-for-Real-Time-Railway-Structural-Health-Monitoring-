import React from 'react'
import { NavLink } from 'react-router-dom'

const NAV = [
  {
    label: 'Operations',
    items: [
      { to: '/',          icon: MapIcon,      label: 'Corridor Overview' },
      { to: '/drilldown', icon: WaveIcon,      label: 'Signal Drilldown' },
      { to: '/alerts',    icon: AlertIcon,     label: 'Alert Management' },
    ],
  },
  {
    label: 'Analytics',
    items: [
      { to: '/analytics', icon: ChartIcon,     label: 'Archive Explorer' },
    ],
  },
  {
    label: 'Infrastructure',
    items: [
      { to: '/system',    icon: ServerIcon,    label: 'System Health' },
    ],
  },
]

export default function Sidebar() {
  return (
    <nav className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-mark">RAILSENSE</div>
        <div className="brand-sub">DAS Monitoring ·  NW Corridor</div>
      </div>

      <div className="sidebar-nav">
        {NAV.map(section => (
          <div key={section.label}>
            <div className="nav-section-label">{section.label}</div>
            {section.items.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
              >
                <item.icon className="nav-icon" />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </div>

      <div className="sidebar-footer">
        <div className="stat-row">
          <span className="stat-row-key">Corridor</span>
          <span className="stat-row-value" style={{ fontSize: 10 }}>NW-001</span>
        </div>
        <div className="stat-row">
          <span className="stat-row-key">Length</span>
          <span className="stat-row-value">40 km</span>
        </div>
        <div className="stat-row">
          <span className="stat-row-key">Resolution</span>
          <span className="stat-row-value">1 m</span>
        </div>
        <div className="stat-row" style={{ borderBottom: 'none' }}>
          <span className="stat-row-key">Version</span>
          <span className="stat-row-value">v1.0.0</span>
        </div>
      </div>
    </nav>
  )
}

// ── SVG Icons ─────────────────────────────────────────────────────────────────
function MapIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M1 4l4-2 6 2 4-2v10l-4 2-6-2-4 2V4z" strokeLinejoin="round"/>
      <path d="M5 2v10M11 4v10"/>
    </svg>
  )
}

function WaveIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M1 8 C3 4, 4 4, 5 8 S7 12, 8 8 S10 4, 11 8 S13 12, 15 8" strokeLinecap="round"/>
    </svg>
  )
}

function AlertIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M8 2L15 14H1L8 2z" strokeLinejoin="round"/>
      <path d="M8 6v4M8 12v.5" strokeLinecap="round"/>
    </svg>
  )
}

function ChartIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="1" y="9" width="3" height="5" rx="0.5"/>
      <rect x="6" y="5" width="3" height="9" rx="0.5"/>
      <rect x="11" y="2" width="3" height="12" rx="0.5"/>
    </svg>
  )
}

function ServerIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="1" y="2" width="14" height="5" rx="1"/>
      <rect x="1" y="9" width="14" height="5" rx="1"/>
      <circle cx="12.5" cy="4.5" r="0.8" fill="currentColor" stroke="none"/>
      <circle cx="12.5" cy="11.5" r="0.8" fill="currentColor" stroke="none"/>
    </svg>
  )
}
