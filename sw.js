/* Al-Abdullah family platform · the page's worker · build 346
   It does three small things: it makes the page installable as an app, it keeps one copy of the page for opening without the internet
   (the page opens from that copy at once; a new build is brought by the page's own update, with a progress bar), and it can tell the phone that a newer build is out. */
var B = 390, CACHE = 'nsr-page', PAGE_N = 36994451;   /* PAGE_N: the length of the page of this build, for the count below */
self.addEventListener('install', function (e) { self.skipWaiting(); });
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
  e.respondWith(
    caches.open(CACHE).then(function (c) { return c.match('./index.html'); }).catch(function () { return null; }).then(function (cached) {
      if (cached && !forced) { fin(); return cached; }
      return fetch(r).then(function (res) {
        if (res && res.ok && res.type === 'basic' && !res.redirected) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { return c.put('./index.html', cp); }).catch(function () {}).then(function () { fin(); });
        } else fin();
        return (res && res.ok && res.type === 'basic') ? metered(res) : res;
      }, function (err) { fin(); if (cached) return cached; throw err; });
    })
  );
});
/* build 204 · the page's own update talk (it was written long ago and never answered): «are you there?» → «yes»; «bring build N» → the new page is fetched here, in the background, with progress,
   and kept; the page then starts it by itself. While it comes, the page in use goes on working. */
self.addEventListener('message', function (e) {
  var d = e.data || {}, src = e.source;
  function say(m) { try { if (src) src.postMessage(m); } catch (x) {} }
  if (d.type === 'afia-ping') { say({ type: 'afia-pong', b: B }); return; }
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
function pull(d, say) {
  var pageGot = 0, chunkGot = 0, tot = d.size || 0, last = 0, C = null, todo = [];
  function prog(force) {
    var n = Date.now();
    if (force || n - last > 200) { last = n; say({ type: 'afia-prog', got: pageGot + chunkGot, tot: tot }); }
  }
  /* 1. what does this device lack? (a small file; if anything is unclear nothing is brought here and the lock page does it) */
  return fetch('latest.json?_=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).catch(function () { return null; }).then(function (j) {
    var L = (j && j.b === d.build && j.k) ? pkParse(j.k) : [];
    if (!L.length || !self.caches || !self.crypto || !crypto.subtle) return;
    return caches.open(PKC).then(function (c) { C = c; return pkMissing(c, L); }).then(function (m) {
      todo = m; tot = (d.size || 0) + m.reduce(function (a, it) { return a + it.x.z; }, 0);
    }).catch(function () { todo = []; C = null; });
  }).then(function () {
    /* 2. the new page */
    return fetch('./index.html', { cache: 'reload' });
  }).then(function (res) {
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
  }).then(function (blob) {
    if (!blob || blob.size < 1000000) throw 'short';
    return caches.open(CACHE).then(function (c) {
      return c.put('./index.html', new Response(blob, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    });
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
