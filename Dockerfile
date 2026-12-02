FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    UPLOADS_DIR=/app/uploads/donaciones

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY index.html ./index.html
COPY frontend ./frontend
COPY backend ./backend
RUN mkdir -p uploads/donaciones uploads/locales uploads/verificaciones

# Railway proporciona PORT en ejecución. El volumen se monta en /app/uploads.
EXPOSE 3000
# Railway puede crear primero una base vacía; el arranque la prepara antes del healthcheck.
# En una base con tablas solo comprueba la estructura: nunca migra ni borra datos.
CMD ["sh", "-c", "node backend/scripts/db-prepare.mjs && exec node backend/src/index.js"]
