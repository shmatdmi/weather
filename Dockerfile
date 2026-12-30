FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs access.mjs pressure-alerts.mjs email-alerts.mjs telegram-alerts.mjs boiler-analysis.mjs boiler-llm.mjs ./
COPY web ./web

ENV HOST=0.0.0.0
ENV PORT=777

EXPOSE 777

CMD ["npm", "start"]
