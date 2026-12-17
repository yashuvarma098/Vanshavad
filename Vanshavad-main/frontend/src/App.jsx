/**
 * App.jsx — Root component with route protection and live notification counts.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { getUpcomingBirthdays, getTreeStats } from './api/services';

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
  const [openSecurity, setOpenSecurity] = useState(false);
  const [counts, setCounts]             = useState({ birthdays: 0, pendingLinks: 0 });
  const [familyRevision, setFamilyRevision] = useState(0);

  useEffect(() => {
    if (!isLoggedIn) {
      setCounts({ birthdays: 0, pendingLinks: 0 });
      return;
    }
    let mounted = true;
    Promise.all([
      getUpcomingBirthdays(30).catch(() => ({ birthdays: [] })),
      getTreeStats().catch(() => ({ pending_link_requests: 0 })),
    ]).then(([bData, sData]) => {
      if (!mounted) return;
      setCounts({
        birthdays:    (bData.birthdays || []).length,
        pendingLinks: sData.pending_link_requests || 0,
      });
    });
    return () => { mounted = false; };
  }, [isLoggedIn, activePage, familyRevision]);

  const handleNavigate = useCallback((page) => {
    if (page === 'Settings') {
      setOpenSecurity(true);
      setActivePage('Dashboard');
      return;
    }
    setActivePage(page);
  }, []);

  useEffect(() => {
    const onFamilyChanged = () => setFamilyRevision((revision) => revision + 1);
    const onNavigate = (event) => {
      if (typeof event.detail === 'string') handleNavigate(event.detail);
    };
    window.addEventListener('vanshavad:family-changed', onFamilyChanged);
    window.addEventListener('vanshavad:navigate', onNavigate);
    return () => {
      window.removeEventListener('vanshavad:family-changed', onFamilyChanged);
      window.removeEventListener('vanshavad:navigate', onNavigate);
    };
  }, [handleNavigate]);

  if (loading) {
    return (
      <div style={splashStyle}>
        <span style={{ fontSize: 48 }}>🌳</span>
        <p style={{ color: '#9CA3AF', fontFamily: 'Segoe UI, sans-serif', marginTop: 12 }}>
          Verifying session...
        </p>
      </div>
    );
  }

  // ── Auth Guard: unauthenticated users can only see Login or Register ──
  if (!isLoggedIn) {
    if (activePage === 'Register') {
      return <Register onNavigate={setActivePage} />;
    }
    return <Login onNavigate={setActivePage} />;
  }

  const handleLogout = () => {
    logout();
    setActivePage('Login');
  };

  const renderPage = () => {
    const props = { onNavigate: handleNavigate };
    switch (activePage) {
      case 'Dashboard':
        return (
          <Dashboard
            {...props}
            openSecurityOnMount={openSecurity}
            onClearSecurityFlag={() => setOpenSecurity(false)}
          />
        );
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
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        notifCount={counts.birthdays + counts.pendingLinks}
      />
      <Sidebar
        activePage={activePage}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        birthdayCount={counts.birthdays}
        pendingLinks={counts.pendingLinks}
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