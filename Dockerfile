FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    UPLOADS_DIR=/app/uploads/donaciones

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY index.html ./index.html
COPY frontend ./frontend
COPY backend ./backend
RUN mkdir -p uploads/donaciones uploads/locales uploads/verificaciones

# Railway proporciona PORT en ejecución. El volumen se monta en /app/uploads.
EXPOSE 3000
CMD ["node", "backend/src/index.js"]
