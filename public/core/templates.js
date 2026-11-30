export const TEMPLATES = {
  node: `# syntax=docker/dockerfile:1
ARG NODE_VERSION=22-alpine

# Install dependencies and build
FROM node:\${NODE_VERSION} AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime image
FROM node:\${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
`,
  go: `ARG GO_VERSION=1.23

FROM golang:\${GO_VERSION}-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/app .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/app /app
USER nonroot:nonroot
EXPOSE 8080
ENTRYPOINT ["/app"]
`,
  python: `FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN useradd --create-home --uid 10001 appuser
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=appuser:appuser . .
USER appuser
EXPOSE 8000
CMD ["python", "main.py"]
`,
  java: `FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
RUN mvn -q dependency:go-offline
COPY src ./src
RUN mvn -q package -DskipTests && cp target/*.jar app.jar

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/app.jar ./
RUN useradd --system --uid 10001 spring
USER spring
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
`,
  gradle: `ARG GRADLE_VERSION=9

FROM gradle:\${GRADLE_VERSION}-jdk21 AS build
WORKDIR /src
COPY . .
# Spring Boot also writes a "-plain" jar; take the runnable one.
RUN gradle --no-daemon build -x test \\
    && cp "$(ls build/libs/*.jar | grep -v -- -plain.jar | head -n 1)" app.jar

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/app.jar ./
RUN useradd --system --uid 10001 spring
USER spring
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
`,
  rust: `ARG RUST_VERSION=1

FROM rust:\${RUST_VERSION}-slim-bookworm AS build
# The [package] name in Cargo.toml
ARG APP_NAME=app
WORKDIR /src
COPY . .
RUN cargo build --release && cp "target/release/\${APP_NAME}" /app

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /app /app
USER nonroot:nonroot
EXPOSE 8080
ENTRYPOINT ["/app"]
`,
  s2i: `# Source-to-Image (S2I) builder image
# 1. COPY puts your folder (package.json and sources) into /tmp/src, where "assemble" reads it.
# 2. "assemble" runs npm install and "npm run build" (if any); the app ends up in /opt/app-root/src.
# 3. "run" starts it with "npm run start".
# To read the script: docker run --rm <this image> cat /usr/libexec/s2i/assemble
FROM registry.access.redhat.com/ubi9/nodejs-22:1
COPY --chown=1001:0 . /tmp/src
RUN /usr/libexec/s2i/assemble
EXPOSE 8080
USER 1001
CMD ["/usr/libexec/s2i/run"]
`,
  windows: `# escape=\`
FROM mcr.microsoft.com/windows/servercore:ltsc2022
WORKDIR C:\\app
COPY . .
USER ContainerUser
CMD ["cmd", "/c", "run.bat"]
`,
  blank: `FROM alpine:3.20
`,
};
