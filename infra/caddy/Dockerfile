# Caddy com o plugin de limite de taxa (github.com/mholt/caddy-ratelimit).
# O builder só existe durante o build; a imagem final é a caddy:2.10-alpine (~50 MB) + 1 binário.
FROM caddy:2.10-builder-alpine AS builder
RUN xcaddy build --with github.com/mholt/caddy-ratelimit

FROM caddy:2.10-alpine
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
