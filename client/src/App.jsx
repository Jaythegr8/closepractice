import { Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Chat from './components/Chat';
import Results from './components/Results';
import ManagerDashboard from './components/ManagerDashboard';
import CommunityManagement from './components/CommunityManagement';
import Leaderboard from './components/Leaderboard';
import { getToken } from './api';

function ProtectedRoute({ children }) {
  if (!getToken()) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const [userName, setUserName] = useState(localStorage.getItem('userName') || '');
  const [isManager, setIsManager] = useState(localStorage.getItem('isManager') === 'true');

  const handleLogin = (name, manager) => {
    setUserName(name);
    setIsManager(manager);
    localStorage.setItem('isManager', manager ? 'true' : 'false');
  };

  return (
    <div style={styles.app}>
      <Routes>
        <Route path="/login" element={
          userName ? <Navigate to="/dashboard" replace /> : <Login onLogin={handleLogin} />
        } />
        <Route path="/dashboard" element={
          <ProtectedRoute>
            <Dashboard userName={userName} isManager={isManager} />
          </ProtectedRoute>
        } />
        <Route path="/chat/:scenarioId" element={
          <ProtectedRoute>
            <Chat userName={userName} />
          </ProtectedRoute>
        } />
        <Route path="/results/:sessionId" element={
          <ProtectedRoute>
            <Results userName={userName} />
          </ProtectedRoute>
        } />
        <Route path="/leaderboard" element={
          <ProtectedRoute>
            <Leaderboard userName={userName} isManager={isManager} />
          </ProtectedRoute>
        } />
        <Route path="/manager/dashboard" element={
          <ProtectedRoute>
            <ManagerDashboard userName={userName} isManager={isManager} />
          </ProtectedRoute>
        } />
        <Route path="/manager/communities" element={
          <ProtectedRoute>
            <CommunityManagement userName={userName} />
          </ProtectedRoute>
        } />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </div>
  );
}

const styles = {
  app: {
    minHeight: '100vh',
    background: '#f5f7fa'
  }
};