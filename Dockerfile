FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY index.js runtime.js ./
COPY assets ./assets
RUN chown -R node:node /app
USER node
CMD ["npm", "start"]
