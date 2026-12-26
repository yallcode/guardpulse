<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function out($code, $body, $headers = []) {
    http_response_code($code);
    foreach ($headers as $h) header($h);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail($code, $error, $extra = []) {
    out($code, ['ok' => false, 'error' => $error] + $extra);
}

function money($cents, $cur) {
    return sprintf('%d.%02d %s', intdiv($cents, 100), $cents % 100, $cur);
}

function throttle($key, $max, $window) {
    $fh = fopen(sys_get_temp_dir() . '/shop-rl-' . md5($key), 'c+');
    if (!$fh) fail(503, 'rate-store-unavailable'); // fail closed: no counter, no checkout
    flock($fh, LOCK_EX);
    $now = microtime(true);
    $hits = array_values(array_filter(
        array_map('floatval', explode(',', stream_get_contents($fh))),
        fn($t) => $now - $t < $window
    ));
    if (count($hits) >= $max) {
        fclose($fh);
        $wait = (int)ceil($window - ($now - min($hits)));
        out(429, ['ok' => false, 'error' => 'rate-limited', 'retryAfterMs' => $wait * 1000], ['Retry-After: ' . $wait]);
    }
    $hits[] = $now;
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, implode(',', $hits));
    fclose($fh);
}

function catalog() {
    $xml = @simplexml_load_file(__DIR__ . '/products.xml');
    if (!$xml) fail(500, 'catalog-unreadable');
    $shop = [
        'currency' => (string)$xml['currency'],
        'shipFlat' => (int)round((float)$xml['shipFlat'] * 100),
        'freeOver' => isset($xml['freeOver']) ? (int)round((float)$xml['freeOver'] * 100) : PHP_INT_MAX,
    ];
    $items = [];
    foreach ($xml->product as $p) {
        $id = (string)$p['id'];
        $stock = trim((string)$p->stock);
        if ($id === '' || !is_numeric((string)$p->price) || !ctype_digit($stock)) fail(500, 'catalog-invalid', ['id' => $id]);
        $items[$id] = [
            'title' => trim((string)$p->title),
            'cents' => (int)round((float)$p->price * 100),
            'stock' => (int)$stock,
        ];
    }
    return [$items, $shop];
}

// client sends ids and qty only; any price it adds is ignored
function priceCart($raw, $items) {
    if (!is_array($raw) || !$raw) fail(400, 'empty-cart');
    if (count($raw) > 20) fail(400, 'too-many-lines');
    $want = [];
    foreach ($raw as $l) {
        $id = is_array($l) ? ($l['id'] ?? null) : null;
        $qty = is_array($l) ? ($l['qty'] ?? null) : null;
        if (!is_string($id) || !isset($items[$id])) fail(400, 'unknown-product', ['id' => is_string($id) ? substr($id, 0, 32) : null]);
        if (!is_int($qty) || $qty < 1 || $qty > 99) fail(400, 'bad-qty', ['id' => $id]);
        $want[$id] = ($want[$id] ?? 0) + $qty;
    }
    $lines = [];
    $sub = 0;
    foreach ($want as $id => $qty) {
        $it = $items[$id];
        if ($qty > $it['stock']) fail(409, 'insufficient-stock', ['id' => $id, 'available' => $it['stock']]);
        $line = $qty * $it['cents'];
        $lines[] = ['id' => $id, 'title' => $it['title'], 'qty' => $qty, 'unitCents' => $it['cents'], 'lineCents' => $line];
        $sub += $line;
    }
    return [$lines, $sub];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') out(405, ['ok' => false, 'error' => 'method'], ['Allow: POST']);

// REMOTE_ADDR only; forwarded headers are client-controlled
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
throttle("any|$ip", 20, 10);

// json content-type forces a CORS preflight on cross-site posts
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) fail(415, 'content-type');
$req = json_decode((string)file_get_contents('php://input', false, null, 0, 16384), true);
if (!is_array($req)) fail(400, 'bad-json');

$action = $req['action'] ?? '';
if (!in_array($action, ['quote', 'checkout'], true)) fail(400, 'unknown-action');
if ($action === 'checkout') throttle("co|$ip", 3, 60);

[$items, $shop] = catalog();
[$lines, $sub] = priceCart($req['cart'] ?? null, $items);
$ship = $sub >= $shop['freeOver'] ? 0 : $shop['shipFlat'];
$cur = $shop['currency'];
$totals = ['subtotalCents' => $sub, 'shippingCents' => $ship, 'totalCents' => $sub + $ship, 'currency' => $cur];

if ($action === 'quote') out(200, ['ok' => true, 'lines' => $lines] + $totals);

$c = $req['customer'] ?? null;
if (!is_array($c)) fail(400, 'bad-customer', ['field' => 'customer']);
$cust = [];
foreach ([['name', 2, 80], ['address', 5, 200]] as [$f, $min, $max]) {
    $v = is_string($c[$f] ?? null) ? trim($c[$f]) : '';
    if (strlen($v) < $min || strlen($v) > $max || preg_match('/[\x00-\x1f\x7f]/', $v)) fail(400, 'bad-customer', ['field' => $f]);
    $cust[$f] = $v;
}
$email = is_string($c['email'] ?? null) ? trim($c['email']) : '';
if (strlen($email) > 120 || !filter_var($email, FILTER_VALIDATE_EMAIL)) fail(400, 'bad-customer', ['field' => 'email']);

$id = 'ORD-' . date('ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
$body = "Hi {$cust['name']},\n\nOrder $id is confirmed (demo).\n\n";
foreach ($lines as $l) $body .= sprintf("%2d x %s   %s\n", $l['qty'], $l['title'], money($l['lineCents'], $cur));
$body .= "\nSubtotal  " . money($sub, $cur) . "\nShipping  " . money($ship, $cur)
       . "\nTotal     " . money($sub + $ship, $cur)
       . "\n\nShip to: {$cust['address']}\n\nDemo only: nothing was charged, shipped or sent.\n";

// log keeps a masked address and no street address
$masked = substr($email, 0, 1) . '***' . substr($email, strrpos($email, '@'));
$logged = @file_put_contents(
    sys_get_temp_dir() . '/shop-mail.log',
    json_encode(['t' => date('c'), 'order' => $id, 'to' => $masked, 'totalCents' => $sub + $ship]) . "\n",
    FILE_APPEND | LOCK_EX
) !== false;

out(200, [
    'ok' => true,
    'order' => ['id' => $id, 'lines' => $lines] + $totals,
    'email' => ['to' => "{$cust['name']} <$email>", 'subject' => "Order $id confirmed (demo)", 'body' => $body],
    'logged' => $logged,
]);
