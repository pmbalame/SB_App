import { useEffect, useState } from 'react';
import { api } from '../api';
import { hasFeature, useTenant } from '../tenant';

/**
 * Ads shown to salons on the free plan (plans without "no_ads"). Loads the campaigns for a
 * placement, counts one view per campaign shown and one click when it is opened.
 */
export default function Ads({ placement }) {
  const { tenant } = useTenant();
  const [ads, setAds] = useState([]);
  const free = tenant && !hasFeature(tenant, 'no_ads');
  useEffect(() => {
    if (!free) return undefined;
    let live = true;
    api(`/ads?placement=${placement}`).then((list) => {
      if (!live) return;
      setAds(list);
      list.forEach((a) => api(`/ads/${a.id}/event`, { method: 'POST', body: { type: 'view' } }).catch(() => {}));
    }).catch(() => {});
    return () => { live = false; };
  }, [free, placement]);
  if (!free || !ads.length) return null;
  const click = (a) => api(`/ads/${a.id}/event`, { method: 'POST', body: { type: 'click' } }).catch(() => {});
  return ads.slice(0, 1).map((a) => (
    <a key={a.id} className="card ad-card" href={a.link || undefined} target="_blank" rel="noopener sponsored" onClick={() => click(a)}>
      <span className="ad-tag">Anúncio{a.advertiser ? ` · ${a.advertiser}` : ''}</span>
      {a.image && <img src={a.image} alt="" />}
      <span className="grow">
        <b>{a.title}</b>
        {a.body && <div className="small muted">{a.body}</div>}
        {a.link && <span className="btn sm">{a.cta || 'Saber mais'}</span>}
      </span>
    </a>
  ));
}
