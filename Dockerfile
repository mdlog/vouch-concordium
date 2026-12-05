# ---- build stage: compile TS -> JS ----
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- runtime stage: prod deps + compiled output only (no tsx/esbuild) ----
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY public ./public
COPY data ./data
RUN useradd -r -u 10001 vouch \
 && mkdir -p /app/reports \
 && chown -R vouch /app/reports
USER vouch
ENV PORT=8080
EXPOSE 8080
CMD ["node", "dist/bin/ccd-serve.js"]
