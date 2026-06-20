const API_BASE = '/api';

let authToken = localStorage.getItem('token');

export function setToken(token) {
  authToken = token;
  if (token) {
    localStorage.setItem('token', token);
  } else {
    localStorage.removeItem('token');
  }
}

export function getToken() {
  return authToken;
}

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export function login(email, password) {
  return request('/login', { method: 'POST', body: JSON.stringify({ email, password }) });
}

export function getScenarios() {
  return request('/scenarios');
}

export function createSession(scenarioId) {
  return request('/sessions', { method: 'POST', body: JSON.stringify({ scenario_id: scenarioId }) });
}

export function sendChat(sessionId, message) {
  return request(`/sessions/${sessionId}/chat`, { method: 'POST', body: JSON.stringify({ message }) });
}

export function endSession(sessionId) {
  return request(`/sessions/${sessionId}/end`, { method: 'POST' });
}

export function getResults(sessionId) {
  return request(`/sessions/${sessionId}/results`);
}

export function getSessions() {
  return request('/sessions');
}

// --- Phase 2 API endpoints ---

export function getManagerStats() {
  return request('/manager/stats');
}

export function getManagerReps() {
  return request('/manager/reps');
}

export function getManagerRepDetail(userId) {
  return request(`/manager/reps/${userId}`);
}

export function getLeaderboard() {
  return request('/leaderboard');
}

export function getCommunities() {
  return request('/communities');
}

export function createCommunity(data) {
  return request('/communities', { method: 'POST', body: JSON.stringify(data) });
}

export function updateCommunity(id, data) {
  return request(`/communities/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function deleteCommunity(id) {
  return request(`/communities/${id}`, { method: 'DELETE' });
}

export function getPersonas(communityId) {
  return request(`/communities/${communityId}/personas`);
}

export function createPersona(communityId, data) {
  return request(`/communities/${communityId}/personas`, { method: 'POST', body: JSON.stringify(data) });
}

export function updatePersona(id, data) {
  return request(`/personas/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function deletePersona(id) {
  return request(`/personas/${id}`, { method: 'DELETE' });
}