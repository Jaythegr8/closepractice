const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');
const { initializeDatabase, getDb } = require('./db');
const scrapers = require('./scrapers');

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

// Manager auth middleware
function requireManager(req, res, next) {
  const user = req.user;
  const role = db.prepare('SELECT role FROM roles WHERE user_id = ?').get(user.id);
  if (!role || role.role !== 'manager') {
    return res.status(403).json({ error: 'Manager role required' });
  }
  next();
}

// --- Utility: get community context text ---
function getCommunityContext(community) {
  if (!community) return '';
  let plans = '';
  try {
    const floorPlans = JSON.parse(community.floor_plans || '[]');
    plans = floorPlans.map(p => `- ${p.name} (${p.beds}BR/${p.baths}BA, ${p.sqft.toLocaleString()} sqft, from ${(p.price / 1000).toFixed(0)}k)`).join('\n');
  } catch { plans = community.floor_plans; }
  return `Community: ${community.name} — ${community.location}. Price range: ${community.price_range}.
Floor plans:
${plans}
Current incentives: ${community.incentives || ''}`;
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

    const role = db.prepare('SELECT role FROM roles WHERE user_id = ?').get(user.id);

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: role ? role.role : 'rep'
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get scenarios list (from community_personas with dynamic community context)
app.get('/api/scenarios', authenticateToken, (req, res) => {
  try {
    const personas = db.prepare(`
      SELECT cp.id, cp.persona_name, cp.persona_description, cp.buyer_traits,
             cp.objection_focus, cp.objective, cp.community_id,
             c.name as community_name, c.location, c.price_range,
             c.floor_plans, c.incentives
      FROM community_personas cp
      JOIN communities c ON cp.community_id = c.id
    `).all();

    const scenarios = personas.map(p => {
      const community = {
        name: p.community_name,
        location: p.location,
        price_range: p.price_range,
        floor_plans: p.floor_plans,
        incentives: p.incentives
      };
      const context = getCommunityContext(community);
      return {
        id: p.id,
        persona_name: p.persona_name,
        persona_description: p.persona_description,
        objection_focus: p.objection_focus,
        objective: p.objective
      };
    });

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

// --- Community CRUD (manager only) ---

// List communities
app.get('/api/communities', authenticateToken, (req, res) => {
  try {
    const communities = db.prepare('SELECT * FROM communities ORDER BY name').all();
    res.json({ communities });
  } catch (err) {
    console.error('Error listing communities:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create community
app.post('/api/communities', authenticateToken, requireManager, (req, res) => {
  const { name, location, price_range, floor_plans, incentives, talking_points, sync_url, sync_enabled } = req.body;
  if (!name || !location || !price_range) {
    return res.status(400).json({ error: 'name, location, and price_range are required' });
  }
  try {
    const result = db.prepare(`
      INSERT INTO communities (name, location, price_range, floor_plans, incentives, talking_points, sync_url, sync_enabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      name, location, price_range, 
      JSON.stringify(floor_plans || []), incentives || '', talking_points || '', 
      sync_url || null, sync_enabled ? 1 : 0
    );
    const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ community });
  } catch (err) {
    console.error('Error creating community:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update community
app.put('/api/communities/:id', authenticateToken, requireManager, (req, res) => {
  const { name, location, price_range, floor_plans, incentives, talking_points, sync_url, sync_enabled } = req.body;
  try {
    const existing = db.prepare('SELECT id FROM communities WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Community not found' });

    db.prepare(`
      UPDATE communities SET name=?, location=?, price_range=?, floor_plans=?, incentives=?, talking_points=?, sync_url=?, sync_enabled=?
      WHERE id=?
    `).run(
      name, location, price_range,
      JSON.stringify(floor_plans || []), incentives || '', talking_points || '',
      sync_url || null, sync_enabled !== undefined ? (sync_enabled ? 1 : 0) : 0,
      req.params.id
    );
    const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(req.params.id);
    res.json({ community });
  } catch (err) {
    console.error('Error updating community:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete community
app.delete('/api/communities/:id', authenticateToken, requireManager, (req, res) => {
  try {
    const existing = db.prepare('SELECT id FROM communities WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Community not found' });
    db.prepare('DELETE FROM communities WHERE id = ?').run(req.params.id);
    res.json({ message: 'Community deleted' });
  } catch (err) {
    console.error('Error deleting community:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Sync community data from website (manager only)
app.post('/api/communities/:id/sync', authenticateToken, requireManager, async (req, res) => {
  const communityId = req.params.id;
  const { url } = req.body;

  try {
    const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(communityId);
    if (!community) {
      return res.status(404).json({ error: 'Community not found' });
    }

    const syncUrl = url || community.sync_url;
    if (!syncUrl) {
      return res.status(400).json({ error: 'Sync URL is required (either in request body or stored for the community)' });
    }

    console.log(`Starting sync for community ${communityId} (${community.name}) with URL: ${syncUrl}`);
    
    // Scrape the website
    const scrapedData = await scrapers.scrape(syncUrl);
    
    const floorPlansJson = JSON.stringify(scrapedData.floor_plans || []);
    const lastSyncedAt = new Date().toISOString();

    // Update community table with scraped data and sync fields
    db.prepare(`
      UPDATE communities
      SET name = ?,
          location = ?,
          price_range = ?,
          floor_plans = ?,
          incentives = ?,
          talking_points = ?,
          sync_url = ?,
          last_synced_at = ?
      WHERE id = ?
    `).run(
      scrapedData.name || community.name,
      scrapedData.location || community.location,
      scrapedData.price_range || community.price_range,
      floorPlansJson,
      scrapedData.incentives || community.incentives,
      scrapedData.talking_points || community.talking_points,
      syncUrl,
      lastSyncedAt,
      communityId
    );

    // Get the updated community
    const updatedCommunity = db.prepare('SELECT * FROM communities WHERE id = ?').get(communityId);

    // Determine fields found and missing
    const fields_found = [];
    const fields_missing = [];
    if (scrapedData.confidence) {
      for (const [field, level] of Object.entries(scrapedData.confidence)) {
        if (level === 'high' || level === 'medium') {
          fields_found.push(field);
        } else {
          fields_missing.push(field);
        }
      }
    }

    res.json({
      community: updatedCommunity,
      sync_result: {
        fields_found,
        fields_missing,
        last_synced: lastSyncedAt
      }
    });

  } catch (err) {
    console.error('Error syncing community:', err);
    res.status(500).json({ error: `Sync failed: ${err.message}` });
  }
});

// Check last sync status/timestamp (authenticated users)
app.get('/api/communities/:id/sync-status', authenticateToken, (req, res) => {
  const communityId = req.params.id;

  try {
    const community = db.prepare('SELECT id, name, sync_url, last_synced_at, sync_enabled FROM communities WHERE id = ?').get(communityId);
    if (!community) {
      return res.status(404).json({ error: 'Community not found' });
    }

    res.json({
      community_id: community.id,
      name: community.name,
      sync_url: community.sync_url || null,
      last_synced_at: community.last_synced_at || null,
      sync_enabled: !!community.sync_enabled
    });
  } catch (err) {
    console.error('Error fetching sync status:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- Persona CRUD (manager only) ---

// List personas for a community
app.get('/api/communities/:id/personas', authenticateToken, (req, res) => {
  try {
    const personas = db.prepare('SELECT * FROM community_personas WHERE community_id = ? ORDER BY persona_name').all(req.params.id);
    res.json({ personas });
  } catch (err) {
    console.error('Error listing personas:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create persona for a community
app.post('/api/communities/:id/personas', authenticateToken, requireManager, (req, res) => {
  const { persona_name, persona_description, buyer_traits, objection_focus, objective } = req.body;
  if (!persona_name || !persona_description || !buyer_traits || !objection_focus || !objective) {
    return res.status(400).json({ error: 'All persona fields are required' });
  }
  try {
    const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(req.params.id);
    if (!community) return res.status(404).json({ error: 'Community not found' });

    const context = getCommunityContext(community);
    const fullDesc = `${persona_description}\n\nCommunity Info:\n${context}`;

    const result = db.prepare(`
      INSERT INTO community_personas (community_id, persona_name, persona_description, buyer_traits, objection_focus, objective)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(req.params.id, persona_name, fullDesc, buyer_traits, objection_focus, objective);

    const persona = db.prepare('SELECT * FROM community_personas WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ persona });
  } catch (err) {
    console.error('Error creating persona:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update persona
app.put('/api/personas/:id', authenticateToken, requireManager, (req, res) => {
  const { persona_name, persona_description, buyer_traits, objection_focus, objective } = req.body;
  try {
    const existing = db.prepare('SELECT cp.*, c.floor_plans, c.incentives, c.name as cname, c.location, c.price_range FROM community_personas cp JOIN communities c ON cp.community_id = c.id WHERE cp.id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Persona not found' });

    const community = { name: existing.cname, location: existing.location, price_range: existing.price_range, floor_plans: existing.floor_plans, incentives: existing.incentives };
    const context = getCommunityContext(community);
    const fullDesc = `${persona_description || existing.persona_description}\n\nCommunity Info:\n${context}`;

    db.prepare(`
      UPDATE community_personas SET persona_name=?, persona_description=?, buyer_traits=?, objection_focus=?, objective=?
      WHERE id=?
    `).run(persona_name || existing.persona_name, fullDesc, buyer_traits || existing.buyer_traits,
      objection_focus || existing.objection_focus, objective || existing.objective, req.params.id);

    const persona = db.prepare('SELECT * FROM community_personas WHERE id = ?').get(req.params.id);
    res.json({ persona });
  } catch (err) {
    console.error('Error updating persona:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete persona
app.delete('/api/personas/:id', authenticateToken, requireManager, (req, res) => {
  try {
    const existing = db.prepare('SELECT id FROM community_personas WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Persona not found' });
    db.prepare('DELETE FROM community_personas WHERE id = ?').run(req.params.id);
    res.json({ message: 'Persona deleted' });
  } catch (err) {
    console.error('Error deleting persona:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- Manager Dashboard (manager only) ---

// Overall stats
app.get('/api/manager/stats', authenticateToken, requireManager, (req, res) => {
  try {
    const totalReps = db.prepare('SELECT COUNT(*) as c FROM users u JOIN roles r ON u.id = r.user_id WHERE r.role = ?').get('rep');
    const totalSessions = db.prepare('SELECT COUNT(*) as c FROM sessions WHERE score IS NOT NULL').get();
    const avgOverall = db.prepare("SELECT ROUND(AVG(CAST(json_extract(score, '$.overall_score') AS INTEGER)), 0) as avg FROM sessions WHERE score IS NOT NULL").get();

    // Compute step averages (% of sessions where each step was hit)
    const scoredSessions = db.prepare('SELECT score FROM sessions WHERE score IS NOT NULL').all();
    const stepCounts = {};
    const stepLabels = { rapport: 'Build Rapport', qualifying: 'Qualify the Buyer', needs_assessment: 'Assess Needs', presentation: 'Present the Home', objection_handling: 'Handle Objections', trial_close: 'Trial Close', ask_for_sale: 'Ask for the Sale' };
    for (const step of SEVEN_STEPS) stepCounts[step] = { hit: 0, total: 0 };

    for (const row of scoredSessions) {
      try {
        const score = JSON.parse(row.score);
        for (const step of SEVEN_STEPS) {
          stepCounts[step].total++;
          if (score.steps_hit && score.steps_hit.includes(step)) {
            stepCounts[step].hit++;
          }
        }
      } catch {}
    }

    let weakest = null, strongest = null;
    const stepAverages = {};
    for (const step of SEVEN_STEPS) {
      const pct = stepCounts[step].total > 0 ? Math.round((stepCounts[step].hit / stepCounts[step].total) * 100) : 0;
      stepAverages[step] = pct;
      if (!weakest || pct < stepAverages[weakest]) weakest = step;
      if (!strongest || pct > stepAverages[strongest]) strongest = step;
    }

    res.json({
      total_reps: totalReps.c,
      total_sessions: totalSessions.c,
      average_overall_score: avgOverall.avg || 0,
      weakest_step: weakest,
      strongest_step: strongest || 'rapport',
      step_averages: stepAverages
    });
  } catch (err) {
    console.error('Manager stats error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// List reps with stats
app.get('/api/manager/reps', authenticateToken, requireManager, (req, res) => {
  try {
    const reps = db.prepare(`
      SELECT u.id as user_id, u.name, u.email
      FROM users u JOIN roles r ON u.id = r.user_id
      WHERE r.role = 'rep'
    `).all();

    const result = reps.map(rep => {
      const sessions = db.prepare(`
        SELECT score, started_at FROM sessions
        WHERE user_id = ? AND score IS NOT NULL
        ORDER BY started_at DESC
      `).all(rep.user_id);

      if (sessions.length === 0) {
        return { ...rep, total_sessions: 0, average_score: 0, trend: 'none', last_session: null };
      }

      let totalScore = 0;
      for (const s of sessions) {
        try { totalScore += JSON.parse(s.score).overall_score || 0; } catch {}
      }
      const avg = Math.round(totalScore / sessions.length);

      // Trend: compare first half vs second half
      let trend = 'stable';
      if (sessions.length >= 4) {
        const mid = Math.floor(sessions.length / 2);
        let firstHalf = 0, secondHalf = 0;
        for (let i = 0; i < mid; i++) { try { firstHalf += JSON.parse(sessions[i].score).overall_score || 0; } catch {} }
        for (let i = mid; i < sessions.length; i++) { try { secondHalf += JSON.parse(sessions[i].score).overall_score || 0; } catch {} }
        const avgFirst = firstHalf / mid;
        const avgSecond = sessions.length > mid ? secondHalf / (sessions.length - mid) : 0;
        if (avgFirst > avgSecond + 5) trend = 'declining';
        else if (avgSecond > avgFirst + 5) trend = 'improving';
      }

      return {
        user_id: rep.user_id,
        name: rep.name,
        email: rep.email,
        total_sessions: sessions.length,
        average_score: avg,
        trend,
        last_session: sessions[0].started_at
      };
    });

    res.json(result);
  } catch (err) {
    console.error('Manager reps error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Detailed rep stats
app.get('/api/manager/reps/:id', authenticateToken, requireManager, (req, res) => {
  try {
    const rep = db.prepare('SELECT u.id, u.name, u.email FROM users u JOIN roles r ON u.id = r.user_id WHERE u.id = ? AND r.role = ?').get(req.params.id, 'rep');
    if (!rep) return res.status(404).json({ error: 'Rep not found' });

    const sessions = db.prepare(`
      SELECT s.score, s.started_at, s.completed_at, sc.persona_name
      FROM sessions s JOIN scenarios sc ON s.scenario_id = sc.id
      WHERE s.user_id = ? AND s.score IS NOT NULL
      ORDER BY s.started_at DESC
    `).all(req.params.id);

    const stepCounts = {};
    for (const step of SEVEN_STEPS) stepCounts[step] = { hit: 0, total: 0 };

    let totalScore = 0;
    const scoreHistory = [];

    for (const s of sessions) {
      try {
        const score = JSON.parse(s.score);
        totalScore += score.overall_score || 0;
        scoreHistory.push({ score: score.overall_score || 0, persona: s.persona_name, date: s.completed_at });
        for (const step of SEVEN_STEPS) {
          stepCounts[step].total++;
          if (score.steps_hit && score.steps_hit.includes(step)) stepCounts[step].hit++;
        }
      } catch {}
    }

    const stepAverages = {};
    const flaggedWeakAreas = [];
    for (const step of SEVEN_STEPS) {
      const pct = stepCounts[step].total > 0 ? Math.round((stepCounts[step].hit / stepCounts[step].total) * 100) : 0;
      stepAverages[step] = pct;
      if (pct < 40 && stepCounts[step].total > 0) flaggedWeakAreas.push(step);
    }

    res.json({
      user_id: rep.id,
      name: rep.name,
      email: rep.email,
      total_sessions: sessions.length,
      average_score: sessions.length > 0 ? Math.round(totalScore / sessions.length) : 0,
      step_averages: stepAverages,
      flagged_weak_areas: flaggedWeakAreas,
      score_history: scoreHistory
    });
  } catch (err) {
    console.error('Manager rep detail error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- Leaderboard (all authenticated users) ---
app.get('/api/leaderboard', authenticateToken, (req, res) => {
  try {
    const users = db.prepare(`
      SELECT u.id as user_id, u.name
      FROM users u JOIN roles r ON u.id = r.user_id
      WHERE r.role = 'rep'
    `).all();

    const entries = [];
    for (const user of users) {
      const sessions = db.prepare('SELECT score FROM sessions WHERE user_id = ? AND score IS NOT NULL').all(user.user_id);
      if (sessions.length === 0) continue;

      let totalScore = 0;
      for (const s of sessions) { try { totalScore += JSON.parse(s.score).overall_score || 0; } catch {} }

      entries.push({
        rank: 0,
        user_id: user.user_id,
        name: user.name,
        average_score: Math.round(totalScore / sessions.length),
        sessions_completed: sessions.length
      });
    }

    entries.sort((a, b) => b.average_score - a.average_score);
    entries.forEach((e, i) => e.rank = i + 1);

    res.json(entries.slice(0, 50));
  } catch (err) {
    console.error('Leaderboard error:', err);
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

// Automatic community sync check on startup (runs in background)
async function runAutoSyncCheck() {
  console.log('Running automatic community sync check on startup...');
  try {
    const communities = db.prepare('SELECT id, name, sync_url, last_synced_at FROM communities WHERE sync_enabled = 1').all();
    
    for (const community of communities) {
      if (!community.sync_url) continue;

      let shouldSync = false;
      if (!community.last_synced_at) {
        shouldSync = true;
      } else {
        const lastSynced = new Date(community.last_synced_at);
        const now = new Date();
        const diffTime = Math.abs(now - lastSynced);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays >= 7) {
          shouldSync = true;
        }
      }

      if (shouldSync) {
        console.log(`Auto-sync triggered for community: ${community.name} (${community.id})`);
        try {
          const scrapedData = await scrapers.scrape(community.sync_url);
          const floorPlansJson = JSON.stringify(scrapedData.floor_plans || []);
          const lastSyncedAt = new Date().toISOString();

          db.prepare(`
            UPDATE communities
            SET name = ?,
                location = ?,
                price_range = ?,
                floor_plans = ?,
                incentives = ?,
                talking_points = ?,
                last_synced_at = ?
            WHERE id = ?
          `).run(
            scrapedData.name || community.name,
            scrapedData.location || community.location,
            scrapedData.price_range || community.price_range,
            floorPlansJson,
            scrapedData.incentives || community.incentives,
            scrapedData.talking_points || community.talking_points,
            lastSyncedAt,
            community.id
          );
          console.log(`Auto-sync completed successfully for: ${community.name}`);
        } catch (err) {
          console.error(`Auto-sync failed for community ${community.name}:`, err);
        }
      }
    }
  } catch (err) {
    console.error('Error running auto-sync check on startup:', err);
  }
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
  
  // Trigger auto-sync check on startup
  runAutoSyncCheck();
});