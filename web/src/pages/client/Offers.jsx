import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { fmtDate, money } from '../../format';
import { ErrorBox, useLoad } from '../../components/ui';

/** Client "Ofertas": current promotions, my gift cards and the loyalty rewards I can exchange points for. */
export default function Offers() {
  const { user } = useAuth();
  const promos = useLoad(() => api('/promotions'));
  const cards = useLoad(() => api('/gift-cards'));
  const rewards = useLoad(() => api('/rewards'));
  const redemptions = useLoad(() => api('/redemptions'));

  return (
    <div className="stack">
      <h1>Ofertas</h1>
      <ErrorBox error={promos.error || cards.error || rewards.error} />

      <div className="card">
        <h2>Promoções</h2>
        {promos.data && !promos.data.length && <div className="empty">Sem promoções neste momento.</div>}
        {(promos.data || []).map((p) => (
          <div key={p.id} className="list-item">
            <div className="time-chip">{p.type === 'percent' ? `-${p.value}%` : `-${money(p.value)}`}</div>
            <div className="grow">
              <b>{p.name}</b>
              <div className="small muted">{p.description}{p.ends_on ? ` · até ${fmtDate(p.ends_on)}` : ''}</div>
            </div>
            <Link to="/marcar" className="btn sm primary">Marcar</Link>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Os meus vales-oferta</h2>
        {cards.data && !cards.data.length && <div className="empty">Ainda não recebeu vales-oferta.</div>}
        {(cards.data || []).map((g) => (
          <div key={g.id} className="list-item">
            <div className="grow">
              <b className="gold-text" style={{ letterSpacing: '.15em' }}>{g.id}</b>
              <div className="small muted">{g.buyer_name ? `De ${g.buyer_name} · ` : ''}{g.message}</div>
              <div className="small muted">{g.expires_on ? `Válido até ${fmtDate(g.expires_on)}` : 'Sem validade'}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <b>{money(g.balance)}</b>
              <div className="small muted">{g.status === 'active' ? 'disponível' : g.status === 'used' ? 'usado' : 'cancelado'}</div>
            </div>
          </div>
        ))}
        <p className="small muted">Mostre o código no salão para pagar o serviço com o vale.</p>
      </div>

      <div className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>Recompensas</h2><b className="gold-text">{user.points} pontos</b></div>
        {rewards.data && !rewards.data.length && <div className="empty">O salão ainda não definiu recompensas.</div>}
        {(rewards.data || []).map((r) => (
          <div key={r.id} className="list-item">
            <div className="grow"><b>{r.name}</b><div className="small muted">{r.description}</div></div>
            <div style={{ textAlign: 'right' }}>
              <b>{r.points_cost} pts</b>
              <div className="small">{user.points >= r.points_cost ? <span style={{ color: 'var(--ok)' }}>Já pode trocar no salão</span> : <span className="muted">faltam {r.points_cost - user.points}</span>}</div>
            </div>
          </div>
        ))}
        {redemptions.data?.length > 0 && (
          <div className="small muted" style={{ marginTop: '.5rem' }}>
            Já trocou: {redemptions.data.map((x) => `${x.reward_name} (${fmtDate(x.created_at)})`).join(', ')}
          </div>
        )}
      </div>
    </div>
  );
}
