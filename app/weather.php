<?php
declare(strict_types=1);

/**
 * 天气预报（站点自定义功能）
 * - 城市由后台设置：手动输入城市名（Open-Meteo Geocoding）或浏览器定位后反查
 * - 数据源 Open-Meteo（免密钥），服务端缓存 10 分钟
 * - 公开接口只暴露城市名与天气数值，不暴露经纬度
 */

function lh_weather_config(): array
{
    $c = lh_read('weather', []);
    $lat = isset($c['lat']) && is_numeric($c['lat']) ? (float) $c['lat'] : null;
    $lon = isset($c['lon']) && is_numeric($c['lon']) ? (float) $c['lon'] : null;
    return [
        'enabled' => !empty($c['enabled']),
        'city'    => (string) ($c['city'] ?? ''),
        'lat'     => $lat,
        'lon'     => $lon,
    ];
}

function lh_weather_save(array $input): array
{
    $enabled = !empty($input['enabled']);
    $city = trim((string) ($input['city'] ?? ''));
    $lat = $input['lat'] ?? null;
    $lon = $input['lon'] ?? null;

    if (mb_strlen($city, 'UTF-8') > 40) {
        throw new InvalidArgumentException('城市名称过长。');
    }
    $lat = is_numeric($lat) ? (float) $lat : null;
    $lon = is_numeric($lon) ? (float) $lon : null;
    if ($lat !== null && ($lat < -90 || $lat > 90)) {
        throw new InvalidArgumentException('纬度无效。');
    }
    if ($lon !== null && ($lon < -180 || $lon > 180)) {
        throw new InvalidArgumentException('经度无效。');
    }
    if ($enabled && ($lat === null || $lon === null)) {
        throw new InvalidArgumentException('请先设置城市或坐标，再开启展示。');
    }
    if ($enabled && $city === '') {
        throw new InvalidArgumentException('请填写城市名称。');
    }

    $next = ['enabled' => $enabled, 'city' => $city, 'lat' => $lat, 'lon' => $lon, 'updated_at' => time()];
    lh_update('weather', static fn(): array => $next, true, '保存天气预报设置');
    lh_update('weather_cache', static fn(): array => [], false, '清空天气缓存');
    return $next;
}

function lh_weather_http(string $url, int $timeout = 8): ?array
{
    if (!ini_get('allow_url_fopen')) {
        return null;
    }
    $ctx = stream_context_create([
        'http' => [
            'timeout'       => $timeout,
            'ignore_errors' => true,
            'header'        => "User-Agent: LiquidHomeWeather/1.0\r\nAccept: application/json\r\n",
        ],
    ]);
    $raw = @file_get_contents($url, false, $ctx);
    if ($raw === false) {
        return null;
    }
    $json = json_decode($raw, true);
    return is_array($json) ? $json : null;
}

function lh_weather_search(string $query): array
{
    $query = trim($query);
    if ($query === '' || mb_strlen($query, 'UTF-8') > 40) {
        throw new InvalidArgumentException('请输入城市名称。');
    }
    $url = 'https://geocoding-api.open-meteo.com/v1/search?name=' . rawurlencode($query)
        . '&count=6&language=zh&format=json';
    $data = lh_weather_http($url);
    $out = [];
    foreach ((array) ($data['results'] ?? []) as $row) {
        if (!is_array($row) || !isset($row['latitude'], $row['longitude'])) {
            continue;
        }
        $name = (string) ($row['name'] ?? '');
        $region = (string) ($row['admin1'] ?? '');
        $country = (string) ($row['country'] ?? '');
        $out[] = [
            'name'    => $name,
            'label'   => trim($name . ($region !== '' && $region !== $name ? ' · ' . $region : '') . ($country !== '' ? ' · ' . $country : ''), ' ·'),
            'lat'     => (float) $row['latitude'],
            'lon'     => (float) $row['longitude'],
        ];
    }
    return $out;
}

function lh_weather_reverse(float $lat, float $lon): array
{
    $url = 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' . rawurlencode((string) $lat)
        . '&longitude=' . rawurlencode((string) $lon) . '&localityLanguage=zh';
    $data = lh_weather_http($url);
    if (!is_array($data)) {
        return ['city' => '', 'label' => ''];
    }
    $city = trim((string) ($data['city'] ?? $data['locality'] ?? $data['principalSubdivision'] ?? ''));
    $region = trim((string) ($data['principalSubdivision'] ?? ''));
    $country = trim((string) ($data['countryName'] ?? ''));
    $label = trim($city . ($region !== '' && $region !== $city ? ' · ' . $region : '') . ($country !== '' ? ' · ' . $country : ''), ' ·');
    return ['city' => $city, 'label' => $label];
}

