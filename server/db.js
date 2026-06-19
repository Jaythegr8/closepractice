const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'closepractice.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initializeDatabase() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK(role IN ('manager', 'rep')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS communities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      price_range TEXT NOT NULL,
      floor_plans TEXT NOT NULL DEFAULT '[]',
      incentives TEXT DEFAULT '',
      talking_points TEXT DEFAULT '',
      sync_url TEXT,
      last_synced_at TEXT,
      sync_enabled INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS community_personas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      community_id INTEGER NOT NULL,
      persona_name TEXT NOT NULL,
      persona_description TEXT NOT NULL,
      buyer_traits TEXT NOT NULL,
      objection_focus TEXT NOT NULL,
      objective TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scenarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      persona_name TEXT NOT NULL,
      persona_description TEXT NOT NULL,
      buyer_traits TEXT NOT NULL,
      objection_focus TEXT NOT NULL,
      objective TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      scenario_id INTEGER NOT NULL,
      transcript TEXT DEFAULT '[]',
      score TEXT,
      started_at TEXT DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (scenario_id) REFERENCES scenarios(id)
    );
  `);

  // Ensure Phase 3 communities columns exist
  try {
    db.prepare("ALTER TABLE communities ADD COLUMN sync_url TEXT").run();
  } catch (err) {
    if (!err.message.includes('duplicate column name') && !err.message.includes('already exists')) {
      console.error('Error adding sync_url column:', err);
    }
  }
  try {
    db.prepare("ALTER TABLE communities ADD COLUMN last_synced_at TEXT").run();
  } catch (err) {
    if (!err.message.includes('duplicate column name') && !err.message.includes('already exists')) {
      console.error('Error adding last_synced_at column:', err);
    }
  }
  try {
    db.prepare("ALTER TABLE communities ADD COLUMN sync_enabled INTEGER DEFAULT 0").run();
  } catch (err) {
    if (!err.message.includes('duplicate column name') && !err.message.includes('already exists')) {
      console.error('Error adding sync_enabled column:', err);
    }
  }

  // Seed test users
  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get('test@example.com');
  if (!existingUser) {
    const passwordHash = bcrypt.hashSync('password123', 10);
    const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(
      'Test User', 'test@example.com', passwordHash
    );
    db.prepare('INSERT INTO roles (user_id, role) VALUES (?, ?)').run(result.lastInsertRowid, 'rep');
    console.log('Seeded test user: test@example.com / password123 (rep)');
  }

  const existingManager = db.prepare('SELECT id FROM users WHERE email = ?').get('manager@example.com');
  if (!existingManager) {
    const passwordHash = bcrypt.hashSync('password123', 10);
    const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(
      'Manager User', 'manager@example.com', passwordHash
    );
    db.prepare('INSERT INTO roles (user_id, role) VALUES (?, ?)').run(result.lastInsertRowid, 'manager');
    console.log('Seeded manager user: manager@example.com / password123');
  }

  // Seed community + personas (only if no communities exist)
  const existingCommunities = db.prepare('SELECT COUNT(*) as count FROM communities').get();
  if (existingCommunities.count === 0) {
    const communityResult = db.prepare(`
      INSERT INTO communities (name, location, price_range, floor_plans, incentives, talking_points)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'Teravalis',
      'Buckeye, AZ',
      'Low $300s – Mid $400s',
      JSON.stringify([
        { name: 'Desert Bloom', beds: 3, baths: 2, sqft: 1450, price: 329000 },
        { name: 'Ironwood', beds: 4, baths: 2.5, sqft: 1850, price: 374000 },
        { name: 'Saguaro Grande', beds: 4, baths: 3, sqft: 2200, price: 429000 }
      ]),
      '$10k closing cost credit, 3-2-1 rate buydown available, free upgraded appliances package',
      'First-time buyer friendly, strong resale value in growing Buckeye area, quick move-in options available'
    );

    const communityId = communityResult.lastInsertRowid;

    const communityInfo = `Community: Teravalis — Buckeye, AZ. Price range: low $300s – mid $400s.
Floor plans:
- Desert Bloom (3BR/2BA, 1,450 sqft, from $329k)
- Ironwood (4BR/2.5BA, 1,850 sqft, from $374k)
- Saguaro Grande (4BR/3BA, 2,200 sqft, from $429k)
Current incentives: $10k closing cost credit, 3-2-1 rate buydown available, free upgraded appliances package.`;

    const personas = [
      {
        persona_name: 'Mike & Sarah (First-Time Buyers)',
        persona_description: `A young couple in their early 30s, first-time homebuyers. They are excited about owning a home but nervous about the process. Sarah is more cautious and asks detailed questions. Mike is optimistic but easily discouraged by financial hurdles.`,
        buyer_traits: `Anxious about financing, worried about rising interest rates, concerned about qualifying for a mortgage, easily overwhelmed by jargon, responds well to reassurance and clear explanations, interested in the Desert Bloom floor plan.`,
        objection_focus: `Financing fears — "Can we really afford this?" "What if rates go up more?" "We probably won't qualify."`,
        objective: `Get them to schedule a second visit / tour the model home.`
      },
      {
        persona_name: 'James (Move-Up Buyer)',
        persona_description: `A 42-year-old professional who currently owns a home. He's looking to upgrade to something larger. He's been shopping around and comparing builders on price, quality, and value.`,
        buyer_traits: `Knowledgeable about construction, value-conscious but willing to pay for quality, skeptical about builder claims, focused on specs and upgrades, interested in the Ironwood or Saguaro Grande, wants to see samples of finishes.`,
        objection_focus: `Price vs. quality — "Your price seems high for what you're offering." "I've seen better deals elsewhere." "What makes your construction better?"`,
        objective: `Get them to schedule a second visit / tour the model home.`
      },
      {
        persona_name: 'Linda (The Skeptic)',
        persona_description: `A 55-year-old empty-nester looking to downsize or relocate. She's experienced, practical, and has bought and sold several homes. She's skeptical of sales tactics and wants hard data.`,
        buyer_traits: `Data-driven, asks specific questions about HOA fees, property taxes, resale value, and appreciation trends. Doesn't respond to emotional appeals. Can spot evasiveness immediately. Wants everything in writing.`,
        objection_focus: `Hidden costs and long-term value — "What are the HOA fees and have they gone up?" "What's the resale value like?" "What hidden costs aren't you telling me about?"`,
        objective: `Get them to schedule a second visit / tour the model home.`
      }
    ];

    const insertPersona = db.prepare(
      `INSERT INTO community_personas (community_id, persona_name, persona_description, buyer_traits, objection_focus, objective)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const insertScenario = db.prepare(
      'INSERT INTO scenarios (persona_name, persona_description, buyer_traits, objection_focus, objective) VALUES (?, ?, ?, ?, ?)'
    );

    const seedTransaction = db.transaction(() => {
      for (const p of personas) {
        const fullDesc = `${p.persona_description}\n\nCommunity Info:\n${communityInfo}`;
        // Seed into community_personas
        insertPersona.run(communityId, p.persona_name, fullDesc, p.buyer_traits, p.objection_focus, p.objective);
        // Seed into scenarios for backward compatibility
        insertScenario.run(p.persona_name, fullDesc, p.buyer_traits, p.objection_focus, p.objective);
      }
    });

    seedTransaction();
    console.log('Seeded Teravalis community with 3 personas');
  }

  return db;
}

module.exports = { getDb, initializeDatabase };