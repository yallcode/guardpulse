<?php
header('Content-Type: application/xhtml+xml; charset=utf-8');
header("Content-Security-Policy: default-src 'self'");
header('X-Content-Type-Options: nosniff');
echo '<?xml version="1.0" encoding="utf-8"?>' . "\n";
?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>shop</title>
  <link rel="stylesheet" href="style.css"/>
  <script src="logic.js"></script>
  <script src="main.js"></script>
</head>
<body>
  <main id="app"></main>
</body>
</html>
