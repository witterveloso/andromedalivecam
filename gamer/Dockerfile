# Andrômeda Gamer. Construir a partir da raiz do repositório: docker build -f gamer/Dockerfile -t andromeda-gamer .
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
# IPv4 primeiro para as plataformas (mesmo motivo do Distribuidor: o IPv6 até o Facebook não responde no servidor).
RUN printf 'precedence ::ffff:0:0/96  100\n' >> /etc/gai.conf
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional
COPY andromeda-turn.cjs encoder.cjs avsync.cjs saidas.cjs ./
COPY public/fonts ./public/fonts
COPY public/brand ./public/brand
# Só o programa: o gamer/.env (senhas) não entra na imagem.
COPY gamer/server.cjs gamer/salas.cjs gamer/aovivo.cjs ./gamer/
COPY gamer/public ./gamer/public
RUN mkdir -p /app/dados && chown node:node /app/dados
USER node
CMD ["node", "gamer/server.cjs"]
