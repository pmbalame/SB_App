import { useCallback, useEffect, useState } from 'react';
import { money, STATUS } from '../format';
import { useConnected } from '../realtime';
import { registerToast } from '../notify';

/** Dialog with a title bar; closes on Escape or a click outside. */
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

/** Colored label for an appointment status. */
export const StatusBadge = ({ status }) => <span className={`badge ${status}`}>{STATUS[status] || status}</span>;

/** 1–5 stars; read-only, or clickable when `onChange` is given. */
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

/** Form field with a label. */
export const Field = ({ label, children }) => (
  <label className="field"><span>{label}</span>{children}</label>
);

/** Red error message (renders nothing when empty). */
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

/** "Tempo real" dot: green while real-time updates are connected. */
export function LiveIndicator() {
  const on = useConnected();
  return <span className={`live ${on ? 'on' : ''}`}><span className="dot" />{on ? 'Tempo real' : 'A ligar…'}</span>;
}

/** Stack of in-app notifications (fed by notify()). */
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

/** Price with the original value struck through when a promotion lowers it. */
export function Price({ list, price }) {
  if (price == null || price >= list) return <b className="gold-text">{money(list)}</b>;
  return <span><s className="muted small">{money(list)}</s> <b className="gold-text">{money(price)}</b></span>;
}

/** Reads an image file, scales it down to `max` px and returns a PNG/WEBP data URL (for logos). */
export function resizeImage(file, max = 256) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const webp = c.toDataURL('image/webp', 0.9);
      resolve(webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png'));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/**
 * Shown in place of (or above) a feature the salon's plan doesn't include.
 * Links to the "Plano e faturação" page where the admin can ask for an upgrade.
 */
export function UpgradeNotice({ feature, children }) {
  return (
    <div className="card upgrade stack">
      <b>🔒 Não incluído no seu plano: {feature}</b>
      <div className="muted small">{children || 'Peça a mudança de plano e a funcionalidade fica ativa assim que for confirmada.'}</div>
      <div><a className="btn primary sm" href="/gestao/plano">Ver planos</a></div>
    </div>
  );
}

/** "Powered by PM - Digital Solutions" credit (company name/link come from the platform config). */
export function PoweredBy({ by }) {
  const name = by?.name || 'PM - Digital Solutions';
  return (
    <div className="powered small">
      Powered by {by?.url ? <a href={by.url} target="_blank" rel="noreferrer"><b>{name}</b></a> : <b>{name}</b>}
    </div>
  );
}
