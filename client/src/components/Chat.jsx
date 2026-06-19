import { useState, useEffect, useRef, useCallback } from 'react';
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
  const [listening, setListening] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(true);
  const [speakingIndex, setSpeakingIndex] = useState(null);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const synthRef = useRef(window.speechSynthesis);

  useEffect(() => {
    loadScenario();
    return () => {
      if (recognitionRef.current) recognitionRef.current.abort();
      synthRef.current.cancel();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Auto-speak new buyer messages
  useEffect(() => {
    if (!voiceOutput) return;
    const lastMsg = messages[messages.length - 1];
    if (lastMsg && lastMsg.role === 'buyer' && lastMsg.content && !lastMsg._spoken) {
      lastMsg._spoken = true;
      speak(lastMsg.content, messages.length - 1);
    }
  }, [messages, voiceOutput]);

  async function loadScenario() {
    try {
      const data = await getScenarios();
      const scen = data.scenarios.find(s => s.id == scenarioId);
      setScenario(scen);
      setMessages([{
        role: 'buyer',
        content: `Hi there! I'm interested in learning more about the homes at Teravalis. Can you tell me about what you have available?`
      }]);
    } catch (err) {
      setError('Failed to load scenario');
    }
  }

  function speak(text, index) {
    if (!synthRef.current) return;
    synthRef.current.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    // Load voices (may need to wait for voiceschanged event)
    let voices = synthRef.current.getVoices();
    if (!voices.length) {
      // Trigger voice loading
      synthRef.current.addEventListener('voiceschanged', () => {
        voices = synthRef.current.getVoices();
      }, { once: true });
    }
    // Prefer a natural-sounding voice
    const preferredVoice = voices.find(v =>
      (v.name.includes('Google') && v.lang.startsWith('en')) ||
      v.name.includes('Samantha') ||
      (v.name.includes('Microsoft') && v.lang.startsWith('en') && v.name.includes('Natural'))
    ) || voices.find(v => v.lang.startsWith('en-US')) || voices.find(v => v.lang.startsWith('en'));
    if (preferredVoice) utterance.voice = preferredVoice;
    setSpeakingIndex(index);
    utterance.onend = () => setSpeakingIndex(null);
    utterance.onerror = () => setSpeakingIndex(null);
    synthRef.current.speak(utterance);
  }

  function stopSpeech() {
    if (synthRef.current) synthRef.current.cancel();
    setSpeakingIndex(null);
  }

  function startListening() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError('Voice recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    stopSpeech();
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    let finalTranscript = '';

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          finalTranscript += result[0].transcript;
        }
      }
      // Show interim results in input
      const interimTranscript = Array.from(event.results)
        .filter(r => !r.isFinal)
        .map(r => r[0].transcript)
        .join('');
      setInput(finalTranscript + interimTranscript);
    };

    recognition.onerror = (event) => {
      console.warn('SpeechRecognition error:', event.error);
      if (event.error === 'not-allowed') {
        setListening(false);
        setError('Microphone access denied. Please allow microphone permissions.');
      }
      // For other errors (no-speech, aborted), silently restart
    };

    recognition.onend = () => {
      // If we have final text and are stopping, keep the input
      if (!finalTranscript.trim()) {
        // Restart if no speech was captured (keeps mic active)
        try {
          recognition.start();
          return;
        } catch(e) {}
      }
      setListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
    setError('');
  }

  function stopListening() {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current.abort();
    }
    setListening(false);
  }

  function toggleMic() {
    if (listening) {
      stopListening();
      // Auto-send after stopping if we have input
      if (input.trim() && !sending) {
        setTimeout(() => handleSend(null), 100);
      }
    } else {
      startListening();
    }
  }

  async function handleSend(e) {
    if (e) e.preventDefault();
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
    stopSpeech();
    setEnding(true);
    try {
      const data = await endSession(sessionId);
      navigate(`/results/${sessionId}`, { state: { score: data.score } });
    } catch (err) {
      setError('Failed to end session. Please try again.');
      setEnding(false);
    }
  }

  const speechSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <button onClick={() => navigate('/dashboard')} style={styles.backBtn}>← Back</button>
          <h1 style={styles.headerTitle}>
            {scenario ? scenario.persona_name : 'Loading...'}
          </h1>
        </div>
        <div style={styles.headerRight}>
          <button
            onClick={() => setVoiceOutput(!voiceOutput)}
            style={{ ...styles.voiceToggleBtn, background: voiceOutput ? '#ebf8ff' : '#edf2f7' }}
            title={voiceOutput ? 'Voice output on' : 'Voice output off'}
          >
            {voiceOutput ? '🔊' : '🔇'}
          </button>
          {speakingIndex !== null && (
            <button onClick={stopSpeech} style={styles.stopBtn}>⏹</button>
          )}
          <button
            onClick={handleEnd}
            disabled={ending || messages.length <= 1}
            style={styles.endBtn}
          >
            {ending ? 'Scoring...' : 'End Session & Get Score'}
          </button>
        </div>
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
                {msg.role === 'buyer' && (
                  <button
                    onClick={() => speak(msg.content, i)}
                    style={styles.speakerBtn}
                    title="Read aloud"
                  >
                    {speakingIndex === i ? '🔊' : '🔈'}
                  </button>
                )}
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
          {listening && (
            <div style={styles.recordingIndicator}>
              <span style={styles.recordingDot}></span>
              <span style={styles.recordingText}>Listening...</span>
            </div>
          )}
          <div style={styles.inputRow}>
            {speechSupported && (
              <button
                type="button"
                onClick={toggleMic}
                style={{
                  ...styles.micBtn,
                  ...(listening ? styles.micBtnActive : {})
                }}
                title={listening ? 'Stop recording' : 'Start voice input'}
              >
                {listening ? '⏹' : '🎤'}
              </button>
            )}
            <input
              style={styles.input}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Speak now...' : 'Type your sales pitch...'}
              disabled={sending}
            />
            <button
              type="submit"
              style={styles.sendBtn}
              disabled={!input.trim() || sending}
            >
              Send
            </button>
          </div>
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
  headerRight: { display: 'flex', alignItems: 'center', gap: '8px' },
  backBtn: {
    padding: '6px 12px', borderRadius: '6px', border: '1px solid #e2e8f0',
    background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '13px'
  },
  headerTitle: { fontSize: '18px', fontWeight: '600', color: '#1a365d', margin: 0 },
  voiceToggleBtn: {
    padding: '6px 10px', borderRadius: '6px', border: '1px solid #e2e8f0',
    cursor: 'pointer', fontSize: '16px', lineHeight: 1
  },
  stopBtn: {
    padding: '6px 10px', borderRadius: '6px', border: '1px solid #fed7d7',
    background: '#fff5f5', cursor: 'pointer', fontSize: '14px', lineHeight: 1
  },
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
  messageLabel: { fontSize: '11px', fontWeight: '600', marginBottom: '4px', opacity: 0.7, display: 'flex', alignItems: 'center', gap: '4px' },
  messageContent: { fontSize: '15px', lineHeight: '1.5' },
  speakerBtn: {
    background: 'none', border: 'none', cursor: 'pointer',
    fontSize: '12px', padding: '0 2px', opacity: 0.6
  },
  typing: { fontSize: '20px', letterSpacing: '2px' },
  error: { color: '#e53e3e', fontSize: '13px', textAlign: 'center', padding: '8px', margin: 0 },
  inputArea: {
    display: 'flex', flexDirection: 'column', gap: '4px',
    padding: '12px 20px', background: 'white', borderTop: '1px solid #e2e8f0'
  },
  recordingIndicator: {
    display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0'
  },
  recordingDot: {
    width: '10px', height: '10px', borderRadius: '50%',
    background: '#e53e3e', animation: 'pulse 1s infinite'
  },
  recordingText: { fontSize: '13px', color: '#e53e3e', fontWeight: 500 },
  inputRow: { display: 'flex', gap: '8px', alignItems: 'center' },
  micBtn: {
    padding: '10px 12px', borderRadius: '8px', border: '1px solid #e2e8f0',
    background: 'white', cursor: 'pointer', fontSize: '18px', lineHeight: 1
  },
  micBtnActive: {
    background: '#fff5f5', border: '1px solid #e53e3e',
    boxShadow: '0 0 0 2px rgba(229,62,62,0.2)'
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

// Inject pulse animation keyframes
const styleSheet = document.createElement('style');
styleSheet.textContent = `@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }`;
document.head.appendChild(styleSheet);