/**
 * Backend of the client upload portal (/<asociacion>/carga/ on the landing).
 *
 * A Google Apps Script web app that runs as the Google account that deploys it
 * and stores every upload in that account's Drive. Each association (the URL
 * segment, e.g. asinagri) has member companies; each member logs in with its
 * own password and gets its own folder:
 *
 *   My Drive / Asinagri / Etiquetas READER / ACME / <files + receipts>
 *
 * Folders are created on first use. The page sends each PDF in 8 MB chunks; this
 * script relays them to a Drive resumable upload, so files of up to 300 MB work.
 *
 * Deploy (once): see README.md next to this file.
 * Add a member company: run generarClave() in the editor, add the entry under
 * `empresas`, then Deploy → Manage deployments → edit → Version: New version.
 */

/* ── Associations and their member companies ──────────────────
   Key = first URL segment of the page (/asinagri/carga/ → 'asinagri').
   carpeta:  folder path from My Drive root; each member gets a subfolder.
   empresas: member companies. The key is internal (lowercase, no spaces).
     nombre: folder name in Drive and name shown to the member after login.
     clave:  'salt:sha256(salt + password)' — produced by generarClave().
             Every member has its own password; the password says who it is. */
var ASOCIACIONES = {
  asinagri: {
    nombre: 'Asinagri',
    carpeta: ['Asinagri', 'Etiquetas READER'],
    empresas: {
      acme: { nombre: 'ACME', clave: 'd16157df42f68377:5254f02d22bb5adde40e79e958bec5fc1cd14b5b374f0ac8949cbfc63ddb54a7' }
    }
  }
};

var MAX_BYTES = 300 * 1024 * 1024;
var FAILS_MAX = 30;            // failed logins per association…
var FAILS_WINDOW_S = 10 * 60;  // …within this window lock its portal

/* ── Entry point ─────────────────────────────────────────────── */
function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'server' }); }
  try {
    return out_(handle_(req));
  } catch (err) {
    console.error(err && err.stack || err);
    return out_({ ok: false, error: 'server' });
  }
}

function doGet() {
  return out_({ ok: true, service: 'portal-carga' });
}

function handle_(req) {
  var cache = CacheService.getScriptCache();
  var asocKey = String(req.empresa || '');
  var asoc = Object.prototype.hasOwnProperty.call(ASOCIACIONES, asocKey) ? ASOCIACIONES[asocKey] : null;
  var failsKey = 'fails:' + asocKey;
  var fails = Number(cache.get(failsKey) || 0);
  if (fails >= FAILS_MAX) return { ok: false, error: 'locked' };

  var key = asoc ? memberFor_(asoc, String(req.password || '')) : null;
  if (!key) {
    if (asoc) cache.put(failsKey, String(fails + 1), FAILS_WINDOW_S);
    return { ok: false, error: 'auth' };
  }
  var empresa = asoc.empresas[key];
  var owner = asocKey + '/' + key;

  switch (req.action) {
    case 'login':
      return { ok: true, nombre: empresa.nombre };

    case 'start': {
      var name = clean_(req.name, 180);
      var size = Number(req.size);
      if (!/\.pdf$/i.test(name)) return { ok: false, error: 'not_pdf' };
      if (!(size > 0 && size <= MAX_BYTES && Math.floor(size) === size)) return { ok: false, error: 'too_large' };
      var sender = clean_(req.sender, 80) || 'Sin nombre';
      var session = openResumable_(folderId_(asoc, empresa), stamp_() + ' · ' + sender + ' · ' + name, size,
        ['Enviado por ' + sender + ' (' + empresa.nombre + ')', clean_(req.note, 600)].filter(String).join('\n'));
      var uploadId = Utilities.getUuid();
      cache.put('up:' + uploadId, JSON.stringify({ url: session, size: size, owner: owner }), 21600);
      return { ok: true, uploadId: uploadId };
    }

    case 'chunk': {
      var up = JSON.parse(cache.get('up:' + req.uploadId) || 'null');
      if (!up || up.owner !== owner) return { ok: false, error: 'expired' };
      var bytes = Utilities.base64Decode(String(req.data || ''));
      var offset = Number(req.offset);
      if (offset === 0 && !isPdf_(bytes)) return { ok: false, error: 'not_pdf' };
      var res = UrlFetchApp.fetch(up.url, {
        method: 'put',
        contentType: 'application/pdf',
        payload: bytes,
        headers: { 'Content-Range': 'bytes ' + offset + '-' + (offset + bytes.length - 1) + '/' + up.size },
        muteHttpExceptions: true,
        followRedirects: false
      });
      var code = res.getResponseCode();
      if (code === 200 || code === 201) { cache.remove('up:' + req.uploadId); return { ok: true, done: true }; }
      if (code === 308) return { ok: true, done: false };
      if (code === 404 || code === 410) return { ok: false, error: 'expired' };
      throw new Error('chunk ' + code + ': ' + res.getContentText().slice(0, 500));
    }

    case 'finish': {
      var ref = 'RG-' + Date.now().toString(36).toUpperCase();
      var files = (Array.isArray(req.files) ? req.files : []).slice(0, 200);
      var text = [
        'Comprobante ' + ref,
        'Fecha: ' + stamp_() + ' (hora de Chile)',
        'Empresa: ' + empresa.nombre + ' (' + asoc.nombre + ')',
        'Enviado por: ' + (clean_(req.sender, 80) || 'Sin nombre'),
        'Comentario: ' + (clean_(req.note, 600) || '(sin comentario)'),
        '',
        'Archivos (' + files.length + '):'
      ].concat(files.map(function (f) {
        return '- ' + clean_(f && f.name, 180) + ' (' + (Number(f && f.size) || 0) + ' bytes)';
      })).join('\n');
      DriveApp.getFolderById(folderId_(asoc, empresa)).createFile(stamp_() + ' · ' + ref + ' · comprobante.txt', text, 'text/plain');
      return { ok: true, ref: ref };
    }
  }
  return { ok: false, error: 'server' };
}

