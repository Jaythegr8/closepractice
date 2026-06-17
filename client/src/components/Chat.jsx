import { useState, useEffect, useRef } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { sendChat, endSession, getScenarios } from '../api';

export default function Chat({ userName }) {
  const { scenarioId } = useParams();
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get('sessionId');
  const navigate = useNavigate();

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [ending, setEnding] = useState(false);
  const [scenario, setScenario] = useState(null);
  const [error, setError] = useState('');
  const messagesEndRef = useRef(null);

  useEffect(() => {
    loadScenario();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function loadScenario() {
    try {
      const data = await getScenarios();
      const scen = data.scenarios.find(s => s.id == scenarioId);
      setScenario(scen);
      // Add welcome message from buyer
      setMessages([{
        role: 'buyer',
        content: `Hi there! I'm interested in learning more about the homes at Teravalis. Can you tell me about what you have available?`
      }]);
    } catch (err) {
      setError('Failed to load scenario');
    }
  }

  async function handleSend(e) {
    e.preventDefault();
    if (!input.trim() || sending) return;

    const userMsg = input.trim();
    setInput('');
    setSending(true);
    setError('');

    setMessages(prev => [...prev, { role: 'rep', content: userMsg }]);

    try {
      const data = await sendChat(sessionId, userMsg);
      setMessages(prev => [...prev, { role: 'buyer', content: data.buyer_message }]);
    } catch (err) {
      setError('Failed to send message. Please try again.');
      setMessages(prev => prev.slice(0, -1));
    } finally {
      setSending(false);
    }
  }

  async function handleEnd() {
    setEnding(true);
    try {
      const data = await endSession(sessionId);
      navigate(`/results/${sessionId}`, { state: { score: data.score } });
    } catch (err) {
      setError('Failed to end session. Please try again.');
      setEnding(false);
    }
  }

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <button onClick={() => navigate('/dashboard')} style={styles.backBtn}>← Back</button>
          <h1 style={styles.headerTitle}>
            {scenario ? scenario.persona_name : 'Loading...'}
          </h1>
        </div>
        <button
          onClick={handleEnd}
          disabled={ending || messages.length <= 1}
          style={styles.endBtn}
        >
          {ending ? 'Scoring...' : 'End Session & Get Score'}
        </button>
      </header>

      <div style={styles.chatArea}>
        {scenario && (
          <div style={styles.objectionBar}>
            <strong>Objective:</strong> {scenario.objective}
          </div>
        )}

        <div style={styles.messages}>
          {messages.map((msg, i) => (
            <div
              key={i}
              style={{
                ...styles.message,
                ...(msg.role === 'rep' ? styles.repMsg : styles.buyerMsg),
                ...(i === 0 && msg.role === 'buyer' ? styles.welcomeMsg : {})
              }}
            >
              <div style={styles.messageLabel}>
                {msg.role === 'rep' ? 'You' : scenario?.persona_name?.split(' (')[0] || 'Buyer'}
              </div>
              <div style={styles.messageContent}>{msg.content}</div>
            </div>
          ))}
          {sending && (
            <div style={{ ...styles.message, ...styles.buyerMsg }}>
              <div style={styles.messageLabel}>Buyer is typing...</div>
              <div style={styles.messageContent}><span style={styles.typing}>...</span></div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {error && <p style={styles.error}>{error}</p>}

        <form onSubmit={handleSend} style={styles.inputArea}>
          <input
            style={styles.input}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your sales pitch..."
            disabled={sending}
          />
          <button
            type="submit"
            style={styles.sendBtn}
            disabled={!input.trim() || sending}
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}

const styles = {
  container: { minHeight: '100vh', background: '#f5f7fa', display: 'flex', flexDirection: 'column' },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '12px 24px', background: 'white', borderBottom: '1px solid #e2e8f0'
  },
  headerLeft: { display: 'flex', alignItems: 'center', gap: '12px' },
  backBtn: {
    padding: '6px 12px', borderRadius: '6px', border: '1px solid #e2e8f0',
    background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '13px'
  },
  headerTitle: { fontSize: '18px', fontWeight: '600', color: '#1a365d', margin: 0 },
  endBtn: {
    padding: '8px 20px', borderRadius: '8px', border: 'none',
    background: '#e53e3e', color: 'white', fontSize: '14px', fontWeight: '600',
    cursor: 'pointer'
  },
  chatArea: {
    maxWidth: '720px', margin: '0 auto', width: '100%',
    display: 'flex', flexDirection: 'column', flex: 1
  },
  objectionBar: {
    padding: '10px 20px', background: '#ebf8ff', color: '#2b6cb0',
    fontSize: '13px', borderBottom: '1px solid #bee3f8'
  },
  messages: {
    flex: 1, padding: '20px', overflowY: 'auto',
    display: 'flex', flexDirection: 'column', gap: '16px'
  },
  message: { maxWidth: '80%', borderRadius: '12px', padding: '12px 16px' },
  repMsg: { alignSelf: 'flex-end', background: '#2d69a0', color: 'white' },
  buyerMsg: { alignSelf: 'flex-start', background: 'white', border: '1px solid #e2e8f0', color: '#2d3748' },
  welcomeMsg: { background: '#f0fff4', border: '1px solid #c6f6d5' },
  messageLabel: { fontSize: '11px', fontWeight: '600', marginBottom: '4px', opacity: 0.7 },
  messageContent: { fontSize: '15px', lineHeight: '1.5' },
  typing: { fontSize: '20px', letterSpacing: '2px' },
  error: { color: '#e53e3e', fontSize: '13px', textAlign: 'center', padding: '8px', margin: 0 },
  inputArea: {
    display: 'flex', gap: '8px', padding: '16px 20px',
    background: 'white', borderTop: '1px solid #e2e8f0'
  },
  input: {
    flex: 1, padding: '12px 16px', borderRadius: '8px',
    border: '1px solid #e2e8f0', fontSize: '15px', outline: 'none'
  },
  sendBtn: {
    padding: '12px 24px', borderRadius: '8px', border: 'none',
    background: '#2d69a0', color: 'white', fontSize: '14px', fontWeight: '600',
    cursor: 'pointer'
  }
};