<?php
/**
 * CinéFrançais PHP API backend (PHP 7.4+ / 8.x, zero Composer dependencies).
 * Mirrors the Express routes in server.ts for subdirectory PHP deployments
 * such as https://www.artificialfiretiger.com/lingo/api/...
 */

error_reporting(E_ALL);
ini_set('display_errors', '0');

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

if (isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

define('DATA_DIR', dirname(__DIR__) . '/data');
define('LIBRARY_FILE', DATA_DIR . '/library.json');
define('MAX_BODY_BYTES', 5 * 1024 * 1024);
define('MAX_SUBTITLE_LINES', 5000);
define('MAX_LINE_LENGTH', 2000);
define('MAX_TIMEDTEXT_BYTES', 2 * 1024 * 1024);

function sendJson($status, $payload) {
    http_response_code($status);
    $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        http_response_code(500);
        echo '{"error":"Failed to encode JSON response."}';
    } else {
        echo $json;
    }
    exit;
}

function readJsonBody() {
    $contentLength = isset($_SERVER['CONTENT_LENGTH']) ? (int)$_SERVER['CONTENT_LENGTH'] : 0;
    if ($contentLength > MAX_BODY_BYTES) {
        sendJson(413, array('error' => 'Request body exceeds 5 MB limit.'));
    }

    $raw = file_get_contents('php://input', false, null, 0, MAX_BODY_BYTES + 1);
    if ($raw === false) {
        return array();
    }
    if (strlen($raw) > MAX_BODY_BYTES) {
        sendJson(413, array('error' => 'Request body exceeds 5 MB limit.'));
    }
    if (trim($raw) === '') {
        return array();
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        sendJson(400, array('error' => 'Invalid JSON request body.'));
    }
    return $decoded;
}

function extractRoute() {
    $uri = isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/';
    $path = parse_url($uri, PHP_URL_PATH);
    if (!is_string($path)) {
        $path = '/';
    }

    $apiPos = strpos($path, '/api/');
    if ($apiPos !== false) {
        $route = substr($path, $apiPos + 4);
    } elseif (substr($path, -4) === '/api') {
        $route = '/';
    } else {
        $route = $path;
    }

    if (strpos($route, '/index.php') === 0) {
        $route = substr($route, 10);
    }

    $route = '/' . trim($route, '/');
    return $route;
}

function extractVideoId($input) {
    if (!is_string($input)) {
        return null;
    }
    $trimmed = trim($input);
    if (preg_match('/^[\w-]{11}$/', $trimmed)) {
        return $trimmed;
    }

    $patterns = array(
        '/(?:youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/',
        '/(?:youtu\.be\/)([\w-]{11})/',
        '/(?:youtube\.com\/embed\/)([\w-]{11})/',
        '/(?:youtube\.com\/shorts\/)([\w-]{11})/',
        '/(?:youtube\.com\/live\/)([\w-]{11})/',
    );
    foreach ($patterns as $pattern) {
        if (preg_match($pattern, $trimmed, $matches)) {
            return $matches[1];
        }
    }
    return null;
}

function substrSafe($text, $limit) {
    if (function_exists('mb_substr')) {
        return mb_substr($text, 0, $limit, 'UTF-8');
    }
    return substr($text, 0, $limit);
}

function decodeHtmlText($text) {
    $decoded = html_entity_decode((string)$text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $decoded = preg_replace('/\s+/u', ' ', $decoded);
    return trim((string)$decoded);
}

function inferLevel($title, $desc) {
    $combined = strtolower($title . ' ' . $desc);
    if (preg_match('/\b(a1|a2|beginner|débutant|debutant|facile|easy|slow)\b/u', $combined)) {
        return 'Débutant';
    }
    if (preg_match('/\b(c1|c2|avancé|avance|advanced|documentaire|philosophie|débat|debat)\b/u', $combined)) {
        return 'Avancé';
    }
    if (preg_match('/\b(b1|b2|intermediate|intermédiaire|intermediaire|innerfrench|actualit)\b/u', $combined)) {
        return 'Intermédiaire';
    }
    return 'Tous niveaux';
}

function ensureDataDir() {
    if (!is_dir(DATA_DIR)) {
        if (!@mkdir(DATA_DIR, 0755, true) && !is_dir(DATA_DIR)) {
            return false;
        }
    }
    $htaccess = DATA_DIR . '/.htaccess';
    if (!file_exists($htaccess)) {
        @file_put_contents(
            $htaccess,
            "Options -Indexes\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n"
        );
    }
    return true;
}

function readLibrary() {
    if (!file_exists(LIBRARY_FILE)) {
        return array();
    }
    $fp = @fopen(LIBRARY_FILE, 'rb');
    if (!$fp) {
        return array();
    }
    @flock($fp, LOCK_SH);
    $raw = stream_get_contents($fp);
    @flock($fp, LOCK_UN);
    fclose($fp);

    if ($raw === false || trim($raw) === '') {
        return array();
    }
    $parsed = json_decode($raw, true);
    if (!is_array($parsed)) {
        return array();
    }

    $result = array();
    foreach ($parsed as $item) {
        if (is_array($item) && isset($item['id']) && is_string($item['id'])) {
            $result[] = $item;
        }
    }
    return $result;
}

function writeLibrary($videos) {
    if (!ensureDataDir()) {
        sendJson(500, array('error' => 'Server data/ directory is not writable. Check folder permissions.'));
    }

    $encoded = json_encode(array_values($videos), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($encoded === false) {
        sendJson(500, array('error' => 'Failed to serialize library data.'));
    }

    $tmpFile = LIBRARY_FILE . '.tmp.' . getmypid();
    $fp = @fopen($tmpFile, 'wb');
    if (!$fp) {
        sendJson(500, array('error' => 'Could not write to data/library.json. Check folder permissions.'));
    }

    @flock($fp, LOCK_EX);
    $written = fwrite($fp, $encoded);
    fflush($fp);
    @flock($fp, LOCK_UN);
    fclose($fp);

    if ($written === false || !@rename($tmpFile, LIBRARY_FILE)) {
        @unlink($tmpFile);
        sendJson(500, array('error' => 'Could not finalize write to data/library.json.'));
    }
}

function sanitizeSubtitles($raw) {
    if (!is_array($raw)) {
        return array();
    }

    $items = array();
    $count = min(count($raw), MAX_SUBTITLE_LINES);
    for ($i = 0; $i < $count; $i++) {
        $entry = $raw[$i];
        if (!is_array($entry)) {
            continue;
        }
        $french = isset($entry['french']) && is_string($entry['french'])
            ? substrSafe(trim($entry['french']), MAX_LINE_LENGTH)
            : '';
        if ($french === '') {
            continue;
        }
        $english = isset($entry['english']) && is_string($entry['english'])
            ? substrSafe(trim($entry['english']), MAX_LINE_LENGTH)
            : '';

        $startRaw = isset($entry['startTime']) ? (float)$entry['startTime'] : -1.0;
        $endRaw = isset($entry['endTime']) ? (float)$entry['endTime'] : -1.0;
        $startTime = is_finite($startRaw) && $startRaw >= 0 ? $startRaw : (float)(count($items) * 4);
        $endTime = is_finite($endRaw) && $endRaw > $startTime ? $endRaw : $startTime + 3.0;

        $id = count($items) + 1;
        if (isset($entry['id']) && is_numeric($entry['id']) && (int)$entry['id'] > 0 && (float)$entry['id'] == (int)$entry['id']) {
            $id = (int)$entry['id'];
        }

        $items[] = array(
            'id' => $id,
            'startTime' => $startTime,
            'endTime' => $endTime,
            'french' => $french,
            'english' => $english,
        );
    }
    return $items;
}

function httpRequest($url, $method = 'GET', $headers = array(), $body = null, $timeoutSeconds = 8, $maxBytes = 2097152, $allowRedirects = true) {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        if ($ch === false) {
            return array('ok' => false, 'status' => 0, 'body' => '', 'error' => 'Failed to initialize HTTP client.');
        }

        $responseBody = '';
        $overflow = false;

        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, false);
        curl_setopt($ch, CURLOPT_TIMEOUT, $timeoutSeconds);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, min(5, $timeoutSeconds));
        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
        curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, $allowRedirects);
        if ($allowRedirects) {
            curl_setopt($ch, CURLOPT_MAXREDIRS, 3);
        }
        if (!empty($headers)) {
            curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
        }
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        }
        curl_setopt($ch, CURLOPT_WRITEFUNCTION, function ($ch, $chunk) use (&$responseBody, &$overflow, $maxBytes) {
            if (strlen($responseBody) + strlen($chunk) > $maxBytes) {
                $overflow = true;
                return 0;
            }
            $responseBody .= $chunk;
            return strlen($chunk);
        });

        $success = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($overflow) {
            return array('ok' => false, 'status' => 413, 'body' => '', 'error' => 'Response exceeds size limit.', 'overflow' => true);
        }
        if ($success === false) {
            return array('ok' => false, 'status' => $status, 'body' => '', 'error' => $curlError !== '' ? $curlError : 'HTTP request failed.');
        }
        return array('ok' => ($status >= 200 && $status < 300), 'status' => $status, 'body' => $responseBody, 'error' => '');
    }

    $headerString = implode("\r\n", $headers);
    $httpOpts = array(
        'method' => $method,
        'header' => $headerString,
        'timeout' => $timeoutSeconds,
        'ignore_errors' => true,
        'follow_location' => $allowRedirects ? 1 : 0,
        'max_redirects' => $allowRedirects ? 3 : 0,
    );
    if ($body !== null) {
        $httpOpts['content'] = $body;
    }
    $context = stream_context_create(array('http' => $httpOpts));
    $responseBody = @file_get_contents($url, false, $context, 0, $maxBytes + 1);
    $status = 0;
    if (isset($http_response_header) && is_array($http_response_header)) {
        foreach ($http_response_header as $hdr) {
            if (preg_match('/^HTTP\/\S+\s+(\d{3})/', $hdr, $m)) {
                $status = (int)$m[1];
            }
        }
    }
    if ($responseBody === false) {
        return array('ok' => false, 'status' => $status, 'body' => '', 'error' => 'HTTP request failed.');
    }
    if (strlen($responseBody) > $maxBytes) {
        return array('ok' => false, 'status' => 413, 'body' => '', 'error' => 'Response exceeds size limit.', 'overflow' => true);
    }
    return array('ok' => ($status >= 200 && $status < 300), 'status' => $status, 'body' => $responseBody, 'error' => '');
}

