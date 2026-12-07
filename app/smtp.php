<?php
declare(strict_types=1);

/**
 * 轻量级原生 SMTP 客户端（支持 SSL / STARTTLS，防邮件头注入）
 */

final class LiquidSmtpClient
{
    private string $host;
    private int $port;
    private string $encryption;
    private string $username;
    private string $password;
    private int $timeout;

    public function __construct(array $config, int $timeout = 10)
    {
        $this->host = trim((string) ($config['host'] ?? ''));
        $this->port = (int) ($config['port'] ?? 465);
        $this->encryption = strtolower(trim((string) ($config['encryption'] ?? 'ssl')));
        $this->username = trim((string) ($config['username'] ?? ''));
        $this->password = (string) ($config['password'] ?? '');
        $this->timeout = $timeout;
    }

    public static function resolveConfig(array $stored): array
    {
        $smtp = is_array($stored['smtp'] ?? null) ? $stored['smtp'] : [];
        $envHost = getenv('SMTP_HOST');
        $envPort = getenv('SMTP_PORT');
        $envEnc = getenv('SMTP_ENCRYPTION');
        $envUser = getenv('SMTP_USERNAME');
        $envPass = getenv('SMTP_PASSWORD');
        $envFromName = getenv('SMTP_FROM_NAME');
        $envFromEmail = getenv('SMTP_FROM_EMAIL');

        return [
            'enabled'    => !empty($smtp['enabled']) || ($envHost !== false && $envHost !== ''),
            'host'       => ($envHost !== false && $envHost !== '') ? (string) $envHost : (string) ($smtp['host'] ?? ''),
            'port'       => ($envPort !== false && $envPort !== '') ? (int) $envPort : (int) ($smtp['port'] ?? 465),
            'encryption' => ($envEnc !== false && $envEnc !== '') ? (string) $envEnc : (string) ($smtp['encryption'] ?? 'ssl'),
            'username'   => ($envUser !== false && $envUser !== '') ? (string) $envUser : (string) ($smtp['username'] ?? ''),
            'password'   => ($envPass !== false && $envPass !== '') ? (string) $envPass : (string) ($smtp['password'] ?? ''),
            'from_name'  => ($envFromName !== false && $envFromName !== '') ? (string) $envFromName : (string) ($smtp['from_name'] ?? 'LiquidHome'),
            'from_email' => ($envFromEmail !== false && $envFromEmail !== '') ? (string) $envFromEmail : (string) ($smtp['from_email'] ?? ''),
        ];
    }

    private function cleanHeader(string $value): string
    {
        return trim(str_replace(["\r", "\n", "\0"], '', $value));
    }

    private function connect()
    {
        if ($this->host === '' || $this->port < 1 || $this->port > 65535) {
            throw new RuntimeException('SMTP 服务器地址或端口配置无效。');
        }
        $allowPrivate = strtolower((string) (getenv('ALLOW_PRIVATE_SMTP_HOST') ?: 'false')) === 'true';
        $ips = lh_assert_safe_host($this->host, $allowPrivate);
        if ($this->encryption === 'none' && $this->username !== '' && $this->password !== '') {
            $ip = lh_extract_mapped_ipv4($ips[0]) ?? $ips[0];
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false) {
                throw new RuntimeException('公网 SMTP 认证需要 SSL 或 STARTTLS。');
            }
        }
        $targetIp = strpos($ips[0], ':') !== false ? '[' . $ips[0] . ']' : $ips[0];
        $peerName = trim($this->host, '[]');
        $scheme = $this->encryption === 'ssl' ? 'ssl://' : 'tcp://';
        $ctx = stream_context_create([
            'ssl' => [
                'verify_peer'      => true,
                'verify_peer_name' => true,
                'peer_name'        => $peerName,
                'SNI_enabled'      => true,
            ],
        ]);
        $errno = 0;
        $errstr = '';
        $socket = @stream_socket_client($scheme . $targetIp . ':' . $this->port, $errno, $errstr, $this->timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (!$socket) {
            @error_log('[LiquidHome SMTP Connect] ' . $this->host . ':' . $this->port . ' errno=' . $errno . ' err=' . $errstr);
            throw new RuntimeException('无法连接 SMTP 服务器，请检查主机、端口及防火墙配置。');
        }
        stream_set_timeout($socket, $this->timeout);
        return $socket;
    }

