/**
 * Affidian rates feed: Google Apps Script version
 *
 * Once a day, reads the Affidian rates page, sorts the rows into the
 * categories in Config.gs, checks them, and saves the result. The saved
 * rates are served as JSON at this project's Web App URL, which the rates
 * box page (docs/index.html on GitHub Pages) reads.
 *
 * If any check fails, the old rates are kept and the run is marked failed,
 * so the screens keep the last good rates and Google emails you.
 *
 * Functions you can run from the editor (pick one in the menu at the top, then Run):
 *   testRun            Reads the page and logs what it found. Saves nothing.
 *   updateRates        Reads the page and saves the new rates (what the daily timer runs).
 *   setupDailyTimer    Run once. Makes updateRates run every morning around 5 AM Eastern.
 *
 * Web App URL options:
 *   .../exec                     all categories (same shape as the old rates.json)
 *   .../exec?category=savings    one category only (handy for Intuiface's API Explorer)
 */

var FEED_KEY = 'feed';
var STATUS_KEY = 'status';
var CHUNK = 8000; // Script Properties allows about 9 KB per value

var PERCENT_RE = /(\d{1,2}(?:\.\d+)?)\s*%/;
var CURRENT_RATE_RE = /current\s+rate\s+is\s*(\d{1,2}(?:\.\d+)?)\s*%/i;
var EFFECTIVE_RE = /effective\s+(?:as\s+of\s+)?([A-Z][a-z]+\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i;
var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december'];


// ---------- things you run ----------

function updateRates() {
  return run_(false);
}

function testRun() {
  return run_(true);
}

function setupDailyTimer() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'updateRates') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('updateRates')
    .timeBased()
    .everyDays(1)
    .atHour(5)
    .inTimezone('America/New_York')
    .create();
  console.log('Done. updateRates will run every day between 5 and 6 AM Eastern.');
}


// ---------- the web address Intuiface / the rates box reads ----------

function doGet(e) {
  var params = (e && e.parameter) || {};
  var feed = loadFeed_();
  var status = loadJson_(STATUS_KEY) || {};
  var out;

  if (!feed) {
    out = { error: 'No rates saved yet. Run updateRates once in the Apps Script editor.' };
  } else if (params.category) {
    var key = String(params.category).toLowerCase();
    var cat = feed.categories[key];
    out = cat
      ? { key: key, effective_text: feed.effective_text, effective_date: feed.effective_date,
          checked_at: feed.checked_at, title: cat.title, rate_label: cat.rate_label,
          note: cat.note, rows: cat.rows }
      : { error: 'Unknown category "' + key + '". Use one of: ' + Object.keys(feed.categories).join(', ') };
  } else {
    out = feed;
  }
  if (status.last_attempt_at) {
    out.last_attempt_at = status.last_attempt_at;
    out.last_attempt_ok = status.ok;
    if (!status.ok) out.last_problem = status.problems;
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}


// ---------- main ----------

function run_(dryRun) {
  var url = CONFIG.source_url;
  var html;
  try {
    html = fetchHtml_(url);
  } catch (err) {
    return fail_(dryRun, ["Couldn't load the rates page: " + err.message]);
  }

  var tables = readTables_(html);
  var log = ['Found ' + tables.length + ' tables on the page:'];
  tables.forEach(function (t) {
    log.push('', '  [' + (t.section || 'no heading') + ']  columns: ' + JSON.stringify(t.header));
    t.rows.forEach(function (r) { log.push('     ' + JSON.stringify(r)); });
  });
  console.log(log.join('\n'));

  if (!tables.length) {
    return fail_(dryRun, ['No rate tables found. The page may have changed or blocked the request.']);
  }

  var eff = findEffective_(pageText_(html));
  var categories = {};
  Object.keys(CONFIG.categories).forEach(function (k) {
    categories[k] = buildCategory_(k, CONFIG.categories[k], tables);
  });
  var feed = {
    source: url,
    effective_text: eff.text,
    effective_date: eff.iso,
    checked_at: new Date().toISOString().replace(/\.\d+Z$/, '+00:00'),
    sample: false,
    categories: categories
  };

  var summary = ['Rows per category:'];
  Object.keys(categories).forEach(function (k) {
    summary.push('  ' + k + ': ' + categories[k].rows.length);
    categories[k].rows.forEach(function (r) {
      summary.push('     ' + r.name + (r.detail ? '  (' + r.detail + ')' : '') + '  ' + r.rate);
    });
  });
  console.log(summary.join('\n'));

  var problems = check_(feed, CONFIG, loadFeed_());
  if (problems.length) return fail_(dryRun, problems);

  if (dryRun) {
    console.log('All checks passed (test run, nothing saved).');
    return feed;
  }
  saveFeed_(feed);
  saveJson_(STATUS_KEY, { last_attempt_at: feed.checked_at, ok: true });
  console.log('All checks passed. Rates saved. ' + feed.effective_text);
  return feed;
}

function fail_(dryRun, problems) {
  var msg = 'FAILED. The saved rates were NOT changed. Problems:\n  - ' + problems.join('\n  - ');
  if (!dryRun) {
    saveJson_(STATUS_KEY, {
      last_attempt_at: new Date().toISOString().replace(/\.\d+Z$/, '+00:00'),
      ok: false,
      problems: problems
    });
  }
  // Throwing marks the run as failed, which is what makes Google email you.
  throw new Error(msg);
}


// ---------- reading the page ----------

function fetchHtml_(url) {
  var resp = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/126.0 Safari/537.36 AffidianSignageRatesFeed/1.0'
    }
  });
  if (resp.getResponseCode() !== 200) {
    throw new Error('the rates page returned HTTP ' + resp.getResponseCode());
  }
  return resp.getContentText();
}

