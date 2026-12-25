import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useRealtime } from '../realtime';
import { enablePush, pushPermission } from '../push';
import { fmtDateTime } from '../format';

const ICON = { booking: '📅', cancel: '✖', reminder: '⏰', assessment: '★', review: '★', alert: '⚠', promo: '🎉', gift: '🎁', billing: '💳', info: '•' };

/** "há 5 min" style age of an ISO time. */
function ago(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 1440) return `há ${Math.round(m / 60)} h`;
  return fmtDateTime(iso.slice(0, 16));
}

/**
 * Alerts bell: unread counter, inbox panel (mark read, open the related screen) and the
 * "turn on notifications" button for this device. Refreshes on real-time "notification" events.
 */
export default function Bell() {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState('unsupported');
  const navigate = useNavigate();
  const box = useRef(null);

  const load = () => api('/notifications').then(setData).catch(() => {});
  useEffect(() => { load(); pushPermission().then(setPerm); }, []);
  useEffect(() => { const f = () => load(); window.addEventListener('focus', f); return () => window.removeEventListener('focus', f); }, []);
  useRealtime((event) => (event === 'notification' || event === 'appointment') && load());
  // Close when clicking outside the panel.
  useEffect(() => {
    if (!open) return undefined;
    const f = (e) => !box.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', f);
    return () => document.removeEventListener('mousedown', f);
  }, [open]);

  /** Opens an alert: marks it read and goes to its screen. */
  const pick = async (n) => {
    setOpen(false);
    if (!n.read) { await api('/notifications/read', { method: 'POST', body: { id: n.id } }).catch(() => {}); load(); }
    if (n.link) navigate(n.link);
  };
  const readAll = async () => { await api('/notifications/read', { method: 'POST', body: { all: true } }); load(); };
  const turnOn = async () => setPerm(await enablePush().catch(() => 'denied'));

  return (
    <div className="bell" ref={box}>
      <button className="btn sm ghost bell-btn" onClick={() => setOpen(!open)} aria-label={`Alertas (${data.unread} por ler)`}>
        🔔{data.unread > 0 && <span className="bell-count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="bell-panel card">
          <div className="row between"><b>Alertas</b>{data.unread > 0 && <button className="btn sm ghost" onClick={readAll}>Marcar todos como lidos</button>}</div>
          {perm === 'prompt' && (
            <div className="bell-push">
              <span className="small">Receba lembretes e avisos no telemóvel, mesmo com a app fechada.</span>
              <button className="btn sm primary" onClick={turnOn}>Ativar notificações</button>
            </div>
          )}
          {perm === 'denied' && <div className="small muted">As notificações estão bloqueadas nas definições do telemóvel/navegador.</div>}
          <div className="bell-list">
            {!data.items.length && <div className="empty">Sem alertas.</div>}
            {data.items.map((n) => (
              <button key={n.id} className={`bell-item ${n.read ? '' : 'unread'}`} onClick={() => pick(n)}>
                <span className="bell-ico">{ICON[n.type] || '•'}</span>
                <span className="grow"><b>{n.title.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}</b><span className="small">{n.body}</span><span className="small muted">{ago(n.created_at)}</span></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
