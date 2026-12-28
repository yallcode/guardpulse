<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const LANGS = ['en', 'nl'];
$LANG = 'en';

$STR = [
    'en' => [
        'err.method' => 'Use POST.',
        'err.rate-limited' => 'Too many requests. Retry in {s}s.',
        'err.rate-store-unavailable' => 'Rate limiter unavailable. Try again later.',
        'err.content-type' => 'Content-Type must be application/json.',
        'err.bad-json' => 'Request body is not valid JSON.',
        'err.unknown-action' => 'Unknown action.',
        'err.catalog-unreadable' => 'The catalog could not be read.',
        'err.catalog-invalid' => 'Catalog entry {id} is invalid.',
        'err.empty-cart' => 'Your cart is empty.',
        'err.too-many-lines' => 'Too many cart lines (max 20).',
        'err.unknown-product' => 'Unknown product: {id}.',
        'err.bad-qty' => 'Quantity for {id} must be 1 to 99.',
        'err.insufficient-stock' => '{id}: only {available} in stock.',
        'err.bad-customer' => 'Please check the {field} field.',
        'field.customer' => 'customer',
        'field.name' => 'name',
        'field.email' => 'email',
        'field.address' => 'address',
        'mail.subject' => 'Order {id} confirmed (demo)',
        'mail.banner' => 'DEMO ORDER - not a real transaction',
        'mail.hi' => 'Hi {name},',
        'mail.placed' => 'Order {id} was placed on {date}.',
        'mail.col.qty' => 'QTY',
        'mail.col.item' => 'ITEM [SKU]',
        'mail.col.line' => 'LINE',
        'mail.subtotal' => 'Subtotal',
        'mail.ship.flat' => 'Shipping (flat rate)',
        'mail.ship.free' => 'Shipping (free over {price})',
        'mail.total' => 'Total',
        'mail.shipto' => 'Ship to: {address}',
        'mail.dispatch' => 'Est. dispatch: {date} (sample)',
        'mail.footer' => 'Nothing was charged, shipped or sent.',
    ],
    'nl' => [
        'err.method' => 'Gebruik POST.',
        'err.rate-limited' => 'Te veel verzoeken. Probeer het over {s}s opnieuw.',
        'err.rate-store-unavailable' => 'Snelheidsbegrenzer niet beschikbaar. Probeer het later opnieuw.',
        'err.content-type' => 'Content-Type moet application/json zijn.',
        'err.bad-json' => 'De aanvraag bevat geen geldige JSON.',
        'err.unknown-action' => 'Onbekende actie.',
        'err.catalog-unreadable' => 'De catalogus kon niet worden gelezen.',
        'err.catalog-invalid' => 'Catalogusitem {id} is ongeldig.',
        'err.empty-cart' => 'Je winkelmand is leeg.',
        'err.too-many-lines' => 'Te veel regels in de winkelmand (max 20).',
        'err.unknown-product' => 'Onbekend product: {id}.',
        'err.bad-qty' => 'Aantal voor {id} moet 1 tot 99 zijn.',
        'err.insufficient-stock' => '{id}: nog maar {available} op voorraad.',
        'err.bad-customer' => 'Controleer het veld {field}.',
        'field.customer' => 'klant',
        'field.name' => 'naam',
        'field.email' => 'e-mail',
        'field.address' => 'adres',
        'mail.subject' => 'Bestelling {id} bevestigd (demo)',
        'mail.banner' => 'DEMOBESTELLING - geen echte transactie',
        'mail.hi' => 'Hallo {name},',
        'mail.placed' => 'Bestelling {id} is geplaatst op {date}.',
        'mail.col.qty' => 'AANT',
        'mail.col.item' => 'ARTIKEL [SKU]',
        'mail.col.line' => 'BEDRAG',
        'mail.subtotal' => 'Subtotaal',
        'mail.ship.flat' => 'Verzending (vast tarief)',
        'mail.ship.free' => 'Verzending (gratis vanaf {price})',
        'mail.total' => 'Totaal',
        'mail.shipto' => 'Verzenden naar: {address}',
        'mail.dispatch' => 'Verwachte verzending: {date} (voorbeeld)',
        'mail.footer' => 'Er is niets afgerekend, verzonden of gemaild.',
    ],
];