function decodeEntities_(s) {
  var named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    ndash: '\u2013', mdash: '\u2014', rsquo: '\u2019', lsquo: '\u2018',
    rdquo: '\u201D', ldquo: '\u201C', hellip: '\u2026', reg: '\u00AE',
    copy: '\u00A9', trade: '\u2122', bull: '\u2022', middot: '\u00B7' };
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, code) {
    if (code[0] === '#') {
      var n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return isNaN(n) ? m : String.fromCharCode(n);
    }
    var v = named[code.toLowerCase()];
    return v === undefined ? m : v;
  });
}

function clean_(text) {
  return decodeEntities_(text || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripNoise_(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

function pageText_(html) {
  return clean_(stripNoise_(html).replace(/<[^>]*>/g, ' '));
}

function attr_(attrs, name) {
  var m = new RegExp('\\b' + name + '\\s*=\\s*["\']?(\\d+)', 'i').exec(attrs || '');
  return m ? Math.max(1, parseInt(m[1], 10)) : 1;
}

/**
 * Finds every <table>, the heading (h1-h6) closest above it, and its cells.
 * Returns [{ section, header: [..], rows: [[..], ..] }].
 */
function readTables_(html) {
  html = stripNoise_(html);
  var tokenRe = /<(\/?)(h[1-6]|table|tr|td|th|br)\b([^>]*)>/gi;
  var tables = [];
  var lastHeading = '';
  var headingBuf = null;
  var depth = 0;
  var cur = null;   // current table: { section, trs: [ [cell..] ], hasThFirst }
  var row = null;   // current row: [cell..]
  var cell = null;  // current cell: { text, colspan, rowspan, th }
  var pos = 0, m;

  function addText(t) {
    if (!t) return;
    var plain = t.replace(/<[^>]*>/g, ' ');
    if (headingBuf !== null) headingBuf += ' ' + plain;
    if (cell && depth === 1) cell.text += ' ' + plain;
  }
  function closeCell() { if (cell && row) row.push(cell); cell = null; }
  function closeRow() { closeCell(); if (row && cur) cur.trs.push(row); row = null; }

  while ((m = tokenRe.exec(html)) !== null) {
    addText(html.slice(pos, m.index));
    pos = tokenRe.lastIndex;
    var closing = m[1] === '/';
    var tag = m[2].toLowerCase();
    var attrs = m[3];

    if (/^h[1-6]$/.test(tag)) {
      if (!closing) headingBuf = '';
      else if (headingBuf !== null) { lastHeading = clean_(headingBuf); headingBuf = null; }
      continue;
    }
    if (tag === 'br') { addText(' '); continue; }
    if (tag === 'table') {
      if (!closing) {
        depth++;
        if (depth === 1) cur = { section: lastHeading, trs: [] };
      } else if (depth > 0) {
        if (depth === 1) { closeRow(); tables.push(cur); cur = null; }
        depth--;
      }
      continue;
    }
    if (depth !== 1) continue; // ignore tables inside tables
    if (tag === 'tr') {
      closeRow();
      if (!closing) row = [];
      continue;
    }
    // td / th
    if (closing) { closeCell(); continue; }
    closeCell();
    if (!row) row = [];
    cell = { text: '', colspan: attr_(attrs, 'colspan'), rowspan: attr_(attrs, 'rowspan'), th: tag === 'th' };
  }

  var out = [];
  tables.forEach(function (t) {
    var grid = toGrid_(t.trs);
    if (grid.length < 2) return;
    var firstTr = t.trs.filter(function (r) { return r.length; })[0];
    var hasTh = !!firstTr && firstTr.some(function (c) { return c.th; });
    var useHeader = hasTh || !PERCENT_RE.test(grid[0].join(' '));
    out.push({
      section: t.section,
      header: useHeader ? grid[0] : [],
      rows: useHeader ? grid.slice(1) : grid
    });
  });
  return out;
}

/** Turns rows of cells into a grid of text, expanding rowspan/colspan. */
function toGrid_(trs) {
  var grid = [];
  var pending = {}; // col index -> [text, rowsLeft]
  trs.forEach(function (cells) {
    var row = [], col = 0, ci = 0;
    while (ci < cells.length || pending[col]) {
      if (pending[col]) {
        row.push(pending[col][0]);
        if (pending[col][1] <= 1) delete pending[col];
        else pending[col][1]--;
        col++;
        continue;
      }
      var c = cells[ci++];
      var text = clean_(c.text);
      for (var i = 0; i < c.colspan; i++) {
        row.push(text);
        if (c.rowspan > 1) pending[col] = [text, c.rowspan - 1];
        col++;
      }
    }
    if (row.some(function (x) { return x; })) grid.push(row);
  });
  return grid;
}

function findEffective_(text) {
  var m = EFFECTIVE_RE.exec(text);
  if (!m) return { text: null, iso: null };
  var month = m[1].replace(/\.$/, ''), day = parseInt(m[2], 10), year = m[3];
  var label = month + ' ' + day + ', ' + year;
  var lower = month.toLowerCase(), idx = -1;
  for (var i = 0; i < MONTHS.length; i++) {
    if (lower.length >= 3 && MONTHS[i].indexOf(lower) === 0) { idx = i; break; }
  }
  var iso = idx >= 0 ? year + '-' + pad_(idx + 1) + '-' + pad_(day) : null;
  return { text: 'Rates effective as of ' + label, iso: iso };
}

function pad_(n) { return (n < 10 ? '0' : '') + n; }


// ---------- sorting rows into categories ----------

function rx_(pattern) {
  return pattern ? new RegExp(pattern, 'i') : null;
}

function pickRateColumn_(header, rows, rateHeader) {
  if (header && header.length) {
    var pat = rx_(rateHeader || 'apy|apr|rate');
    for (var i = 0; i < header.length; i++) if (pat.test(header[i])) return i;
  }
  // Fallback: last column where most rows hold a percent.
  var width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
  for (var c = width - 1; c > 0; c--) {
    var hits = rows.filter(function (r) { return c < r.length && PERCENT_RE.test(r[c]); }).length;
    if (hits >= Math.max(1, Math.floor(rows.length / 2))) return c;
  }
  return null;
}

function detailText_(row, header, detailPattern, rateCol) {
  if (!detailPattern || !header || !header.length) return '';
  var pat = rx_(detailPattern);
  var parts = [];
  header.forEach(function (h, i) {
    if (i !== 0 && i !== rateCol && i < row.length && pat.test(h) && row[i]) parts.push(row[i]);
  });
  return parts.join(', ');
}

/**
 * Pulls the rate out of a cell. "Prime + 9% Current Rate is 16.00%" gives
 * 16.00 (the actual rate), not 9 (the margin over prime).
 */
function rateFrom_(cell) {
  var m = CURRENT_RATE_RE.exec(cell) || PERCENT_RE.exec(cell);
  return m ? m[1] : null;
}

function buildCategory_(key, cat, tables) {
  var rows = [], seen = {};
  cat.sources.forEach(function (src) {
    var secRe = rx_(src.section), incRe = rx_(src.include || '.'), excRe = rx_(src.exclude);
    tables.forEach(function (t) {
      if (secRe && !secRe.test(t.section)) return;
      var rateCol = pickRateColumn_(t.header, t.rows, cat.rate_header);
      if (rateCol === null) return;
      t.rows.forEach(function (r) {
        var name = r[0] || '';
        if (!name || !incRe.test(name) || (excRe && excRe.test(name))) return;
        var cell = rateCol < r.length ? r[rateCol] : '';
        var rate = rateFrom_(cell);
        if (rate === null) {
          console.log('  ! ' + key + ": skipped '" + name + "' (no rate in '" + cell + "')");
          return;
        }
        var detail = detailText_(r, t.header, cat.detail_columns, rateCol);
        if (src.title) {
          detail = [name, detail].filter(function (p) { return p; }).join(', ');
          name = src.title;
        }
        var rateText = rate + '%';
        var dedupe = [name.toLowerCase(), detail.toLowerCase(), rateText].join('|');
        if (seen[dedupe]) return;
        seen[dedupe] = true;
        rows.push({
          name: name,
          detail: detail,
          rate: rateText,
          rate_value: parseFloat(rate),
          rate_note: cat.rate_note || ''
        });
      });
    });
  });
  (cat.extra_rows || []).forEach(function (extra) {
    var pat = rx_(extra.only_if_missing);
    if (pat && rows.some(function (r) { return pat.test(r.name) || pat.test(r.detail); })) return;
    var newRow = { name: extra.name, detail: extra.detail || '', rate: extra.rate, rate_value: null };
    if (extra.position === 'start') rows.unshift(newRow); else rows.push(newRow);
  });
  return {
    title: cat.title,
    rate_label: cat.rate_label || 'Rate',
    note: cat.note || '',
    rows: rows
  };
}


// ---------- checks ----------

function check_(feed, config, previous) {
  var problems = [];
  if (!feed.effective_text) problems.push("No 'Rates effective as of ...' date was found on the page.");
  var maxRate = config.max_rate_percent || 30;
  Object.keys(feed.categories).forEach(function (key) {
    var cat = feed.categories[key], conf = config.categories[key];
    if (conf.required && !cat.rows.length) {
      problems.push("'" + key + "' found no rows. Check its sources in Config.gs.");
    }
    cat.rows.forEach(function (r) {
      if (r.rate_value === null) return;
      if (!(r.rate_value >= 0 && r.rate_value <= maxRate)) {
        problems.push("'" + key + "': " + r.name + ' has an out-of-range rate ' + r.rate + '.');
      }
    });
    if (previous && !previous.sample) {
      var old = ((previous.categories || {})[key] || {}).rows || [];
      if (old.length >= 2 && cat.rows.length < old.length / 2) {
        problems.push("'" + key + "' dropped from " + old.length + ' rows to ' + cat.rows.length +
          '. The page layout may have changed.');
      }
    }
  });
  return problems;
}


// ---------- saving ----------

function saveFeed_(feed) {
  var props = PropertiesService.getScriptProperties();
  var text = JSON.stringify(feed);
  var parts = {};
  var n = Math.ceil(text.length / CHUNK);
  for (var i = 0; i < n; i++) parts[FEED_KEY + '_' + i] = text.slice(i * CHUNK, (i + 1) * CHUNK);
  parts[FEED_KEY + '_count'] = String(n);
  props.setProperties(parts);
}

function loadFeed_() {
  var props = PropertiesService.getScriptProperties();
  var n = parseInt(props.getProperty(FEED_KEY + '_count') || '0', 10);
  if (!n) return null;
  var text = '';
  for (var i = 0; i < n; i++) text += props.getProperty(FEED_KEY + '_' + i) || '';
  try { return JSON.parse(text); } catch (e) { return null; }
}

function saveJson_(key, obj) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(obj));
}

function loadJson_(key) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  try { return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
