/* Al-Abdullah family platform · the page's worker · build 418 (the update by a page patch, then by differences, then the whole page; builds 390-409: by differences)
   It does three small things: it makes the page installable as an app, it keeps one copy of the page for opening without the internet
   (the page opens from that copy at once; a new build is brought by the page's own update, with a progress bar), and it can tell the phone that a newer build is out. */
var B = 419, CACHE = 'nsr-page', PAGE_N = 54928842;   /* PAGE_N: the length of the page of this build, for the count below */

/* build 416 · THE KEPT COPY IS MADE IN PIECES, AND SURVIVES A BAD CONNECTION.
   Before, the page was kept only when ONE whole download of the page (about 50 MB) finished: first the page itself (the worker was registered only after the page had loaded completely) and then a second whole
   download here, with two minutes to finish. On a connection that drops neither ever finished, so no copy was kept and every opening started the whole download again from the first byte.
   Now the page is brought here in pieces of 2 MB (byte ranges of the same address), each piece kept when it arrives and retried when it fails, and the work is resumed wherever it stopped (this worker may be
   stopped by the phone at any moment; the page, and every opening, ask it to go on). When every piece is here the page is put together, checked (the length, and the sha256 published in latest.json when that is
   for this build; else the two ends of the page) and kept. If the server does not answer byte ranges the page is brought whole, as before, but without the two-minute limit.
   A page that is already kept is never touched here. */
var SEEDC = 'nsr-seed', SEEDP = 2097152, seedBusy = null, seedBad = 0;
/* the gate: the worker is now registered at the first bytes of the page, while the page itself is still coming. So that the two do not fight for the same connection, the copy is not brought before the app
   has told that it is up (a message), or 20 seconds have passed (a page that is cut, or very slow). A copy already kept never waits. */
var SEEDGATE = 20000, seedGateRes = null, seedGateP = new Promise(function (r) { seedGateRes = r; });
function seedOpen() { try { seedGateRes(); } catch (e) {} }
function seedUrl(i) { return new URL('seed-' + B + '-' + i, self.registration.scope).href; }
function seedWait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function seedFail(why, fatal) { var e = new Error(why); e.fatal = !!fatal; e.why = why; return e; }
function seedPiece(sc, i, total) {
  var a = i * SEEDP, z = Math.min(total, a + SEEDP) - 1, tries = 0;
  function go() {
    return fetch('./index.html', { headers: { Range: 'bytes=' + a + '-' + z }, cache: 'no-store' }).then(function (res) {
      if (res.status !== 206) throw seedFail('range', true);
      if (res.headers.get('content-encoding')) throw seedFail('enc', true);
      var m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get('content-range') || '');
      if (!m || +m[1] !== a || +m[2] !== z) throw seedFail('cr', true);
      if (+m[3] !== total) throw seedFail('build', true);   /* the address now serves another build: the worker of that build takes over */
      return res.blob();
    }).then(function (b) {
      if (b.size !== z - a + 1) throw seedFail('len');
      return sc.put(seedUrl(i), new Response(b, { headers: { 'content-type': 'application/octet-stream' } }));
    }).catch(function (e) {
      if (e && e.fatal) throw e;
      if (++tries > 12) throw e;
      return seedWait(Math.min(20000, 1500 * tries)).then(go);
    });
  }
  return go();
}
function seedVerify(blob, total) {
  return fetch('latest.json?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (j) {
    var X = j && j.x;
    if (j && j.b === B - 1 && X && X.nl === total && /^[0-9a-f]{64}$/.test(X.nh || '') && self.crypto && crypto.subtle) {
      return blob.arrayBuffer().then(sha256hex).then(function (h) { if (h !== X.nh) throw seedFail('hash'); });
    }
    return blob.slice(0, 15).text().then(function (h) {
      if (!/^<!doctype html>/i.test(h)) throw seedFail('head');
      return blob.slice(blob.size - 16).text().then(function (t) { if (t.indexOf('</html>') < 0) throw seedFail('tail'); });
    });
  });
}
function seedKeep(blob) {
  return caches.open(CACHE).then(function (c) {
    return c.match('./index.html').then(function (hit) {
      if (hit) return;   /* the page's own update kept a page in the meantime: it is never overwritten here */
      return c.put('./index.html', new Response(blob, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    });
  });
}
function seedDrop(sc) { return sc.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return sc.delete(k); })); }); }
function seedAssemble(sc, n, total) {
  var parts = [], i = 0;
  function get() {
    if (i >= n) return Promise.resolve();
    return sc.match(seedUrl(i)).then(function (r) { if (!r) throw seedFail('gone'); return r.blob(); }).then(function (b) { parts.push(b); i++; return get(); });
  }
  return get().then(function () {
    var blob = new Blob(parts, { type: 'text/html; charset=utf-8' });
    if (blob.size !== total) throw seedFail('size');
    return seedVerify(blob, total).then(function () { return seedKeep(blob); });
  }).then(function () { return seedDrop(sc).then(function () { return 'done'; }); }, function (e) {
    seedBad++;
    return seedDrop(sc).then(function () { throw e; });   /* the pieces are dropped: the next try starts clean */
  });
}
/* the whole page in ONE answer (the server does not answer byte ranges): it is read as it comes and cut into the same pieces of 2 MB, each kept as soon as it is complete, then put together and checked like the
   others. (Not «res.blob()»: one blob of 50 MB is refused by some browsers when the device is short of memory or space; the test of this build met exactly that.) */
