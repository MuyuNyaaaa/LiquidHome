#!/bin/sh
set -eu

mkdir -p /var/www/html/storage /var/www/html/public/uploads /run/nginx
chown -R www-data:www-data /var/www/html/storage /var/www/html/public/uploads
chmod 750 /var/www/html/storage
chmod 755 /var/www/html/public/uploads

php-fpm -D
exec nginx -g 'daemon off;'
