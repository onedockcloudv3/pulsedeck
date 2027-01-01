FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY . .

ENV NODE_ENV=production
ENV PORT=8080
ENV ALLOWED_ORIGIN=https://pulsedeck.onedock.cloud

EXPOSE 8080

CMD ["npm", "start"]
