import { ACCOUNTS, resetDemo } from './install';

/**
 * Offline demo only: explains the mode and fills the login form with a test account.
 * `onPick(phone, password)` fills the form.
 */
export default function DemoPanel({ onPick }) {
  const rows = [
    ['Administração (dona do salão)', ACCOUNTS.admin],
    ['Balcão (marcações presenciais)', ACCOUNTS.counter],
    ['Cliente', ACCOUNTS.client],
  ];
  return (
    <div className="card demo-panel stack">
      <div>
        <b>Modo demonstração (offline)</b>
        <div className="small muted">Os dados ficam só neste telemóvel. Toque numa conta para preencher:</div>
      </div>
      {rows.map(([label, a]) => (
        <button key={a.phone} type="button" className="btn sm block" onClick={() => onPick(a.phone, a.password)}>
          {label} · {a.phone}
        </button>
      ))}
      <div className="row between small">
        <a href="/plataforma">Consola da plataforma</a>
        <button type="button" className="btn ghost sm" onClick={() => confirm('Apagar todas as alterações e recomeçar com os dados de exemplo?') && resetDemo()}>Repor dados</button>
      </div>
    </div>
  );
}
