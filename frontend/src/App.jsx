/**
 * App.jsx — Root component.
 *
 * Changes from original:
 *   - Added 'Register' and 'Login' to page routing
 *   - Auth guard: unverified users see Login, not Dashboard
 *   - onNavigate prop passed to all pages so any page can switch routes
 *   - logout() wired through useAuth — clears token + redirects to Login
 *   - Topbar and Sidebar receive onLogout prop
 */

import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';

import Topbar      from './components/Topbar';
import Sidebar     from './components/Sidebar';
import Dashboard   from './pages/Dashboard';
import Members     from './pages/Members';
import AddMember   from './pages/AddMember';
import FamilyTree  from './pages/FamilyTree';
import Certificate from './pages/Certificate';
import Search      from './pages/Search';
import Login       from './pages/Login';
import Register    from './pages/Register';

import './index.css';

function AppInner() {
  const { isLoggedIn, loading, logout } = useAuth();
  const [activePage, setActivePage]     = useState('Dashboard');

  // While AuthContext checks the stored token — show nothing
  if (loading) {
    return (
      <div style={splashStyle}>
        <span style={{ fontSize: 48 }}>🌳</span>
        <p style={{ color: '#9CA3AF', fontFamily: 'Segoe UI, sans-serif', marginTop: 12 }}>
          Loading Vanshavad...
        </p>
      </div>
    );
  }

  // ── Not logged in: show Login or Register only ─────────────
  if (!isLoggedIn) {
    if (activePage === 'Register') {
      return <Register onNavigate={setActivePage} />;
    }
    return <Login onNavigate={setActivePage} />;
  }

  // ── Logged in: render full shell ───────────────────────────
  const handleLogout = () => {
    logout();
    setActivePage('Login');
  };

  const renderPage = () => {
    const props = { onNavigate: setActivePage };
    switch (activePage) {
      case 'Dashboard':   return <Dashboard   {...props} />;
      case 'Members':     return <Members     {...props} />;
      case 'Add member':  return <AddMember   {...props} />;
      case 'Family tree': return <FamilyTree  {...props} />;
      case 'Certificate': return <Certificate {...props} />;
      case 'Search':      return <Search      {...props} />;
      default:            return <Dashboard   {...props} />;
    }
  };

  return (
    <div className="shell">
      <Topbar
        activePage={activePage}
        onNavigate={setActivePage}
        onLogout={handleLogout}
      />
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        onLogout={handleLogout}
      />
      {renderPage()}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}

const splashStyle = {
  display: 'flex', flexDirection: 'column',
  alignItems: 'center', justifyContent: 'center',
  height: '100vh', background: '#F7F8FA',
};