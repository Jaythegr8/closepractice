const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');
const { initializeDatabase, getDb } = require('./db');

const app = express();
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'closepractice-dev-secret-key-change-in-production';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend if built
const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(clientDistPath));

// Initialize database
let db;
try {
  db = initializeDatabase();
  console.log('Database initialized successfully');
} catch (err) {
  console.error('Failed to initialize database:', err);
  process.exit(1);
}

// --- Auth Middleware ---
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
}

// --- API Routes ---

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Login
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const validPassword = bcrypt.compareSync(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get scenarios list
app.get('/api/scenarios', authenticateToken, (req, res) => {
  try {
    const scenarios = db.prepare('SELECT id, persona_name, persona_description, objection_focus, objective FROM scenarios').all();
    res.json({ scenarios });
  } catch (err) {
    console.error('Error fetching scenarios:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Start a new session
app.post('/api/sessions', authenticateToken, (req, res) => {
  const { scenario_id } = req.body;
  const user_id = req.user.id;

  if (!scenario_id) {
    return res.status(400).json({ error: 'scenario_id is required' });
  }

  try {
    // Verify scenario exists
    const scenario = db.prepare('SELECT id FROM scenarios WHERE id = ?').get(scenario_id);
    if (!scenario) {
      return res.status(404).json({ error: 'Scenario not found' });
    }

    const result = db.prepare(
      'INSERT INTO sessions (user_id, scenario_id, transcript) VALUES (?, ?, ?)'
    ).run(user_id, scenario_id, JSON.stringify([]));

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(result.lastInsertRowid);

    res.status(201).json({
      session_id: session.id,
      started_at: session.started_at,
      message: 'Session started. Begin your roleplay by sending a chat message.'
    });
  } catch (err) {
    console.error('Error creating session:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Chat with the AI buyer persona
app.post('/api/sessions/:id/chat', authenticateToken, (req, res) => {
  const sessionId = req.params.id;
  const user_id = req.user.id;
  const { message } = req.body;

  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  try {
    // Get session
    const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(sessionId, user_id);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    if (session.completed_at) {
      return res.status(400).json({ error: 'Session already completed' });
    }

    // Get scenario
    const scenario = db.prepare('SELECT * FROM scenarios WHERE id = ?').get(session.scenario_id);
    if (!scenario) {
      return res.status(404).json({ error: 'Scenario not found' });
    }

    // Build transcript and add user message
    const transcript = JSON.parse(session.transcript || '[]');
    transcript.push({ role: 'rep', content: message });

    // Check if OpenAI API key is available
    if (!OPENAI_API_KEY) {
      // Fallback: Simulate buyer response
      console.warn('OPENAI_API_KEY not set — using simulated responses');

      const buyerResponses = [
        `That's interesting. Can you tell me more about the financing options available? We're first-time buyers and a bit nervous about the whole process.`,
        `I appreciate the information. What kind of warranties do you offer on the homes?`,
        `I've been looking at a few communities in the area. What makes this one different from the others?`,
        `That sounds good, but I'm really concerned about the monthly payment fitting into our budget. Can you break that down for me?`,
        `I'd like to think about it. Can you send me some information in writing?`
      ];
      const randomResponse = buyerResponses[Math.floor(Math.random() * buyerResponses.length)];
      transcript.push({ role: 'buyer', content: `[Simulated] ${randomResponse}` });

      // Update session with new transcript
      db.prepare('UPDATE sessions SET transcript = ? WHERE id = ?').run(JSON.stringify(transcript), sessionId);

      return res.json({
        buyer_message: `[Simulated] ${randomResponse}`,
        session_id: parseInt(sessionId)
      });
    }

    // Build OpenAI system prompt for persona
    const systemPrompt = `You are playing the role of a home buyer in a sales roleplay scenario. Stay in character at all times.

CRITICAL RULES:
- NEVER break character. You are the buyer, not a sales trainer or coach.
- NEVER give advice to the sales rep.
- NEVER say "as an AI" or "as an assistant".
- Respond naturally as the buyer would in a real conversation.
- Keep responses conversational and realistic — 2-4 sentences typically.
- Don't reveal all your objections at once; respond organically.
- If the rep handles an objection well, show genuine warmth and interest.
- If the rep is pushy or dismissive, show resistance.
- The ultimate goal from the sales rep's perspective is to get you to schedule a second visit / tour the model home. Do NOT agree to this too easily — they need to earn it.

Your character:
Name/Persona: ${scenario.persona_name}
Your traits: ${scenario.buyer_traits}
Your objection focus: ${scenario.objection_focus}
Your goal as a buyer (do not share this with the rep): ${scenario.objective}

Your context about the community you're looking at:
${scenario.persona_description}

The conversation so far:
${transcript.map(m => `${m.role === 'rep' ? 'Sales Rep' : 'You'}: ${m.content}`).join('\n')}

Respond as the buyer to the sales rep's last message. Stay in character.`;

    // Make API call to OpenAI
    fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 300,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ]
      })
    })
    .then(response => response.json())
    .then(data => {
      const buyerReply = data.choices?.[0]?.message?.content || '...';
      transcript.push({ role: 'buyer', content: buyerReply });

      // Update session with new transcript
      db.prepare('UPDATE sessions SET transcript = ? WHERE id = ?').run(JSON.stringify(transcript), sessionId);

      res.json({
        buyer_message: buyerReply,
        session_id: parseInt(sessionId)
      });
    })
    .catch(err => {
      console.error('OpenAI API error:', err);
      // Fallback on error
      transcript.push({ role: 'buyer', content: `I'm not sure I understand. Could you explain that differently?` });
      db.prepare('UPDATE sessions SET transcript = ? WHERE id = ?').run(JSON.stringify(transcript), sessionId);
      res.json({
        buyer_message: `I'm not sure I understand. Could you explain that differently?`,
        session_id: parseInt(sessionId)
      });
    });

  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// End session and run scoring
app.post('/api/sessions/:id/end', authenticateToken, (req, res) => {
  const sessionId = req.params.id;
  const user_id = req.user.id;

  try {
    const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(sessionId, user_id);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    if (session.completed_at) {
      return res.status(400).json({ error: 'Session already completed' });
    }

    const transcript = JSON.parse(session.transcript || '[]');
    const scenario = db.prepare('SELECT * FROM scenarios WHERE id = ?').get(session.scenario_id);

    // Score the session
    scoreSession(transcript, scenario).then(score => {
      const scoreJson = JSON.stringify(score);
      db.prepare('UPDATE sessions SET score = ?, completed_at = datetime(\'now\') WHERE id = ?')
        .run(scoreJson, sessionId);

      res.json({
        session_id: parseInt(sessionId),
        score: score
      });
    }).catch(err => {
      console.error('Scoring error:', err);
      // Fallback scoring
      const fallbackScore = generateFallbackScore(transcript);
      const scoreJson = JSON.stringify(fallbackScore);
      db.prepare('UPDATE sessions SET score = ?, completed_at = datetime(\'now\') WHERE id = ?')
        .run(scoreJson, sessionId);
      res.json({
        session_id: parseInt(sessionId),
        score: fallbackScore
      });
    });

  } catch (err) {
    console.error('End session error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get session results
app.get('/api/sessions/:id/results', authenticateToken, (req, res) => {
  const sessionId = req.params.id;
  const user_id = req.user.id;

  try {
    const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(sessionId, user_id);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    if (!session.completed_at) {
      return res.status(400).json({ error: 'Session not yet completed' });
    }

    const scenario = db.prepare('SELECT * FROM scenarios WHERE id = ?').get(session.scenario_id);
    const score = JSON.parse(session.score || '{}');

    res.json({
      session_id: session.id,
      scenario: {
        persona_name: scenario.persona_name,
        objection_focus: scenario.objection_focus,
        objective: scenario.objective
      },
      score: score,
      started_at: session.started_at,
      completed_at: session.completed_at
    });
  } catch (err) {
    console.error('Results error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List past sessions
app.get('/api/sessions', authenticateToken, (req, res) => {
  const user_id = req.user.id;

  try {
    const sessions = db.prepare(`
      SELECT s.id, s.scenario_id, s.started_at, s.completed_at, s.score,
             sc.persona_name
      FROM sessions s
      JOIN scenarios sc ON s.scenario_id = sc.id
      WHERE s.user_id = ?
      ORDER BY s.started_at DESC
    `).all(user_id);

    const formatted = sessions.map(s => ({
      id: s.id,
      scenario_id: s.scenario_id,
      persona_name: s.persona_name,
      started_at: s.started_at,
      completed_at: s.completed_at,
      score: s.score ? JSON.parse(s.score) : null
    }));

    res.json({ sessions: formatted });
  } catch (err) {
    console.error('List sessions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- Scoring Functions ---

const SEVEN_STEPS = [
  'rapport',
  'qualifying',
  'needs_assessment',
  'presentation',
  'objection_handling',
  'trial_close',
  'ask_for_sale'
];

const SEVEN_STEPS_LABELS = {
  rapport: 'Build Rapport',
  qualifying: 'Qualify the Buyer',
  needs_assessment: 'Assess Needs',
  presentation: 'Present the Home',
  objection_handling: 'Handle Objections',
  trial_close: 'Trial Close',
  ask_for_sale: 'Ask for the Sale'
};

async function scoreSession(transcript, scenario) {
  if (!OPENAI_API_KEY) {
    return generateFallbackScore(transcript);
  }

  const transcriptText = transcript.map(m =>
    `${m.role === 'rep' ? 'Sales Rep' : 'Buyer'}: ${m.content}`
  ).join('\n');

  const systemPrompt = `You are an expert sales coach evaluating a home-sales roleplay session. Your job is to score the sales rep against the proven 7-step sales process.

The 7 steps are:
1. Rapport — built a connection, made the buyer comfortable
2. Qualifying — asked about needs, budget, timeline
3. Needs Assessment — identified what the buyer is looking for
4. Presentation — presented the home/community features that match needs
5. Objection Handling — addressed buyer concerns effectively
6. Trial Close — tested readiness ("How does this sound?", "Can you see yourself here?")
7. Ask for the Sale — directly asked for commitment (second visit, tour, etc.)

Score each step as hit (the rep performed it well) or missed (didn't do it, or did it poorly).

Also evaluate:
- Objection handling quality (0-5 scale)
- Closing attempt quality (brief text comment)
- One specific improvement suggestion
- Overall score (0-100)

Buyer persona: ${scenario.persona_name}
Buyer objections: ${scenario.objection_focus}
Session objective: ${scenario.objective}

TRANSCRIPT:
${transcriptText}

Respond with ONLY valid JSON (no markdown, no explanation):
{
  "steps_hit": ["step1", "step2", ...],
  "steps_missed": ["step3", ...],
  "objection_handling_score": <0-5>,
  "closing_attempt_quality": "<comment>",
  "improvement_suggestion": "<one specific thing to improve>",
  "overall_score": <0-100>
}`;

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        max_tokens: 500,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: 'Score this session.' }
        ]
      })
    });

    const data = await response.json();
    const text = data.choices?.[0]?.message?.content || '{}';

    // Try to parse JSON from the response (it might be wrapped in markdown)
    let score;
    try {
      score = JSON.parse(text);
    } catch {
      // Try to extract JSON from markdown code blocks
      const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (jsonMatch) {
        score = JSON.parse(jsonMatch[1]);
      } else {
        // Try to find JSON object directly
        const objMatch = text.match(/\{[\s\S]*"steps_hit"[\s\S]*\}/);
        if (objMatch) {
          score = JSON.parse(objMatch[0]);
        } else {
          throw new Error('Could not parse scoring response');
        }
      }
    }

    // Ensure all fields exist
    return {
      steps_hit: score.steps_hit || [],
      steps_missed: score.steps_missed || SEVEN_STEPS.filter(s => !(score.steps_hit || []).includes(s)),
      objection_handling_score: score.objection_handling_score ?? 0,
      closing_attempt_quality: score.closing_attempt_quality || 'Not evaluated',
      improvement_suggestion: score.improvement_suggestion || 'Practice handling objections more naturally.',
      overall_score: score.overall_score ?? 0
    };
  } catch (err) {
    console.error('Scoring API error:', err);
    return generateFallbackScore(transcript);
  }
}

function generateFallbackScore(transcript) {
  // Simple heuristic scoring when API is unavailable
  const repMessages = transcript.filter(m => m.role === 'rep');
  const buyerMessages = transcript.filter(m => m.role === 'buyer');
  const totalMessages = transcript.length;

  // Check for keywords indicating steps
  const allText = repMessages.map(m => m.content.toLowerCase()).join(' ');

  const stepIndicators = {
    rapport: /\b(hello|hi|nice|great|how are you|welcome|pleasure)\b/i,
    qualifying: /\b(budget|looking for|need|timeline|move in|when|who|family|kids|rooms)\b/i,
    needs_assessment: /\b(what.*looking|need.*find|want.*home|prefer|important|looking for|must have)\b/i,
    presentation: /\b(this home|floor plan|community|amenities|features|square|bedroom|bath|garage|kitchen)\b/i,
    objection_handling: /\b(concern|understand|let me address|good question|i see why|that\'s a great point|worry|price|cost)\b/i,
    trial_close: /\b(how does that sound|can you see|what do you think|does this work|feeling about)\b/i,
    ask_for_sale: /\b(schedule|tour|visit|come in|next step|let\'s get you|when can we|book|appointment)\b/i
  };

  const steps_hit = [];
  const steps_missed = [];

  for (const [step, regex] of Object.entries(stepIndicators)) {
    if (regex.test(allText)) {
      steps_hit.push(step);
    } else {
      steps_missed.push(step);
    }
  }

  // Calculate objection handling score based on conversation depth
  const objectionScore = Math.min(5, Math.max(0, Math.floor(buyerMessages.length / 2)));

  // Check for closing attempt
  let closingQuality = 'No clear closing attempt detected.';
  if (/\b(schedule|tour|visit|come in|next step)\b/i.test(allText)) {
    closingQuality = 'Made an attempt to schedule a follow-up visit.';
  }

  // Overall score
  const hitCount = steps_hit.length;
  const overallScore = Math.round((hitCount / 7) * 70 + objectionScore * 6);

  return {
    steps_hit,
    steps_missed,
    objection_handling_score: objectionScore,
    closing_attempt_quality: closingQuality,
    improvement_suggestion: 'Try to move through all 7 steps of the sales process more deliberately, especially the trial close and ask for the sale.',
    overall_score: Math.min(100, overallScore)
  };
}

// Catch-all: serve frontend for non-API routes
app.use((req, res) => {
  if (!req.path.startsWith('/api')) {
    const indexPath = path.join(clientDistPath, 'index.html');
    const fs = require('fs');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.status(200).json({
        message: 'ClosePractice API is running. Frontend not yet built — access /api/health to verify.'
      });
    }
  }
});

// --- Start Server ---
app.listen(PORT, '0.0.0.0', () => {
  console.log(`ClosePractice server running on http://0.0.0.0:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
  if (!OPENAI_API_KEY) {
    console.warn('⚠️  OPENAI_API_KEY not set — AI persona responses will be simulated.');
    console.warn('   Set the environment variable for real OpenAI-powered buyer personas.');
  }
});