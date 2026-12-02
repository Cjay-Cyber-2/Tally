export function fmtDateTime(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function fmtTime(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function homeFor(role) {
  return role === 'student' ? '/student' : '/lecturer';
}

export const STAFF = ['lecturer', 'admin'];
export const STUDENT = ['student'];
export const ADMIN = ['admin'];
