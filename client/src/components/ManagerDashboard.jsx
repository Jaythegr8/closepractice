import { useState, useEffect } from 'react';
import { getManagerStats, getManagerReps, getManagerRepDetail, setToken } from '../api';
import { useNavigate } from 'react-router-dom';

const stepLabels = {
  rapport: 'Rapport', qualifying: 'Qualifying', needs_assessment: 'Needs Assessment',
  presentation: 'Presentation', objection_handling: 'Objections', trial_close: 'Trial Close', ask_for_sale: 'Ask for Sale'
};

export default function ManagerDashboard({ userName, isManager }) {
  const [stats, setStats] = useState(null);
  const [reps, setReps] = useState([]);
  const [selectedRep, setSelectedRep] = useState(null);
  const [repDetail, setRepDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (selectedRep) loadRepDetail(selectedRep);
  }, [selectedRep]);

  async function loadData() {
    try {
      const [s, r] = await Promise.all([getManagerStats(), getManagerReps()]);
      setStats(s);
      setReps(r);
    } catch (err) {
      console.error('Error loading manager data:', err);
    } finally {
      setLoading(false);
    }
  }

  async function loadRepDetail(userId) {
    try {
      const d = await getManagerRepDetail(userId);
      setRepDetail(d);
    } catch (err) {
      console.error('Error loading rep detail:', err);
    }
  }

  function logout() {
    setToken(null);
    localStorage.removeItem('userName');
    navigate('/login');
  }

  if (loading) return <div style={styles.loading}>Loading dashboard...</div>;

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <span style={styles.headerIcon}>📊</span>
          <h1 style={styles.headerTitle}>Manager Dashboard</h1>
        </div>
        <div style={styles.headerRight}>
          <button onClick={() => navigate('/dashboard')} style={styles.navBtn}>Dashboard</button>
          <button onClick={() => navigate('/leaderboard')} style={styles.navBtn}>Leaderboard</button>
          <button onClick={() => navigate('/manager/communities')} style={styles.navBtn}>Communities</button>
          <span style={styles.userName}>{userName}</span>
          <button onClick={logout} style={styles.logoutBtn}>Logout</button>
        </div>
      </header>

      <main style={styles.main}>
        {!selectedRep ? (
          <>
            <div style={styles.cardsGrid}>
              <div style={{ ...styles.card, borderTop: '4px solid #4299e1' }}>
                <div style={styles.cardValue}>{stats.total_reps}</div>
                <div style={styles.cardLabel}>Total Reps</div>
              </div>
              <div style={{ ...styles.card, borderTop: '4px solid #48bb78' }}>
                <div style={styles.cardValue}>{stats.total_sessions}</div>
                <div style={styles.cardLabel}>Total Sessions</div>
              </div>
              <div style={{ ...styles.card, borderTop: '4px solid #ed8936' }}>
                <div style={styles.cardValue}>{stats.average_overall_score}%</div>
                <div style={styles.cardLabel}>Avg Score</div>
              </div>
              <div style={{ ...styles.card, borderTop: '4px solid #e53e3e' }}>
                <div style={styles.cardValue}>{stepLabels[stats.weakest_step] || stats.weakest_step}</div>
                <div style={styles.cardLabel}>Weakest Step</div>
              </div>
            </div>

            <h3 style={styles.sectionTitle}>Per-Step Averages</h3>
            <div style={styles.stepsGrid}>
              {Object.entries(stats.step_averages || {}).map(([step, pct]) => (
                <div key={step} style={styles.stepBar}>
                  <span style={styles.stepLabel}>{stepLabels[step] || step}</span>
                  <div style={styles.barTrack}>
                    <div style={{ ...styles.barFill, width: `${pct}%`, background: pct >= 70 ? '#48bb78' : pct >= 40 ? '#ed8936' : '#e53e3e' }} />
                  </div>
                  <span style={styles.stepPct}>{pct}%</span>
                </div>
              ))}
            </div>

            <h3 style={styles.sectionTitle}>Reps</h3>
            <div style={styles.repTable}>
              <div style={{ ...styles.repRow, ...styles.repHeader }}>
                <span style={{ ...styles.repCell, flex: 2 }}>Name</span>
                <span style={styles.repCell}>Sessions</span>
                <span style={styles.repCell}>Avg Score</span>
                <span style={styles.repCell}>Trend</span>
                <span style={styles.repCell}>Last Session</span>
              </div>
              {reps.map(r => (
                <div key={r.user_id} style={styles.repRow} onClick={() => setSelectedRep(r.user_id)}>
                  <span style={{ ...styles.repCell, flex: 2 }}>{r.name}</span>
                  <span style={styles.repCell}>{r.total_sessions}</span>
                  <span style={{ ...styles.repCell, color: r.average_score >= 70 ? '#48bb78' : r.average_score >= 40 ? '#ed8936' : '#e53e3e', fontWeight: 600 }}>{r.average_score}%</span>
                  <span style={styles.repCell}>{r.trend === 'improving' ? '↑' : r.trend === 'declining' ? '↓' : r.trend === 'stable' ? '→' : '—'}</span>
                  <span style={styles.repCell}>{r.last_session ? new Date(r.last_session).toLocaleDateString() : '—'}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <button onClick={() => { setSelectedRep(null); setRepDetail(null); }} style={styles.backBtn}>← Back to Dashboard</button>
            {repDetail && (
              <>
                <h2 style={styles.detailName}>{repDetail.name}</h2>
                <p style={styles.detailEmail}>{repDetail.email}</p>
                <div style={styles.cardsGrid}>
                  <div style={{ ...styles.card, borderTop: '4px solid #48bb78' }}>
                    <div style={styles.cardValue}>{repDetail.total_sessions}</div>
                    <div style={styles.cardLabel}>Sessions</div>
                  </div>
                  <div style={{ ...styles.card, borderTop: '4px solid #4299e1' }}>
                    <div style={styles.cardValue}>{repDetail.average_score}%</div>
                    <div style={styles.cardLabel}>Avg Score</div>
                  </div>
                </div>

                <h3 style={styles.sectionTitle}>Step Breakdown</h3>
                <div style={styles.stepsGrid}>
                  {Object.entries(repDetail.step_averages || {}).map(([step, pct]) => (
                    <div key={step} style={styles.stepBar}>
                      <span style={styles.stepLabel}>{stepLabels[step] || step}</span>
                      <div style={styles.barTrack}>
                        <div style={{ ...styles.barFill, width: `${pct}%`, background: pct >= 70 ? '#48bb78' : pct >= 40 ? '#ed8936' : '#e53e3e' }} />
                      </div>
                      <span style={styles.stepPct}>{pct}%</span>
                    </div>
                  ))}
                </div>

                {repDetail.flagged_weak_areas?.length > 0 && (
                  <>
                    <h3 style={styles.sectionTitle}>⚠️ Flagged Weak Areas</h3>
                    <div style={styles.flaggedList}>
                      {repDetail.flagged_weak_areas.map(step => (
                        <div key={step} style={styles.flaggedItem}>{stepLabels[step] || step} — below 40% hit rate</div>
                      ))}
                    </div>
                  </>
                )}

                <h3 style={styles.sectionTitle}>Score History</h3>
                <div style={styles.historyList}>
                  {(repDetail.score_history || []).map((h, i) => (
                    <div key={i} style={styles.historyItem}>
                      <span style={styles.historyScore}>{h.score}%</span>
                      <span style={styles.historyPersona}>{h.persona}</span>
                      <span style={styles.historyDate}>{h.date ? new Date(h.date).toLocaleDateString() : ''}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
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
  main: { maxWidth: '960px', margin: '0 auto', padding: '24px 20px' },
  cardsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '32px' },
  card: { background: 'white', borderRadius: '10px', padding: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' },
  cardValue: { fontSize: '28px', fontWeight: 700, color: '#2d3748', marginBottom: '4px' },
  cardLabel: { fontSize: '13px', color: '#718096', fontWeight: 500 },
  sectionTitle: { fontSize: '16px', fontWeight: 600, color: '#2d3748', marginBottom: '12px', marginTop: '24px' },
  stepsGrid: { display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '24px' },
  stepBar: { display: 'flex', alignItems: 'center', gap: '12px' },
  stepLabel: { width: '140px', fontSize: '13px', color: '#4a5568', fontWeight: 500 },
  barTrack: { flex: 1, height: '20px', background: '#edf2f7', borderRadius: '10px', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: '10px', transition: 'width 0.3s' },
  stepPct: { width: '40px', fontSize: '13px', fontWeight: 600, color: '#2d3748', textAlign: 'right' },
  repTable: { background: 'white', borderRadius: '10px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' },
  repRow: { display: 'flex', padding: '12px 16px', borderBottom: '1px solid #edf2f7', cursor: 'pointer' },
  repHeader: { background: '#f7fafc', fontWeight: 600, color: '#4a5568', fontSize: '12px', cursor: 'default' },
  repCell: { flex: 1, fontSize: '13px', color: '#2d3748' },
  backBtn: { padding: '6px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '13px', marginBottom: '16px' },
  detailName: { fontSize: '22px', fontWeight: 700, color: '#1a365d', margin: '0 0 4px' },
  detailEmail: { fontSize: '14px', color: '#718096', margin: '0 0 16px' },
  flaggedList: { display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '24px' },
  flaggedItem: { padding: '10px 14px', background: '#fff5f5', borderRadius: '8px', fontSize: '13px', color: '#9b2c2c', border: '1px solid #fed7d7' },
  historyList: { display: 'flex', flexDirection: 'column', gap: '6px' },
  historyItem: { display: 'flex', alignItems: 'center', gap: '16px', padding: '10px 14px', background: 'white', borderRadius: '8px', boxShadow: '0 1px 2px rgba(0,0,0,0.04)' },
  historyScore: { fontWeight: 700, color: '#2d69a0', fontSize: '16px', width: '50px' },
  historyPersona: { flex: 1, fontSize: '13px', color: '#4a5568' },
  historyDate: { fontSize: '12px', color: '#a0aec0' }
};