/* ── Drive ───────────────────────────────────────────────────── */
function memberFor_(asoc, password) {
  if (!password) return null;
  var keys = Object.keys(asoc.empresas);
  for (var i = 0; i < keys.length; i++) {
    if (checkClave_(password, asoc.empresas[keys[i]].clave)) return keys[i];
  }
  return null;
}

/** ID of <asoc.carpeta…>/<member name>, creating missing folders. Cached by path. */
function folderId_(asoc, empresa) {
  var path = asoc.carpeta.concat([empresa.nombre]);
  var propKey = 'folder:' + path.join('/');
  var props = PropertiesService.getScriptProperties();
  var saved = props.getProperty(propKey);
  if (saved && folderAlive_(saved)) return saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var folder = DriveApp.getRootFolder();
    for (var i = 0; i < path.length; i++) folder = child_(folder, path[i]);
    props.setProperty(propKey, folder.getId());
    return folder.getId();
  } finally { lock.releaseLock(); }
}

function folderAlive_(id) {
  try { return !DriveApp.getFolderById(id).isTrashed(); } catch (e) { return false; }
}

function child_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function openResumable_(folderId, name, size, description) {
  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'X-Upload-Content-Type': 'application/pdf',
      'X-Upload-Content-Length': String(size)
    },
    payload: JSON.stringify({ name: name, parents: [folderId], mimeType: 'application/pdf', description: description }),
    muteHttpExceptions: true
  });
  var h = res.getAllHeaders();
  var location = h.Location || h.location;
  if (res.getResponseCode() !== 200 || !location) {
    throw new Error('resumable ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 500));
  }
  return location;
}

/* ── Helpers ─────────────────────────────────────────────────── */
function out_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function stamp_() {
  return Utilities.formatDate(new Date(), 'America/Santiago', 'yyyy-MM-dd HHmm');
}

function isPdf_(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}

function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function checkClave_(password, stored) {
  var parts = String(stored).split(':');
  if (parts.length !== 2 || !password) return false;
  var a = sha256Hex_(parts[0] + password), b = parts[1], diff = a.length ^ b.length;
  for (var i = 0; i < a.length && i < b.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ── Run from the editor ─────────────────────────────────────── */

/** Prints a new random password and the value to paste as `clave`. */
function generarClave() {
  var abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  var raw = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var pw = '';
  for (var i = 0; i < 20; i++) pw += abc[parseInt(raw.substr(i * 2, 2), 16) % abc.length];
  pw = pw.match(/.{5}/g).join('-');
  var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  console.log('Clave (entregar al cliente): ' + pw);
  console.log('clave para el código:       ' + salt + ':' + sha256Hex_(salt + pw));
}

/** Grants the Drive permissions and creates the company folders. Run once after pasting. */
function autorizar() {
  Object.keys(ASOCIACIONES).forEach(function (a) {
    var asoc = ASOCIACIONES[a];
    Object.keys(asoc.empresas).forEach(function (k) {
      console.log(asoc.carpeta.concat([asoc.empresas[k].nombre]).join(' / ') +
        ' → https://drive.google.com/drive/folders/' + folderId_(asoc, asoc.empresas[k]));
    });
  });
  UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
}