function seedWhole(total) {
  var n = Math.ceil(total / SEEDP);
  return caches.open(SEEDC).then(function (sc) {
    return fetch('./index.html', { cache: 'no-store' }).then(function (res) {
      if (!(res && res.ok && res.type === 'basic' && !res.redirected && res.body)) throw seedFail('http');
      var rd = res.body.getReader(), rest = new Blob([]), i = 0, got = 0;
      function put(b) { return sc.put(seedUrl(i++), new Response(b, { headers: { 'content-type': 'application/octet-stream' } })); }
      function cut() {
        if (rest.size >= SEEDP && i < n - 1) { var piece = rest.slice(0, SEEDP); rest = rest.slice(SEEDP); return put(piece).then(cut); }
        return Promise.resolve();
      }
      function pump() {
        return rd.read().then(function (v) {
          if (v.done) return cut().then(function () { return rest.size ? put(rest) : null; });
          got += v.value.length; rest = new Blob([rest, v.value]);
          return cut().then(pump);
        });
      }
      return pump().then(function () { if (got !== total || i !== n) throw seedFail('size'); });
    }).then(function () { return seedAssemble(sc, n, total); });
  });
}
function seedFromHttpCache(total) {   /* the browser's own copy of the page it has just opened, when it kept one: no network at all */
  return fetch('./index.html', { cache: 'only-if-cached', mode: 'same-origin' }).then(function (res) {
    if (!(res && res.ok && res.status === 200)) return null;
    return res.blob();
  }).then(function (b) {
    if (!b || b.size !== total) return null;
    return seedVerify(b, total).then(function () { return seedKeep(b); }).then(function () { return 'done'; });
  }).catch(function () { return null; });
}
function seedRun() {
  if (seedBusy) return seedBusy;
  if (!self.caches || !PAGE_N || seedBad >= 3) return Promise.resolve('off');
  var total = PAGE_N, n = Math.ceil(total / SEEDP);
  seedBusy = caches.open(CACHE).then(function (c) { return c.match('./index.html'); }).then(function (hit) {
    if (hit) return 'have';
    return Promise.race([seedGateP, seedWait(SEEDGATE)]).then(function () { return seedFromHttpCache(total); }).then(function (r) {
      if (r) return r;
      return caches.open(SEEDC).then(function (sc) {
        return sc.keys().then(function (ks) {
          var have = {}, stale = [];
          ks.forEach(function (k) { var m = /seed-(\d+)-(\d+)$/.exec(k.url); if (m && +m[1] === B) have[+m[2]] = 1; else stale.push(k); });
          return Promise.all(stale.map(function (k) { return sc.delete(k); })).then(function () {
            var i = 0;
            function next() {
              while (i < n && have[i]) i++;
              if (i >= n) return seedAssemble(sc, n, total);
              return seedPiece(sc, i, total).then(function () { have[i] = 1; return next(); });
            }
            return next();
          });
        });
      });
    });
  }).catch(function (e) {
    if (e && e.fatal) return e.why === 'build' ? 'newer' : 'whole';
    return 'retry';
  }).then(function (r) {
    if (r === 'whole') return seedWhole(total).catch(function () { return 'retry'; });
    return r;
  }).then(function (r) { seedBusy = null; return r; });
  return seedBusy;
}
self.addEventListener('install', function (e) {
  self.skipWaiting();
  /* build 394 · the first install keeps a copy of the page (the browser's own copy of the opening is used when it still has it), so that the first opening from the icon is not a second
     full download. It only runs when no copy is kept; an update of this file later leaves the kept copy alone (the page's own update replaces it). It is given two minutes at most. */
  /* build 416 · the copy is now made in pieces that are resumed (see seedRun): the install only starts it and waits a little; the page and every opening ask the worker to go on */
  e.waitUntil(Promise.race([seedRun().catch(function () {}), seedWait(15000)]));
});
self.addEventListener('activate', function (e) {
  /* build 385 · the one-time recovery of build 374 (clear the kept page and the staged update) ran at EVERY activation, i.e. with every build, because this file changes with every build:
     each update threw away the page that had just been brought and the staged next build, and the first opening afterwards had to download the whole page again over the network.
     Every device has passed build 374 long ago, so the worker now only takes control. */
  e.waitUntil(self.clients.claim());
});
/* build 385 · the first opening (and «update now») brings the whole page from the network. The bytes are counted as they pass, and said on «nsr-load» to the page's loader,
   so the percentage on the opening screen is the real share of the page received. The page itself is handed on unchanged (the browser decoded it already: only the type is kept). */
