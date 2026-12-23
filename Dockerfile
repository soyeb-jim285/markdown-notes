FROM node:26.13.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && mkdir /empty-data

# Only the node program is copied over: npm, yarn and the headers would double the size.
FROM alpine:3.24
RUN apk add --no-cache libstdc++ libatomic && adduser -D -H -u 10001 notes
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/dist /app
COPY --from=build --chown=notes:notes /empty-data /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data WEB_ROOT=/app/web SCALAR_FILE=/app/scalar.js
USER notes
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --start-interval=1s CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "/app/server.js"]