// unknown or missing lang falls back to en; the reply says which one was used
function pickLang($v) {
    global $LANG;
    $LANG = is_string($v) && in_array($v, LANGS, true) ? $v : 'en';
}

function tr($key, $vars = []) {
    global $STR, $LANG;
    $s = $STR[$LANG][$key] ?? $STR['en'][$key] ?? $key;
    foreach ($vars as $k => $v) $s = str_replace('{' . $k . '}', (string)$v, $s);
    return $s;
}

function out($code, $body, $headers = []) {
    http_response_code($code);
    foreach ($headers as $h) header($h);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail($code, $error, $extra = []) {
    $vars = $extra;
    if (isset($extra['field'])) $vars['field'] = tr('field.' . $extra['field']);
    out($code, ['ok' => false, 'error' => $error, 'message' => tr('err.' . $error, $vars)] + $extra);
}

function money($cents, $cur) {
    global $LANG;
    $n = sprintf('%d.%02d', intdiv($cents, 100), $cents % 100);
    return ($LANG === 'nl' ? str_replace('.', ',', $n) : $n) . ' ' . $cur;
}

function ledger($label, $cents, $cur) {
    return str_pad($label, 54) . str_pad(money($cents, $cur), 12, ' ', STR_PAD_LEFT) . "\n";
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
        out(429, [
            'ok' => false,
            'error' => 'rate-limited',
            'message' => tr('err.rate-limited', ['s' => $wait]),
            'retryAfterMs' => $wait * 1000,
        ], ['Retry-After: ' . $wait]);
    }
    $hits[] = $now;
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, implode(',', $hits));
    fclose($fh);
}

function localized($nodes) {
    $out = [];
    foreach ($nodes as $n) {
        $l = (string)$n['lang'];
        $l = $l === '' ? 'en' : $l;
        if (in_array($l, LANGS, true)) $out[$l] = trim((string)$n);
    }
    return $out;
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
        $sku = trim((string)$p->sku);
        $status = trim((string)$p->status);
        $stock = trim((string)$p->stock);
        $title = localized($p->title);
        if ($id === '' || isset($items[$id]) || $sku === '' || ($title['en'] ?? '') === '' || !is_numeric((string)$p->price) || !ctype_digit($stock)
            || !in_array($status, ['in_stock', 'low_stock', 'restock'], true)) {
            fail(500, 'catalog-invalid', ['id' => $id]);
        }
        $items[$id] = [
            'sku' => $sku,
            'title' => $title,
            'cents' => (int)round((float)$p->price * 100),
            // restock means not purchasable, whatever the stock count says
            'stock' => $status === 'restock' ? 0 : (int)$stock,
        ];
    }
    return [$items, $shop];
}

// client sends ids and qty only; any price it adds is ignored
function priceCart($raw, $items) {
    global $LANG;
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
        $lines[] = [
            'id' => $id,
            'sku' => $it['sku'],
            'title' => $it['title'][$LANG] ?? $it['title']['en'],
            'qty' => $qty,
            'unitCents' => $it['cents'],
            'lineCents' => $line,
        ];
        $sub += $line;
    }
    return [$lines, $sub];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    pickLang($_GET['lang'] ?? null);
    out(405, ['ok' => false, 'error' => 'method', 'message' => tr('err.method')], ['Allow: POST']);
}

// body is read before the limiter so even a 429 can answer in the caller's language
$req = json_decode((string)file_get_contents('php://input', false, null, 0, 16384), true);
pickLang(is_array($req) ? ($req['lang'] ?? null) : ($_GET['lang'] ?? null));