function metered(res) {
  try {
    if (!res.body || !self.BroadcastChannel || !PAGE_N || !self.ReadableStream) return res;
    var bc = new BroadcastChannel('nsr-load'), got = 0, last = 0, rd = res.body.getReader();
    var rs = new ReadableStream({
      pull: function (ctl) {
        return rd.read().then(function (v) {
          if (v.done) { try { bc.postMessage({ t: 'load', got: PAGE_N, n: PAGE_N }); bc.close(); } catch (e) {} ctl.close(); return; }
          got += v.value.length; var n = Date.now();
          if (n - last > 150) { last = n; try { bc.postMessage({ t: 'load', got: Math.min(got, PAGE_N), n: PAGE_N }); } catch (e) {} }
          ctl.enqueue(v.value);
        });
      },
      cancel: function (why) { try { bc.close(); } catch (e) {} return rd.cancel(why); }
    });
    return new Response(rs, { status: res.status, statusText: res.statusText, headers: { 'content-type': res.headers.get('content-type') || 'text/html; charset=utf-8' } });
  } catch (e) { return res; }
}
/* build 390 · the recovery copy. When a new page is put in place, the page it replaces is kept whole («index.html.prev») and a marker is written («index.html.upd»: build, openings).
   The new page tells «afia-ok» a few seconds after it has loaded without an error of its own (see the page's head); that clears both. A page that has not said so after two openings is
   replaced, at the third, by the kept copy: the person gets the working build back without doing anything. */