function fetchYoutubeOEmbed($videoId) {
    $oembedUrl = 'https://www.youtube.com/oembed?url=' . rawurlencode('https://www.youtube.com/watch?v=' . $videoId) . '&format=json';
    $resp = httpRequest($oembedUrl, 'GET', array('Accept: application/json'), null, 6, 524288, true);
    if (!$resp['ok']) {
        if ($resp['status'] === 404 || $resp['status'] === 400 || $resp['status'] === 401 || $resp['status'] === 403) {
            return array('error' => 'NOT_FOUND');
        }
        return array('error' => 'NETWORK');
    }

    $meta = json_decode($resp['body'], true);
    if (!is_array($meta)) {
        return array('error' => 'NETWORK');
    }

    $title = isset($meta['title']) && is_string($meta['title']) && trim($meta['title']) !== ''
        ? trim($meta['title'])
        : 'YouTube Video (' . $videoId . ')';
    $channel = isset($meta['author_name']) && is_string($meta['author_name']) && trim($meta['author_name']) !== ''
        ? trim($meta['author_name'])
        : 'YouTube Creator';
    $thumbnail = isset($meta['thumbnail_url']) && is_string($meta['thumbnail_url']) && strpos($meta['thumbnail_url'], 'https://') === 0
        ? $meta['thumbnail_url']
        : 'https://i.ytimg.com/vi/' . $videoId . '/hqdefault.jpg';

    return array(
        'title' => $title,
        'channel' => $channel,
        'thumbnail' => $thumbnail,
    );
}

function isAllowedYoutubeTimedtextUrl($rawUrl) {
    $parsed = parse_url($rawUrl);
    if (!is_array($parsed)) {
        return false;
    }
    if (isset($parsed['user']) || isset($parsed['pass']) || isset($parsed['port'])) {
        return false;
    }
    $scheme = isset($parsed['scheme']) ? strtolower($parsed['scheme']) : '';
    $host = isset($parsed['host']) ? strtolower($parsed['host']) : '';
    $path = isset($parsed['path']) ? $parsed['path'] : '';

    return $scheme === 'https'
        && ($host === 'www.youtube.com' || $host === 'youtube.com')
        && $path === '/api/timedtext';
}

function parseYoutubeCaptionPayload($rawBody) {
    $trimmed = ltrim($rawBody);
    if ($trimmed === '') {
        return array();
    }

    // json3 format
    if (substr($trimmed, 0, 1) === '{') {
        $data = json_decode($trimmed, true);
        if (!is_array($data) || !isset($data['events']) || !is_array($data['events'])) {
            return array();
        }
        $items = array();
        foreach ($data['events'] as $event) {
            if (!is_array($event) || !isset($event['segs']) || !is_array($event['segs'])) {
                continue;
            }
            $text = '';
            foreach ($event['segs'] as $seg) {
                if (is_array($seg) && isset($seg['utf8']) && is_string($seg['utf8'])) {
                    $text .= $seg['utf8'];
                }
            }
            $text = decodeHtmlText($text);
            if ($text === '') {
                continue;
            }
            $startMs = isset($event['tStartMs']) ? (float)$event['tStartMs'] : 0.0;
            $durMs = isset($event['dDurationMs']) ? (float)$event['dDurationMs'] : 3000.0;
            $startSec = max(0.0, $startMs / 1000.0);
            $durSec = max(0.5, $durMs / 1000.0);
            $items[] = array(
                'id' => count($items) + 1,
                'startTime' => $startSec,
                'endTime' => $startSec + $durSec,
                'french' => substrSafe($text, MAX_LINE_LENGTH),
                'english' => '',
            );
            if (count($items) >= MAX_SUBTITLE_LINES) {
                break;
            }
        }
        return $items;
    }

    // YouTube XML timedtext (srv3 <p t="" d=""> or classic <text start="" dur="">)
    $items = array();
    if (preg_match_all('/<p\b[^>]*\bt="(\d+(?:\.\d+)?)"[^>]*?(?:\bd="(\d+(?:\.\d+)?)")?[^>]*>(.*?)<\/p>/is', $rawBody, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            $text = decodeHtmlText(strip_tags($m[3]));
            if ($text === '') {
                continue;
            }
            $startSec = max(0.0, ((float)$m[1]) / 1000.0);
            $durSec = isset($m[2]) && $m[2] !== '' ? max(0.5, ((float)$m[2]) / 1000.0) : 3.0;
            $items[] = array(
                'id' => count($items) + 1,
                'startTime' => $startSec,
                'endTime' => $startSec + $durSec,
                'french' => substrSafe($text, MAX_LINE_LENGTH),
                'english' => '',
            );
            if (count($items) >= MAX_SUBTITLE_LINES) {
                break;
            }
        }
        return $items;
    }

    if (preg_match_all('/<text\b[^>]*\bstart="(\d+(?:\.\d+)?)"[^>]*?(?:\bdur="(\d+(?:\.\d+)?)")?[^>]*>(.*?)<\/text>/is', $rawBody, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            $text = decodeHtmlText(strip_tags($m[3]));
            if ($text === '') {
                continue;
            }
            $startSec = max(0.0, (float)$m[1]);
            $durSec = isset($m[2]) && $m[2] !== '' ? max(0.5, (float)$m[2]) : 3.0;
            $items[] = array(
                'id' => count($items) + 1,
                'startTime' => $startSec,
                'endTime' => $startSec + $durSec,
                'french' => substrSafe($text, MAX_LINE_LENGTH),
                'english' => '',
            );
            if (count($items) >= MAX_SUBTITLE_LINES) {
                break;
            }
        }
    }

    return $items;
}

