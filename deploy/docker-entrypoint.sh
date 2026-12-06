#!/bin/sh
set -eu

mkdir -p /var/www/html/storage /var/www/html/public/uploads /run/nginx
chown -R www-data:www-data /var/www/html/storage /var/www/html/public/uploads
chmod 750 /var/www/html/storage
chmod 755 /var/www/html/public/uploads

php-fpm -F &
PHP_PID=$!

nginx -g 'daemon off;' &
NGINX_PID=$!

cleanup() {
    kill -TERM "$NGINX_PID" "$PHP_PID" 2>/dev/null || true
    wait "$NGINX_PID" "$PHP_PID" 2>/dev/null || true
    exit 0
}
trap cleanup TERM INT QUIT

while kill -0 "$PHP_PID" 2>/dev/null && kill -0 "$NGINX_PID" 2>/dev/null; do
    sleep 2
done

echo "[LiquidHome] A core daemon (php-fpm or nginx) exited unexpectedly; stopping container." >&2
kill -TERM "$NGINX_PID" "$PHP_PID" 2>/dev/null || true
exit 1