var PREVK = './index.html.prev', MARKK = './index.html.upd';
function guard(c, cached) {
  if (!cached) return Promise.resolve(cached);
  return c.match(MARKK).then(function (mk) {
    if (!mk) return cached;
    return mk.json().then(function (m) {
      m.n = (m.n | 0) + 1;
      if (m.n <= 2) return c.put(MARKK, new Response(JSON.stringify(m))).then(function () { return cached; });
      return c.match(PREVK).then(function (pv) {
        if (!pv) return c.delete(MARKK).then(function () { return cached; });
        return c.put('./index.html', pv.clone()).then(function () { return c.delete(MARKK); }).then(function () { return c.delete(PREVK); }).then(function () { return pv; });
      });
    });
  }).catch(function () { return cached; });
}
self.addEventListener('fetch', function (e) {
  var r = e.request;
  /* build 318 · the journey's page («symphony/index.html?v=…», a big file that holds no names): kept on the device the first time it is opened, then opened from there at once (offline too).
     A new version has a new «?v=», and the copies of older versions are dropped. */
  if (r.method === 'GET' && r.url.indexOf(self.registration.scope + 'symphony/index.html') === 0) {
    e.respondWith(caches.open('nsr-sym').then(function (c) {
      return c.match(r.url).then(function (hit) {
        if (hit) return hit;
        return fetch(r).then(function (res) {
          if (!(res && res.ok && res.type === 'basic')) return res;
          var cp = res.clone();
          return c.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k.url !== r.url; }).map(function (k) { return c.delete(k); })); })
            .then(function () { return c.put(r.url, cp); }).catch(function () {}).then(function () { return res; });
        });
      });
    }));
    return;
  }
  if (r.method !== 'GET' || r.mode !== 'navigate') return;
  /* build 318 · the journey is opened inside the page, never as an address of its own: should anyone open «symphony/» directly, the network answers it (not the kept family page) */
  if (r.url.indexOf(self.registration.scope) === 0 && /^symphony(\/|\?|#|$)/.test(r.url.slice(self.registration.scope.length))) return;
  /* build 209: the page is opened FROM THE PHONE whenever a copy is kept, at once, with no question asked of the network. Before, every opening asked the network first (a 15 MB page, on a weak
     connection a long black wait and a download of its own each time). A newer build is brought by the page's own update (it checks «latest.json», takes the new page through this worker with a
     progress bar, and restarts itself), so nothing is hidden by the kept copy.
     Only an explicit refresh («update now», address with ?b=) and the very first opening (nothing kept yet) go to the network, and wait for it as long as it takes. */
  var forced = /[?&]b=\d/.test(r.url);
  var fin, finished = new Promise(function (res) { fin = res; });
  e.waitUntil(finished);
  e.waitUntil(seedRun().catch(function () {}));   /* build 416: no copy kept yet? go on keeping it in pieces */
  e.respondWith(
    caches.open(CACHE).then(function (c) { return c.match('./index.html').then(function (cached) { return guard(c, cached); }); }).catch(function () { return null; }).then(function (cached) {
      if (cached && !forced) { fin(); return cached; }
      return (cached ? viaPatch(r) : Promise.resolve(null)).then(function (pb) {
      if (pb) { fin(); return pb; }
      return fetch(r).then(function (res) {
        if (res && res.ok && res.type === 'basic' && !res.redirected) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { return c.put('./index.html', cp).then(function () { return Promise.all([c.delete(MARKK), c.delete(PREVK)]); }); }).catch(function () {}).then(function () { fin(); });
        } else fin();
        return (res && res.ok && res.type === 'basic') ? metered(res) : res;
      }, function (err) { fin(); if (cached) return cached; throw err; });
      });
    })
  );
});
/* build 204 · the page's own update talk (it was written long ago and never answered): «are you there?» → «yes»; «bring build N» → the new page is fetched here, in the background, with progress,
   and kept; the page then starts it by itself. While it comes, the page in use goes on working. */
self.addEventListener('message', function (e) {
  var d = e.data || {}, src = e.source;
  function say(m) { try { if (src) src.postMessage(m); } catch (x) {} }
  if (d.type === 'afia-ping') { say({ type: 'afia-pong', b: B }); return; }
  if (d.type === 'afia-seed' || d.type === 'afia-build') {   /* build 416: the page asks the worker to go on keeping the copy of the page; the answer tells it when it is kept */
    seedOpen();
    e.waitUntil(seedRun().then(function (r) { if (r === 'have' || r === 'done') say({ type: 'afia-seed', have: true }); }).catch(function () {}));
    return;
  }
  if (d.type === 'afia-ok') {   /* build 390 · the new page works: the marker and the recovery copy are no longer needed */
    e.waitUntil(caches.open(CACHE).then(function (c) {
      return c.match(MARKK).then(function (mk) { return mk ? mk.json() : null; }).then(function (m) {
        if (m && m.b === d.b) return Promise.all([c.delete(MARKK), c.delete(PREVK)]);
      });
    }).catch(function () {}));
    return;
  }
  if (d.type === 'afia-refresh') e.waitUntil(pull(d, say));
});
/* build 292 · the update brings the picture/sound files that this device lacks together with the new page (before it says «ready»), so the restart is immediate.
   Before, the page came first, the page restarted, and only then the lock page found out that some of its files were missing and held a second download screen.
   The list of files is in latest.json («k», the same text the page carries in data-pk); the files are kept in the same place the lock page keeps them («nsr-media», same address, same size, checked by the same hash),
   so the lock page finds them there and fetches nothing. Anything that goes wrong here is only skipped: the lock page then does its own download, as it always did. */