    private function readResponse($socket): array
    {
        $lines = [];
        $code = 0;
        while (($line = fgets($socket, 2048)) !== false) {
            $lines[] = rtrim($line, "\r\n");
            if (preg_match('/^(\d{3})([ -])/', $line, $m)) {
                $code = (int) $m[1];
                if ($m[2] === ' ') {
                    break;
                }
            } else {
                break;
            }
        }
        return [$code, implode("\n", $lines)];
    }

    private function expect($socket, array $acceptedCodes): string
    {
        [$code, $msg] = $this->readResponse($socket);
        if (!in_array($code, $acceptedCodes, true)) {
            @error_log('[LiquidHome SMTP Error] code=' . $code . ' msg=' . str_replace(["\r", "\n"], ' ', $msg));
            throw new RuntimeException('SMTP 服务握手或响应失败（状态码 ' . ($code > 0 ? $code : '未知') . '），请核对加密方式与账号密码。');
        }
        return $msg;
    }

    private function cmd($socket, string $command, array $acceptedCodes): string
    {
        fwrite($socket, $command . "\r\n");
        return $this->expect($socket, $acceptedCodes);
    }

    private function handshakeAndAuth($socket): void
    {
        $this->expect($socket, [220]);
        $localHost = preg_replace('/[^a-zA-Z0-9.\-]/', '', (string) ($_SERVER['SERVER_NAME'] ?? 'localhost')) ?: 'localhost';
        $this->cmd($socket, 'EHLO ' . $localHost, [250]);

        if ($this->encryption === 'tls') {
            $this->cmd($socket, 'STARTTLS', [220]);
            if (!@stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) {
                throw new RuntimeException('无法启用 STARTTLS 加密连接。');
            }
            $this->cmd($socket, 'EHLO ' . $localHost, [250]);
        }

        if ($this->username !== '' && $this->password !== '') {
            $this->cmd($socket, 'AUTH LOGIN', [334]);
            $this->cmd($socket, base64_encode($this->username), [334]);
            $this->cmd($socket, base64_encode($this->password), [235]);
        }
    }

    public function testConnection(): void
    {
        $socket = $this->connect();
        try {
            $this->handshakeAndAuth($socket);
            $this->cmd($socket, 'QUIT', [221]);
        } finally {
            @fclose($socket);
        }
    }

    public function send(string $fromEmail, string $fromName, string $toEmail, string $subject, string $body): void
    {
        $fromEmail = $this->cleanHeader($fromEmail);
        $toEmail = $this->cleanHeader($toEmail);
        if (!filter_var($fromEmail, FILTER_VALIDATE_EMAIL) || !filter_var($toEmail, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException('发件人或收件人邮箱格式不正确。');
        }

        $socket = $this->connect();
        try {
            $this->handshakeAndAuth($socket);
            $this->cmd($socket, 'MAIL FROM:<' . $fromEmail . '>', [250]);
            $this->cmd($socket, 'RCPT TO:<' . $toEmail . '>', [250, 251]);
            $this->cmd($socket, 'DATA', [354]);

            $encodedName = '=?UTF-8?B?' . base64_encode($this->cleanHeader($fromName ?: 'LiquidHome')) . '?=';
            $encodedSubj = '=?UTF-8?B?' . base64_encode($this->cleanHeader($subject ?: '站点消息通知')) . '?=';
            $encodedBody = chunk_split(base64_encode($body));

            // 转义行首孤立点号（RFC 5321）
            $headers = [
                'Date: ' . gmdate('D, d M Y H:i:s +0000'),
                'From: ' . $encodedName . ' <' . $fromEmail . '>',
                'To: <' . $toEmail . '>',
                'Subject: ' . $encodedSubj,
                'MIME-Version: 1.0',
                'Content-Type: text/plain; charset=UTF-8',
                'Content-Transfer-Encoding: base64',
            ];
            $payload = implode("\r\n", $headers) . "\r\n\r\n" . $encodedBody . "\r\n.";
            fwrite($socket, $payload . "\r\n");
            $this->expect($socket, [250]);
            $this->cmd($socket, 'QUIT', [221]);
        } finally {
            @fclose($socket);
        }
    }
}
