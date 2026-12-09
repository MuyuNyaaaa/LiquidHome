<?php
declare(strict_types=1);
require_once __DIR__ . '/../app/bootstrap.php';

header('Cache-Control: no-cache, must-revalidate');
header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");

$html = lh_render_public_html_with_meta(__DIR__ . '/index.html', 'home');
if ($html === '') {
    http_response_code(404);
    exit('Not Found');
}
echo $html;