var PKC = 'nsr-media';
function pkSha8(bytes) {
  return crypto.subtle.digest('SHA-256', bytes).then(function (d) {
    var a = new Uint8Array(d), s = '', i;
    for (i = 0; i < 4; i++) s += ('0' + a[i].toString(16)).slice(-2);
    return s;
  });
}
function pkParse(s) {
  return String(s || '').split(',').map(function (x) { var a = x.split(':'); return { n: a[0], z: +a[1], h: a[2] }; })
    .filter(function (x) { return /^m\d+-[0-9a-f]+\.txt$/.test(x.n) && x.z > 0 && /^[0-9a-f]{8}$/.test(x.h || ''); });
}
function pkMissing(C, L) {
  var out = [];
  return L.reduce(function (p, x) {
    return p.then(function () {
      var url = new URL(x.n, self.registration.scope).href;
      return C.match(url).then(function (r) { return r ? r.text() : null; }).catch(function () { return null; }).then(function (t) {
        if (!(t != null && t.length === x.z)) out.push({ x: x, url: url });
      });
    });
  }, Promise.resolve()).then(function () { return out; });
}
function pkFetch1(C, it, tick) {
  var x = it.x, mine = 0;
  return fetch(it.url, { cache: 'no-store' }).then(function (r) {
    if (!r.ok) throw new Error('http');
    var rd = r.body && r.body.getReader ? r.body.getReader() : null, parts = [];
    function fin(bytes) {
      if (bytes.length !== x.z) throw new Error('size');
      return pkSha8(bytes).then(function (h) {
        if (h !== x.h) throw new Error('hash');
        return C.put(it.url, new Response(new TextDecoder('utf-8').decode(bytes), { headers: { 'content-type': 'text/plain;charset=utf-8' } }));
      });
    }
    if (!rd) return r.arrayBuffer().then(function (b) { tick(b.byteLength); return fin(new Uint8Array(b)); });
    return (function pump() {
      return rd.read().then(function (v) {
        if (v.done) {
          var all = new Uint8Array(mine), o = 0;
          parts.forEach(function (b) { all.set(b, o); o += b.length; });
          return fin(all);
        }
        parts.push(v.value); mine += v.value.length; tick(v.value.length);
        return pump();
      });
    })();
  });
}
/* build 390 · the update by differences. latest.json «d» describes d<B>.gz: the page WITHOUT the photos' text (gzip). The photos (afblobs, 28 MB) have not changed since they were put in, so this
   device already has them inside the page it keeps. They are found there (the opening tag, then the length, the closing tag and the sha256 published in «d» must all agree),
   and the new page is built from the new shell and those photos. Every number is checked before the new page is used; anything that does not fit gives null, and the whole page is brought as before. */
