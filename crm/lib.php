<?php
// CRM visience.ro — baza de date, autentificare, ajutoare.

header_remove('X-Powered-By');

// se foloseste doar din celelalte fisiere, nu se deschide direct
if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
  http_response_code(404);
  exit;
}

const STARI = [
  'fals'      => 'Număr fals / bot',
  'nou'       => 'Nou',
  'contactat' => 'Contactat',
  'oferta'    => 'Ofertă trimisă',
  'negociere' => 'În negociere',
  'castigat'  => 'Câștigat',
  'live'      => 'Live',
  'pierdut'   => 'Pierdut',
];

// „Live” e tot un client câștigat, doar că site-ul e deja online
const STARI_CASTIGATE = "('castigat','live')";
// numerele false si boții nu intră în totaluri, rate și analize
const FARA_FALSE = "stare <> 'fals'";

/**
 * Directorul cu datele. Prima alegere e in afara webroot-ului, ca sa nu fie
 * accesibil din browser. Daca gazduirea nu permite, cade pe un director
 * protejat in httpdocs — oricum e in afara repo-ului, deci deploy-ul nu il atinge.
 */
function dir_date(): string {
  static $dir = null;
  if ($dir !== null) return $dir;

  $variante = [
    dirname(dirname(__DIR__)) . DIRECTORY_SEPARATOR . 'visience-date',
    dirname(__DIR__) . DIRECTORY_SEPARATOR . 'date-crm',
  ];
  foreach ($variante as $d) {
    if (!is_dir($d)) @mkdir($d, 0750, true);
    if (is_dir($d) && is_writable($d)) {
      // daca a ajuns in httpdocs, il inchidem din .htaccess
      if (strpos($d, 'date-crm') !== false && !file_exists($d . '/.htaccess')) {
        @file_put_contents($d . '/.htaccess', "Require all denied\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
      }
      return $dir = $d;
    }
  }
  throw new RuntimeException('Nu pot crea directorul de date. Verifică permisiunile.');
}

function db(): PDO {
  static $pdo = null;
  if ($pdo !== null) return $pdo;

  if (!extension_loaded('pdo_sqlite')) {
    throw new RuntimeException('Extensia pdo_sqlite nu este activă pe server.');
  }
  $pdo = new PDO('sqlite:' . dir_date() . DIRECTORY_SEPARATOR . 'crm.sqlite');
  $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
  $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
  $pdo->exec('PRAGMA journal_mode = WAL');

  $pdo->exec("CREATE TABLE IF NOT EXISTS leaduri (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creat TEXT NOT NULL,
    actualizat TEXT NOT NULL,
    nume TEXT DEFAULT '',
    email TEXT DEFAULT '',
    telefon TEXT DEFAULT '',
    detalii TEXT DEFAULT '',
    cand TEXT DEFAULT '',
    oras TEXT DEFAULT '',
    pagina TEXT DEFAULT '',
    intrare TEXT DEFAULT '',
    buton TEXT DEFAULT '',
    sursa TEXT DEFAULT '',
    mediu TEXT DEFAULT '',
    campanie TEXT DEFAULT '',
    referinta TEXT DEFAULT '',
    dispozitiv TEXT DEFAULT '',
    vizite INTEGER DEFAULT 1,
    stare TEXT NOT NULL DEFAULT 'nou',
    valoare REAL DEFAULT 0,
    note TEXT DEFAULT '',
    sters TEXT DEFAULT NULL
  )");
  $pdo->exec("CREATE TABLE IF NOT EXISTS istoric (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL,
    cand TEXT NOT NULL,
    text TEXT NOT NULL
  )");
  $pdo->exec("CREATE TABLE IF NOT EXISTS setari (
    cheie TEXT PRIMARY KEY,
    valoare TEXT NOT NULL
  )");
  // pasii prin formular, fara date personale — doar un id anonim de sesiune
  $pdo->exec("CREATE TABLE IF NOT EXISTS evenimente (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creat TEXT NOT NULL,
    sesiune TEXT NOT NULL,
    pas INTEGER NOT NULL,
    camp TEXT DEFAULT '',
    sursa TEXT DEFAULT ''
  )");
  $pdo->exec("CREATE TABLE IF NOT EXISTS pareri (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creat TEXT NOT NULL,
    pagina TEXT NOT NULL,
    nota TEXT NOT NULL,
    comentariu TEXT DEFAULT ''
  )");
  // vizitele pe site, anonime: fara cookie, doar o amprenta zilnica de vizitator
  $pdo->exec("CREATE TABLE IF NOT EXISTS vizite (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creat TEXT NOT NULL,
    pagina TEXT NOT NULL,
    vizitator TEXT NOT NULL,
    dispozitiv TEXT DEFAULT '',
    sursa TEXT DEFAULT '',
    campanie TEXT DEFAULT ''
  )");
  // apasarile pe telefon si WhatsApp — lead-urile care nu trec prin formular
  $pdo->exec("CREATE TABLE IF NOT EXISTS apeluri (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creat TEXT NOT NULL,
    fel TEXT NOT NULL,
    pagina TEXT NOT NULL,
    vizitator TEXT NOT NULL,
    sursa TEXT DEFAULT ''
  )");
  // baze create inainte de coloanele noi — inainte de indecsi, ca sa existe coloanele
  $are = [];
  foreach ($pdo->query("PRAGMA table_info(leaduri)") as $c) $are[$c['name']] = true;
  foreach (['nume' => "''", 'oras' => "''", 'sters' => 'NULL'] as $col => $imp) {
    if (!isset($are[$col])) $pdo->exec("ALTER TABLE leaduri ADD COLUMN $col TEXT DEFAULT $imp");
  }

  // incercari pe adresa IP (ca hash): intrarea in CRM si trimiterile catre track.php
  $pdo->exec("CREATE TABLE IF NOT EXISTS incercari (
    cheie TEXT PRIMARY KEY,
    n INTEGER NOT NULL DEFAULT 0,
    de_la INTEGER NOT NULL,
    blocat_pana INTEGER NOT NULL DEFAULT 0
  )");

  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_stare ON leaduri(stare)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_creat ON leaduri(creat)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_sters ON leaduri(sters)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_ev_ses ON evenimente(sesiune)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_viz_creat ON vizite(creat)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_viz_pagina ON vizite(pagina)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_viz_vizitator ON vizite(vizitator)");
  $pdo->exec("CREATE INDEX IF NOT EXISTS idx_ap_creat ON apeluri(creat)");
  return $pdo;
}

/** Pasii formularului — folositi si de scriptul din site, si de statistici. */
const PASI_FORMULAR = [1 => 'A văzut formularul', 2 => 'A început să completeze', 3 => 'A trimis'];

const CAMPURI_FORMULAR = [
  2 => [
    'telefon' => 'Telefon',
    'email'   => 'Email',
    'detalii' => 'Detalii proiect',
    'cand'    => 'Când poate fi sunat',
  ],
];

/** Desparte "Portofoliu · footer" in pagina si loc. */
function desparte_buton(?string $b): array {
  $b = trim((string)$b);
  if ($b === '') return ['pagina' => '', 'loc' => ''];
  $p = explode(' · ', $b, 2);
  return ['pagina' => $p[0], 'loc' => $p[1] ?? ''];
}

/** Numar de WhatsApp din telefon romanesc: 0771... -> 40771... */
function numar_wa(string $tel): string {
  $n = preg_replace('/\D+/', '', $tel);
  if ($n === '') return '';
  if (strpos($n, '0') === 0) $n = '4' . $n;
  return $n;
}

function setare(string $cheie, ?string $valoare = null) {
  if ($valoare === null) {
    $s = db()->prepare('SELECT valoare FROM setari WHERE cheie = ?');
    $s->execute([$cheie]);
    $r = $s->fetch();
    return $r ? $r['valoare'] : null;
  }
  $s = db()->prepare('INSERT INTO setari (cheie, valoare) VALUES (?, ?)
                      ON CONFLICT(cheie) DO UPDATE SET valoare = excluded.valoare');
  $s->execute([$cheie, $valoare]);
  return $valoare;
}

function jurnal(int $lead_id, string $text): void {
  $s = db()->prepare('INSERT INTO istoric (lead_id, cand, text) VALUES (?, ?, ?)');
  $s->execute([$lead_id, date('Y-m-d H:i:s'), $text]);
}

/** Salveaza un lead venit din formular. Returneaza id-ul sau 0 la eroare. */
function salveaza_lead(array $d): int {
  $acum = date('Y-m-d H:i:s');
  $s = db()->prepare('INSERT INTO leaduri
    (creat, actualizat, email, telefon, detalii, cand, pagina, intrare, buton,
     sursa, mediu, campanie, referinta, dispozitiv, vizite)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  $s->execute([
    $acum, $acum,
    $d['email'] ?? '', $d['telefon'] ?? '', $d['detalii'] ?? '', $d['cand'] ?? '',
    $d['pagina'] ?? '', $d['intrare'] ?? '', $d['buton'] ?? '',
    $d['sursa'] ?? '', $d['mediu'] ?? '', $d['campanie'] ?? '',
    $d['referinta'] ?? '', $d['dispozitiv'] ?? '', (int)($d['vizite'] ?? 1),
  ]);
  $id = (int)db()->lastInsertId();
  jurnal($id, 'Lead primit din formular.');
  return $id;
}

/* ---------- adresa vizitatorului, roboti, limite ---------- */

/** Adresa e a unui server Cloudflare? */
function e_cloudflare(string $ip): bool {
  $n = ip2long($ip);
  if ($n === false) return false;
  foreach (['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
            '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
            '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
            '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22'] as $r) {
    [$baza, $biti] = explode('/', $r);
    $masca = -1 << (32 - (int)$biti);
    if ((ip2long($baza) & $masca) === ($n & $masca)) return true;
  }
  return false;
}

/**
 * IP-ul real al vizitatorului. Antetul CF-Connecting-IP se crede doar cand cererea
 * vine de la Cloudflare sau de la proxy-ul local; altfel oricine l-ar putea inventa
 * ca sa treaca de limite. Gol daca nu se poate afla.
 */
function ip_vizitator(): string {
  $direct = (string)($_SERVER['REMOTE_ADDR'] ?? '');
  $cf = trim((string)($_SERVER['HTTP_CF_CONNECTING_IP'] ?? ''));
  if (filter_var($cf, FILTER_VALIDATE_IP) === false) $cf = '';
  // unele servere trec cererea prin ele insele: atunci adresa directa e chiar a serverului
  if ($direct === (string)($_SERVER['SERVER_ADDR'] ?? '')) return $cf;
  $public = filter_var($direct, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
  return (!$public || e_cloudflare($direct)) ? $cf : $direct;
}

/** IPv6 se numara pe /64: un singur abonat are la dispozitie toata reteaua. */
function cheie_ip(string $scop): string {
  $ip = ip_vizitator();
  $b = $ip !== '' ? @inet_pton($ip) : false;
  if ($b !== false && strlen($b) === 16) $ip = bin2hex(substr($b, 0, 8));
  return $scop . '|' . substr(hash('sha256', $scop . '|' . $ip), 0, 32);
}

/** Roboti care se prezinta singuri: motoare de cautare, roboti AI, unelte. */
function e_robot(): bool {
  $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
  if (strlen($ua) < 20) return true;
  return (bool)preg_match(
    '/(?<!cu)bot\b|crawl|spider|slurp|headless|phantomjs|lighthouse|pagespeed|gtmetrix|pingdom|uptime'
    . '|facebookexternalhit|facebookcatalog|meta-external|meta-webindexer|googleother|google-inspection'
    . '|google-read-aloud|mediapartners|bingpreview|chatgpt-user|claude-user|perplexity-user|mistralai'
    . '|python|curl\/|wget|go-http|okhttp|axios|node-fetch|puppeteer|playwright|selenium|scrapy|httpx|java\//i',
    $ua);
}

/** Numara o cerere si spune daca s-a trecut de $max in fereastra de $secunde. */
function peste_limita(string $scop, int $max, int $secunde): bool {
  $acum = time();
  $s = db()->prepare('INSERT INTO incercari (cheie, n, de_la) VALUES (:c, 1, :t)
    ON CONFLICT(cheie) DO UPDATE SET
      n     = CASE WHEN de_la <= :v THEN 1 ELSE n + 1 END,
      de_la = CASE WHEN de_la <= :v THEN :t ELSE de_la END');
  $cheie = cheie_ip($scop);
  $s->execute([':c' => $cheie, ':t' => $acum, ':v' => $acum - $secunde]);
  if (random_int(1, 200) === 1) {
    db()->prepare('DELETE FROM incercari WHERE de_la < ? AND blocat_pana < ?')->execute([$acum - 86400, $acum]);
  }
  $q = db()->prepare('SELECT n FROM incercari WHERE cheie = ?');
  $q->execute([$cheie]);
  return (int)$q->fetchColumn() > $max;
}

/**
 * Amprenta anonima a vizitatorului: IP + browser + o sare care se schimba zilnic.
 * Nu se poate intoarce la persoana si nu lasa cookie, deci nu cere consimtamant.
 * Se schimba la miezul noptii — un vizitator revenit maine se numara din nou.
 */
function amprenta_vizitator(): string {
  $ip = ip_vizitator() ?: (string)($_SERVER['REMOTE_ADDR'] ?? '');
  $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
  $sare = setare('sare_vizitatori');
  if ($sare === null) $sare = setare('sare_vizitatori', bin2hex(random_bytes(16)));
  return substr(hash('sha256', $ip . '|' . $ua . '|' . $sare . '|' . date('Y-m-d')), 0, 24);
}

/** 'mobil' | 'tableta' | 'desktop', dupa user-agent. */
function dispozitiv_din_ua(): string {
  $ua = strtolower((string)($_SERVER['HTTP_USER_AGENT'] ?? ''));
  if (strpos($ua, 'ipad') !== false || strpos($ua, 'tablet') !== false) return 'tableta';
  if (preg_match('/mobile|iphone|android|phone/', $ua)) return 'mobil';
  return 'desktop';
}

/** Nume citibil pentru o sursa: 'google-ads' -> 'Google Ads'. */
function eticheta_sursa(?string $s): string {
  $s = trim((string)$s);
  if ($s === '') return 'Direct';
  $harta = [
    'google-ads' => 'Google Ads', 'meta-ads' => 'Meta Ads', 'google' => 'Google (organic)',
    'facebook' => 'Facebook', 'instagram' => 'Instagram', 'direct' => 'Direct',
    'linkedin' => 'LinkedIn', 'tiktok' => 'TikTok', 'bing' => 'Bing', 'chatgpt' => 'ChatGPT',
  ];
  return $harta[strtolower($s)] ?? $s;
}

/* ---------- autentificare ---------- */

function porneste_sesiune(): void {
  if (session_status() === PHP_SESSION_ACTIVE) return;
  session_name('vscrm');
  session_set_cookie_params([
    'lifetime' => 0,
    'path'     => '/crm/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure'   => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
  ]);
  session_start();
}

function are_parola(): bool { return setare('parola') !== null; }
function autentificat(): bool { return !empty($_SESSION['crm_ok']); }

function hash_parola(string $parola): string {
  return password_hash($parola, PASSWORD_BCRYPT, ['cost' => 12]);
}

function verifica_parola(string $parola): bool {
  $hash = setare('parola');
  if ($hash === null || !password_verify($parola, $hash)) return false;
  // hash-urile vechi, mai slabe, se refac la prima intrare reusita
  if (password_needs_rehash($hash, PASSWORD_BCRYPT, ['cost' => 12])) setare('parola', hash_parola($parola));
  return true;
}

/**
 * Incercarile la parola se numara pe adresa, nu la gramada: cine incearca sa ghiceasca
 * se blocheaza doar pe el. 5 incercari, apoi 15 minute de pauza.
 */
const INCERCARI_PAROLA = 5;
const PAUZA_PAROLA = 900;

function blocat_pana(): int {
  $s = db()->prepare('SELECT blocat_pana FROM incercari WHERE cheie = ?');
  $s->execute([cheie_ip('parola')]);
  return (int)$s->fetchColumn();
}

/** Se cheama INAINTE de verificarea parolei, ca nici cererile simultane sa nu treaca de limita. */
function incearca_parola(): bool {
  if (blocat_pana() > time()) return false;
  if (!peste_limita('parola', INCERCARI_PAROLA, PAUZA_PAROLA)) return true;
  db()->prepare('UPDATE incercari SET blocat_pana = ?, n = 0, de_la = ? WHERE cheie = ?')
      ->execute([time() + PAUZA_PAROLA, time(), cheie_ip('parola')]);
  return false;
}

/** 0,6 s dupa prima greseala, apoi 1, 2, 4, 8 secunde. */
function pauza_dupa_greseala(): void {
  $s = db()->prepare('SELECT n FROM incercari WHERE cheie = ?');
  $s->execute([cheie_ip('parola')]);
  $n = (int)$s->fetchColumn();
  usleep($n <= 1 ? 600000 : min(8, 2 ** ($n - 2)) * 1000000);
}

function reseteaza_esecuri(): void {
  db()->prepare('DELETE FROM incercari WHERE cheie = ?')->execute([cheie_ip('parola')]);
}

/** Pentru CSV: un text care incepe cu = + - @ ar fi rulat de Excel ca formula. */
function celula_csv($v): string {
  $v = (string)$v;
  if ($v === '' || is_numeric($v) || preg_match('/^\+?[\d\s().\/-]+$/', $v)) return $v;
  return preg_match('/^[=+\-@\t\r]/', $v) ? "'" . $v : $v;
}

function jeton(): string {
  if (empty($_SESSION['jeton'])) $_SESSION['jeton'] = bin2hex(random_bytes(16));
  return $_SESSION['jeton'];
}

function verifica_jeton(): void {
  if (!hash_equals($_SESSION['jeton'] ?? '', $_POST['jeton'] ?? '')) {
    http_response_code(400);
    exit('Sesiune expirată. Reîncarcă pagina.');
  }
}

/* ---------- ajutoare afisare ---------- */

function h($t): string { return htmlspecialchars((string)$t, ENT_QUOTES, 'UTF-8'); }

function data_ro(string $iso): string {
  $luni = ['ian','feb','mar','apr','mai','iun','iul','aug','sep','oct','nov','dec'];
  $t = strtotime($iso);
  if (!$t) return $iso;
  return date('j', $t) . ' ' . $luni[(int)date('n', $t) - 1] . ' ' . date('Y, H:i', $t);
}

function de_cand(string $iso): string {
  $s = time() - strtotime($iso);
  if ($s < 3600)  return max(1, (int)($s / 60)) . ' min';
  if ($s < 86400) return (int)($s / 3600) . ' h';
  $z = (int)($s / 86400);
  return $z . ($z === 1 ? ' zi' : ' zile');
}

/** Eticheta scurta pentru o pagina: "/" -> "Prima pagină". */
function eticheta_pagina(string $p): string {
  $p = trim($p);
  if ($p === '' ) return '—';
  if ($p === '/' || $p === 'home') return 'Prima pagină';
  return rtrim($p, '/');
}
