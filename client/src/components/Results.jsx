import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getResults } from '../api';

const stepLabels = {
  rapport: 'Build Rapport',
  qualifying: 'Qualify the Buyer',
  needs_assessment: 'Assess Needs',
  presentation: 'Present the Home',
  objection_handling: 'Handle Objections',
  trial_close: 'Trial Close',
  ask_for_sale: 'Ask for the Sale'
};

export default function Results({ userName }) {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    loadResults();
  }, []);

  async function loadResults() {
    try {
      const data = await getResults(sessionId);
      setResults(data);
    } catch (err) {
      setError('Failed to load results');
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return <div style={styles.loading}>Loading your score...</div>;
  }

  if (error || !results) {
    return (
      <div style={styles.loading}>
        <p>{error || 'No results available'}</p>
        <button onClick={() => navigate('/dashboard')} style={styles.navBtn}>
          Back to Dashboard
        </button>
      </div>
    );
  }

  const { score, scenario } = results;
  const scoreColor = score.overall_score >= 70 ? '#38a169' :
    score.overall_score >= 40 ? '#d69e2e' : '#e53e3e';

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <button onClick={() => navigate('/dashboard')} style={styles.backBtn}>← Dashboard</button>
        <h1 style={styles.title}>Session Results</h1>
      </header>

      <main style={styles.main}>
        <div style={styles.scoreCard}>
          <div style={styles.scoreCircle}>
            <svg width="120" height="120" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="54" fill="none" stroke="#e2e8f0" strokeWidth="8" />
              <circle
                cx="60" cy="60" r="54" fill="none" stroke={scoreColor}
                strokeWidth="8" strokeDasharray={`${(score.overall_score / 100) * 339.3} 339.3`}
                strokeLinecap="round" transform="rotate(-90 60 60)"
              />
            </svg>
            <div style={styles.scoreNumber}>
              <span style={{ ...styles.scoreValue, color: scoreColor }}>{score.overall_score}</span>
              <span style={styles.scoreLabel}>/100</span>
            </div>
          </div>
          <h2 style={styles.personaName}>{scenario.persona_name}</h2>
          <p style={styles.objective}>Objective: {scenario.objective}</p>
        </div>

        <div style={styles.section}>
          <h3 style={styles.sectionTitle}>7-Step Sales Process</h3>
          <div style={styles.stepsGrid}>
            {Object.entries(stepLabels).map(([key, label]) => {
              const hit = score.steps_hit?.includes(key);
              return (
                <div
                  key={key}
                  style={{
                    ...styles.step,
                    ...(hit ? styles.stepHit : styles.stepMissed)
                  }}
                >
                  <span style={styles.stepIcon}>{hit ? '✓' : '✗'}</span>
                  <span style={styles.stepLabel}>{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div style={styles.section}>
          <h3 style={styles.sectionTitle}>Detailed Scores</h3>
          <div style={styles.detailList}>
            <div style={styles.detailItem}>
              <span style={styles.detailLabel}>Objection Handling</span>
              <span style={styles.detailValue}>{score.objection_handling_score}/5</span>
            </div>
            <div style={styles.detailItem}>
              <span style={styles.detailLabel}>Closing Attempt</span>
              <span style={styles.detailValue}>{score.closing_attempt_quality}</span>
            </div>
          </div>
        </div>

        <div style={styles.section}>
          <h3 style={styles.sectionTitle}>Improvement Tip</h3>
          <div style={styles.tipBox}>
            <p style={styles.tip}>{score.improvement_suggestion}</p>
          </div>
        </div>

        <div style={styles.actions}>
          <button onClick={() => navigate('/dashboard')} style={styles.navBtn}>
            Back to Dashboard
          </button>
          <button
            onClick={() => navigate(`/chat/${results.scenario_id || 1}`)}
            style={{ ...styles.navBtn, ...styles.tryAgainBtn }}
          >
            Try Again
          </button>
        </div>
      </main>
    </div>
  );
}

const styles = {
  container: { minHeight: '100vh', background: '#f5f7fa' },
  loading: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    minHeight: '100vh', gap: '16px', fontSize: '18px', color: '#718096'
  },
  header: {
    display: 'flex', alignItems: 'center', gap: '16px',
    padding: '16px 24px', background: 'white', borderBottom: '1px solid #e2e8f0'
  },
  backBtn: {
    padding: '6px 12px', borderRadius: '6px', border: '1px solid #e2e8f0',
    background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '13px'
  },
  title: { fontSize: '20px', fontWeight: '600', color: '#1a365d', margin: 0 },
  main: { maxWidth: '600px', margin: '0 auto', padding: '32px 20px' },
  scoreCard: {
    textAlign: 'center', background: 'white', borderRadius: '12px',
    padding: '32px', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', marginBottom: '24px'
  },
  scoreCircle: { position: 'relative', width: '120px', height: '120px', margin: '0 auto 16px' },
  scoreNumber: {
    position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
    textAlign: 'center'
  },
  scoreValue: { fontSize: '32px', fontWeight: '700', display: 'block', lineHeight: 1 },
  scoreLabel: { fontSize: '14px', color: '#a0aec0' },
  personaName: { fontSize: '18px', fontWeight: '600', color: '#2d3748', margin: '0 0 4px' },
  objective: { fontSize: '13px', color: '#718096', margin: 0 },
  section: { marginBottom: '24px' },
  sectionTitle: { fontSize: '16px', fontWeight: '600', color: '#2d3748', marginBottom: '12px' },
  stepsGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
  step: {
    display: 'flex', alignItems: 'center', gap: '8px',
    padding: '10px 14px', borderRadius: '8px', fontSize: '13px'
  },
  stepHit: { background: '#f0fff4', color: '#276749' },
  stepMissed: { background: '#fff5f5', color: '#9b2c2c' },
  stepIcon: { fontWeight: '700', fontSize: '14px' },
  stepLabel: { fontWeight: '500' },
  detailList: { display: 'flex', flexDirection: 'column', gap: '8px' },
  detailItem: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '12px 16px', background: 'white', borderRadius: '8px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
  },
  detailLabel: { fontSize: '14px', color: '#4a5568' },
  detailValue: { fontSize: '14px', fontWeight: '600', color: '#2d3748' },
  tipBox: {
    padding: '16px', background: '#ebf8ff', borderRadius: '8px',
    border: '1px solid #bee3f8'
  },
  tip: { fontSize: '14px', color: '#2b6cb0', margin: 0, lineHeight: '1.5' },
  actions: { display: 'flex', gap: '12px', justifyContent: 'center', marginTop: '32px' },
  navBtn: {
    padding: '12px 24px', borderRadius: '8px', border: '1px solid #e2e8f0',
    background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '14px',
    fontWeight: '500'
  },
  tryAgainBtn: { background: '#2d69a0', color: 'white', border: 'none' }
};