var TAGB = (function () { var s = '<script id="afblobs" type="text/plain">', a = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; })();
function findBytes(buf, pat, from) {
  var n = pat.length, last = buf.length - n, p0 = pat[0], i, k;
  for (i = from || 0; i <= last; i++) {
    if (buf[i] !== p0) continue;
    k = 1; while (k < n && buf[i + k] === pat[k]) k++;
    if (k === n) return i;
  }
  return -1;
}
function hex(buf) { var a = new Uint8Array(buf), s = '', i; for (i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2); return s; }
function sha256hex(buf) { return crypto.subtle.digest('SHA-256', buf).then(hex); }
function okDelta(D, b) {
  return !!D && typeof D === 'object' && typeof D.f === 'string' && D.f === 'd' + b + '.gz' && D.n > 0 && D.z > 0 && D.s > 0 && D.s < D.z && D.bl > 1000000 && D.pl === D.z + D.bl &&
    /^[0-9a-f]{64}$/.test(D.zs || '') && /^[0-9a-f]{64}$/.test(D.bh || '');
}
function tryDelta(j, onMode, onBytes, onVerify) {
  var D = j && j.d;
  if (!okDelta(D, j && j.b) || !self.DecompressionStream || !self.caches || !self.crypto || !crypto.subtle || !self.Blob || !Blob.prototype.stream) return Promise.resolve(null);
  var base = null;
  return caches.open(CACHE).then(function (c) { return c.match('./index.html'); }).then(function (r) { return r ? r.blob() : null; }).then(function (old) {
    if (!old || old.size < D.bl + 1000000) return null;
    return old.slice(0, Math.min(old.size, 16 * 1048576)).arrayBuffer().then(function (ab) {
      var i = findBytes(new Uint8Array(ab), TAGB, 0);
      if (i < 0) return null;
      var os = i + TAGB.length, seg = old.slice(os, os + D.bl);
      if (seg.size !== D.bl) return null;
      return old.slice(os + D.bl, os + D.bl + 9).text().then(function (t) {
        if (t !== '</script>') return null;
        return seg.arrayBuffer().then(sha256hex).then(function (h) { return h === D.bh ? { seg: seg } : null; });
      });
    });
  }).then(function (b0) {
    if (!b0) return null;
    base = b0; onMode(D.n);
    return fetch('./' + D.f, { cache: 'reload' }).then(function (res) {
      if (!res.ok || !res.body || !res.body.getReader) throw new Error('http');
      var rd = res.body.getReader(), parts = [];
      return (function pump() {
        return rd.read().then(function (v) {
          if (v.done) return new Blob(parts);
          parts.push(v.value); onBytes(v.value.length);
          return pump();
        });
      })();
    }).then(function (gz) {
      if (gz.size !== D.n) throw new Error('dsize');
      onVerify();
      return new Response(gz.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }).then(function (sh) {
      if (sh.byteLength !== D.z) throw new Error('zsize');
      return sha256hex(sh).then(function (h) {
        if (h !== D.zs) throw new Error('zhash');
        var u = new Uint8Array(sh);
        return new Blob([u.subarray(0, D.s), base.seg, u.subarray(D.s)], { type: 'text/html; charset=utf-8' });
      });
    });
  }).then(function (blob) {
    if (blob && blob.size !== D.pl) throw new Error('psize');
    return blob;
  }).catch(function () { onMode(0); return null; });
}

/* preview · the update by a page patch. latest.json «x» describes x<B>.gz: copy/insert operations that turn the page this device keeps (exactly the previous preview build) into the new page.
   The kept page must have the length and the sha256 published in «x»; the patch file, its unpacked form and the rebuilt page are each checked by length and sha256. Anything that does not
   fit gives null and the update goes on as before (the page without the photos, d<B>.gz, then the whole page). */
function okPatch(X, b) {
  return !!X && typeof X === 'object' && X.f === 'x' + b + '.gz' && X.n > 0 && X.z > 8 && X.ol > 1000000 && X.nl > 1000000 &&
    /^[0-9a-f]{64}$/.test(X.zs || '') && /^[0-9a-f]{64}$/.test(X.oh || '') && /^[0-9a-f]{64}$/.test(X.nh || '');
}
function alreadyKept(j, b) {   /* the page this device keeps already IS the wanted page (a second ask for the same build): nothing is downloaded again */
  var X = j && j.x;
  if (!okPatch(X, b) || !self.caches || !self.crypto || !crypto.subtle) return Promise.resolve(false);
  return caches.open(CACHE).then(function (c) { return c.match('./index.html'); }).then(function (r) { return r ? r.arrayBuffer() : null; }).then(function (buf) {
    if (!buf || buf.byteLength !== X.nl) return false;
    return sha256hex(buf).then(function (h) { return h === X.nh; });
  }).catch(function () { return false; });
}
function tryPatch(j, onMode, onBytes, onVerify) {
  var X = j && j.x;
  if (!okPatch(X, j && j.b) || !self.DecompressionStream || !self.caches || !self.crypto || !crypto.subtle || !self.Blob || !Blob.prototype.stream) return Promise.resolve(null);
  var old = null;
  return caches.open(CACHE).then(function (c) { return c.match('./index.html'); }).then(function (r) { return r ? r.blob() : null; }).then(function (o) {
    if (!o || o.size !== X.ol) return null;
    return o.arrayBuffer().then(sha256hex).then(function (h) { return h === X.oh ? o : null; });
  }).then(function (o) {
    if (!o) return null;
    old = o; onMode(X.n);
    return fetch('./' + X.f, { cache: 'reload' }).then(function (res) {
      if (!res.ok || !res.body || !res.body.getReader) throw new Error('http');
      var rd = res.body.getReader(), parts = [];
      return (function pump() {
        return rd.read().then(function (v) {
          if (v.done) return new Blob(parts);
          parts.push(v.value); onBytes(v.value.length);
          return pump();
        });
      })();
    }).then(function (gz) {
      if (gz.size !== X.n) throw new Error('xsize');
      onVerify();
      return new Response(gz.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    }).then(function (raw) {
      if (raw.byteLength !== X.z) throw new Error('zsize');
      return sha256hex(raw).then(function (h) {
        if (h !== X.zs) throw new Error('zhash');
        var dv = new DataView(raw), H = dv.getUint32(0, false);
        if (4 + H > raw.byteLength) throw new Error('hdr');
        var ops = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(raw, 4, H))).o, u = new Uint8Array(raw), p = 4 + H, parts = [], total = 0, i, op;
        for (i = 0; i < ops.length; i++) {
          op = ops[i];
          if (op[0] === 0) {
            if (!(op[1] >= 0 && op[2] > 0 && op[1] + op[2] <= old.size)) throw new Error('copy');
            parts.push(old.slice(op[1], op[1] + op[2])); total += op[2];
          } else if (op[0] === 1) {
            if (!(op[1] > 0 && p + op[1] <= raw.byteLength)) throw new Error('ins');
            parts.push(u.subarray(p, p + op[1])); p += op[1]; total += op[1];
          } else throw new Error('op');
        }
        if (total !== X.nl || p !== raw.byteLength) throw new Error('nlen');
        var blob = new Blob(parts, { type: 'text/html; charset=utf-8' });
        return blob.arrayBuffer().then(sha256hex).then(function (h2) { if (h2 !== X.nh) throw new Error('nhash'); return blob; });
      });
    });
  }).catch(function () { onMode(0); return null; });
}
/* the new page is put in place: the page it replaces is kept first (complete), then the marker, then the page */
function keep(blob, b) {
  return caches.open(CACHE).then(function (c) {
    return c.match('./index.html').then(function (old) {
      return (old ? c.put(PREVK, old) : c.delete(PREVK)).catch(function () {});
    }).then(function () { return c.put(MARKK, new Response(JSON.stringify({ b: b, n: 0, t: Date.now() }))); })
      .then(function () { return c.put('./index.html', new Response(blob, { headers: { 'content-type': 'text/html; charset=utf-8' } })); });
  });
}
function pull(d, say) {
  d.size = (isFinite(+d.size) && +d.size > 0) ? +d.size : 0;   /* the page may send the check sum (text) in place of the size: only a real number is a size */
  var pageGot = 0, chunkGot = 0, tot = d.size || 0, last = 0, C = null, todo = [], mode = 'full', mediaTot = 0, t0 = Date.now(), J = null;
  function prog(force, phase) {
    var n = Date.now();
    if (force || n - last > 200) {
      last = n;
      var m = { type: 'afia-prog', got: pageGot + chunkGot, tot: tot, mode: mode };
      if (mode === 'delta') {
        m.full = d.size || 0;
        var el = (n - t0) / 1000;
        if (el > 1.5 && pageGot > 0) m.eta = Math.max(0, (tot - pageGot - chunkGot) / ((pageGot + chunkGot) / el));
      }
      if (phase) m.phase = phase;
      say(m);
    }
  }
  /* 1. what does this device lack? (a small file; if anything is unclear nothing is brought here and the lock page does it) */
  return fetch('latest.json?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return null; }).then(function (j) {
    J = (j && j.b === d.build) ? j : null;
    if (J && J.d && J.d.pl) d.size = J.d.pl; else if (J && J.n) d.size = J.n;   /* the size of the whole page, for the percentage and for «instead of N MB» */
    var L = (J && J.k) ? pkParse(J.k) : [];
    if (!L.length || !self.caches || !self.crypto || !crypto.subtle) return;
    return caches.open(PKC).then(function (c) { C = c; return pkMissing(c, L); }).then(function (m) {
      todo = m; mediaTot = m.reduce(function (a, it) { return a + it.x.z; }, 0); tot = (d.size || 0) + mediaTot;
    }).catch(function () { todo = []; C = null; mediaTot = 0; tot = d.size || 0; });
  }).then(function () {
    /* 2. the new page: by differences when it can be, else the whole page */
    t0 = Date.now();
    var onM = function (n) {
      if (n) { mode = 'delta'; tot = n + mediaTot; pageGot = 0; t0 = Date.now(); }
      else { mode = 'full'; tot = (d.size || 0) + mediaTot; pageGot = 0; }
    }, onB = function (n) { pageGot += n; prog(false); }, onV = function () { prog(true, 'verify'); };
    return alreadyKept(J, d.build).then(function (k) { if (k) return 'kept'; return tryPatch(J, onM, onB, onV).then(function (pb) { return pb || tryDelta(J, onM, onB, onV); }); });
  }).then(function (dblob) {
    if (dblob) return dblob;
    mode = 'full'; t0 = Date.now();
    return fetch('./index.html', { cache: 'reload' }).then(function (res) {
      if (!res || !res.ok) throw 'http ' + (res && res.status);
      var rd = res.body && res.body.getReader ? res.body.getReader() : null, parts = [];
      if (!rd) return res.blob();
      return (function pump() {
        return rd.read().then(function (x) {
          if (x.done) return new Blob(parts, { type: 'text/html; charset=utf-8' });
          parts.push(x.value); pageGot += x.value.length; prog(false);
          return pump();
        });
      })();
    });
  }).then(function (blob) {
    if (blob === 'kept') return;
    if (!blob || blob.size < 1000000) throw 'short';
    return keep(blob, d.build);
  }).then(function () {
    /* 3. the files the new page needs and this device lacks (one by one; a failure here is only skipped) */
    if (!C || !todo.length) return;
    return todo.reduce(function (p, it) {
      return p.then(function () {
        return pkFetch1(C, it, function (n) { chunkGot += n; prog(false); }).catch(function () {});
      });
    }, Promise.resolve());
  }).then(function () { say({ type: 'afia-ready', b: d.build }); }, function (err) { say({ type: 'afia-fail', why: String((err && err.message) || err) }); });
}
function check() {
  return fetch('latest.json?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
    if (j && j.b > B) return self.registration.showNotification('منصة عائلة العبدالله', { body: 'نزل إصدار أحدث. افتح المنصة ليتحدّث تلقائياً.', tag: 'nsr-upd', icon: 'icon-192.png' });
  }).catch(function () {});
}
self.addEventListener('periodicsync', function (e) { if (e.tag === 'afia-upd') e.waitUntil(check()); });
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) {
    for (var i = 0; i < l.length; i++) if ('focus' in l[i]) return l[i].focus();
    return self.clients.openWindow('./?src=app');
  }));
});

/* build 413 · the explicit refresh (address with ?b=N) is what the page asks for when it did not use the helper's own update talk (a slow phone wakes the helper late). The page patch is tried FIRST here too
   (a patch of about 1.5 MB instead of the whole page of about 25 MB on the wire). Anything that does not fit gives null, and the whole page is fetched from the network exactly as before. */
function viaPatch(r) {
  var m = /[?&]b=(\d+)/.exec(r.url), b = m ? +m[1] : 0;
  if (!b || typeof tryPatch !== 'function') return Promise.resolve(null);
  return fetch('latest.json?_=' + Date.now(), { cache: 'no-store' }).then(function (x) { return x.ok ? x.json() : null; }).then(function (j) {
    if (!j || j.b !== b) return null;
    return alreadyKept(j, b).then(function (k) {
      if (k) return caches.open(CACHE).then(function (c) { return c.match('./index.html'); }).then(function (hit) { return hit || null; });
      return tryPatch(j, function () {}, function () {}, function () {}).then(function (blob) {
        if (!blob || blob.size < 1000000) return null;
        return keep(blob, b).then(function () { return new Response(blob, { headers: { 'content-type': 'text/html; charset=utf-8' } }); });
      });
    });
  }).catch(function () { return null; });
}
