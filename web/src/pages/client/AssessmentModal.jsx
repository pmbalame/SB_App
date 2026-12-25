import { useState } from 'react';
import { api } from '../../api';
import { useTenant } from '../../tenant';
import { ErrorBox, Field, Modal, Stars } from '../../components/ui';

/** Post-service assessment: overall stars, the salon's own questions and a comment. */
export default function AssessmentModal({ appt, onClose, onDone }) {
  const { tenant } = useTenant();
  const questions = tenant.assessment?.enabled ? tenant.assessment.questions || [] : [];
  const [rating, setRating] = useState(5);
  const [answers, setAnswers] = useState({});
  const [review, setReview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /** Sends the assessment once. */
  const save = async () => {
    setBusy(true); setError('');
    try { await api(`/appointments/${appt.id}/rate`, { method: 'POST', body: { rating, review, answers } }); onDone(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal title="Como correu?" onClose={onClose}>
      <div className="stack">
        <div>{appt.service_name} com {appt.professional_name}</div>
        <Field label="Avaliação geral"><Stars value={rating} onChange={setRating} /></Field>
        {questions.map((q) => (
          <Field key={q.id} label={q.label}>
            {q.type === 'text'
              ? <input value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
              : <Stars value={answers[q.id] || 0} onChange={(v) => setAnswers({ ...answers, [q.id]: v })} />}
          </Field>
        ))}
        <Field label="Comentário (opcional)"><textarea value={review} onChange={(e) => setReview(e.target.value)} /></Field>
        <ErrorBox error={error} />
        <button className="btn primary block" disabled={busy} onClick={save}>Enviar avaliação</button>
      </div>
    </Modal>
  );
}