/** WMO 天气代码 → [中文描述, emoji] */
function lh_weather_code_text(int $code): array
{
    $map = [
        0  => ['晴', '☀️'],
        1  => ['大部晴朗', '🌤️'],
        2  => ['多云', '⛅'],
        3  => ['阴', '☁️'],
        45 => ['有雾', '🌫️'],
        48 => ['雾凇', '🌫️'],
        51 => ['小毛毛雨', '🌦️'],
        53 => ['毛毛雨', '🌦️'],
        55 => ['大毛毛雨', '🌧️'],
        56 => ['冻毛毛雨', '🌧️'],
        57 => ['强冻毛毛雨', '🌧️'],
        61 => ['小雨', '🌦️'],
        63 => ['中雨', '🌧️'],
        65 => ['大雨', '🌧️'],
        66 => ['冻雨', '🌧️'],
        67 => ['强冻雨', '🌧️'],
        71 => ['小雪', '🌨️'],
        73 => ['中雪', '🌨️'],
        75 => ['大雪', '❄️'],
        77 => ['雪粒', '❄️'],
        80 => ['阵雨', '🌦️'],
        81 => ['强阵雨', '🌧️'],
        82 => ['暴雨', '⛈️'],
        85 => ['阵雪', '🌨️'],
        86 => ['强阵雪', '❄️'],
        95 => ['雷阵雨', '⛈️'],
        96 => ['雷阵雨伴冰雹', '⛈️'],
        99 => ['强雷雨伴冰雹', '⛈️'],
    ];
    return $map[$code] ?? ['未知天气', '🌡️'];
}

function lh_weather_current(bool $force = false): array
{
    $cfg = lh_weather_config();
    if ($cfg['lat'] === null || $cfg['lon'] === null) {
        return ['ok' => false, 'reason' => 'unset'];
    }

    $cache = lh_read('weather_cache', []);
    $key = round((float) $cfg['lat'], 3) . ',' . round((float) $cfg['lon'], 3);
    if (
        !$force
        && is_array($cache)
        && ($cache['key'] ?? '') === $key
        && (int) ($cache['at'] ?? 0) > time() - 600
        && is_array($cache['data'] ?? null)
    ) {
        return ['ok' => true, 'data' => $cache['data'], 'cached' => true];
    }

    $url = 'https://api.open-meteo.com/v1/forecast?latitude=' . rawurlencode((string) $cfg['lat'])
        . '&longitude=' . rawurlencode((string) $cfg['lon'])
        . '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day'
        . '&timezone=auto';
    $data = lh_weather_http($url);
    if (!is_array($data) || !isset($data['current']) || !is_array($data['current'])) {
        $stale = is_array($cache['data'] ?? null) && ($cache['key'] ?? '') === $key ? $cache['data'] : null;
        return $stale
            ? ['ok' => true, 'data' => $stale, 'cached' => true, 'stale' => true]
            : ['ok' => false, 'reason' => 'upstream'];
    }

    $cur = $data['current'];
    $code = (int) ($cur['weather_code'] ?? -1);
    [$text, $icon] = lh_weather_code_text($code);
    $payload = [
        'city'        => $cfg['city'],
        'temp'        => isset($cur['temperature_2m']) ? (float) $cur['temperature_2m'] : null,
        'feels'       => isset($cur['apparent_temperature']) ? (float) $cur['apparent_temperature'] : null,
        'humidity'    => isset($cur['relative_humidity_2m']) ? (int) $cur['relative_humidity_2m'] : null,
        'wind'        => isset($cur['wind_speed_10m']) ? (float) $cur['wind_speed_10m'] : null,
        'code'        => $code,
        'text'        => $text,
        'icon'        => $icon,
        'is_day'      => !empty($cur['is_day']),
        'updated_at'  => gmdate('c'),
        'timezone'    => (string) ($data['timezone'] ?? ''),
    ];

    lh_update('weather_cache', static fn(): array => ['key' => $key, 'at' => time(), 'data' => $payload], false, '更新天气缓存');
    return ['ok' => true, 'data' => $payload, 'cached' => false];
}

function lh_weather_public(): array
{
    $cfg = lh_weather_config();
    if (!$cfg['enabled']) {
        return ['enabled' => false];
    }
    $res = lh_weather_current();
    if (empty($res['ok'])) {
        return ['enabled' => true, 'available' => false, 'city' => $cfg['city']];
    }
    return [
        'enabled'   => true,
        'available' => true,
        'city'      => $cfg['city'],
        'temp'      => $res['data']['temp'],
        'text'      => $res['data']['text'],
        'icon'      => $res['data']['icon'],
        'humidity'  => $res['data']['humidity'],
        'wind'      => $res['data']['wind'],
        'updated_at' => $res['data']['updated_at'],
        'stale'     => !empty($res['stale']),
    ];
}
