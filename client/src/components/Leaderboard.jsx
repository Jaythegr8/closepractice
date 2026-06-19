import { useState, useEffect } from 'react';
import { getLeaderboard, setToken } from '../api';
import { useNavigate } from 'react-router-dom';

export default function Leaderboard({ userName, isManager }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => { loadLeaderboard(); }, []);

  async function loadLeaderboard() {
    try {
      const data = await getLeaderboard();
      setEntries(data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  }

  function logout() {
    setToken(null);
    localStorage.removeItem('userName');
    navigate('/login');
  }

  const medals = { 1: '🥇', 2: '🥈', 3: '🥉' };

  if (loading) return <div style={styles.loading}>Loading leaderboard...</div>;

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <span style={styles.headerIcon}>🏆</span>
          <h1 style={styles.headerTitle}>Leaderboard</h1>
        </div>
        <div style={styles.headerRight}>
          <button onClick={() => navigate('/dashboard')} style={styles.navBtn}>Dashboard</button>
          {isManager && (
            <>
              <button onClick={() => navigate('/manager/dashboard')} style={styles.navBtn}>Manager</button>
              <button onClick={() => navigate('/manager/communities')} style={styles.navBtn}>Communities</button>
            </>
          )}
          <span style={styles.userName}>{userName}</span>
          <button onClick={logout} style={styles.logoutBtn}>Logout</button>
        </div>
      </header>

      <main style={styles.main}>
        <h2 style={styles.sectionTitle}>Top Performers</h2>

        {entries.length === 0 ? (
          <p style={styles.empty}>No sessions scored yet. Start practicing!</p>
        ) : (
          <div style={styles.table}>
            <div style={{ ...styles.row, ...styles.headerRow }}>
              <span style={styles.rankCol}>Rank</span>
              <span style={styles.nameCol}>Name</span>
              <span style={styles.scoreCol}>Avg Score</span>
              <span style={styles.sessionsCol}>Sessions</span>
            </div>
            {entries.map(e => (
              <div key={e.user_id} style={{ ...styles.row, ...(e.rank <= 3 ? styles.topRow : {}) }}>
                <span style={styles.rankCol}>{medals[e.rank] || `#${e.rank}`}</span>
                <span style={styles.nameCol}>{e.name}</span>
                <span style={{ ...styles.scoreCol, color: e.average_score >= 70 ? '#48bb78' : e.average_score >= 40 ? '#ed8936' : '#e53e3e', fontWeight: 700 }}>{e.average_score}%</span>
                <span style={styles.sessionsCol}>{e.sessions_completed}</span>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

const styles = {
  container: { minHeight: '100vh', background: '#f5f7fa' },
  loading: { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', fontSize: '18px', color: '#718096' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 24px', background: 'white', borderBottom: '1px solid #e2e8f0' },
  headerLeft: { display: 'flex', alignItems: 'center', gap: '10px' },
  headerIcon: { fontSize: '24px' },
  headerTitle: { fontSize: '18px', fontWeight: 700, color: '#1a365d', margin: 0 },
  headerRight: { display: 'flex', alignItems: 'center', gap: '12px' },
  navBtn: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '12px' },
  userName: { fontSize: '14px', color: '#4a5568', fontWeight: 500 },
  logoutBtn: { padding: '6px 16px', borderRadius: '6px', border: '1px solid #e2e8f0', background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '13px' },
  main: { maxWidth: '600px', margin: '0 auto', padding: '32px 20px' },
  sectionTitle: { fontSize: '22px', fontWeight: 700, color: '#1a365d', marginBottom: '24px', textAlign: 'center' },
  empty: { textAlign: 'center', color: '#718096', fontSize: '16px', padding: '40px' },
  table: { background: 'white', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' },
  row: { display: 'flex', alignItems: 'center', padding: '14px 20px', borderBottom: '1px solid #edf2f7' },
  headerRow: { background: '#f7fafc', fontWeight: 600, color: '#4a5568', fontSize: '12px' },
  topRow: { background: '#fffff0' },
  rankCol: { width: '60px', fontSize: '16px', fontWeight: 600 },
  nameCol: { flex: 1, fontSize: '14px', color: '#2d3748' },
  scoreCol: { width: '80px', textAlign: 'right', fontSize: '16px' },
  sessionsCol: { width: '80px', textAlign: 'right', fontSize: '13px', color: '#718096' }
};