define('TRANSLATE_USER_AGENT', 'CineFrancais/1.0 (https://www.artificialfiretiger.com/lingo/)');
define('MINT_TRANSLATE_URL', 'https://translate.wmcloud.org/api/translate');
define('MYMEMORY_TRANSLATE_URL', 'https://api.mymemory.translated.net/get');
define('WIKTIONARY_DEF_URL', 'https://en.wiktionary.org/api/rest_v1/page/definition/');
define('FR_WIKTIONARY_API_URL', 'https://fr.wiktionary.org/w/api.php');
define('TRANSLATE_CHUNK_SIZE', 12);

function getAppConfig() {
    static $config = null;
    if ($config !== null) {
        return $config;
    }

    $config = array(
        'TRANSLATE_EMAIL' => '',
    );

    $envEmail = getenv('TRANSLATE_EMAIL');
    if (is_string($envEmail) && trim($envEmail) !== '') {
        $config['TRANSLATE_EMAIL'] = trim($envEmail);
    } elseif (isset($_ENV['TRANSLATE_EMAIL']) && trim((string)$_ENV['TRANSLATE_EMAIL']) !== '') {
        $config['TRANSLATE_EMAIL'] = trim((string)$_ENV['TRANSLATE_EMAIL']);
    }

    $configFile = __DIR__ . '/config.php';
    if (file_exists($configFile)) {
        $loaded = @include $configFile;
        if (is_array($loaded)) {
            if ($config['TRANSLATE_EMAIL'] === '' && isset($loaded['TRANSLATE_EMAIL']) && trim((string)$loaded['TRANSLATE_EMAIL']) !== '') {
                $config['TRANSLATE_EMAIL'] = trim((string)$loaded['TRANSLATE_EMAIL']);
            }
        }
    }

    return $config;
}

function stripHtmlPlain($html) {
    $withoutBlocks = preg_replace('/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/i', ' ', (string)$html);
    $withoutTags = preg_replace('/<[^>]*>/u', ' ', (string)$withoutBlocks);
    return preg_replace('/\s+([,.;:!?])/u', '$1', decodeHtmlText($withoutTags));
}

