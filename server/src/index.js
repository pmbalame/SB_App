process.env.TZ = process.env.TZ || 'Africa/Maputo';

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { initRealtime } = require('./realtime');

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/catalog'));
app.use('/api', require('./routes/appointments'));
app.use('/api', require('./routes/management'));
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

// Aplicação web compilada (web/dist) servida pelo mesmo servidor.
const WEB_DIST = path.join(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get(/^(?!\/api|\/socket\.io).*/, (req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erro interno do servidor.' : err.message });
});

// Primeira execução: cria a conta de administração.
if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
  const phone = process.env.ADMIN_PHONE || '840000000';
  const pass = process.env.ADMIN_PASSWORD || 'admin123';
  db.prepare("INSERT INTO users (name, phone, password_hash, role) VALUES ('Administração', ?, ?, 'admin')")
    .run(phone, bcrypt.hashSync(pass, 10));
  console.log(`Conta de administração criada: telefone ${phone} / palavra-passe ${pass} (altere-a já)`);
}

const server = http.createServer(app);
initRealtime(server);
const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => console.log(`Lina Romana Estética — servidor em http://localhost:${PORT}`));
