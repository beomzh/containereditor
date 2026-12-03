# Runs the editor and CLI without installing Node.js or npm (Docker or Podman).
#   docker build -t containereditor https://github.com/beomzh/containereditor.git#main
ARG NODE_VERSION=24-alpine

# Fully qualified, because Podman may refuse short image names without a terminal.
FROM docker.io/library/node:${NODE_VERSION}
# Clients only: builds run on the engine whose socket you mount; helm renders the charts of the Helm page.
RUN apk add --no-cache docker-cli docker-cli-buildx helm
WORKDIR /app
COPY package.json package-lock.json LICENSE NOTICE ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY bin ./bin
COPY server ./server
COPY public ./public
# Writable place for a volume that keeps registries added while running (CONTAINEREDITOR_REGISTRY_FILE).
RUN mkdir /data && chown node:node /data
# /work is the folder to mount your files on (see "serve --allow-files").
RUN mkdir /work && chown node:node /work
# CONTAINEREDITOR_CONTAINER makes the server listen inside the container; publish it on 127.0.0.1 only.
# HOME must be writable for any --user, because the Docker client keeps state there.
ENV CONTAINEREDITOR_CONTAINER=1 HOME=/tmp
WORKDIR /work
USER node
EXPOSE 4173
ENTRYPOINT ["node", "/app/bin/containereditor.js"]
CMD ["serve"]
