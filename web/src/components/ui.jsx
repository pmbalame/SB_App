import { useCallback, useEffect, useState } from 'react';
import { STATUS } from '../format';
import { useConnected } from '../realtime';
import { registerToast } from '../notify';

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { maxWidth: 760 } : undefined}>
        <header>
          <h2>{title}</h2>
          <button className="btn ghost sm" onClick={onClose} aria-label="Fechar">✕</button>
        </header>
        {children}
      </div>
    </div>
  );
}

export const StatusBadge = ({ status }) => <span className={`badge ${status}`}>{STATUS[status] || status}</span>;

export function Stars({ value = 0, onChange }) {
  if (!onChange) return <span className="stars">{'★'.repeat(value)}<span className="muted">{'★'.repeat(5 - value)}</span></span>;
  return (
    <span className="stars">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" onClick={() => onChange(n)} style={{ opacity: n <= value ? 1 : 0.3 }}>★</button>
      ))}
    </span>
  );
}

export const Field = ({ label, children }) => (
  <label className="field"><span>{label}</span>{children}</label>
);

export const ErrorBox = ({ error }) => (error ? <div className="error">{error}</div> : null);

/** Carrega dados e oferece `reload` (usado também pelos eventos em tempo real). */
export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(() => fn().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload, setData };
}

export function LiveIndicator() {
  const on = useConnected();
  return <span className={`live ${on ? 'on' : ''}`}><span className="dot" />{on ? 'Tempo real' : 'A ligar…'}</span>;
}

export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    registerToast((title, body) => {
      const id = Math.random();
      setItems((l) => [...l, { id, title, body }]);
      setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), 6000);
    });
  }, []);
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className="toast" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}>
          <b className="gold-text">{t.title}</b>
          {t.body && <div className="small">{t.body}</div>}
        </div>
      ))}
    </div>
  );
}
