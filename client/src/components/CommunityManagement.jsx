import { useState, useEffect } from 'react';
import { getCommunities, createCommunity, updateCommunity, deleteCommunity, getPersonas, createPersona, updatePersona, deletePersona, setToken } from '../api';
import { useNavigate } from 'react-router-dom';

export default function CommunityManagement({ userName }) {
  const [communities, setCommunities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [personas, setPersonas] = useState({});
  const [showPersonaForm, setShowPersonaForm] = useState(null);
  const navigate = useNavigate();

  const [form, setForm] = useState({ name: '', location: '', price_range: '', floor_plans: '', incentives: '', talking_points: '' });
  const [personaForm, setPersonaForm] = useState({ persona_name: '', persona_description: '', buyer_traits: '', objection_focus: '', objective: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadCommunities(); }, []);

  async function loadCommunities() {
    try {
      const d = await getCommunities();
      setCommunities(d.communities);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  }

  async function toggleExpand(community) {
    if (expanded === community.id) { setExpanded(null); return; }
    setExpanded(community.id);
    try {
      const d = await getPersonas(community.id);
      setPersonas(prev => ({ ...prev, [community.id]: d.personas }));
    } catch (err) { console.error(err); }
  }

  function openNewForm() {
    setEditing(null);
    setForm({ name: '', location: '', price_range: '', floor_plans: '', incentives: '', talking_points: '' });
    setShowForm(true);
  }

  function openEditForm(community) {
    setEditing(community.id);
    setForm({ name: community.name, location: community.location, price_range: community.price_range,
      floor_plans: (() => { try { return JSON.parse(community.floor_plans || '[]').map(p => `${p.name}|${p.beds}br/${p.baths}ba|${p.sqft}sqft|$${p.price}`).join('\n'); } catch { return ''; } })(),
      incentives: community.incentives, talking_points: community.talking_points });
    setShowForm(true);
  }

  async function saveCommunity(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const floorPlans = form.floor_plans.split('\n').filter(Boolean).map(line => {
        const parts = line.split('|');
        return { name: parts[0] || '', beds: parseInt(parts[1]) || 3, baths: parseFloat(parts[2]) || 2, sqft: parseInt(parts[3]) || 1500, price: parseInt(parts[4]) || 300000 };
      });
      const data = { ...form, floor_plans: floorPlans };
      if (editing) { await updateCommunity(editing, data); }
      else { await createCommunity(data); }
      setShowForm(false);
      loadCommunities();
    } catch (err) { console.error(err); }
    finally { setSaving(false); }
  }

  async function removeCommunity(id) {
    if (!confirm('Delete this community and all its personas?')) return;
    try { await deleteCommunity(id); loadCommunities(); }
    catch (err) { console.error(err); }
  }

  async function savePersona(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await createPersona(showPersonaForm, personaForm);
      setShowPersonaForm(null);
      setPersonaForm({ persona_name: '', persona_description: '', buyer_traits: '', objection_focus: '', objective: '' });
      const d = await getPersonas(showPersonaForm);
      setPersonas(prev => ({ ...prev, [showPersonaForm]: d.personas }));
    } catch (err) { console.error(err); }
    finally { setSaving(false); }
  }

  async function removePersona(communityId, personaId) {
    if (!confirm('Delete this persona?')) return;
    try {
      await deletePersona(personaId);
      const d = await getPersonas(communityId);
      setPersonas(prev => ({ ...prev, [communityId]: d.personas }));
    } catch (err) { console.error(err); }
  }

  function logout() {
    setToken(null);
    localStorage.removeItem('userName');
    navigate('/login');
  }

  if (loading) return <div style={styles.loading}>Loading communities...</div>;

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <span style={styles.headerIcon}>🏘️</span>
          <h1 style={styles.headerTitle}>Community Management</h1>
        </div>
        <div style={styles.headerRight}>
          <button onClick={() => navigate('/dashboard')} style={styles.navBtn}>Dashboard</button>
          <button onClick={() => navigate('/leaderboard')} style={styles.navBtn}>Leaderboard</button>
          <button onClick={() => navigate('/manager/dashboard')} style={styles.navBtn}>Manager</button>
          <span style={styles.userName}>{userName}</span>
          <button onClick={logout} style={styles.logoutBtn}>Logout</button>
        </div>
      </header>

      <main style={styles.main}>
        <div style={styles.toolbar}>
          <h2 style={styles.sectionTitle}>All Communities</h2>
          <button onClick={openNewForm} style={styles.addBtn}>+ Add Community</button>
        </div>

        {showForm && (
          <form onSubmit={saveCommunity} style={styles.form}>
            <h3 style={styles.formTitle}>{editing ? 'Edit Community' : 'New Community'}</h3>
            <div style={styles.field}><label>Name</label><input style={styles.input} value={form.name} onChange={e => setForm({...form, name: e.target.value})} required /></div>
            <div style={styles.field}><label>Location</label><input style={styles.input} value={form.location} onChange={e => setForm({...form, location: e.target.value})} required /></div>
            <div style={styles.field}><label>Price Range</label><input style={styles.input} value={form.price_range} onChange={e => setForm({...form, price_range: e.target.value})} required /></div>
            <div style={styles.field}><label>Floor Plans (one per line: Name|Beds/Baths|SqFt|Price)</label><textarea style={styles.textarea} rows={4} value={form.floor_plans} onChange={e => setForm({...form, floor_plans: e.target.value})} /></div>
            <div style={styles.field}><label>Incentives</label><textarea style={styles.textarea} rows={3} value={form.incentives} onChange={e => setForm({...form, incentives: e.target.value})} /></div>
            <div style={styles.field}><label>Talking Points</label><textarea style={styles.textarea} rows={3} value={form.talking_points} onChange={e => setForm({...form, talking_points: e.target.value})} /></div>
            <div style={styles.formActions}>
              <button type="submit" disabled={saving} style={styles.saveBtn}>{saving ? 'Saving...' : 'Save'}</button>
              <button type="button" onClick={() => setShowForm(false)} style={styles.cancelBtn}>Cancel</button>
            </div>
          </form>
        )}

        <div style={styles.communityList}>
          {communities.map(c => (
            <div key={c.id} style={styles.communityCard}>
              <div style={styles.communityHeader} onClick={() => toggleExpand(c)}>
                <div style={styles.communityInfo}>
                  <h3 style={styles.communityName}>{c.name}</h3>
                  <span style={styles.communityLocation}>{c.location} — {c.price_range}</span>
                </div>
                <div style={styles.communityActions}>
                  <button onClick={(e) => { e.stopPropagation(); openEditForm(c); }} style={styles.editBtn}>Edit</button>
                  <button onClick={(e) => { e.stopPropagation(); removeCommunity(c.id); }} style={styles.delBtn}>Delete</button>
                  <span style={styles.expandIcon}>{expanded === c.id ? '▲' : '▼'}</span>
                </div>
              </div>

              {expanded === c.id && (
                <div style={styles.personaSection}>
                  <div style={styles.personaHeader}>
                    <h4 style={styles.personaTitle}>Personas</h4>
                    <button onClick={() => setShowPersonaForm(c.id)} style={styles.addBtn}>+ Add Persona</button>
                  </div>

                  {showPersonaForm === c.id && (
                    <form onSubmit={savePersona} style={styles.personaForm}>
                      <div style={styles.field}><label>Name</label><input style={styles.input} value={personaForm.persona_name} onChange={e => setPersonaForm({...personaForm, persona_name: e.target.value})} required /></div>
                      <div style={styles.field}><label>Description</label><textarea style={styles.textarea} rows={2} value={personaForm.persona_description} onChange={e => setPersonaForm({...personaForm, persona_description: e.target.value})} required /></div>
                      <div style={styles.field}><label>Traits</label><textarea style={styles.textarea} rows={2} value={personaForm.buyer_traits} onChange={e => setPersonaForm({...personaForm, buyer_traits: e.target.value})} required /></div>
                      <div style={styles.field}><label>Objection Focus</label><textarea style={styles.textarea} rows={2} value={personaForm.objection_focus} onChange={e => setPersonaForm({...personaForm, objection_focus: e.target.value})} required /></div>
                      <div style={styles.field}><label>Objective</label><input style={styles.input} value={personaForm.objective} onChange={e => setPersonaForm({...personaForm, objective: e.target.value})} required /></div>
                      <div style={styles.formActions}>
                        <button type="submit" disabled={saving} style={styles.saveBtn}>{saving ? 'Saving...' : 'Save'}</button>
                        <button type="button" onClick={() => setShowPersonaForm(null)} style={styles.cancelBtn}>Cancel</button>
                      </div>
                    </form>
                  )}

                  {(personas[c.id] || []).map(p => (
                    <div key={p.id} style={styles.personaItem}>
                      <div style={styles.personaInfo}>
                        <strong>{p.persona_name}</strong>
                        <span style={styles.personaObj}>{p.objection_focus}</span>
                      </div>
                      <button onClick={() => removePersona(c.id, p.id)} style={styles.delBtn}>Delete</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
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
  main: { maxWidth: '800px', margin: '0 auto', padding: '24px 20px' },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' },
  sectionTitle: { fontSize: '18px', fontWeight: 600, color: '#2d3748', margin: 0 },
  addBtn: { padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#2d69a0', color: 'white', cursor: 'pointer', fontWeight: 600, fontSize: '13px' },
  form: { background: 'white', borderRadius: '10px', padding: '20px', marginBottom: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' },
  formTitle: { fontSize: '16px', fontWeight: 600, color: '#2d3748', margin: '0 0 16px' },
  field: { marginBottom: '12px' },
  label: { fontSize: '13px', fontWeight: 500, color: '#4a5568', display: 'block', marginBottom: '4px' },
  input: { width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '14px', boxSizing: 'border-box' },
  textarea: { width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '14px', fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' },
  formActions: { display: 'flex', gap: '8px', marginTop: '12px' },
  saveBtn: { padding: '8px 20px', borderRadius: '6px', border: 'none', background: '#2d69a0', color: 'white', cursor: 'pointer', fontWeight: 600 },
  cancelBtn: { padding: '8px 20px', borderRadius: '6px', border: '1px solid #e2e8f0', background: 'white', color: '#4a5568', cursor: 'pointer' },
  communityList: { display: 'flex', flexDirection: 'column', gap: '12px' },
  communityCard: { background: 'white', borderRadius: '10px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', overflow: 'hidden' },
  communityHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', cursor: 'pointer' },
  communityInfo: { flex: 1 },
  communityName: { fontSize: '16px', fontWeight: 600, color: '#2d3748', margin: '0 0 4px' },
  communityLocation: { fontSize: '13px', color: '#718096' },
  communityActions: { display: 'flex', alignItems: 'center', gap: '8px' },
  editBtn: { padding: '4px 10px', borderRadius: '4px', border: '1px solid #e2e8f0', background: 'white', color: '#4a5568', cursor: 'pointer', fontSize: '12px' },
  delBtn: { padding: '4px 10px', borderRadius: '4px', border: '1px solid #fed7d7', background: '#fff5f5', color: '#e53e3e', cursor: 'pointer', fontSize: '12px' },
  expandIcon: { fontSize: '12px', color: '#a0aec0' },
  personaSection: { borderTop: '1px solid #edf2f7', padding: '16px 20px', background: '#f7fafc' },
  personaHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' },
  personaTitle: { fontSize: '14px', fontWeight: 600, color: '#4a5568', margin: 0 },
  personaForm: { background: 'white', borderRadius: '8px', padding: '16px', marginBottom: '12px', border: '1px solid #e2e8f0' },
  personaItem: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: 'white', borderRadius: '6px', marginBottom: '6px', border: '1px solid #edf2f7' },
  personaInfo: { display: 'flex', flexDirection: 'column', gap: '2px' },
  personaObj: { fontSize: '12px', color: '#718096' }
};