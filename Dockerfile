FROM php:8.3-fpm-alpine

LABEL org.opencontainers.image.title="LiquidHome" \
      org.opencontainers.image.authors="XiGua_Ohh" \
      org.opencontainers.image.source="https://github.com/XiGuaOhh/LiquidHome" \
      org.opencontainers.image.description="Liquid Glass Personal Homepage with isolated storage" \
      org.opencontainers.image.licenses="MIT"

RUN apk add --no-cache \
        nginx \
        freetype-dev \
        libjpeg-turbo-dev \
        libpng-dev \
        libwebp-dev \
        oniguruma-dev \
        sqlite-dev \
        libzip-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" gd exif mbstring pdo_mysql pdo_sqlite zip \
    && rm -rf /var/cache/apk/*

# 调整 PHP 上传与内存限制以支持高清照片墙上传
RUN { \
      echo 'upload_max_filesize = 20M'; \
      echo 'post_max_size = 64M'; \
      echo 'memory_limit = 256M'; \
      echo 'expose_php = Off'; \
      echo 'session.use_strict_mode = On'; \
      echo 'session.use_only_cookies = On'; \
    } > /usr/local/etc/php/conf.d/liquidhome.ini

WORKDIR /var/www/html

COPY app ./app
COPY public ./public
COPY storage.example ./storage.example
COPY deploy/docker-nginx.conf /etc/nginx/http.d/default.conf
COPY deploy/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /var/www/html/storage /var/www/html/public/uploads /run/nginx \
    && chown -R www-data:www-data /var/www/html/storage /var/www/html/public/uploads

VOLUME ["/var/www/html/storage", "/var/www/html/public/uploads"]

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1/admin/api.php?action=get_content >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
