FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional
COPY andromeda-turn.cjs andromeda-rede.cjs ./
USER node
CMD ["node", "andromeda-rede.cjs"]
