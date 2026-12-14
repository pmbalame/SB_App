# Lina Romana Estética — Aplicação Web e Android

Sistema de marcações e gestão do salão, com **histórico para cada cliente** e **controlo em tempo real** para a gestão.
Um só servidor serve a aplicação web (que também se instala no telemóvel) e a app Android.

## O que faz

### Para as clientes (web e Android)
- **Criar conta** com o número de telefone. Se a cliente já foi atendida no salão, o histórico aparece ao criar conta com o mesmo número.
- **Marcar em 4 passos**: serviço → profissional (ou "sem preferência") → dia e hora livres → confirmar. Só aparecem horários realmente livres, e a lista atualiza-se sozinha se outra pessoa ocupar um horário.
- **Próximas marcações**, com a possibilidade de cancelar.
- **Histórico completo**: serviços, datas, profissional, valores, total gasto e avaliação de cada serviço (1–5 estrelas).
- **Pontos de fidelização**, atribuídos automaticamente quando um serviço é concluído.
- **Notificações** quando o salão confirma, inicia ou conclui uma marcação.

### Para a gestão
- **Painel em tempo real**: faturação do dia e do mês, marcações do dia, quem está em atendimento, atrasos, pedidos por confirmar e aniversários. Uma nova marcação faz soar um aviso e aparece de imediato, sem atualizar a página.
- **Agenda por profissional**, com estados *Pendente → Confirmado → Em atendimento → Concluído* (ou *Cancelado* / *Faltou*), alteração de hora, preço, profissional e método de pagamento (Numerário, M-Pesa, e-Mola, Cartão, Transferência).
- **Marcações ao balcão**: para uma cliente existente ou nova, só com nome e telefone.
- **Ficha da cliente**: visitas, total gasto, serviço preferido, faltas, avaliação média, notas internas (alergias, preferências) e histórico completo.
- **Relatórios** (só a administração): faturação diária, por serviço, por profissional e por método de pagamento, ticket médio, satisfação, faltas, e exportação para Excel (CSV).
- **Serviços e preços**, **profissionais**, **acessos da equipa** (Administração ou Receção) e **definições** (horário, dias encerrados, moeda, pontos).

Perfis de acesso:
| Perfil | Acesso |
|---|---|
| Administração | Tudo |
| Receção | Painel, Agenda, Clientes |
| Cliente | A sua conta, marcações e histórico |

## Estrutura

```
server/   API Node.js (Express + SQLite + Socket.IO para o tempo real)
web/      Aplicação React (PWA) + projeto Android (Capacitor) em web/android
.github/  Compilação automática do APK Android no GitHub
Dockerfile  Imagem pronta para alojar o servidor
```

## Experimentar no computador

São precisos **Node.js 22.13 ou superior** (a base de dados SQLite vem incluída no Node.js; não é preciso instalar nem compilar mais nada, também no Windows).

```bash
cd server && npm install && npm run demo
```

```bash
cd web && npm install && npm run build
```

```bash
cd server && npm start
```

Abra http://localhost:3000.
- **Gestão**: telefone `840000000`, palavra-passe `admin123` (altere-a logo, em *Acessos*).
- **Cliente de demonstração**: telefone `841000000`, palavra-passe `cliente123`.

`npm run demo` cria clientes e marcações fictícios para experimentar. Num salão real, use `npm run seed`, que cria só os serviços e as profissionais iniciais. Depois edite-os na própria aplicação.

Para desenvolver com recarregamento automático, deixe o servidor a correr e use `cd web && npm run dev` (http://localhost:5173).

## Colocar em produção

O servidor tem de estar acessível na internet, de preferência com **HTTPS**, para que a app Android e as clientes se liguem a ele.

Com Docker, em qualquer VPS:

```bash
docker build -t lina-romana .
```

```bash
docker run -d --name lina-romana -p 3000:3000 -v lina-dados:/data \
  -e JWT_SECRET="uma-frase-longa-e-secreta" \
  -e ADMIN_PHONE="84xxxxxxx" -e ADMIN_PASSWORD="palavra-passe-forte" \
  lina-romana
```

Depois coloque um domínio com HTTPS à frente (por exemplo com Caddy ou Nginx).

| Variável | Para quê | Por omissão |
|---|---|---|
| `JWT_SECRET` | Segredo das sessões. **Obrigatório mudar.** | valor de teste |
| `ADMIN_PHONE` / `ADMIN_PASSWORD` | Primeira conta de administração | `840000000` / `admin123` |
| `DB_PATH` | Ficheiro da base de dados | `server/data/salao.db` |
| `TZ` | Fuso horário do salão | `Africa/Maputo` |
| `PORT` | Porta | `3000` |

**Cópias de segurança:** toda a informação está num único ficheiro SQLite (`salao.db`). Basta copiá-lo regularmente.

## App Android

O projeto Android já está criado em `web/android`, com o logótipo como ícone e o ecrã inicial em preto e dourado.

**Opção A — automática (sem instalar nada):** coloque o projeto num repositório GitHub e crie a variável `API_URL` com o endereço do servidor (*Settings → Secrets and variables → Actions → Variables*). Em *Actions → App Android → Run workflow*, o GitHub compila o APK, que fica disponível para descarregar no fim.

**Opção B — no computador, com o Android Studio:**

```bash
cd web && echo "VITE_API_URL=https://o-seu-dominio" > .env && npm run android:sync && npm run android:open
```

No Android Studio, use *Build → Generate Signed App Bundle / APK* para publicar na Google Play.

A versão web também se instala no Android sem a Play Store: abra o site no Chrome e escolha *Adicionar ao ecrã principal*.

## Notas técnicas
- As horas são guardadas na hora local do salão (`TZ`). O horário de funcionamento e os dias encerrados configuram-se em *Definições*.
- O sistema impede marcações sobrepostas para a mesma profissional. Com "sem preferência", atribui automaticamente uma profissional livre.
- Pontos: por omissão, 1 ponto por cada 100 MT de serviço concluído (configurável). Se a conclusão de um serviço for anulada, os pontos são retirados.
