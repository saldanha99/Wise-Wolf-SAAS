# Forgotten Realms — servidor de salas (multiplayer)

Salas privadas de 2 alunos da mesma escola. O servidor é a autoridade: confere o
link pessoal no banco, valida cada movimento (velocidade e mapa), só aceita frases
da lista do chat, decide quando a Ponte de Cristal acorda e quando o cristal acende.

## Peças

| Peça | Onde |
|---|---|
| Regras da sala (puras, com teste) | `lib/realms/rooms.ts`, `lib/realms/rooms.test.ts` |
| Servidor WebSocket | `services/realms-server/server.ts` → `build.sh` gera `dist/server.mjs` |
| Container | `services/realms-server/Dockerfile` + `docker-compose.yml` (rede `wisewolf`) |
| Cliente | `components/realms/useRealmsMultiplayer.ts`, painel "Together" em `RealmsGame.tsx` |
| Banco | migration `20261129020000` (`realm_mp_identity`, `realm_mp_report`, `realm_open_reports`) |

## Segurança

- Entra quem tem link pessoal válido **e** personagem criado; o colega vê só o apelido de aventura.
- Sala por código de 4 letras; entrar exige o "sim" do anfitrião; outra escola recebe "room not found".
- Sem texto livre: só as frases de `QUICK_PHRASES`, com 1,2 s entre falas.
- Denunciar grava em `private.realm_reports` (a direção lê por `realm_open_reports()`); o anfitrião pode remover e bloquear.
- Mesmo aluno em outra aba derruba a conexão antiga. Queda de rede: a vaga fica 60 s.
- Origem aceita só `https://system.wisewolflanguage.com.br` (`ALLOWED_ORIGINS`).

## Publicar / atualizar (VPS)

```bash
bash services/realms-server/build.sh
ssh wisewolf-vps 'mkdir -p /opt/wisewolf/realms-server/dist'
scp services/realms-server/{Dockerfile,docker-compose.yml} wisewolf-vps:/opt/wisewolf/realms-server/
scp services/realms-server/dist/server.mjs wisewolf-vps:/opt/wisewolf/realms-server/dist/
ssh wisewolf-vps 'cd /opt/wisewolf/realms-server && docker compose up -d --build'
```

`.env` do container (600, root), feito na VPS a partir do `.env` do Supabase — nunca no Git:
`SUPABASE_URL=http://supabase-kong:8000` e `SERVICE_ROLE_KEY=<a mesma do Supabase>`.

Caddy (`/opt/everglades/Caddyfile`, bloco `system.wisewolflanguage.com.br`):

```
handle /realms-ws* {
	reverse_proxy realms-server:8787
}
handle {
	reverse_proxy frontend-frontend-1:80
}
```

Depois: `caddy validate` e `caddy reload` no container `everglades-proxy`.

## Conferir

```bash
ssh wisewolf-vps 'docker exec realms-server node -e "fetch(\"http://127.0.0.1:8787/health\").then(r=>r.text()).then(console.log)"'
```

## Desligar

`docker compose down` em `/opt/wisewolf/realms-server` e voltar o bloco do Caddy ao backup. O jogo solo
continua funcionando; o painel "Together" mostra que não conectou.

## Teste local com dois jogadores

`REALMS_FAKE_IDENTITY=1 PORT=8799 node services/realms-server/dist/server.mjs` e, no Vite,
`/realms?dev=dev-ana&ws=ws://127.0.0.1:8799/realms-ws` numa aba e `dev=dev-beto` em outra
(só em desenvolvimento; o compose de produção não liga a identidade falsa).

## Ainda não existe

Sala supervisionada pelo professor (entrar como observador), salas de 3–4 jogadores, tela da direção
para revisar as denúncias (hoje é a função `realm_open_reports()`).