// REMOTE_ADDR only; forwarded headers are client-controlled
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
throttle("any|$ip", 20, 10);

// json content-type forces a CORS preflight on cross-site posts
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) fail(415, 'content-type');
if (!is_array($req)) fail(400, 'bad-json');

$action = $req['action'] ?? '';
if (!in_array($action, ['quote', 'checkout'], true)) fail(400, 'unknown-action');
if ($action === 'checkout') throttle("co|$ip", 3, 60);

[$items, $shop] = catalog();
[$lines, $sub] = priceCart($req['cart'] ?? null, $items);
$shipRule = $sub >= $shop['freeOver'] ? 'free' : 'flat';
$ship = $shipRule === 'free' ? 0 : $shop['shipFlat'];
$cur = $shop['currency'];
$totals = ['subtotalCents' => $sub, 'shippingCents' => $ship, 'totalCents' => $sub + $ship, 'currency' => $cur, 'shipRule' => $shipRule];

if ($action === 'quote') out(200, ['ok' => true, 'lang' => $LANG, 'lines' => $lines] + $totals);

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

$now = time();
$created = gmdate('Y-m-d\TH:i:s\Z', $now);
$dispatch = gmdate('Y-m-d', strtotime('+2 weekdays', $now)); // sample date, nothing ships
$id = 'ORD-' . gmdate('ymd', $now) . '-' . strtoupper(bin2hex(random_bytes(3)));

$body = tr('mail.banner') . "\n\n" . tr('mail.hi', ['name' => $cust['name']]) . "\n\n"
      . tr('mail.placed', ['id' => $id, 'date' => $created]) . "\n\n"
      . str_pad(tr('mail.col.qty'), 4) . '  ' . str_pad(tr('mail.col.item'), 46) . '  ' . str_pad(tr('mail.col.line'), 12, ' ', STR_PAD_LEFT) . "\n";
foreach ($lines as $l) {
    // long titles are cut, the sku always stays visible
    $tail = " [{$l['sku']}]";
    $head = strlen($l['title'] . $tail) > 46 ? substr($l['title'], 0, 43 - strlen($tail)) . '...' : $l['title'];
    $body .= sprintf("%4d  %s  %s\n", $l['qty'], str_pad($head . $tail, 46), str_pad(money($l['lineCents'], $cur), 12, ' ', STR_PAD_LEFT));
}
$body .= str_repeat('-', 66) . "\n"
       . ledger(tr('mail.subtotal'), $sub, $cur)
       . ledger($shipRule === 'free' ? tr('mail.ship.free', ['price' => money($shop['freeOver'], $cur)]) : tr('mail.ship.flat'), $ship, $cur)
       . ledger(tr('mail.total'), $sub + $ship, $cur)
       . "\n" . tr('mail.shipto', ['address' => $cust['address']])
       . "\n" . tr('mail.dispatch', ['date' => $dispatch])
       . "\n\n" . tr('mail.footer') . "\n";

$mail = [
    'from' => 'Shop Demo <orders@shop.example.invalid>',
    'to' => "{$cust['name']} <$email>",
    'date' => gmdate(DATE_RFC2822, $now),
    'subject' => tr('mail.subject', ['id' => $id]),
    'messageId' => "<$id@shop.example.invalid>",
    'body' => $body,
];

// log keeps a masked address and no street address
$masked = substr($email, 0, 1) . '***' . substr($email, strrpos($email, '@'));
$logged = @file_put_contents(
    sys_get_temp_dir() . '/shop-mail.log',
    json_encode(['t' => $created, 'order' => $id, 'to' => $masked, 'totalCents' => $sub + $ship]) . "\n",
    FILE_APPEND | LOCK_EX
) !== false;

out(200, [
    'ok' => true,
    'lang' => $LANG,
    'order' => ['id' => $id, 'createdAt' => $created, 'estDispatch' => $dispatch, 'demo' => true, 'lines' => $lines] + $totals,
    'email' => $mail,
    'logged' => $logged,
]);
