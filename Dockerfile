FROM node:24-alpine

WORKDIR /app
# Im Container auf allen Adressen lauschen; nach außen gibt docker-compose.yml nur 127.0.0.1 frei.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 DATA_DIR=/data TZ=Europe/Berlin

COPY package.json ./
COPY server ./server
COPY public ./public
RUN mkdir /data && chown node:node /data

USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "server/server.js"]
