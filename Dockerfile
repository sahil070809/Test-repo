FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 STORE_DB=/data/store.sqlite
RUN mkdir /data && chown node:node /data
COPY --chown=node:node server.js staff-catalog.js index.html app.js styles.css staff.html staff.js store-ui.js /app/
COPY --chown=node:node assets /app/assets
COPY --chown=node:node deploy/start.sh /app/deploy/start.sh
USER node
EXPOSE 3000
ENTRYPOINT ["/app/deploy/start.sh"]
