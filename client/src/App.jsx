import { Routes, Route, Navigate } from 'react-router-dom';
import { useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Chat from './components/Chat';
import Results from './components/Results';
import { getToken } from './api';

function ProtectedRoute({ children }) {
  if (!getToken()) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const [userName, setUserName] = useState(localStorage.getItem('userName') || '');

  return (
    <div style={styles.app}>
      <Routes>
        <Route path="/login" element={
          userName ? <Navigate to="/dashboard" replace /> : <Login onLogin={(name) => setUserName(name)} />
        } />
        <Route path="/dashboard" element={
          <ProtectedRoute>
            <Dashboard userName={userName} />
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