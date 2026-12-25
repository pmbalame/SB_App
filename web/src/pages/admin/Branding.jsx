import { useState } from 'react';
import { api } from '../../api';
import { applyBranding, hasFeature, logoOf, useTenant } from '../../tenant';
import { ErrorBox, Field, resizeImage, UpgradeNotice } from '../../components/ui';

/** Ready-made color themes (primary, accent, background). The first one is the system theme. */
const PRESETS = [
  ['Sistema', '#8a5cf0', '#e45fb4', '#0f0e14'],
  ['Dourado', '#c9a54c', '#f0d78c', '#0b0b0b'],
  ['Rosa', '#d4607f', '#f3a7b9', '#140c10'],
  ['Esmeralda', '#2fa37a', '#9be3c5', '#0a1310'],
  ['Oceano', '#3b82d6', '#7fd1f0', '#0a0f17'],
  ['Terracota', '#c8693f', '#f2b48c', '#130d0a'],
];

/**
 * Logo, colors, font and tagline of the salon. Every salon starts with the system theme;
 * the logo needs the "logo" feature and colors/font the "theme" feature of its plan.
 */
export default function Branding() {
  const { tenant, refresh } = useTenant();
  const canLogo = hasFeature(tenant, 'logo');
  const canTheme = hasFeature(tenant, 'theme');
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
  /** Saves the overrides (only fields the plan allows are sent). */
  const save = async () => {
    const body = { tagline: f.tagline, ...(canLogo && { logo: f.logo }),
      ...(canTheme && { primary_color: f.primary_color, accent_color: f.accent_color, background_color: f.background_color, font: f.font }) };
    try { await api('/branding', { method: 'PUT', body }); await refresh(); setMsg('Guardado. Todos os telemóveis recebem a nova imagem.'); setError(''); }
    catch (e) { setError(e.message); }
  };
  /** Throws away unsaved edits. */
  const undo = () => { setF(tenant.branding); applyBranding(tenant); };
  /** Goes back to the system logo and theme. */
  const systemTheme = async () => {
    if (!confirm('Voltar ao logótipo e cores do sistema?')) return;
    try { await api('/branding', { method: 'PUT', body: { reset: true } }); const t = await refresh(); setF(t?.branding || tenant.branding); setMsg('Tema do sistema reposto.'); }
    catch (e) { setError(e.message); }
  };

  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1>Logótipo e cores</h1>
      <div className="card stack">
        <h2>Logótipo</h2>
        <div className="row">
          {f.logo ? (
            <img src={f.logo} alt="" className="logo-box" />
          ) : (
            <label className={`logo-box placeholder ${canLogo ? 'click' : ''}`} title="O seu logótipo aqui">
              <span>O seu<br />logótipo<br />aqui</span>
              {canLogo && <input type="file" accept="image/*" onChange={pick} hidden />}
            </label>
          )}
          <div className="stack" style={{ flex: 1, minWidth: 220 }}>
            {canLogo && <label className="btn" style={{ alignSelf: 'flex-start' }}>{f.logo ? 'Trocar imagem…' : 'Carregar logótipo…'}<input type="file" accept="image/*" onChange={pick} hidden /></label>}
            {canLogo && f.logo && <button className="btn ghost sm" onClick={() => upd({ logo: '' })}>Remover logótipo</button>}
            <div className="muted small">Quadrado, PNG ou SVG, de preferência com fundo transparente (mín. 256×256).<br />
              Sem logótipo, a app mostra as iniciais do salão: <img src={logoOf({ ...tenant, branding: { ...f, logo: '' } })} alt="" width="28" style={{ verticalAlign: 'middle', borderRadius: 8 }} /></div>
          </div>
        </div>
        {!canLogo && <UpgradeNotice feature="Logótipo próprio" />}
        <Field label="Frase por baixo do nome"><input value={f.tagline} onChange={(e) => upd({ tagline: e.target.value })} placeholder="SALÃO DE BELEZA" maxLength={40} /></Field>
      </div>

      <div className="card stack">
        <h2>Cores e tipo de letra</h2>
        {!canTheme && <UpgradeNotice feature="Cores e tipo de letra personalizados">O seu salão usa o tema do sistema. No plano Profissional pode escolher as cores e o tipo de letra da sua marca.</UpgradeNotice>}
        <fieldset disabled={!canTheme} className="stack" style={{ border: 0, padding: 0, margin: 0, opacity: canTheme ? 1 : .5 }}>
          <div className="swatches">
            {PRESETS.map(([name, p, a, bg]) => (
              <button key={name} type="button" title={name} className={`swatch ${f.primary_color === p && f.background_color === bg ? 'on' : ''}`}
                style={{ background: `linear-gradient(135deg, ${p} 0 50%, ${a} 50% 100%)`, outline: `3px solid ${bg}`, outlineOffset: -6 }}
                onClick={() => upd({ primary_color: p, accent_color: a, background_color: bg })} />
            ))}
          </div>
          <div className="grid two" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
            <Field label="Cor principal"><input type="color" value={f.primary_color} onChange={(e) => upd({ primary_color: e.target.value })} style={{ height: 44 }} /></Field>
            <Field label="Cor de destaque"><input type="color" value={f.accent_color} onChange={(e) => upd({ accent_color: e.target.value })} style={{ height: 44 }} /></Field>
            <Field label="Fundo"><input type="color" value={f.background_color} onChange={(e) => upd({ background_color: e.target.value })} style={{ height: 44 }} /></Field>
          </div>
          <Field label="Tipo de letra dos títulos">
            <select value={f.font || 'modern'} onChange={(e) => upd({ font: e.target.value })}>
              <option value="modern">Moderno (Montserrat)</option>
              <option value="classic">Clássico (Cinzel)</option>
            </select>
          </Field>
        </fieldset>
        <div className="card gold row"><img src={logoOf({ ...tenant, branding: f })} alt="" width="36" style={{ borderRadius: 10 }} /><b className="gold-text">{tenant.name}</b> <button className="btn primary sm">Botão</button> <span className="chip active">Selecionado</span></div>
      </div>
      <ErrorBox error={error} />
      {msg && <div className="small" style={{ color: 'var(--ok)' }}>{msg}</div>}
      <div className="row">
        <button className="btn ghost" onClick={undo}>Desfazer</button>
        <button className="btn ghost" onClick={systemTheme}>Tema do sistema</button>
        <button className="btn primary grow" onClick={save}>Guardar</button>
      </div>
    </div>
  );
}
