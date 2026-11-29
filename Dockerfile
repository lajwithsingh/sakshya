FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/app/dist ./app/dist
COPY --from=build /app/app/i18n ./app/i18n
COPY --from=build /app/server ./server
COPY --from=build /app/src ./src
COPY --from=build /app/app/src/storage/chats.ts ./app/src/storage/chats.ts
COPY --from=build /app/rules ./rules
COPY --from=build /app/schemas ./schemas
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/scripts ./scripts
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server/index.ts"]
