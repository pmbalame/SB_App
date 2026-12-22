import { useState } from 'react';
import { api } from '../../api';
import { applyBranding, logoOf, useTenant } from '../../tenant';
import { ErrorBox, Field, resizeImage } from '../../components/ui';

/** Logo, colors and tagline of the salon. Changes preview live and apply to every device after saving. */
export default function Branding() {
  const { tenant, refresh } = useTenant();
  const [f, setF] = useState(tenant.branding);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  /** Updates a field and previews the result immediately. */
  const upd = (patch) => { const n = { ...f, ...patch }; setF(n); setMsg(''); applyBranding({ ...tenant, branding: n }); };

  /** Loads a picture, scales it to 256 px and keeps it as a data URL. */
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { upd({ logo: await resizeImage(file, 256) }); } catch { setError('Não foi possível ler a imagem.'); }
  };
  const save = async () => {
    try { await api('/branding', { method: 'PUT', body: f }); await refresh(); setMsg('Guardado. As clientes veem a nova imagem na próxima vez que abrirem a app.'); setError(''); }
    catch (e) { setError(e.message); }
  };
  const reset = () => { setF(tenant.branding); applyBranding(tenant); };

  return (
    <div className="stack" style={{ maxWidth: 620 }}>
      <h1>Logótipo e cores</h1>
      <div className="card stack">
        <div className="row">
          <img src={f.logo || logoOf(tenant)} alt="" style={{ width: 96, height: 96, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--line)' }} />
          <div className="stack">
            <label className="btn">Escolher imagem…<input type="file" accept="image/*" onChange={pick} hidden /></label>
            {f.logo && <button className="btn ghost sm" onClick={() => upd({ logo: '' })}>Remover logótipo</button>}
          </div>
        </div>
        <Field label="Frase por baixo do nome"><input value={f.tagline} onChange={(e) => upd({ tagline: e.target.value })} placeholder="ESTÉTICA" /></Field>
        <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <Field label="Cor principal"><input type="color" value={f.primary_color} onChange={(e) => upd({ primary_color: e.target.value })} style={{ height: 44 }} /></Field>
          <Field label="Cor de destaque"><input type="color" value={f.accent_color} onChange={(e) => upd({ accent_color: e.target.value })} style={{ height: 44 }} /></Field>
          <Field label="Fundo"><input type="color" value={f.background_color} onChange={(e) => upd({ background_color: e.target.value })} style={{ height: 44 }} /></Field>
        </div>
        <div className="card gold"><b className="gold-text">Pré-visualização</b> <button className="btn primary sm">Botão</button> <span className="chip active">Selecionado</span></div>
        <ErrorBox error={error} />
        {msg && <div className="small" style={{ color: 'var(--ok)' }}>{msg}</div>}
        <div className="row"><button className="btn ghost" onClick={reset}>Repor</button><button className="btn primary grow" onClick={save}>Guardar</button></div>
      </div>
    </div>
  );
}
