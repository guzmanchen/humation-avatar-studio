FROM node:20-alpine

ENV NODE_ENV=production \
    PORT=8120

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js admin.js ./
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app/data

USER node

EXPOSE 8120

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8120/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]