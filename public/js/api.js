async function request(method, url, body) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: { 'X-Notentracker': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Keine Verbindung zum Server. Bist du mit Tailscale verbunden?');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Fehler ${response.status}`);
  return data;
}

export const api = {
  state: () => request('GET', '/api/state'),
  saveGrade: (id, grade) => (id ? request('PUT', `/api/grades/${id}`, grade) : request('POST', '/api/grades', grade)),
  deleteGrade: (id) => request('DELETE', `/api/grades/${id}`),
  saveSubject: (id, subject) => (id ? request('PUT', `/api/subjects/${id}`, subject) : request('POST', '/api/subjects', subject)),
  deleteSubject: (id) => request('DELETE', `/api/subjects/${id}`),
  createYear: (year, copyFrom, copySubjects) => request('POST', '/api/years', { year, copyFrom, copySubjects }),
  deleteYear: (year) => request('DELETE', `/api/years/${year}`),
  importSubjects: (year, subjects) => request('POST', `/api/years/${year}/import`, { subjects }),
  saveSettings: (year, settings, subjectProfiles) => request('PUT', `/api/years/${year}/settings`, { settings, subjectProfiles }),
  restore: (backup) => request('POST', '/api/restore', backup),
};
