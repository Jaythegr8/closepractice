import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getScenarios, createSession, setToken, getSessions } from '../api';

const personaIcons = {
  'Mike & Sarah': '👋',
  'James': '🏠',
  'Linda': '🔍'
};

const personaColors = {
  'Mike & Sarah': '#4299e1',
  'James': '#ed8936',
  'Linda': '#9f7aea'
};

export default function Dashboard({ userName, isManager }) {
  const [scenarios, setScenarios] = useState([]);
  const [pastSessions, setPastSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const [scenData, sessData] = await Promise.all([getScenarios(), getSessions()]);
      setScenarios(scenData.scenarios);
      setPastSessions(sessData.sessions.filter(s => s.score));
    } catch (err) {
      console.error('Load error:', err);
    } finally {
      setLoading(false);
    }
  }

  async function startScenario(scenario) {
    setStarting(scenario.id);
    try {
      const data = await createSession(scenario.id);
      navigate(`/chat/${scenario.id}?sessionId=${data.session_id}`);
    } catch (err) {
      console.error('Start error:', err);
      setStarting(null);
    }
  }

  function logout() {
    setToken(null);
    localStorage.removeItem('userName');
    navigate('/login');
  }

  if (loading) {
    return <div style={styles.loading}>Loading scenarios...</div>;
  }

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <span style={styles.headerIcon}>🎯</span>
          <h1 style={styles.headerTitle}>ClosePractice</h1>
        </div>
        <div style={styles.headerRight}>
          <button onClick={() => navigate('/leaderboard')} style={styles.navBtn}>Leaderboard</button>
          {isManager && (
            <>
              <button onClick={() => navigate('/manager/dashboard')} style={styles.navBtn}>Manager Dashboard</button>
              <button onClick={() => navigate('/manager/communities')} style={styles.navBtn}>Communities</button>
            </>
          )}
          <span style={styles.userName}>{userName}</span>
          <button onClick={logout} style={styles.logoutBtn}>Logout</button>
        </div>
      </header>

      <main style={styles.main}>
        <h2 style={styles.sectionTitle}>Choose a Buyer Persona to Practice With</h2>
        <div style={styles.grid}>
          {scenarios.map((scenario) => {
            const shortName = scenario.persona_name.split(' (')[0];
            const icon = personaIcons[shortName] || '👤';
            const color = personaColors[shortName] || '#4299e1';
            return (
              <div
                key={scenario.id}
                style={{ ...styles.card, borderTop: `4px solid ${color}` }}
                onClick={() => startScenario(scenario)}
              >
                <div style={styles.cardIcon}>{icon}</div>
                <h3 style={styles.cardTitle}>{scenario.persona_name}</h3>
                <p style={styles.cardDesc}>{scenario.objection_focus}</p>
                <button
                  style={{ ...styles.startBtn, background: color }}
                  disabled={starting === scenario.id}
                >
                  {starting === scenario.id ? 'Starting...' : 'Practice Now'}
                </button>
              </div>
            );
          })}
        </div>

        {pastSessions.length > 0 && (
          <>
            <h2 style={{ ...styles.sectionTitle, marginTop: '48px' }}>Past Sessions</h2>
            <div style={styles.pastList}>
              {pastSessions.slice(0, 5).map((s) => (
                <div
                  key={s.id}
                  style={styles.pastItem}
                  onClick={() => navigate(`/results/${s.id}`)}
                >
                  <span style={styles.pastName}>{s.persona_name}</span>
                  <span style={styles.pastScore}>
                    Score: {s.score?.overall_score ?? 'N/A'}
                  </span>
                  <span style={styles.pastDate}>
                    {new Date(s.started_at).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

const styles = {
  container: { minHeight: '100vh', background: '#f5f7fa' },
  loading: { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', fontSize: '18px', color: '#718096' },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '16px 32px', background: 'white', borderBottom: '1px solid #e2e8f0',
    boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
  },
  headerLeft: { display: 'flex', alignItems: 'center', gap: '10px' },
  headerIcon: { fontSize: '28px' },
  headerTitle: { fontSize: '22px', fontWeight: '700', color: '#1a365d', margin: 0 },
  headerRight: { display: 'flex', alignItems: 'center', gap: '16px' },
  userName: { fontSize: '14px', color: '#4a5568', fontWeight: '500' },
  navBtn: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '12px' },
  logoutBtn: {
    padding: '6px 16px', borderRadius: '6px', border: '1px solid #e2e8f0',
    background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '13px'
  },
  main: { maxWidth: '960px', margin: '0 auto', padding: '32px 20px' },
  sectionTitle: { fontSize: '20px', fontWeight: '600', color: '#2d3748', marginBottom: '24px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' },
  card: {
    background: 'white', borderRadius: '12px', padding: '28px 24px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.06)', cursor: 'pointer',
    transition: 'transform 0.2s, box-shadow 0.2s'
  },
  cardIcon: { fontSize: '40px', marginBottom: '12px' },
  cardTitle: { fontSize: '17px', fontWeight: '600', color: '#2d3748', margin: '0 0 8px' },
  cardDesc: { fontSize: '14px', color: '#718096', margin: '0 0 20px', lineHeight: '1.5' },
  startBtn: {
    padding: '10px 20px', borderRadius: '8px', border: 'none',
    color: 'white', fontSize: '14px', fontWeight: '600', cursor: 'pointer',
    width: '100%'
  },
  pastList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  pastItem: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 20px', background: 'white', borderRadius: '8px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04)', cursor: 'pointer'
  },
  pastName: { fontWeight: '500', color: '#2d3748', fontSize: '14px' },
  pastScore: { color: '#2d69a0', fontWeight: '600', fontSize: '14px' },
  pastDate: { color: '#a0aec0', fontSize: '13px' }
};