import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { DateRangeProvider } from './contexts/DateRangeContext';
import { AgentProvider } from './contexts/AgentContext';
import {
  LayoutModeProvider,
  useLayoutMode,
  isSimplePath,
  isUniversalPath,
  landingPathFor,
} from './contexts/LayoutModeContext';
import Layout from './components/Layout';
import SimpleLayout from './components/SimpleLayout';
import UniversalLayout from './components/UniversalLayout';
import Login from './components/Login';
import ActionCenter from './pages/ActionCenter';
import Dashboard from './pages/Dashboard';
import Users from './pages/Users';
import Agents from './pages/Agents';
// AgentDetails removed — functionality moved to Campaigns, AdSets, Ads, Performance pages
import AdSets from './pages/AdSets';
import Performance from './pages/Performance';
import Campaigns from './pages/Campaigns';
import Ads from './pages/Ads';
import Audiences from './pages/Audiences';
import PixelEvents from './pages/PixelEvents';
import TopCreatives from './pages/TopCreatives';
import SimpleToday from './pages/simple/SimpleToday';
import SimpleYourAds from './pages/simple/SimpleYourAds';
import SimpleMakeMore from './pages/simple/SimpleMakeMore';
import SimpleTopCreatives from './pages/simple/SimpleTopCreatives';
import UniversalToday from './pages/universal/UniversalToday';
import UniversalAccounts from './pages/universal/UniversalAccounts';
import UniversalRules from './pages/universal/UniversalRules';
import UniversalActivity from './pages/universal/UniversalActivity';
import { ToastContainer, useToast } from './components/Toast';

/* Picks the right shell for the current route. Path always wins over
 *  preference — the preference only controls what '/' redirects to.
 *    /today, /your-ads, /make-more, /creatives → SimpleLayout
 *    /u/today, /u/accounts, /u/rules, /u/activity → UniversalLayout
 *    everything else → Layout (complex) */
const ShellDispatcher: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  if (isSimplePath(pathname))    return <SimpleLayout>{children}</SimpleLayout>;
  if (isUniversalPath(pathname)) return <UniversalLayout>{children}</UniversalLayout>;
  return <Layout>{children}</Layout>;
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const token = localStorage.getItem('access_token');

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AgentProvider>
      <DateRangeProvider>
        <ShellDispatcher>{children}</ShellDispatcher>
      </DateRangeProvider>
    </AgentProvider>
  );
};

/** Renders the default landing page based on the user's preferred mode. */
const HomeRedirect: React.FC = () => {
  const { mode } = useLayoutMode();
  return <Navigate to={landingPathFor(mode)} replace />;
};

const AppContent: React.FC = () => {
  const { toasts, removeToast } = useToast();

  return (
    <>
      <Router>
        <LayoutModeProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <Routes>
                    {/* Simple mode routes */}
                    <Route path="/today" element={<SimpleToday />} />
                    <Route path="/your-ads" element={<SimpleYourAds />} />
                    <Route path="/make-more" element={<SimpleMakeMore />} />
                    <Route path="/creatives" element={<SimpleTopCreatives />} />

                    {/* Universal mode routes */}
                    <Route path="/u/today" element={<UniversalToday />} />
                    <Route path="/u/accounts" element={<UniversalAccounts />} />
                    <Route path="/u/rules" element={<UniversalRules />} />
                    <Route path="/u/activity" element={<UniversalActivity />} />

                    {/* Complex mode routes */}
                    <Route path="/action-center" element={<ActionCenter />} />
                    <Route path="/performance" element={<Performance />} />
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/campaigns" element={<Campaigns />} />
                    <Route path="/ad-sets" element={<AdSets />} />
                    <Route path="/ads" element={<Ads />} />
                    <Route path="/audiences" element={<Audiences />} />
                    <Route path="/agents" element={<Agents />} />
                    <Route path="/users" element={<Users />} />
                    <Route path="/top-creatives" element={<TopCreatives />} />
                    <Route path="/pixel-events" element={<PixelEvents />} />

                    <Route path="/" element={<HomeRedirect />} />
                  </Routes>
                </ProtectedRoute>
              }
            />
          </Routes>
        </LayoutModeProvider>
      </Router>
      <ToastContainer toasts={toasts} onClose={removeToast} />
    </>
  );
};

const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
};

export default App;
