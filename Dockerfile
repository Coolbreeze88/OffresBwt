# Build frontend
FROM node:20-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Production
FROM node:20-alpine
# python3/make/g++ : better-sqlite3
# cairo, pango, jpeg, giflib, librsvg, pixman + dev headers : node-canvas (chartjs-node-canvas)
# pkgconfig : nécessaire pour la compilation de canvas
RUN apk add --no-cache \
    python3 make g++ pkgconfig \
    cairo cairo-dev pango pango-dev jpeg jpeg-dev giflib giflib-dev \
    librsvg librsvg-dev pixman pixman-dev \
    fontconfig ttf-dejavu

WORKDIR /app
COPY backend/package.json ./backend/
WORKDIR /app/backend
RUN npm install --production

COPY backend/ ./
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist

RUN mkdir -p /app/backend/data /app/output

ENV PORT=3000
ENV OUTPUT_DIR=/app/output

EXPOSE 3000
CMD ["node", "server.js"]
