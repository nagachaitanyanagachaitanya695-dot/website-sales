FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json server.js ./
COPY src ./src
COPY public ./public
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