function escapeHtmlText($text) {
    return htmlspecialchars((string)$text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

function lowerSafe($text) {
    if (function_exists('mb_strtolower')) {
        return mb_strtolower((string)$text, 'UTF-8');
    }
    return strtolower((string)$text);
}

function lengthSafe($text) {
    if (function_exists('mb_strlen')) {
        return mb_strlen((string)$text, 'UTF-8');
    }
    return strlen((string)$text);
}

function translateWithMinT($content, $format = 'text', $sourceLang = 'fr', $targetLang = 'en') {
    $payload = json_encode(array(
        'source_language' => $sourceLang,
        'target_language' => $targetLang,
        'content' => $content,
        'format' => $format,
    ));

    $resp = httpRequest(
        MINT_TRANSLATE_URL,
        'POST',
        array(
            'Content-Type: application/json',
            'Accept: application/json',
            'User-Agent: ' . TRANSLATE_USER_AGENT,
        ),
        $payload,
        18,
        2097152,
        false
    );

    if (!$resp['ok']) {
        $status = (int)$resp['status'];
        return array(
            'ok' => false,
            'error' => $status > 0
                ? 'Free translator (Wikimedia MinT) returned HTTP ' . $status . '.'
                : ($resp['error'] !== '' ? $resp['error'] : 'Could not reach Wikimedia MinT.'),
        );
    }

    $data = json_decode($resp['body'], true);
    if (!is_array($data) || !isset($data['translation']) || !is_string($data['translation'])) {
        return array('ok' => false, 'error' => 'Unexpected response from free translator (Wikimedia MinT).');
    }

    return array('ok' => true, 'translation' => $data['translation']);
}

function translateLineWithMyMemory($text, $sourceLang = 'fr', $targetLang = 'en') {
    $cfg = getAppConfig();
    $params = array(
        'q' => $text,
        'langpair' => $sourceLang . '|' . $targetLang,
    );
    if ($cfg['TRANSLATE_EMAIL'] !== '') {
        $params['de'] = $cfg['TRANSLATE_EMAIL'];
    }
    $url = MYMEMORY_TRANSLATE_URL . '?' . http_build_query($params);

    $resp = httpRequest(
        $url,
        'GET',
        array(
            'Accept: application/json',
            'User-Agent: ' . TRANSLATE_USER_AGENT,
        ),
        null,
        12,
        1048576,
        false
    );

    if (!$resp['ok']) {
        $status = (int)$resp['status'];
        return array(
            'ok' => false,
            'error' => $status > 0
                ? 'Free translator (MyMemory) returned HTTP ' . $status . '.'
                : ($resp['error'] !== '' ? $resp['error'] : 'Could not reach MyMemory.'),
        );
    }

    $data = json_decode($resp['body'], true);
    $translated = '';
    if (is_array($data) && isset($data['responseData']['translatedText']) && is_string($data['responseData']['translatedText'])) {
        $translated = decodeHtmlText($data['responseData']['translatedText']);
    }
    if ($translated === '' || stripos($translated, 'MYMEMORY WARNING') !== false) {
        return array('ok' => false, 'error' => 'MyMemory could not translate this line right now.');
    }

    return array('ok' => true, 'translation' => $translated);
}

function translateSingleLineFree($text, $sourceLang = 'fr', $targetLang = 'en') {
    $trimmed = trim((string)$text);
    if ($trimmed === '') {
        return array('ok' => true, 'translation' => '', 'provider' => 'none');
    }

    $mint = translateWithMinT($trimmed, 'text', $sourceLang, $targetLang);
    if ($mint['ok']) {
        return array(
            'ok' => true,
            'translation' => decodeHtmlText($mint['translation']),
            'provider' => 'Wikimedia MinT',
        );
    }

    $mm = translateLineWithMyMemory($trimmed, $sourceLang, $targetLang);
    if ($mm['ok']) {
        return array(
            'ok' => true,
            'translation' => $mm['translation'],
            'provider' => 'MyMemory',
        );
    }

    return array('ok' => false, 'error' => $mint['error']);
}

function extractMinTHtmlBatch($html, $expectedCount) {
    $results = array_fill(0, $expectedCount, '');
    $matched = array();

    if (preg_match_all('/<p\b[^>]*\bid=["\']l(\d+)["\'][^>]*>([\s\S]*?)<\/p>/i', $html, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            $idx = (int)$m[1];
            if ($idx >= 0 && $idx < $expectedCount) {
                $results[$idx] = stripHtmlPlain($m[2]);
                $matched[$idx] = true;
            }
        }
    }

    if (count($matched) === $expectedCount) {
        return $results;
    }

    if (preg_match_all('/<p\b[^>]*>([\s\S]*?)<\/p>/i', $html, $plainMatches)) {
        if (count($plainMatches[1]) === $expectedCount) {
            $out = array();
            foreach ($plainMatches[1] as $inner) {
                $out[] = stripHtmlPlain($inner);
            }
            return $out;
        }
    }

    return null;
}

function translateLinesFree($lines) {
    $count = count($lines);
    if ($count === 0) {
        return array('ok' => true, 'translations' => array(), 'summary' => '', 'provider' => 'Wikimedia MinT');
    }

    $batch = array();
    $limit = min($count, 60);
    for ($i = 0; $i < $limit; $i++) {
        $batch[] = substrSafe(trim((string)$lines[$i]), MAX_LINE_LENGTH);
    }

    if (count($batch) === 1) {
        if ($batch[0] === '') {
            return array('ok' => true, 'translations' => array(''), 'summary' => '', 'provider' => 'none');
        }
        $single = translateSingleLineFree($batch[0]);
        if (!$single['ok']) {
            return $single;
        }
        return array(
            'ok' => true,
            'translations' => array($single['translation']),
            'summary' => '',
            'provider' => $single['provider'],
        );
    }

    $translations = array_fill(0, count($batch), '');
    $providersUsed = array();

    for ($start = 0; $start < count($batch); $start += TRANSLATE_CHUNK_SIZE) {
        $slice = array_slice($batch, $start, TRANSLATE_CHUNK_SIZE);
        $nonEmptyIndices = array();
        $htmlParts = array();

        foreach ($slice as $localIdx => $line) {
            if ($line !== '') {
                $htmlParts[] = '<p id="l' . count($nonEmptyIndices) . '">' . escapeHtmlText($line) . '</p>';
                $nonEmptyIndices[] = $localIdx;
            }
        }

        if (count($nonEmptyIndices) === 0) {
            continue;
        }

        $chunkOk = false;
        $mint = translateWithMinT(implode('', $htmlParts), 'html', 'fr', 'en');
        if ($mint['ok']) {
            $extracted = extractMinTHtmlBatch($mint['translation'], count($nonEmptyIndices));
            if ($extracted !== null) {
                foreach ($nonEmptyIndices as $pos => $localIdx) {
                    $translations[$start + $localIdx] = $extracted[$pos];
                }
                $providersUsed['Wikimedia MinT'] = true;
                $chunkOk = true;
            }
        }

        if (!$chunkOk) {
            foreach ($nonEmptyIndices as $localIdx) {
                $single = translateSingleLineFree($slice[$localIdx]);
                if (!$single['ok']) {
                    return $single;
                }
                $translations[$start + $localIdx] = $single['translation'];
                $providersUsed[$single['provider']] = true;
            }
        }
    }

    return array(
        'ok' => true,
        'translations' => $translations,
        'summary' => '',
        'provider' => count($providersUsed) > 0 ? implode(', ', array_keys($providersUsed)) : 'Wikimedia MinT',
    );
}

function extractFormOfTarget($rawHtml, $plainDef) {
    if (preg_match('/class=["\'][^"\']*form-of-definition-link[^"\']*["\'][^>]*>[\s\S]*?<a\b[^>]*title=["\']([^"\'#]+)(?:#[^"\']*)?["\'][^>]*>/i', $rawHtml, $m)) {
        $candidate = decodeHtmlText($m[1]);
        $candidate = trim((string)preg_replace('/\s*\([^)]*\)\s*$/u', '', $candidate));
        if ($candidate !== '' && stripos($candidate, 'Appendix:') !== 0) {
            return $candidate;
        }
    }
    if (preg_match('/\b(?:past participle|present participle|plural|feminine|masculine|inflection|singular|imperative|subjunctive|indicative|conditional|imperfect|future|participle|form|variant|alternative spelling|alternative form|short form|apocopic form|contraction)\s+of\s+([\p{L}\p{N}\'’-]+)/iu', $plainDef, $m)) {
        return rtrim(trim($m[1]), ',.;:!?');
    }
    return null;
}

function isFormOfDefinition($rawHtml, $plainDef) {
    if (stripos($rawHtml, 'form-of-definition') !== false) {
        return true;
    }
    return (bool)preg_match('/\b(?:past participle|present participle|plural|feminine|masculine|inflection|singular|imperative|subjunctive|indicative|conditional|imperfect|future|participle|form|contraction)\s+of\s+/iu', $plainDef);
}

function extractShortFormNote($rawHtml, $fallbackPlain) {
    $candidate = $fallbackPlain;
    if (preg_match('/<span\b[^>]*class=["\'][^"\']*form-of-definition[^"\']*["\'][^>]*>([\s\S]*?)<\/span>/i', $rawHtml, $m)) {
        $candidate = stripHtmlPlain($m[1]);
    }
    $candidate = trim((string)preg_replace('/:\s*$/u', '', $candidate));
    return substrSafe($candidate, 140);
}

function extractExampleFromDefs($defs) {
    foreach ($defs as $d) {
        if (isset($d['parsedExamples']) && is_array($d['parsedExamples']) && count($d['parsedExamples']) > 0) {
            $ex = $d['parsedExamples'][0];
            $exText = (isset($ex['example']) && is_string($ex['example'])) ? stripHtmlPlain($ex['example']) : '';
            $exTrans = (isset($ex['translation']) && is_string($ex['translation'])) ? stripHtmlPlain($ex['translation']) : '';
            if ($exText !== '') {
                return $exTrans !== '' ? ($exText . ' — ' . $exTrans) : $exText;
            }
        }
        if (isset($d['examples']) && is_array($d['examples']) && count($d['examples']) > 0 && is_string($d['examples'][0])) {
            return stripHtmlPlain($d['examples'][0]);
        }
    }
    return '';
}

function fetchWiktionaryEntry($word) {
    $url = WIKTIONARY_DEF_URL . rawurlencode($word);
    $resp = httpRequest(
        $url,
        'GET',
        array(
            'Accept: application/json',
            'User-Agent: ' . TRANSLATE_USER_AGENT,
        ),
        null,
        10,
        1048576,
        true
    );

    if (!$resp['ok']) {
        return null;
    }

    $data = json_decode($resp['body'], true);
    if (!is_array($data) || !isset($data['fr']) || !is_array($data['fr']) || count($data['fr']) === 0) {
        return null;
    }

    $firstFormOf = null;
    $realPos = array();
    $realDefs = array();
    $realExample = '';

    foreach ($data['fr'] as $entry) {
        $pos = (isset($entry['partOfSpeech']) && is_string($entry['partOfSpeech']) && trim($entry['partOfSpeech']) !== '')
            ? trim($entry['partOfSpeech'])
            : 'Word';
        $defs = (isset($entry['definitions']) && is_array($entry['definitions'])) ? $entry['definitions'] : array();
        if (count($defs) === 0) {
            continue;
        }

        $entryReal = array();
        foreach ($defs as $d) {
            $rawHtml = (isset($d['definition']) && is_string($d['definition'])) ? $d['definition'] : '';
            if ($rawHtml === '') {
                continue;
            }
            $plain = stripHtmlPlain($rawHtml);
            if ($plain === '') {
                continue;
            }

            if (isFormOfDefinition($rawHtml, $plain)) {
                if ($firstFormOf === null) {
                    $firstFormOf = array(
                        'partOfSpeech' => $pos,
                        'definition' => $plain,
                        'exampleSentence' => extractExampleFromDefs($defs),
                        'isFormOf' => true,
                        'formNote' => extractShortFormNote($rawHtml, $plain),
                        'lemmaTarget' => extractFormOfTarget($rawHtml, $plain),
                    );
                }
            } elseif (count($entryReal) < 3) {
                $entryReal[] = $plain;
            }
        }

        if (count($entryReal) > 0 && count($realDefs) < 3) {
            $realPos[] = $pos;
            foreach ($entryReal as $r) {
                if (count($realDefs) < 3 && !in_array($r, $realDefs, true)) {
                    $realDefs[] = $r;
                }
            }
            if ($realExample === '') {
                $realExample = extractExampleFromDefs($defs);
            }
        }
    }

    if (count($realDefs) > 0) {
        return array(
            'partOfSpeech' => isset($realPos[0]) ? $realPos[0] : 'Word',
            'definition' => implode('; ', $realDefs),
            'exampleSentence' => $realExample,
            'isFormOf' => false,
            'formNote' => '',
            'lemmaTarget' => null,
        );
    }

    return $firstFormOf;
}

function stripFrenchElision($word) {
    if (preg_match('/^(?:jusqu|lorsqu|puisqu|qu|[ldjnmtsc])[\'’](.+)$/iu', $word, $m)) {
        $rest = trim($m[1]);
        if (lengthSafe($rest) >= 2) {
            return $rest;
        }
    }
    return null;
}

function resolveWiktionaryWithLemma($initialWord) {
    $normalized = trim((string)$initialWord);
    $lower = lowerSafe($normalized);

    $startTerm = $normalized;
    $entry = fetchWiktionaryEntry($normalized);
    if ($entry === null && $lower !== $normalized) {
        $entry = fetchWiktionaryEntry($lower);
        $startTerm = $lower;
    }
    if ($entry === null) {
        $stripped = stripFrenchElision($lower);
        if ($stripped !== null) {
            $entry = fetchWiktionaryEntry($stripped);
            if ($entry !== null) {
                $startTerm = $stripped;
            }
        }
    }

    if ($entry === null) {
        return array(
            'entry' => null,
            'resolvedTerm' => $lower,
            'originalLookupTerm' => $startTerm,
            'formNotes' => array(),
        );
    }

    $visited = array(lowerSafe($startTerm) => true);
    $formNotes = array();
    $currentTerm = $startTerm;
    $currentEntry = $entry;
    $lastExample = $entry['exampleSentence'];

    for ($hop = 0; $hop < 3; $hop++) {
        if (!$currentEntry['isFormOf'] || $currentEntry['lemmaTarget'] === null || $currentEntry['lemmaTarget'] === '') {
            break;
        }
        $nextLemma = trim((string)$currentEntry['lemmaTarget']);
        $nextKey = lowerSafe($nextLemma);
        if ($nextLemma === '' || isset($visited[$nextKey])) {
            break;
        }

        if ($currentEntry['formNote'] !== '') {
            $formNotes[] = $currentEntry['formNote'];
        }
        $visited[$nextKey] = true;

        $nextEntry = fetchWiktionaryEntry($nextLemma);
        if ($nextEntry === null) {
            return array(
                'entry' => $currentEntry,
                'resolvedTerm' => $nextLemma,
                'originalLookupTerm' => $startTerm,
                'formNotes' => $formNotes,
            );
        }

        $currentTerm = $nextLemma;
        $currentEntry = $nextEntry;
        if ($lastExample === '' && $nextEntry['exampleSentence'] !== '') {
            $lastExample = $nextEntry['exampleSentence'];
        }
    }

    if ($currentEntry['exampleSentence'] === '' && $lastExample !== '') {
        $currentEntry['exampleSentence'] = $lastExample;
    }

    return array(
        'entry' => $currentEntry,
        'resolvedTerm' => $currentTerm,
        'originalLookupTerm' => $startTerm,
        'formNotes' => $formNotes,
    );
}

function fetchFrenchWiktionaryIpa($word) {
    $params = array(
        'action' => 'query',
        'prop' => 'revisions',
        'rvprop' => 'content',
        'rvslots' => 'main',
        'format' => 'json',
        'titles' => $word,
    );
    $url = FR_WIKTIONARY_API_URL . '?' . http_build_query($params);

    $resp = httpRequest(
        $url,
        'GET',
        array(
            'Accept: application/json',
            'User-Agent: ' . TRANSLATE_USER_AGENT,
        ),
        null,
        8,
        1048576,
        true
    );

    if (!$resp['ok']) {
        return '';
    }

    $data = json_decode($resp['body'], true);
    if (!is_array($data) || !isset($data['query']['pages']) || !is_array($data['query']['pages'])) {
        return '';
    }
    $firstPage = reset($data['query']['pages']);
    if (!is_array($firstPage) || !isset($firstPage['revisions'][0]['slots']['main']['*'])) {
        return '';
    }
    $wikitext = (string)$firstPage['revisions'][0]['slots']['main']['*'];
    if (preg_match('/\{\{pron\|([^|}]+)\|fr(?:[|}])/i', $wikitext, $m)) {
        $ipa = trim($m[1]);
        if ($ipa !== '') {
            return '/' . $ipa . '/';
        }
    }
    return '';
}

function buildQuizFromSubtitles($subtitles) {
    $unique = array();
    foreach ($subtitles as $s) {
        if (!is_array($s)) {
            continue;
        }
        $fr = isset($s['french']) && is_string($s['french']) ? trim($s['french']) : '';
        $en = isset($s['english']) && is_string($s['english']) ? trim($s['english']) : '';
        if (lengthSafe($fr) < 6 || lengthSafe($en) < 3) {
            continue;
        }
        $key = lowerSafe($en);
        if (!isset($unique[$key])) {
            $unique[$key] = array('french' => $fr, 'english' => $en);
        }
    }

    $pool = array_values($unique);
    $poolCount = count($pool);
    if ($poolCount < 4) {
        return array();
    }

    $qCount = min(3, $poolCount);
    $step = max(1, (int)floor($poolCount / $qCount));
    $questions = array();

    for ($i = 0; $i < $qCount; $i++) {
        $targetIdx = ($i * $step) % $poolCount;
        $target = $pool[$targetIdx];
        $distractors = array();
        $seenLower = array(lowerSafe($target['english']) => true);

        for ($offset = 1; $offset < $poolCount && count($distractors) < 3; $offset++) {
            $candidate = $pool[($targetIdx + $offset) % $poolCount]['english'];
            $candLower = lowerSafe($candidate);
            if (!isset($seenLower[$candLower])) {
                $distractors[] = $candidate;
                $seenLower[$candLower] = true;
            }
        }

        $options = array_merge(array($target['english']), $distractors);
        $optCount = count($options);
        $shift = ($targetIdx + $i) % $optCount;
        $rotated = array_merge(array_slice($options, $shift), array_slice($options, 0, $shift));
        $correctIdx = array_search($target['english'], $rotated, true);

        $questions[] = array(
            'id' => $i + 1,
            'question' => 'Que signifie « ' . $target['french'] . ' » ?',
            'options' => $rotated,
            'correctAnswerIndex' => $correctIdx !== false ? $correctIdx : 0,
            'explanation' => '« ' . $target['french'] . ' » translates to "' . $target['english'] . '".',
        );
    }

    return $questions;
}

// ---------- Dispatch Routes ----------

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
$route = extractRoute();

// GET /api/library
if ($method === 'GET' && $route === '/library') {
    $videos = readLibrary();
    sendJson(200, array('videos' => $videos));
}

// POST /api/library/videos
if ($method === 'POST' && $route === '/library/videos') {
    $body = readJsonBody();
    $input = isset($body['videoId']) ? $body['videoId'] : (isset($body['url']) ? $body['url'] : null);
    $videoId = extractVideoId($input);
    if ($videoId === null) {
        sendJson(400, array('error' => 'Please provide a valid YouTube URL or 11-character video ID.'));
    }

    $videos = readLibrary();
    foreach ($videos as $existing) {
        if ($existing['id'] === $videoId) {
            sendJson(200, array('video' => $existing, 'videos' => $videos));
        }
    }

    $meta = fetchYoutubeOEmbed($videoId);
    if (isset($meta['error'])) {
        if ($meta['error'] === 'NOT_FOUND') {
            sendJson(404, array('error' => 'This YouTube video was not found or cannot be embedded.'));
        }
        sendJson(502, array('error' => 'Could not verify video metadata from YouTube.'));
    }

    $channel = $meta['channel'];
    $newVideo = array(
        'id' => $videoId,
        'title' => $meta['title'],
        'channel' => $channel,
        'duration' => '—',
        'level' => inferLevel($meta['title'], ''),
        'thumbnail' => $meta['thumbnail'],
        'description' => 'Saved from ' . $channel . '.',
        'tags' => array('YouTube', 'Français'),
        'hasCaptions' => true,
        'addedAt' => gmdate('Y-m-d\TH:i:s.000\Z'),
        'subtitles' => array(),
        'subtitleSource' => null,
        'subtitleLanguage' => null,
        'summary' => 'Saved from ' . $channel . '.',
    );

    array_unshift($videos, $newVideo);
    writeLibrary($videos);
    sendJson(201, array('video' => $newVideo, 'videos' => $videos));
}

// DELETE /api/library/videos/:videoId
if ($method === 'DELETE' && preg_match('#^/library/videos/([^/]+)$#', $route, $m)) {
    $videoId = extractVideoId(rawurldecode($m[1]));
    if ($videoId === null) {
        sendJson(400, array('error' => 'Invalid YouTube video ID.'));
    }

    $videos = readLibrary();
    $nextVideos = array();
    foreach ($videos as $v) {
        if ($v['id'] !== $videoId) {
            $nextVideos[] = $v;
        }
    }
    writeLibrary($nextVideos);
    sendJson(200, array('videos' => $nextVideos));
}

// PUT /api/library/videos/:videoId/subtitles
if ($method === 'PUT' && preg_match('#^/library/videos/([^/]+)/subtitles$#', $route, $m)) {
    $videoId = extractVideoId(rawurldecode($m[1]));
    if ($videoId === null) {
        sendJson(400, array('error' => 'Invalid YouTube video ID.'));
    }

    $body = readJsonBody();
    $subtitles = sanitizeSubtitles(isset($body['subtitles']) ? $body['subtitles'] : null);
    if (count($subtitles) === 0) {
        sendJson(400, array('error' => 'Subtitles list cannot be empty.'));
    }

    $rawSource = isset($body['subtitleSource']) ? $body['subtitleSource'] : (isset($body['source']) ? $body['source'] : 'imported');
    $source = ($rawSource === 'youtube-transcript') ? 'youtube-transcript' : 'imported';

    $rawLang = isset($body['subtitleLanguage']) ? $body['subtitleLanguage'] : (isset($body['language']) ? $body['language'] : 'fr');
    $language = is_string($rawLang) && trim($rawLang) !== '' ? substrSafe(trim($rawLang), 20) : 'fr';

    $rawSummary = isset($body['summary']) ? $body['summary'] : '';
    $summary = is_string($rawSummary) && trim($rawSummary) !== ''
        ? substrSafe(trim($rawSummary), 1000)
        : 'Saved ' . count($subtitles) . ' caption segments.';

    $videos = readLibrary();
    $idx = -1;
    foreach ($videos as $i => $v) {
        if ($v['id'] === $videoId) {
            $idx = $i;
            break;
        }
    }
    if ($idx === -1) {
        sendJson(404, array('error' => 'Video not found in your saved library.'));
    }

    $updated = $videos[$idx];
    $updated['subtitles'] = $subtitles;
    $updated['subtitleSource'] = $source;
    $updated['subtitleLanguage'] = $language;
    $updated['summary'] = $summary;
    $videos[$idx] = $updated;

    writeLibrary($videos);
    sendJson(200, array('video' => $updated, 'videos' => $videos));
}

// POST /api/library/import
if ($method === 'POST' && $route === '/library/import') {
    $body = readJsonBody();
    $rawList = null;
    if (isset($body['videos']) && is_array($body['videos'])) {
        $rawList = $body['videos'];
    } elseif (array_keys($body) === range(0, count($body) - 1) && count($body) > 0) {
        $rawList = $body;
    }

    if (!is_array($rawList) || count($rawList) === 0) {
        sendJson(400, array('error' => 'Provide a non-empty list of videos to import.'));
    }
    if (count($rawList) > 200) {
        sendJson(400, array('error' => 'Import limit is 200 videos per file.'));
    }

    $mode = (isset($body['mode']) && $body['mode'] === 'replace') ? 'replace' : 'merge';
    $allowedLevels = array('Débutant', 'Intermédiaire', 'Avancé', 'Tous niveaux');

    $deduped = array();
    $skippedCount = 0;

    foreach ($rawList as $entry) {
        if (!is_array($entry)) {
            $skippedCount++;
            continue;
        }
        $rawId = isset($entry['id']) ? $entry['id'] : (isset($entry['youtubeUrl']) ? $entry['youtubeUrl'] : (isset($entry['url']) ? $entry['url'] : null));
        $videoId = extractVideoId($rawId);
        if ($videoId === null) {
            $skippedCount++;
            continue;
        }

        $title = (isset($entry['title']) && is_string($entry['title']) && trim($entry['title']) !== '')
            ? substrSafe(trim($entry['title']), 200)
            : 'YouTube Video (' . $videoId . ')';
        $channel = (isset($entry['channel']) && is_string($entry['channel']) && trim($entry['channel']) !== '')
            ? substrSafe(trim($entry['channel']), 120)
            : 'YouTube Creator';
        $duration = (isset($entry['duration']) && is_string($entry['duration']) && trim($entry['duration']) !== '')
            ? substrSafe(trim($entry['duration']), 20)
            : '—';
        $level = (isset($entry['level']) && is_string($entry['level']) && in_array($entry['level'], $allowedLevels, true))
            ? $entry['level']
            : inferLevel($title, '');
        $thumbnail = (isset($entry['thumbnail']) && is_string($entry['thumbnail']) && strpos($entry['thumbnail'], 'https://') === 0)
            ? substrSafe(trim($entry['thumbnail']), 500)
            : 'https://i.ytimg.com/vi/' . $videoId . '/hqdefault.jpg';
        $description = (isset($entry['description']) && is_string($entry['description']) && trim($entry['description']) !== '')
            ? substrSafe(trim($entry['description']), 1000)
            : 'Saved from ' . $channel . '.';

        $tags = array();
        if (isset($entry['tags']) && is_array($entry['tags'])) {
            foreach ($entry['tags'] as $tag) {
                if (is_string($tag) && trim($tag) !== '') {
                    $tags[] = substrSafe(trim($tag), 40);
                    if (count($tags) >= 10) {
                        break;
                    }
                }
            }
        }
        if (count($tags) === 0) {
            $tags = array('YouTube', 'Français');
        }

        $subtitles = sanitizeSubtitles(isset($entry['subtitles']) ? $entry['subtitles'] : null);
        $rawSource = isset($entry['subtitleSource']) ? $entry['subtitleSource'] : (isset($entry['source']) ? $entry['source'] : 'imported');
        $subtitleSource = count($subtitles) > 0
            ? ($rawSource === 'youtube-transcript' ? 'youtube-transcript' : 'imported')
            : null;
        $rawLang = isset($entry['subtitleLanguage']) ? $entry['subtitleLanguage'] : (isset($entry['language']) ? $entry['language'] : 'fr');
        $subtitleLanguage = count($subtitles) > 0
            ? (is_string($rawLang) && trim($rawLang) !== '' ? substrSafe(trim($rawLang), 20) : 'fr')
            : null;
        $summary = (isset($entry['summary']) && is_string($entry['summary']) && trim($entry['summary']) !== '')
            ? substrSafe(trim($entry['summary']), 1000)
            : (count($subtitles) > 0 ? 'Imported ' . count($subtitles) . ' caption segments.' : $description);
        $addedAt = (isset($entry['addedAt']) && is_string($entry['addedAt']) && strtotime($entry['addedAt']) !== false)
            ? gmdate('Y-m-d\TH:i:s.000\Z', strtotime($entry['addedAt']))
            : gmdate('Y-m-d\TH:i:s.000\Z');

        $deduped[$videoId] = array(
            'id' => $videoId,
            'title' => $title,
            'channel' => $channel,
            'duration' => $duration,
            'level' => $level,
            'thumbnail' => $thumbnail,
            'description' => $description,
            'tags' => $tags,
            'hasCaptions' => isset($entry['hasCaptions']) ? (bool)$entry['hasCaptions'] : true,
            'addedAt' => $addedAt,
            'subtitles' => $subtitles,
            'subtitleSource' => $subtitleSource,
            'subtitleLanguage' => $subtitleLanguage,
            'summary' => $summary,
        );
    }

    if (count($deduped) === 0) {
        sendJson(400, array('error' => 'No valid YouTube videos were found in the import file.'));
    }

    $importedCount = 0;
    $updatedCount = 0;

    if ($mode === 'replace') {
        $nextVideos = array_values($deduped);
        $importedCount = count($nextVideos);
    } else {
        $existing = readLibrary();
        $existingById = array();
        foreach ($existing as $i => $v) {
            $existingById[$v['id']] = $i;
        }
        $nextVideos = $existing;
        $newlyAdded = array();

        foreach ($deduped as $vid => $incoming) {
            if (!isset($existingById[$vid])) {
                $newlyAdded[] = $incoming;
                $importedCount++;
            } else {
                $idx = $existingById[$vid];
                $prev = $nextVideos[$idx];
                $hasNewSubs = count($incoming['subtitles']) > 0;
                $nextVideos[$idx] = array_merge($prev, array(
                    'title' => $incoming['title'] !== '' ? $incoming['title'] : $prev['title'],
                    'channel' => $incoming['channel'] !== '' ? $incoming['channel'] : $prev['channel'],
                    'level' => $incoming['level'] !== '' ? $incoming['level'] : $prev['level'],
                    'thumbnail' => $incoming['thumbnail'] !== '' ? $incoming['thumbnail'] : $prev['thumbnail'],
                    'description' => $incoming['description'] !== '' ? $incoming['description'] : $prev['description'],
                    'subtitles' => $hasNewSubs ? $incoming['subtitles'] : (isset($prev['subtitles']) ? $prev['subtitles'] : array()),
                    'subtitleSource' => $hasNewSubs ? $incoming['subtitleSource'] : (isset($prev['subtitleSource']) ? $prev['subtitleSource'] : null),
                    'subtitleLanguage' => $hasNewSubs ? $incoming['subtitleLanguage'] : (isset($prev['subtitleLanguage']) ? $prev['subtitleLanguage'] : null),
                    'summary' => $hasNewSubs ? $incoming['summary'] : (isset($prev['summary']) ? $prev['summary'] : ''),
                ));
                $updatedCount++;
            }
        }
        $nextVideos = array_merge($newlyAdded, $nextVideos);
    }

    writeLibrary($nextVideos);
    sendJson(200, array(
        'importedCount' => $importedCount,
        'updatedCount' => $updatedCount,
        'skippedCount' => $skippedCount,
        'videos' => $nextVideos,
    ));
}

// GET /api/videos/meta
if ($method === 'GET' && $route === '/videos/meta') {
    $videoId = extractVideoId(isset($_GET['id']) ? $_GET['id'] : null);
    if ($videoId === null) {
        sendJson(400, array('error' => 'Invalid YouTube URL or 11-character video ID.'));
    }

    $meta = fetchYoutubeOEmbed($videoId);
    if (isset($meta['error'])) {
        if ($meta['error'] === 'NOT_FOUND') {
            sendJson(404, array('error' => 'This YouTube video was not found or cannot be embedded.'));
        }
        sendJson(502, array('error' => 'Could not verify video metadata from YouTube.'));
    }

    sendJson(200, array(
        'id' => $videoId,
        'title' => $meta['title'],
        'channel' => $meta['channel'],
        'duration' => '—',
        'level' => inferLevel($meta['title'], ''),
        'thumbnail' => $meta['thumbnail'],
        'description' => 'Loaded from YouTube (' . $meta['channel'] . ').',
        'tags' => array('YouTube', 'Français'),
        'hasCaptions' => true,
    ));
}

// POST /api/videos/subtitles (no AI fallback — fetches real YouTube caption tracks or reports block)
if ($method === 'POST' && $route === '/videos/subtitles') {
    $body = readJsonBody();
    $videoId = extractVideoId(isset($body['videoId']) ? $body['videoId'] : null);
    if ($videoId === null) {
        sendJson(400, array(
            'errorCode' => 'INVALID_ID',
            'error' => 'Invalid YouTube video ID. Expected an 11-character YouTube ID or valid YouTube URL.',
        ));
    }

    $playerPayload = json_encode(array(
        'context' => array(
            'client' => array(
                'clientName' => 'ANDROID',
                'clientVersion' => '20.10.38',
                'hl' => 'fr',
                'gl' => 'FR',
            ),
        ),
        'videoId' => $videoId,
    ));

    $resp = httpRequest(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        'POST',
        array(
            'Content-Type: application/json',
            'User-Agent: com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
        ),
        $playerPayload,
        6,
        2097152,
        false
    );

    if (!$resp['ok']) {
        sendJson(502, array(
            'errorCode' => 'NETWORK',
            'error' => 'Could not reach YouTube to check captions. You can still import a .json3, .srt, or .vtt file.',
        ));
    }

    $data = json_decode($resp['body'], true);
    $status = isset($data['playabilityStatus']['status']) ? (string)$data['playabilityStatus']['status'] : '';
    $reason = isset($data['playabilityStatus']['reason']) ? (string)$data['playabilityStatus']['reason'] : '';

    if ($status === 'LOGIN_REQUIRED' || preg_match('/bot|sign in|connectez-vous/i', $reason)) {
        sendJson(503, array(
            'errorCode' => 'BOT_BLOCKED',
            'error' => "YouTube is blocking automated caption extraction from this server IP (\"Sign in to confirm you're not a bot\"). The video itself still plays with French CC in the player, and you can import a .json3, .srt, or .vtt subtitle file.",
        ));
    }

    if ($status === 'ERROR' || $status === 'UNPLAYABLE') {
        sendJson(404, array(
            'errorCode' => 'UNAVAILABLE',
            'error' => $reason !== '' ? $reason : 'This YouTube video is unavailable or cannot be played.',
        ));
    }

    $tracks = isset($data['captions']['playerCaptionsTracklistRenderer']['captionTracks'])
        ? $data['captions']['playerCaptionsTracklistRenderer']['captionTracks']
        : array();

    if (!is_array($tracks) || count($tracks) === 0) {
        sendJson(422, array(
            'errorCode' => 'DISABLED',
            'error' => 'Subtitles are disabled or unavailable for this YouTube video.',
        ));
    }

    $availableLanguages = array();
    $chosenTrack = null;
    foreach ($tracks as $track) {
        if (!is_array($track) || empty($track['baseUrl'])) {
            continue;
        }
        $langCode = isset($track['languageCode']) ? (string)$track['languageCode'] : '';
        if ($langCode !== '') {
            $availableLanguages[] = $langCode;
        }
        if ($chosenTrack === null && ($langCode === 'fr' || preg_match('/^fr(-|_|$)/i', $langCode))) {
            $chosenTrack = $track;
        }
    }
    if ($chosenTrack === null) {
        $chosenTrack = $tracks[0];
    }

    $trackUrl = isset($chosenTrack['baseUrl']) ? (string)$chosenTrack['baseUrl'] : '';
    if (!isAllowedYoutubeTimedtextUrl($trackUrl)) {
        sendJson(422, array(
            'errorCode' => 'DISABLED',
            'error' => 'Could not retrieve a valid YouTube caption track URL. Please import a .json3, .srt, or .vtt file.',
        ));
    }

    if (strpos($trackUrl, 'fmt=') === false) {
        $trackUrl .= (strpos($trackUrl, '?') === false ? '?' : '&') . 'fmt=json3';
    }

    $capResp = httpRequest($trackUrl, 'GET', array('Accept: application/json, text/xml, */*'), null, 6, MAX_TIMEDTEXT_BYTES, false);
    if (!$capResp['ok'] || trim($capResp['body']) === '') {
        sendJson(422, array(
            'errorCode' => 'DISABLED',
            'error' => 'YouTube returned an empty caption track. Please import a .json3, .srt, or .vtt file.',
            'availableLanguages' => $availableLanguages,
        ));
    }

    $subtitles = parseYoutubeCaptionPayload($capResp['body']);
    if (count($subtitles) === 0) {
        sendJson(422, array(
            'errorCode' => 'DISABLED',
            'error' => 'No subtitle lines could be parsed from YouTube. Please import a .json3, .srt, or .vtt file.',
            'availableLanguages' => $availableLanguages,
        ));
    }

    $selectedLang = isset($chosenTrack['languageCode']) && is_string($chosenTrack['languageCode']) ? $chosenTrack['languageCode'] : 'fr';
    $summary = 'Loaded ' . count($subtitles) . ' caption segments via youtube-transcript (' . $selectedLang . '). Translate snippets on demand.';

    $videos = readLibrary();
    foreach ($videos as $i => $v) {
        if ($v['id'] === $videoId) {
            $videos[$i]['subtitles'] = $subtitles;
            $videos[$i]['subtitleSource'] = 'youtube-transcript';
            $videos[$i]['subtitleLanguage'] = $selectedLang;
            $videos[$i]['summary'] = $summary;
            writeLibrary($videos);
            break;
        }
    }

    sendJson(200, array(
        'subtitles' => $subtitles,
        'summary' => $summary,
        'source' => 'youtube-transcript',
        'language' => $selectedLang,
        'availableLanguages' => $availableLanguages,
    ));
}

// POST /api/videos/timedtext-url
if ($method === 'POST' && $route === '/videos/timedtext-url') {
    $body = readJsonBody();
    $rawUrl = isset($body['url']) && is_string($body['url']) ? trim($body['url']) : '';
    if ($rawUrl === '') {
        sendJson(400, array('error' => 'A YouTube timedtext URL is required.'));
    }

    if (!isAllowedYoutubeTimedtextUrl($rawUrl)) {
        sendJson(400, array('error' => 'Only HTTPS https://www.youtube.com/api/timedtext?... URLs are accepted.'));
    }

    $resp = httpRequest(
        $rawUrl,
        'GET',
        array(
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept: application/json, text/xml, */*',
        ),
        null,
        6,
        MAX_TIMEDTEXT_BYTES,
        false
    );

    if (!empty($resp['overflow'])) {
        sendJson(413, array('error' => 'Subtitle response exceeds 2 MB limit.'));
    }
    if (!$resp['ok']) {
        sendJson(502, array(
            'error' => 'YouTube returned HTTP ' . $resp['status'] . '. Signed timedtext URLs expire quickly—try toggling CC again or pasting the Response JSON3 directly.',
        ));
    }
    if (trim($resp['body']) === '') {
        sendJson(422, array(
            'error' => 'YouTube returned an empty response for that timedtext URL (likely expired or tied to your browser session). In DevTools, click the timedtext request → Response tab, copy the JSON3 text, and paste it here directly.',
        ));
    }

    sendJson(200, array('raw' => $resp['body']));
}

// POST /api/ai/translate (free public translation: Wikimedia MinT primary, MyMemory fallback)
if ($method === 'POST' && $route === '/ai/translate') {
    $body = readJsonBody();
    $lines = isset($body['lines']) ? $body['lines'] : null;
    if (!is_array($lines) || count($lines) === 0) {
        sendJson(400, array('error' => 'Expected a non-empty array of subtitle lines.'));
    }

    $result = translateLinesFree($lines);
    if (!$result['ok']) {
        sendJson(502, array('error' => $result['error']));
    }

    sendJson(200, array(
        'translations' => $result['translations'],
        'summary' => '',
        'provider' => $result['provider'],
    ));
}

// POST /api/ai/word-lookup (Wiktionary free dictionary following inflections to base lemma + translation fallback)
if ($method === 'POST' && $route === '/ai/word-lookup') {
    $body = readJsonBody();
    $word = isset($body['word']) && is_string($body['word']) ? substrSafe(trim($body['word']), 80) : '';
    $contextSentence = isset($body['contextSentence']) && is_string($body['contextSentence'])
        ? substrSafe(trim($body['contextSentence']), MAX_LINE_LENGTH)
        : '';
    if ($word === '') {
        sendJson(400, array('error' => 'A French word is required.'));
    }

    $normalized = preg_replace('/^[^\p{L}\p{N}\'’-]+|[^\p{L}\p{N}\'’-]+$/u', '', $word);
    if (!is_string($normalized) || $normalized === '') {
        $normalized = $word;
    }

    $resolved = resolveWiktionaryWithLemma($normalized);
    $entry = $resolved['entry'];
    $resolvedTerm = $resolved['resolvedTerm'];
    $originalLookupTerm = $resolved['originalLookupTerm'];
    $formNotes = $resolved['formNotes'];

    $ipa = fetchFrenchWiktionaryIpa($originalLookupTerm);
    if ($ipa === '' && lowerSafe($resolvedTerm) !== lowerSafe($originalLookupTerm)) {
        $ipa = fetchFrenchWiktionaryIpa($resolvedTerm);
    }

    if ($entry !== null && !$entry['isFormOf']) {
        $exampleSentence = $entry['exampleSentence'];
        if ($exampleSentence === '' && $contextSentence !== '') {
            $ctxTrans = translateSingleLineFree($contextSentence);
            $exampleSentence = ($ctxTrans['ok'] && $ctxTrans['translation'] !== '')
                ? ($contextSentence . ' — ' . $ctxTrans['translation'])
                : $contextSentence;
        }
        $nuance = count($formNotes) > 0
            ? (implode(' → ', $formNotes) . '. Source: Wiktionary.')
            : 'Source: Wiktionary (free dictionary).';

        sendJson(200, array(
            'word' => $normalized,
            'lemma' => lowerSafe($resolvedTerm),
            'ipa' => $ipa,
            'partOfSpeech' => $entry['partOfSpeech'],
            'definition' => $entry['definition'],
            'exampleSentence' => $exampleSentence,
            'nuance' => $nuance,
        ));
    }

    $termToTranslate = $resolvedTerm !== '' ? $resolvedTerm : $normalized;
    $wordTrans = translateSingleLineFree($termToTranslate);
    if (!$wordTrans['ok']) {
        sendJson(502, array('error' => $wordTrans['error']));
    }

    $exampleSentence = '';
    if ($contextSentence !== '') {
        $ctxTrans = translateSingleLineFree($contextSentence);
        $exampleSentence = ($ctxTrans['ok'] && $ctxTrans['translation'] !== '')
            ? ($contextSentence . ' — ' . $ctxTrans['translation'])
            : $contextSentence;
    }

    $nuance = count($formNotes) > 0
        ? (implode(' → ', $formNotes) . '. Definition translated via ' . $wordTrans['provider'] . '.')
        : ('Translated via ' . $wordTrans['provider'] . ' (no exact Wiktionary entry found for this form).');

    sendJson(200, array(
        'word' => $normalized,
        'lemma' => lowerSafe($termToTranslate),
        'ipa' => $ipa,
        'partOfSpeech' => ($entry !== null && isset($entry['partOfSpeech'])) ? $entry['partOfSpeech'] : 'Term',
        'definition' => $wordTrans['translation'] !== '' ? $wordTrans['translation'] : $termToTranslate,
        'exampleSentence' => $exampleSentence,
        'nuance' => $nuance,
    ));
}

// POST /api/ai/quiz (built directly from translated subtitle lines)
if ($method === 'POST' && $route === '/ai/quiz') {
    $body = readJsonBody();
    $rawSubtitles = (isset($body['subtitles']) && is_array($body['subtitles'])) ? $body['subtitles'] : array();
    $quiz = buildQuizFromSubtitles(array_slice($rawSubtitles, 0, 500));
    if (count($quiz) === 0) {
        sendJson(400, array('error' => 'Translate at least 4 subtitle lines first to build a comprehension quiz.'));
    }
    sendJson(200, $quiz);
}

sendJson(404, array('error' => 'API route not found.'));
