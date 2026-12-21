FROM node:24-bookworm-slim
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY public public
COPY server.js rules.js analytics.js ./
EXPOSE 3000
CMD ["node","server.js"]
