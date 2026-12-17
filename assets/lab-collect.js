/* Actor Lab collector (c1), site copy for gabrielfontaine.com. Source: floga22/website-profiling actor-lab/site/lab-collect.js.
   Same device, consistency and behavior signals as the lab, sent to this site's own /api/collect and /api/px, which save them to the lab's
   database (D1 actor-lab-data, table signals) tagged run_id "site:<host>" so site visits never mix with lab runs.
   Site differences from the lab copy (keep them when porting lab updates): the gate below (dev hosts and the owner switch, same as
   analytics.js and the site-insights kit), its own per-tab session id, and the extra fields site, audience and insightsLink in each record.
   The public IP check stays OFF. Never reads typed text, field values or which key was pressed; never asks for a permission. */
(function () {
  'use strict';
  var CVER = 'c1';
  /* SITE GATE: same rules as analytics.js and the site-insights kit. Dev and preview hosts run only with ?insights=on;
     a browser switched to owner mode with ?insights=owner (kit) is not recorded. */
  var host = location.hostname, q = new URLSearchParams(location.search).get('insights');
  if ((/\.pages\.dev$/.test(host) || host === 'localhost' || host === '127.0.0.1') && q !== 'on') return;
  try { if (q !== 'reset' && (q === 'owner' || localStorage.getItem('insights_owner') === '1')) return; } catch (e) {}
  /* PUBLIC IP CHECK: switched OFF. Set to true to turn it on (then build and deploy).
     When on, the page asks Cloudflare's public STUN server (stun.cloudflare.com:3478) for the address the visitor's network shows the
     outside world, and sends those addresses with the device record so the server can compare them with the address the page request
     came from. A different address can mean a VPN or proxy carried the page while the browser's own traffic went direct (a WebRTC leak).
     Trade-off: it contacts an outside server for every visit and stores real IP addresses of the visitor. See README "Public IP check". */
  var PUBLIC_IP_CHECK = false;
  var STUN_URL = 'stun:stun.cloudflare.com:3478';
  var t0 = performance.now();
  var now = function () { return Math.round(performance.now() - t0); };
  var ss = function (k, v) { try { if (v !== undefined) sessionStorage.setItem(k, v); return sessionStorage.getItem(k); } catch (e) { return null; } };
  var run = ''; /* the server tags every site record run_id "site:<host>" */
  var sid = ss('gfc.sid') || ss('gfc.sid', Math.random().toString(36).slice(2, 10) + Date.now().toString(36)) || '';
  var page = (function () { var p = location.pathname; return (p === '/' || p.slice(-1) === '/' || p.split('/').pop().indexOf('.') >= 0) ? p : p + '.html'; })();
  var probeErrors = [];
  function safe(name, fn) { try { var v = fn(); return v === undefined ? null : v; } catch (e) { if (probeErrors.length < 40) probeErrors.push(name + ':' + String((e && e.name) || e).slice(0, 30)); return null; } }
  function within(p, ms) { return Promise.race([Promise.resolve(p).catch(function () { return null; }), new Promise(function (r) { setTimeout(function () { r(null); }, ms); })]); }
  /* cyrb53: a short non-cryptographic hash, used so large values (canvas pixels, lists) travel as 14 hex characters */
  function hash(str) {
    str = String(str); var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  }
  var isNative = function (fn) { try { return typeof fn === 'function' && /\{\s*\[native code\]\s*\}\s*$/.test(Function.prototype.toString.call(fn)); } catch (e) { return null; } };
  var getter = function (proto, prop) { try { var d = Object.getOwnPropertyDescriptor(proto, prop); return d && d.get; } catch (e) { return null; } };

  /* ---------- 1. Navigator and client hints ---------- */
  function navInfo() {
    var n = navigator, o = {};
    ['userAgent', 'appVersion', 'appName', 'appCodeName', 'product', 'productSub', 'vendor', 'vendorSub', 'platform', 'oscpu', 'buildID', 'language',
     'cookieEnabled', 'doNotTrack', 'globalPrivacyControl', 'hardwareConcurrency', 'deviceMemory', 'maxTouchPoints', 'pdfViewerEnabled', 'webdriver', 'onLine']
      .forEach(function (k) { o[k] = safe('nav.' + k, function () { return n[k]; }); });
    o.languages = safe('nav.languages', function () { return n.languages ? Array.prototype.slice.call(n.languages, 0, 10) : null; });
    o.windowDoNotTrack = safe('nav.wdnt', function () { return window.doNotTrack; });
    o.javaEnabled = safe('nav.java', function () { return n.javaEnabled ? n.javaEnabled() : null; });
    o.plugins = safe('nav.plugins', function () { return Array.prototype.slice.call(n.plugins || [], 0, 20).map(function (p) { return p.name + '|' + p.filename; }); });
    o.pluginsLength = safe('nav.pluginsLen', function () { return n.plugins ? n.plugins.length : null; });
    o.mimeTypesLength = safe('nav.mimeLen', function () { return n.mimeTypes ? n.mimeTypes.length : null; });
    o.pluginsIsPluginArray = safe('nav.pluginsProto', function () { return typeof PluginArray !== 'undefined' && n.plugins instanceof PluginArray; });
    o.connection = safe('nav.conn', function () { var c = n.connection; return c ? { effectiveType: c.effectiveType, rtt: c.rtt, downlink: c.downlink, saveData: c.saveData, type: c.type || null } : null; });
    o.uaData = safe('nav.uad', function () { var u = n.userAgentData; return u ? { brands: (u.brands || []).map(function (b) { return b.brand + ' ' + b.version; }), mobile: u.mobile, platform: u.platform } : null; });
    o.memoryLimit = safe('perf.memory', function () { return performance.memory ? performance.memory.jsHeapSizeLimit : null; });
    return o;
  }
  function navAsync() {
    var n = navigator, out = {};
    var hi = n.userAgentData && n.userAgentData.getHighEntropyValues ? within(n.userAgentData.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'uaFullVersion', 'fullVersionList', 'wow64', 'formFactors']), 1200)
      .then(function (v) { if (v) out.uaHigh = { architecture: v.architecture, bitness: v.bitness, model: v.model, platformVersion: v.platformVersion, uaFullVersion: v.uaFullVersion, fullVersionList: (v.fullVersionList || []).map(function (b) { return b.brand + ' ' + b.version; }), wow64: v.wow64, formFactors: v.formFactors || null }; }) : null;
    /* keyboard layout: only whether three letter keys are where a QWERTY, AZERTY or QWERTZ layout puts them (names the layout family, nothing typed) */
    var kb = n.keyboard && n.keyboard.getLayoutMap ? within(n.keyboard.getLayoutMap(), 800).then(function (m) {
      if (!m) return; var q = m.get('KeyQ'), w = m.get('KeyW'), y = m.get('KeyY');
      out.keyboardLayout = q === 'a' ? 'azerty' : (y === 'z' ? 'qwertz' : (q === 'q' && w === 'w' ? 'qwerty' : 'other')); out.keyboardLayoutSize = m.size;
    }) : null;
    var st = n.storage && n.storage.estimate ? within(n.storage.estimate(), 800).then(function (e) { if (e) out.storageQuotaMB = Math.round((e.quota || 0) / 1048576); }) : null;
    var pe = n.storage && n.storage.persisted ? within(n.storage.persisted(), 800).then(function (v) { out.storagePersisted = v; }) : null;
    return Promise.all([hi, kb, st, pe]).then(function () { return out; });
  }

  /* ---------- 2. Screen and window ---------- */
  function screenInfo() {
    var s = window.screen || {}, w = window, vv = w.visualViewport;
    return {
      width: s.width, height: s.height, availWidth: s.availWidth, availHeight: s.availHeight, availLeft: s.availLeft === undefined ? null : s.availLeft, availTop: s.availTop === undefined ? null : s.availTop,
      colorDepth: s.colorDepth, pixelDepth: s.pixelDepth, dpr: w.devicePixelRatio,
      orientation: safe('scr.orient', function () { return s.orientation ? [s.orientation.type, s.orientation.angle] : null; }), isExtended: s.isExtended === undefined ? null : s.isExtended,
      inner: [w.innerWidth, w.innerHeight], outer: [w.outerWidth, w.outerHeight], screenXY: [w.screenX, w.screenY],
      clientWH: [document.documentElement.clientWidth, document.documentElement.clientHeight],
      visualViewport: vv ? [Math.round(vv.width), Math.round(vv.height), +vv.scale.toFixed(2)] : null,
      historyLength: history.length, framesInWindow: w.length, isTopWindow: safe('scr.top', function () { return w.self === w.top; }),
      toolbarVisible: safe('scr.toolbar', function () { return w.toolbar ? w.toolbar.visible : null; }), menubarVisible: safe('scr.menubar', function () { return w.menubar ? w.menubar.visible : null; }),
      referrerHost: safe('scr.ref', function () { return document.referrer ? new URL(document.referrer).host : ''; })
    };
  }

  /* ---------- 3. Display preferences (CSS media queries) ---------- */
  function mediaQueries() {
    var mm = function (q) { try { return matchMedia(q).matches; } catch (e) { return null; } };
    var pick = function (f, vals) { for (var i = 0; i < vals.length; i++) if (mm('(' + f + ':' + vals[i] + ')')) return vals[i]; return null; };
    return {
      colorGamut: pick('color-gamut', ['rec2020', 'p3', 'srgb']), dynamicRange: pick('dynamic-range', ['high', 'standard']), videoDynamicRange: pick('video-dynamic-range', ['high', 'standard']),
      colorScheme: pick('prefers-color-scheme', ['dark', 'light']), reducedMotion: pick('prefers-reduced-motion', ['reduce', 'no-preference']), reducedTransparency: pick('prefers-reduced-transparency', ['reduce', 'no-preference']),
      contrast: pick('prefers-contrast', ['more', 'less', 'custom', 'no-preference']), forcedColors: pick('forced-colors', ['active', 'none']), invertedColors: pick('inverted-colors', ['inverted', 'none']),
      hover: pick('hover', ['hover', 'none']), anyHover: pick('any-hover', ['hover', 'none']), pointer: pick('pointer', ['fine', 'coarse', 'none']), anyPointer: pick('any-pointer', ['fine', 'coarse', 'none']),
      monochrome: mm('(monochrome)'), displayMode: pick('display-mode', ['fullscreen', 'standalone', 'minimal-ui', 'browser']), update: pick('update', ['fast', 'slow', 'none']),
      scripting: pick('scripting', ['enabled', 'initial-only', 'none']), overflowBlock: pick('overflow-block', ['scroll', 'optional-paged', 'paged', 'none'])
    };
  }

  /* ---------- 4. Time zone and locale ---------- */
  function tzOffsetFromIntl(tz) {
    try { var p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date()).filter(function (x) { return x.type === 'timeZoneName'; })[0].value;
      var m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(p); return m ? (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10)) : 0; } catch (e) { return null; }
  }
  function tzInfo() {
    var ro = safe('tz.ro', function () { return Intl.DateTimeFormat().resolvedOptions(); }) || {};
    var d = new Date(), y = d.getFullYear();
    var o = {
      timeZone: ro.timeZone || null, locale: ro.locale || null, calendar: ro.calendar || null, numberingSystem: ro.numberingSystem || null,
      hourCycle: safe('tz.hc', function () { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle; }),
      offsetNow: d.getTimezoneOffset(), offsetJan: new Date(y, 0, 1).getTimezoneOffset(), offsetJul: new Date(y, 6, 1).getTimezoneOffset(),
      dateStringZone: safe('tz.ds', function () { var m = /\(([^)]+)\)/.exec(d.toString()); return m ? m[1] : null; }),
      sampleDate: safe('tz.fmt', function () { return new Date(Date.UTC(2020, 11, 31, 23, 59, 59)).toLocaleString(); }),
      sampleNumber: safe('tz.num', function () { return (1234567.891).toLocaleString(); }),
      numberLocale: safe('tz.nl', function () { return new Intl.NumberFormat().resolvedOptions().locale; }),
      collatorLocale: safe('tz.col', function () { return new Intl.Collator().resolvedOptions().locale; }),
      timeZonesSupported: safe('tz.sup', function () { return Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone').length : null; })
    };
    o.intlOffset = o.timeZone ? tzOffsetFromIntl(o.timeZone) : null; /* minutes east of UTC */
    o.offsetAgrees = o.intlOffset === null ? null : o.intlOffset === -o.offsetNow; /* a patched time zone often changes one of the two */
    return o;
  }

  /* ---------- 5. Fonts (width test against three base families; no font list API, no prompt) ---------- */
  var FONTS = ['Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Trebuchet MS', 'Comic Sans MS', 'Impact', 'Verdana', 'Tahoma',
    'Helvetica Neue', 'Menlo', 'Monaco', 'Avenir', 'Avenir Next', 'Futura', 'Gill Sans', 'Optima', 'Geneva', 'Lucida Grande', 'Apple Color Emoji', 'Hiragino Sans', 'PingFang SC', 'Apple SD Gothic Neo', 'Baskerville', 'Didot', 'Chalkboard', 'Marker Felt', 'Skia',
    'Segoe UI', 'Calibri', 'Cambria', 'Consolas', 'Candara', 'Constantia', 'Corbel', 'Segoe UI Emoji', 'MS Gothic', 'Microsoft YaHei', 'Malgun Gothic', 'Franklin Gothic Medium', 'Gabriola', 'Ebrima', 'Leelawadee UI', 'Bahnschrift', 'Cascadia Code', 'Sitka Text',
    'DejaVu Sans', 'Liberation Sans', 'Liberation Mono', 'Ubuntu', 'Noto Sans', 'Noto Color Emoji', 'Cantarell', 'Droid Sans', 'FreeSans', 'Nimbus Sans',
    'Roboto', 'Noto Sans CJK SC',
    'Arial Narrow', 'Book Antiqua', 'Century Gothic', 'Garamond', 'Palatino Linotype', 'Minion Pro', 'Myriad Pro', 'Source Code Pro'];
  function fontInfo() {
    var c = document.createElement('canvas').getContext('2d'); if (!c) return null;
    var txt = 'mmmmmmmmmmlli WQ@#', base = ['monospace', 'sans-serif', 'serif'], bw = {};
    base.forEach(function (b) { c.font = '72px ' + b; bw[b] = c.measureText(txt).width; });
    var present = FONTS.filter(function (f) { return base.some(function (b) { c.font = '72px "' + f + '",' + b; return c.measureText(txt).width !== bw[b]; }); });
    return { tested: FONTS.length, count: present.length, present: present, hash: hash(present.join(',')), baseWidths: [bw.monospace, bw['sans-serif'], bw.serif].map(function (x) { return Math.round(x * 100) / 100; }) };
  }

  /* ---------- 6. Canvas ---------- */
  function drawCanvas() {
    var cv = document.createElement('canvas'); cv.width = 240; cv.height = 60; var x = cv.getContext('2d');
    x.textBaseline = 'top'; x.font = '16px Arial'; x.fillStyle = '#f60'; x.fillRect(100, 1, 62, 20);
    x.fillStyle = '#069'; x.fillText('Actor Lab, ok? \u{1F600}\u{1F916}', 2, 15);
    x.fillStyle = 'rgba(102,204,0,0.7)'; x.font = '18px serif'; x.fillText('Cwm fjordbank glyphs vext quiz', 4, 35);
    var g = x.createLinearGradient(0, 0, 240, 0); g.addColorStop(0, 'red'); g.addColorStop(1, 'blue'); x.fillStyle = g;
    x.beginPath(); x.arc(200, 40, 15, 0, Math.PI * 2, true); x.arc(200, 40, 7, 0, Math.PI * 2, true); x.fill('evenodd');
    return cv.toDataURL();
  }
  function canvasInfo() {
    var a = drawCanvas(), b = drawCanvas();
    var o = { hash: hash(a), stable: a === b, dataLength: a.length };
    o.winding = safe('cv.wind', function () { var x = document.createElement('canvas').getContext('2d'); x.rect(0, 0, 10, 10); x.rect(2, 2, 6, 6); return x.isPointInPath(5, 5, 'evenodd') === false; });
    /* a solid red pixel read back exactly as drawn: anti-fingerprint noise changes it */
    o.pixelExact = safe('cv.px', function () { var c = document.createElement('canvas'); c.width = c.height = 4; var x = c.getContext('2d'); x.fillStyle = 'rgb(255,0,0)'; x.fillRect(0, 0, 4, 4); var d = x.getImageData(1, 1, 1, 1).data; return d[0] === 255 && d[1] === 0 && d[2] === 0 && d[3] === 255; });
    o.textMetricsHash = safe('cv.tm', function () { var x = document.createElement('canvas').getContext('2d'); x.font = '20px sans-serif'; var m = x.measureText('Ag\u{1F600}é'); return hash([m.width, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent, m.actualBoundingBoxLeft, m.actualBoundingBoxRight].join(',')); });
    return o;
  }

  /* ---------- 7. WebGL and WebGPU ---------- */
  function webglInfo() {
    var c = document.createElement('canvas'), gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!gl) return { supported: false };
    var o = { supported: true }, P = function (k) { try { var v = gl.getParameter(gl[k]); return (v && v.length !== undefined && typeof v !== 'string') ? Array.prototype.slice.call(v) : v; } catch (e) { return null; } };
    o.version = P('VERSION'); o.shadingLanguage = P('SHADING_LANGUAGE_VERSION'); o.vendor = P('VENDOR'); o.renderer = P('RENDERER');
    var dbg = safe('gl.dbg', function () { return gl.getExtension('WEBGL_debug_renderer_info'); });
    o.unmaskedVendor = dbg ? safe('gl.uv', function () { return gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL); }) : null;
    o.unmaskedRenderer = dbg ? safe('gl.ur', function () { return gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL); }) : null;
    o.params = {};
    ['MAX_TEXTURE_SIZE', 'MAX_RENDERBUFFER_SIZE', 'MAX_VIEWPORT_DIMS', 'MAX_VERTEX_ATTRIBS', 'MAX_VERTEX_UNIFORM_VECTORS', 'MAX_FRAGMENT_UNIFORM_VECTORS', 'MAX_VARYING_VECTORS',
     'MAX_COMBINED_TEXTURE_IMAGE_UNITS', 'MAX_TEXTURE_IMAGE_UNITS', 'MAX_VERTEX_TEXTURE_IMAGE_UNITS', 'MAX_CUBE_MAP_TEXTURE_SIZE', 'ALIASED_LINE_WIDTH_RANGE', 'ALIASED_POINT_SIZE_RANGE',
     'RED_BITS', 'GREEN_BITS', 'BLUE_BITS', 'ALPHA_BITS', 'DEPTH_BITS', 'STENCIL_BITS', 'SUBPIXEL_BITS', 'SAMPLES', 'SAMPLE_BUFFERS'].forEach(function (k) { o.params[k] = P(k); });
    o.maxAnisotropy = safe('gl.aniso', function () { var e = gl.getExtension('EXT_texture_filter_anisotropic'); return e ? gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : null; });
    o.extensions = safe('gl.ext', function () { return gl.getSupportedExtensions() || []; }) || [];
    o.extensionsCount = o.extensions.length; o.extensionsHash = hash(o.extensions.join(',')); delete o.extensions;
    o.precision = safe('gl.prec', function () { return ['VERTEX_SHADER', 'FRAGMENT_SHADER'].map(function (s) { var p = gl.getShaderPrecisionFormat(gl[s], gl.HIGH_FLOAT); return [p.rangeMin, p.rangeMax, p.precision]; }); });
    o.antialias = safe('gl.aa', function () { return gl.getContextAttributes().antialias; });
    o.paramsHash = hash(JSON.stringify(o.params) + o.maxAnisotropy + JSON.stringify(o.precision));
    /* render one colored triangle and hash the pixels: GPU and driver show through */
    o.imageHash = safe('gl.img', function () {
      c.width = c.height = 32; gl.viewport(0, 0, 32, 32);
      var vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, 'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}'); gl.compileShader(vs);
      var fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, 'precision mediump float;varying vec2 v;void main(){gl_FragColor=vec4(v.x*.5+.5,v.y*.7+.3,sin(v.x*3.1)*.5+.5,1.);}'); gl.compileShader(fs);
      var pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr); gl.useProgram(pr);
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.9, -0.8, 0.85, -0.6, 0.1, 0.9]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
      var px = new Uint8Array(32 * 32 * 4); gl.readPixels(0, 0, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, px); return hash(Array.prototype.join.call(px, ''));
    });
    var gl2 = safe('gl2', function () { return document.createElement('canvas').getContext('webgl2'); });
    o.webgl2 = !!gl2;
    if (gl2) o.webgl2Params = safe('gl2.p', function () { return { MAX_SAMPLES: gl2.getParameter(gl2.MAX_SAMPLES), MAX_3D_TEXTURE_SIZE: gl2.getParameter(gl2.MAX_3D_TEXTURE_SIZE), MAX_DRAW_BUFFERS: gl2.getParameter(gl2.MAX_DRAW_BUFFERS), MAX_UNIFORM_BLOCK_SIZE: gl2.getParameter(gl2.MAX_UNIFORM_BLOCK_SIZE) }; });
    return o;
  }
  function webgpuInfo() {
    if (!navigator.gpu || !navigator.gpu.requestAdapter) return Promise.resolve({ supported: false });
    return within(navigator.gpu.requestAdapter(), 1500).then(function (a) {
      if (!a) return { supported: true, adapter: false };
      var info = a.info || {};
      return { supported: true, adapter: true, vendor: info.vendor || null, architecture: info.architecture || null, device: info.device || null, description: info.description || null,
               isFallback: a.isFallbackAdapter === undefined ? (info.isFallbackAdapter === undefined ? null : info.isFallbackAdapter) : a.isFallbackAdapter,
               featuresCount: a.features ? a.features.size : null, maxTexture2D: a.limits ? a.limits.maxTextureDimension2D : null };
    });
  }

  /* ---------- 8. Audio ---------- */
  function audioInfo() {
    var o = {};
    var AC = window.AudioContext || window.webkitAudioContext;
    /* a stopped context only to read its properties; it never plays a sound and is closed at once */
    if (AC) safe('au.ctx', function () { var c = new AC(); o.sampleRate = c.sampleRate; o.baseLatency = c.baseLatency === undefined ? null : c.baseLatency; o.maxChannelCount = c.destination.maxChannelCount; o.stateAtLoad = c.state; if (c.close) c.close().catch(function () {}); });
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.resolve(o);
    return within(new Promise(function (res) {
      var c = new OAC(1, 5000, 44100), osc = c.createOscillator(), cmp = c.createDynamicsCompressor();
      osc.type = 'triangle'; osc.frequency.value = 10000;
      [['threshold', -50], ['knee', 40], ['ratio', 12], ['attack', 0], ['release', 0.25]].forEach(function (p) { if (cmp[p[0]] && cmp[p[0]].setValueAtTime) cmp[p[0]].setValueAtTime(p[1], c.currentTime); });
      osc.connect(cmp); cmp.connect(c.destination); osc.start(0);
      c.oncomplete = function (e) { var d = e.renderedBuffer.getChannelData(0), s = 0; for (var i = 4500; i < 5000; i++) s += Math.abs(d[i]); res(+s.toFixed(6)); };
      var r = c.startRendering(); if (r && r.catch) r.catch(function () { res(null); });
    }), 1500).then(function (v) { o.offlineSum = v; return o; });
  }

  /* ---------- 9. Media, codecs, voices, permissions ---------- */
  var CODECS = ['video/mp4; codecs="avc1.42E01E"', 'video/mp4; codecs="hev1.1.6.L93.B0"', 'video/webm; codecs="vp8"', 'video/webm; codecs="vp9"', 'video/mp4; codecs="av01.0.05M.08"',
    'video/ogg; codecs="theora"', 'application/vnd.apple.mpegurl', 'audio/mpeg', 'audio/mp4; codecs="mp4a.40.2"', 'audio/ogg; codecs="vorbis"', 'audio/ogg; codecs="opus"', 'audio/wav', 'audio/flac', 'audio/aac'];
  var PERMS = ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read', 'clipboard-write', 'persistent-storage', 'midi', 'background-sync', 'accelerometer', 'gyroscope', 'magnetometer', 'screen-wake-lock', 'idle-detection', 'storage-access', 'local-fonts'];
  function mediaInfo() {
    var v = document.createElement('video'), o = { canPlay: {} };
    CODECS.forEach(function (t) { o.canPlay[t] = safe('cp', function () { return v.canPlayType(t) || 'no'; }); });
    o.mse = safe('mse', function () { var M = window.MediaSource; return M ? [M.isTypeSupported('video/mp4; codecs="avc1.42E01E"'), M.isTypeSupported('video/webm; codecs="vp9"'), M.isTypeSupported('video/mp4; codecs="av01.0.05M.08"')] : null; });
    o.codecsHash = hash(JSON.stringify(o.canPlay) + JSON.stringify(o.mse));
    return o;
  }
  function voicesInfo() {
    return new Promise(function (res) {
      if (!window.speechSynthesis) return res(null);
      var done = false, out = function () { if (done) return; done = true; var v = []; try { v = speechSynthesis.getVoices(); } catch (e) {}
        var def = v.filter(function (x) { return x.default; })[0];
        res({ count: v.length, local: v.filter(function (x) { return x.localService; }).length, defaultLang: def ? def.lang : null, langs: Array.from(new Set(v.map(function (x) { return x.lang; }))).length, namesHash: hash(v.map(function (x) { return x.name; }).join(',')) }); };
      try { if (speechSynthesis.getVoices().length) return out(); speechSynthesis.addEventListener('voiceschanged', out); } catch (e) {}
      setTimeout(out, 1200);
    });
  }
  function permsInfo() {
    if (!navigator.permissions || !navigator.permissions.query) return Promise.resolve(null);
    var o = {};
    return Promise.all(PERMS.map(function (name) { return within(navigator.permissions.query({ name: name }).then(function (p) { o[name] = p.state; }, function () { o[name] = 'unsupported'; }), 600); }))
      .then(function () { o.notificationApi = (window.Notification && Notification.permission) || null; return o; });
  }
  function drmInfo() {
    /* Chromium family only: Firefox can show a bar when DRM is off. Asks the browser, not the user. */
    if (!window.chrome || !navigator.requestMediaKeySystemAccess) return Promise.resolve(null);
    var cfg = [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }];
    return within(navigator.requestMediaKeySystemAccess('com.widevine.alpha', cfg).then(function () { return true; }, function () { return false; }), 1000).then(function (v) { return { widevine: v }; });
  }

  /* ---------- 10. Browser features, storage, engine ---------- */
  var APIS = ['navigator.bluetooth', 'navigator.usb', 'navigator.hid', 'navigator.serial', 'navigator.gpu', 'navigator.xr', 'navigator.share', 'navigator.canShare', 'navigator.clipboard', 'navigator.credentials',
    'navigator.contacts', 'navigator.wakeLock', 'navigator.locks', 'navigator.storage', 'navigator.serviceWorker', 'navigator.mediaSession', 'navigator.presentation', 'navigator.virtualKeyboard', 'navigator.ink',
    'navigator.login', 'navigator.windowControlsOverlay', 'navigator.setAppBadge', 'navigator.getInstalledRelatedApps', 'navigator.scheduling', 'navigator.getBattery', 'navigator.vibrate', 'navigator.mediaDevices',
    'window.PublicKeyCredential', 'window.PaymentRequest', 'window.Notification', 'window.SharedArrayBuffer', 'window.Atomics', 'window.WebAssembly', 'window.OffscreenCanvas', 'window.BarcodeDetector',
    'window.EyeDropper', 'window.showOpenFilePicker', 'window.documentPictureInPicture', 'window.trustedTypes', 'window.cookieStore', 'window.IdleDetector', 'window.NDEFReader', 'window.speechSynthesis',
    'window.SpeechRecognition', 'window.webkitSpeechRecognition', 'window.openDatabase', 'window.indexedDB', 'window.caches', 'window.RTCPeerConnection', 'window.Worker', 'window.SharedWorker',
    'window.BroadcastChannel', 'window.ApplePaySession', 'window.safari', 'window.InstallTrigger', 'document.startViewTransition', 'document.fonts', 'CSS.highlights'];
  function featureInfo() {
    var o = { apis: {} };
    APIS.forEach(function (p) { var parts = p.split('.'); o.apis[p] = safe('api', function () { var root = parts[0] === 'window' ? window : parts[0] === 'navigator' ? navigator : parts[0] === 'document' ? document : window[parts[0]]; return root != null && parts[1] in root ? 1 : 0; }); });
    o.apisHash = hash(JSON.stringify(o.apis));
    o.cssSupports = {};
    ['selector(:has(a))', 'text-wrap: balance', 'anchor-name: --a', 'field-sizing: content', 'color: color-mix(in srgb, red, blue)', 'view-transition-name: a', 'interpolate-size: allow-keywords', '-webkit-touch-callout: none']
      .forEach(function (q) { o.cssSupports[q] = safe('css', function () { return q.indexOf('selector(') === 0 ? CSS.supports(q) : CSS.supports.apply(CSS, q.split(': ')); }); });
    o.isSecureContext = window.isSecureContext; o.crossOriginIsolated = window.crossOriginIsolated === undefined ? null : window.crossOriginIsolated;
    o.localStorageWorks = safe('ls', function () { localStorage.setItem('lab.t', '1'); localStorage.removeItem('lab.t'); return true; });
    /* JS engine and math library: the same browser on another OS or engine rounds differently */
    o.engine = {
      evalToStringLength: safe('eng.eval', function () { return eval.toString().length; }), // eslint-disable-line no-eval
      errorMessage: safe('eng.err', function () { try { null.x; } catch (e) { return String(e.message).slice(0, 60); } }),
      stackFormat: safe('eng.stack', function () { var s = new Error('x').stack || ''; return s.indexOf('    at ') >= 0 ? 'v8' : (s.indexOf('@') >= 0 ? 'gecko-or-jsc' : 'other'); }),
      mathHash: hash([Math.tan(-1e300), Math.sin(1e300), Math.acosh(1e300), Math.expm1(1), Math.cbrt(Math.PI), Math.log1p(10), Math.sinh(1), Math.atanh(0.5), Math.pow(Math.PI, -100)].join(','))
    };
    return o;
  }
  function passkeyInfo() {
    var P = window.PublicKeyCredential, o = {};
    if (!P) return Promise.resolve(null);
    return Promise.all([
      P.isUserVerifyingPlatformAuthenticatorAvailable ? within(P.isUserVerifyingPlatformAuthenticatorAvailable(), 800).then(function (v) { o.platformAuthenticator = v; }) : null,
      P.isConditionalMediationAvailable ? within(P.isConditionalMediationAvailable(), 800).then(function (v) { o.conditionalMediation = v; }) : null,
      P.getClientCapabilities ? within(P.getClientCapabilities(), 800).then(function (v) { o.capabilitiesCount = v ? Object.keys(v).filter(function (k) { return v[k]; }).length : null; }) : null
    ]).then(function () { return o; });
  }
  /* ICE candidate TYPES only by default: no STUN server, no addresses sent. Real desktops usually offer an mDNS (.local) host candidate.
     With PUBLIC_IP_CHECK on, it also asks the public STUN server and keeps the public (srflx) addresses it returns, at most 4. */
  function iceInfo() {
    if (!window.RTCPeerConnection) return Promise.resolve(null);
    return new Promise(function (res) {
      var o = { host: 0, mdns: 0, ipv6Host: 0, srflx: 0, relay: 0, total: 0, publicIpCheck: PUBLIC_IP_CHECK }, pc;
      if (PUBLIC_IP_CHECK) o.publicIps = [];
      try { pc = new RTCPeerConnection({ iceServers: PUBLIC_IP_CHECK ? [{ urls: STUN_URL }] : [] }); } catch (e) { return res({ error: true }); }
      var fin = function () { try { pc.close(); } catch (e) {} res(o); };
      pc.onicecandidate = function (e) {
        if (!e.candidate) return fin();
        var c = e.candidate.candidate || ''; o.total++;
        if (/ typ host/.test(c)) { o.host++; if (/\.local /.test(c)) o.mdns++; else if (/ [0-9a-f]*:[0-9a-f:]+ /i.test(c)) o.ipv6Host++; }
        else if (/ typ srflx/.test(c)) { o.srflx++; if (PUBLIC_IP_CHECK) { var a = (e.candidate.address || c.split(' ')[4] || ''); if (a && o.publicIps.indexOf(a) < 0 && o.publicIps.length < 4) o.publicIps.push(a); } }
        else if (/ typ relay/.test(c)) o.relay++;
      };
      try { pc.createDataChannel('lab'); pc.createOffer().then(function (d) { return pc.setLocalDescription(d); }).catch(fin); } catch (e) { fin(); }
      setTimeout(fin, PUBLIC_IP_CHECK ? 3000 : 1500);
    });
  }

  /* ---------- 11. Automation tells ---------- */
  var GLOBALS = ['callPhantom', '_phantom', '__nightmare', 'domAutomation', 'domAutomationController', '__webdriver_script_fn', '__playwright', '__pwInitScripts', '__playwright__binding__',
    '__puppeteer_evaluation_script__', '_Selenium_IDE_Recorder', '__lastWatirAlert', '__webdriver_evaluate', '__selenium_evaluate', '__fxdriver_unwrapped', '_WEBDRIVER_ELEM_CACHE', '__webdriverFunc',
    'Cypress', '__coverage__', 'Buffer', 'process', 'require', 'spawn', 'emit'];
  function automationInfo() {
    var n = navigator, w = window, o = {};
    o.webdriver = n.webdriver === true;
    o.webdriverOnPrototype = safe('au.wdp', function () { return 'webdriver' in Navigator.prototype; });
    o.navigatorOwnProps = safe('au.own', function () { return Object.getOwnPropertyNames(n).slice(0, 20); }); /* real browsers: none */
    o.globalsFound = GLOBALS.filter(function (k) { try { return k in w; } catch (e) { return false; } });
    o.windowNameHits = safe('au.wn', function () { return Object.getOwnPropertyNames(w).filter(function (k) { return /cdc_|playwright|puppeteer|selenium|webdriver|nightmare|domautomation|ghost|__pw|stealth/i.test(k); }).slice(0, 20); });
    o.documentNameHits = safe('au.dn', function () { return Object.keys(document).filter(function (k) { return /^\$?cdc_|^__(webdriver|selenium|driver)/i.test(k); }).slice(0, 10); });
    o.htmlAttrs = safe('au.ha', function () { return Array.prototype.map.call(document.documentElement.attributes, function (a) { return a.name; }).slice(0, 20); }); /* names only: extensions and agent tools tag the page */
    o.bodyAttrs = safe('au.ba', function () { return document.body ? Array.prototype.map.call(document.body.attributes, function (a) { return a.name; }).slice(0, 20) : null; });
    o.headlessUA = /HeadlessChrome|Headless/i.test(n.userAgent);
    o.chromeObject = safe('au.chr', function () { return w.chrome ? Object.keys(w.chrome).slice(0, 15) : null; });
    o.chromeRuntime = safe('au.rt', function () { return !!(w.chrome && w.chrome.runtime); });
    o.outerZero = w.outerWidth === 0 || w.outerHeight === 0;
    o.noBrowserChrome = w.outerHeight === w.innerHeight && w.outerWidth === w.innerWidth;
    o.defaultHeadlessScreen = screen.width === 800 && screen.height === 600;
    o.softwareGpu = null; /* filled after WebGL */
    o.hasFocusAtLoad = document.hasFocus(); o.visibilityAtLoad = document.visibilityState; o.prerendering = document.prerendering === undefined ? null : document.prerendering; o.wasDiscarded = document.wasDiscarded === undefined ? null : document.wasDiscarded;
    o.notificationMismatch = null; /* filled after permissions: headless Chrome says "denied" here and "prompt" in permissions */
    /* patched APIs: stealth tools replace these with script functions; a real browser shows native code */
    var checks = {
      'Function.toString': Function.prototype.toString,
      'nav.webdriver': getter(Navigator.prototype, 'webdriver'), 'nav.userAgent': getter(Navigator.prototype, 'userAgent'), 'nav.platform': getter(Navigator.prototype, 'platform'),
      'nav.languages': getter(Navigator.prototype, 'languages'), 'nav.plugins': getter(Navigator.prototype, 'plugins'), 'nav.hardwareConcurrency': getter(Navigator.prototype, 'hardwareConcurrency'),
      'nav.deviceMemory': getter(Navigator.prototype, 'deviceMemory'), 'screen.width': getter(Screen.prototype, 'width'),
      'canvas.toDataURL': w.HTMLCanvasElement && HTMLCanvasElement.prototype.toDataURL, 'canvas.getContext': w.HTMLCanvasElement && HTMLCanvasElement.prototype.getContext,
      'ctx2d.getImageData': w.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype.getImageData, 'ctx2d.measureText': w.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype.measureText,
      'webgl.getParameter': w.WebGLRenderingContext && WebGLRenderingContext.prototype.getParameter, 'permissions.query': w.Permissions && Permissions.prototype.query,
      'date.getTimezoneOffset': Date.prototype.getTimezoneOffset, 'intl.resolvedOptions': Intl.DateTimeFormat.prototype.resolvedOptions,
      'audio.getChannelData': w.AudioBuffer && AudioBuffer.prototype.getChannelData, 'element.attachShadow': Element.prototype.attachShadow,
      'mediaDevices.enumerateDevices': w.MediaDevices && MediaDevices.prototype.enumerateDevices, 'window.fetchIsLabWrapped': null
    };
    o.patched = Object.keys(checks).filter(function (k) { return checks[k] && isNative(checks[k]) === false; });
    o.toStringOfToString = safe('au.tts', function () { return isNative(Function.prototype.toString.toString); }); /* a patched toString that hides itself still fails this */
    o.stackHits = safe('au.stk', function () { var s = new Error('x').stack || ''; return ['puppeteer_evaluation_script', 'pptr:', '__playwright', 'UtilityScript', 'evaluate', '@chrome-extension', 'chrome-extension://'].filter(function (t) { return s.indexOf(t) >= 0; }); });
    o.devtoolsGapGuess = (w.outerWidth - w.innerWidth > 160) || (w.outerHeight - w.innerHeight > 160);
    return o;
  }

  /* ---------- 12. Consistency: the same questions asked of a worker and an iframe, and the page's own claims compared ---------- */
  function osFromUA(ua) { return /Windows/.test(ua) ? 'windows' : /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : /CrOS/.test(ua) ? 'chromeos' : /Linux/.test(ua) ? 'linux' : 'other'; }
  function osFromPlatform(p) { p = String(p || ''); return /Win/.test(p) ? 'windows' : /iPhone|iPad|iPod/.test(p) ? 'ios' : /Mac/.test(p) ? 'mac' : /Android/i.test(p) ? 'android' : /CrOS|Chrome OS/.test(p) ? 'chromeos' : /Linux/.test(p) ? 'linux' : (p ? 'other' : null); }
  function workerInfo() {
    if (!window.Worker || !window.Blob || !window.URL) return Promise.resolve(null);
    var src = 'var n=self.navigator,r={};try{r.ua=n.userAgent;r.platform=n.platform;r.hc=n.hardwareConcurrency;r.dm=n.deviceMemory||null;r.languages=n.languages?Array.prototype.slice.call(n.languages,0,10):null;r.webdriver=n.webdriver===true;' +
      'r.tz=Intl.DateTimeFormat().resolvedOptions().timeZone;r.uad=n.userAgentData?n.userAgentData.platform:null;' +
      'try{var c=new OffscreenCanvas(1,1).getContext("webgl"),e=c&&c.getExtension("WEBGL_debug_renderer_info");r.gpu=e?c.getParameter(e.UNMASKED_RENDERER_WEBGL):null;}catch(x){r.gpu=null;}}catch(e){r.err=String(e).slice(0,40);}postMessage(r);';
    return within(new Promise(function (res) {
      try { var u = URL.createObjectURL(new Blob([src], { type: 'application/javascript' })), wk = new Worker(u);
        wk.onmessage = function (e) { res(e.data); wk.terminate(); URL.revokeObjectURL(u); }; wk.onerror = function () { res({ blocked: true }); };
      } catch (e) { res({ blocked: true }); }
    }), 1500);
  }
  function iframeInfo() {
    return safe('ifr', function () {
      var f = document.createElement('iframe'); f.style.display = 'none'; f.setAttribute('aria-hidden', 'true'); f.srcdoc = '<!doctype html>'; document.body.appendChild(f);
      var n = f.contentWindow.navigator, r = { ua: n.userAgent, platform: n.platform, webdriver: n.webdriver === true, pluginsLength: n.plugins ? n.plugins.length : null, chrome: !!f.contentWindow.chrome, hc: n.hardwareConcurrency, languages: n.languages ? Array.prototype.slice.call(n.languages, 0, 10) : null };
      f.remove(); return r;
    });
  }
  function consistency(d) {
    var n = d.nav || {}, s = d.screen || {}, m = d.mq || {}, t = d.tz || {}, c = {}, ua = n.userAgent || '';
    c.osUA = osFromUA(ua); c.osPlatform = osFromPlatform(n.platform); c.osUaData = d.nav && d.nav.uaData ? osFromPlatform(d.nav.uaData.platform === 'macOS' ? 'Mac' : d.nav.uaData.platform) : null;
    c.osAgrees = (c.osPlatform === null || c.osPlatform === c.osUA || (c.osUA === 'ios' && c.osPlatform === 'mac')) && (c.osUaData === null || c.osUaData === c.osUA);
    var uaMajor = (/(?:Chrome|CriOS)\/(\d+)/.exec(ua) || [])[1], brandMajor = null;
    if (n.uaData && n.uaData.brands) n.uaData.brands.forEach(function (b) { var mm = /^(Google Chrome|Chromium|Microsoft Edge|Opera|Brave) (\d+)/.exec(b); if (mm) brandMajor = mm[2]; });
    c.chromeVersionAgrees = uaMajor && brandMajor ? uaMajor === brandMajor : null;
    var r = (d.gpu && d.gpu.unmaskedRenderer) || (d.gpu && d.gpu.renderer) || '';
    c.gpuFamily = /SwiftShader|llvmpipe|softpipe|Mesa OffScreen|Microsoft Basic Render/i.test(r) ? 'software' : /Apple|Metal/i.test(r) ? 'apple' : /ANGLE \(Intel|Intel/i.test(r) ? 'intel' : /NVIDIA|GeForce/i.test(r) ? 'nvidia' : /AMD|Radeon/i.test(r) ? 'amd' : /Adreno|Mali|PowerVR/i.test(r) ? 'mobile' : (r ? 'other' : null);
    c.gpuFitsOS = c.gpuFamily === null ? null : !((c.osUA === 'mac' || c.osUA === 'ios') && /nvidia|mobile/.test(c.gpuFamily)) && !(c.osUA === 'windows' && c.gpuFamily === 'apple') && c.gpuFamily !== 'software';
    c.touchAgrees = (n.maxTouchPoints > 0) === ('ontouchstart' in window) && (m.anyPointer === 'coarse' ? n.maxTouchPoints > 0 : true);
    c.mobileUAWithFinePointer = /Mobile|iPhone|Android/.test(ua) && m.pointer === 'fine' && !(n.maxTouchPoints > 0);
    c.screenAtLeastWindow = s.width >= (s.inner || [0])[0] && s.height >= (s.inner || [0, 0])[1];
    c.availWithinScreen = s.availWidth <= s.width && s.availHeight <= s.height;
    c.langMatchesLocale = n.languages && n.languages[0] && t.locale ? String(n.languages[0]).split('-')[0] === String(t.locale).split('-')[0] : null;
    c.tzOffsetAgrees = t.offsetAgrees;
    c.pluginsOnDesktopChrome = /Chrome/.test(ua) && !/Mobile|Android/.test(ua) ? n.pluginsLength > 0 : null;
    c.chromeObjectWithChromeUA = /Chrome/.test(ua) && !/Edg|OPR/.test(ua) ? !!d.automation.chromeObject : null;
    if (d.worker && !d.worker.blocked) {
      var wk = d.worker, mis = [];
      if (wk.ua !== n.userAgent) mis.push('ua'); if (wk.platform !== n.platform) mis.push('platform'); if (wk.hc !== n.hardwareConcurrency) mis.push('hardwareConcurrency');
      if (JSON.stringify(wk.languages) !== JSON.stringify(n.languages)) mis.push('languages'); if (wk.tz !== t.timeZone) mis.push('timeZone'); if (wk.webdriver !== (n.webdriver === true)) mis.push('webdriver');
      if (wk.gpu && d.gpu && d.gpu.unmaskedRenderer && wk.gpu !== d.gpu.unmaskedRenderer) mis.push('gpu');
      c.workerMismatches = mis;
    } else c.workerMismatches = null;
    if (d.iframe) {
      var f = d.iframe, im = [];
      if (f.ua !== n.userAgent) im.push('ua'); if (f.platform !== n.platform) im.push('platform'); if (f.webdriver !== (n.webdriver === true)) im.push('webdriver');
      if (f.pluginsLength !== n.pluginsLength) im.push('plugins'); if (f.hc !== n.hardwareConcurrency) im.push('hardwareConcurrency'); if (f.chrome !== !!window.chrome) im.push('chrome');
      c.iframeMismatches = im;
    } else c.iframeMismatches = null;
    /* mobileUAWithFinePointer is the one check here that means trouble when true; every other check means trouble when false */
    c.lies = Object.keys(c).filter(function (k) { return k === 'mobileUAWithFinePointer' ? c[k] === true : c[k] === false || (Array.isArray(c[k]) && c[k].length > 0 && /Mismatches$/.test(k)); });
    return c;
  }

  /* the stable part of the device (no window sizes, network speed, focus or timing), so the same device gives the same hash on every page */
  function deviceHash(d) {
    var n = d.nav || {}, s = d.screen || {}, g = d.gpu || {};
    return hash(JSON.stringify([n.userAgent, n.platform, n.hardwareConcurrency, n.deviceMemory, n.maxTouchPoints, n.languages, d.tz && d.tz.timeZone, s.width, s.height, s.colorDepth, s.dpr,
      d.fonts && d.fonts.hash, d.canvas && d.canvas.hash, g.unmaskedRenderer, g.paramsHash, g.imageHash, g.extensionsHash, d.audio && d.audio.offlineSum, d.media && d.media.codecsHash,
      d.features && d.features.apisHash, d.features && d.features.engine && d.features.engine.mathHash, d.voices && d.voices.namesHash, d.mq && d.mq.colorGamut]));
  }

  /* ---------- 13. Behavior and page life (input mechanics lab.js does not record) ---------- */
  var B = { movesSeen: 0, coalescedMulti: 0, coalescedTotal: 0, predictedTotal: 0, movementZeroWhileMoving: 0, screenClientSame: 0, screenOffsets: [],
            pointerDown: 0, mouseDown: 0, clicks: 0, clickWithoutPointerDown: 0, clickWithoutMouseDown: 0, clickDetailZero: 0, clickAtOrigin: 0, mousePressure: [],
            keyEvents: 0, keyRepeat: 0, keyComposing: 0, keyNoCode: 0, keyUnidentified: 0, keyLocations: [0, 0, 0, 0], keydownWithoutKeyup: 0, tabKeys: 0,
            focusProgrammatic: 0, scrollWithoutInput: 0, wheelEvents: 0, selections: 0, copies: 0, cuts: 0, contextMenus: 0, dragStarts: 0, leftDocument: 0, enteredDocument: 0,
            firstInputKind: null, firstInputMs: null, untrustedByType: {} };
  var lastInputAt = -1e9, lastPointerAt = -1e9, lastTabAt = -1e9, pendingKeys = 0, pDownIds = {}, mDown = false;
  var cap = function (o, type, e) { if (!e.isTrusted) o.untrustedByType[type] = (o.untrustedByType[type] || 0) + 1; };
  var on = function (type, fn) { document.addEventListener(type, function (e) { try { fn(e); } catch (x) {} }, true); };
  var firstIn = function (k) { if (B.firstInputKind === null) { B.firstInputKind = k; B.firstInputMs = now(); } };
  on('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return; B.movesSeen++; cap(B, 'pointermove', e);
    if (e.getCoalescedEvents) { var n = e.getCoalescedEvents().length; B.coalescedTotal += n; if (n > 1) B.coalescedMulti++; }
    if (e.getPredictedEvents) B.predictedTotal += e.getPredictedEvents().length;
    if (e.movementX === 0 && e.movementY === 0) B.movementZeroWhileMoving++;
    var off = (e.screenX - e.clientX) + ',' + (e.screenY - e.clientY);
    if (e.screenX === e.clientX && e.screenY === e.clientY) B.screenClientSame++;
    if (B.screenOffsets.indexOf(off) < 0 && B.screenOffsets.length < 6) B.screenOffsets.push(off);
    lastPointerAt = now();
  });
  on('pointerdown', function (e) { B.pointerDown++; pDownIds.last = now(); lastPointerAt = now(); lastInputAt = now(); firstIn('pointer:' + (e.pointerType || 'none')); cap(B, 'pointerdown', e);
    if (e.pointerType === 'mouse' && B.mousePressure.length < 30) B.mousePressure.push(+(e.pressure || 0).toFixed(2)); });
  on('mousedown', function (e) { B.mouseDown++; mDown = true; cap(B, 'mousedown', e); });
  on('click', function (e) {
    B.clicks++; cap(B, 'click', e);
    if (!(pDownIds.last !== undefined && now() - pDownIds.last < 3000)) B.clickWithoutPointerDown++;
    if (!mDown) B.clickWithoutMouseDown++; mDown = false;
    if (e.detail === 0) B.clickDetailZero++; if (e.clientX === 0 && e.clientY === 0) B.clickAtOrigin++;
    pDownIds.last = undefined;
  });
  on('keydown', function (e) {
    B.keyEvents++; pendingKeys++; lastInputAt = now(); firstIn('key'); cap(B, 'keydown', e);
    if (e.repeat) B.keyRepeat++; if (e.isComposing) B.keyComposing++;
    if (!e.code) B.keyNoCode++; if (e.key === 'Unidentified') B.keyUnidentified++;
    if (e.location >= 0 && e.location < 4) B.keyLocations[e.location]++;
    if (e.key === 'Tab') { B.tabKeys++; lastTabAt = now(); }
  });
  on('keyup', function () { if (pendingKeys > 0) pendingKeys--; });
  on('focusin', function (e) { var t = now(); if (e.target && e.target.tagName && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(e.target.tagName) && t - lastPointerAt > 800 && t - lastTabAt > 800 && t > 300) B.focusProgrammatic++; });
  on('wheel', function () { B.wheelEvents++; lastInputAt = now(); firstIn('wheel'); });
  on('touchstart', function () { lastInputAt = now(); firstIn('touch'); });
  on('scroll', function () { if (now() - lastInputAt > 600) B.scrollWithoutInput++; });
  on('selectionchange', function () { B.selections++; });
  on('copy', function () { B.copies++; }); on('cut', function () { B.cuts++; }); on('contextmenu', function () { B.contextMenus++; }); on('dragstart', function () { B.dragStarts++; });
  on('mouseout', function (e) { if (!e.relatedTarget) B.leftDocument++; });
  on('mouseover', function (e) { if (!e.relatedTarget) B.enteredDocument++; });

  /* frame timing: a person's foreground tab paints about every 16.7 ms with jitter; hidden or headless tabs are throttled or oddly exact */
  var frames = [];
  (function sample(last) { requestAnimationFrame(function (t) { if (last !== undefined) frames.push(t - last); if (frames.length < 90) sample(t); }); })();
  var perf = { longTasks: 0, longTaskMs: 0, cls: 0, lcp: null, fid: null };
  try { new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { perf.longTasks++; perf.longTaskMs += Math.round(e.duration); }); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (!e.hadRecentInput) perf.cls += e.value; }); }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(function (l) { var es = l.getEntries(); if (es.length) perf.lcp = Math.round(es[es.length - 1].startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(function (l) { var e = l.getEntries()[0]; if (e && perf.fid === null) perf.fid = Math.round(e.processingStart - e.startTime); }).observe({ type: 'first-input', buffered: true }); } catch (e) {}
  function pageLife() {
    var o = {}, nv = safe('pl.nav', function () { return performance.getEntriesByType('navigation')[0]; });
    if (nv) {
      o.navType = nv.type; o.redirectCount = nv.redirectCount; o.protocol = nv.nextHopProtocol || null; o.deliveryType = nv.deliveryType === undefined ? null : nv.deliveryType;
      o.dnsMs = Math.round(nv.domainLookupEnd - nv.domainLookupStart); o.connectMs = Math.round(nv.connectEnd - nv.connectStart); o.tlsMs = nv.secureConnectionStart > 0 ? Math.round(nv.connectEnd - nv.secureConnectionStart) : 0;
      o.ttfbMs = Math.round(nv.responseStart - nv.requestStart); o.responseMs = Math.round(nv.responseEnd - nv.responseStart); o.domInteractiveMs = Math.round(nv.domInteractive);
      o.dclMs = Math.round(nv.domContentLoadedEventEnd); o.loadMs = Math.round(nv.loadEventEnd) || null; o.transferSize = nv.transferSize; o.bodySize = nv.encodedBodySize;
    }
    safe('pl.paint', function () { performance.getEntriesByType('paint').forEach(function (p) { o[p.name === 'first-paint' ? 'firstPaintMs' : 'fcpMs'] = Math.round(p.startTime); }); });
    if (o.firstPaintMs === undefined) o.firstPaintMs = null; if (o.fcpMs === undefined) o.fcpMs = null;
    o.lcpMs = perf.lcp; o.firstInputDelayMs = perf.fid; o.longTasks = perf.longTasks; o.longTaskMs = perf.longTaskMs; o.layoutShift = +perf.cls.toFixed(3);
    var f = frames.slice().sort(function (a, b) { return a - b; });
    o.frameMedianMs = f.length ? +f[Math.floor(f.length / 2)].toFixed(2) : null;
    o.frameJitterMs = f.length > 4 ? +(f[Math.floor(f.length * 0.9)] - f[Math.floor(f.length * 0.1)]).toFixed(2) : null;
    o.framesSampled = f.length; o.framesOver50 = f.filter(function (x) { return x > 50; }).length;
    o.timeOnPageMs = now(); o.visibilityNow = document.visibilityState;
    return o;
  }

  /* ---------- sending ---------- */
  function claims(d) { /* the few claims the server checks on EVERY record against the request's own headers and network */
    var n = navigator;
    return { ua: n.userAgent, lang0: n.languages && n.languages[0] || n.language || null, tz: safe('cl.tz', function () { return Intl.DateTimeFormat().resolvedOptions().timeZone; }),
             uaPlatform: n.userAgentData ? n.userAgentData.platform : null, uaMobile: n.userAgentData ? n.userAgentData.mobile : null,
             brands: n.userAgentData ? (n.userAgentData.brands || []).map(function (b) { return b.brand; }) : null };
  }
  function send(kind, body, final) {
    var rec = { kind: kind, cver: CVER, runId: run, sessionId: sid, page: page, ts: new Date().toISOString(), claims: claims(), payload: body,
                site: location.hostname, audience: document.documentElement.getAttribute('data-audience') || null, insightsLink: window.INSIGHTS_LINK || null };
    var json = JSON.stringify(rec);
    if (final && navigator.sendBeacon) { try { if (navigator.sendBeacon('/api/collect', new Blob([json], { type: 'application/json' }))) return; } catch (e) {} }
    try { fetch('/api/collect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json, keepalive: true }).catch(function () {}); } catch (e) {}
  }

  function collectDevice() {
    var d = {};
    d.nav = safe('g.nav', navInfo); d.screen = safe('g.screen', screenInfo); d.mq = safe('g.mq', mediaQueries); d.tz = safe('g.tz', tzInfo);
    d.fonts = safe('g.fonts', fontInfo); d.canvas = safe('g.canvas', canvasInfo); d.gpu = safe('g.gpu', webglInfo); d.media = safe('g.media', mediaInfo);
    d.features = safe('g.features', featureInfo); d.automation = safe('g.auto', automationInfo) || {}; d.iframe = iframeInfo();
    return Promise.all([
      navAsync().then(function (v) { d.navAsync = v; }), webgpuInfo().then(function (v) { d.webgpu = v; }), audioInfo().then(function (v) { d.audio = v; }),
      voicesInfo().then(function (v) { d.voices = v; }), permsInfo().then(function (v) { d.permissions = v; }), drmInfo().then(function (v) { d.drm = v; }),
      passkeyInfo().then(function (v) { d.passkey = v; }), iceInfo().then(function (v) { d.ice = v; }), workerInfo().then(function (v) { d.worker = v; })
    ].map(function (p) { return p.catch(function () {}); })).then(function () {
      if (d.permissions && d.permissions.notifications && d.permissions.notificationApi) d.automation.notificationMismatch = d.permissions.notificationApi === 'denied' && d.permissions.notifications === 'prompt';
      d.automation.softwareGpu = d.gpu ? /SwiftShader|llvmpipe|softpipe|Mesa OffScreen|Microsoft Basic Render/i.test(String(d.gpu.unmaskedRenderer || d.gpu.renderer || '')) : null;
      d.consistency = safe('g.cons', function () { return consistency(d); });
      d.fp = deviceHash(d); d.probeErrors = probeErrors.slice(); d.collectMs = now();
      return d;
    });
  }

  var started = false;
  function start() {
    if (started) return; started = true;
    collectDevice().then(function (d) {
      var prev = ss('gfc.fp');
      if (prev === d.fp) send('device-ref', { fp: d.fp, consistencyLies: d.consistency ? d.consistency.lies : null });
      else { send('device', Object.assign({ previousFp: prev || null }, d)); ss('gfc.fp', d.fp); }
    }).catch(function () {});
  }
  /* run once the page is idle, so the lab's own pages are not slowed */
  var kick = function () { setTimeout(start, 300); };
  if (document.readyState === 'complete') kick(); else window.addEventListener('load', kick);
  setTimeout(start, 4000); /* pages whose load event never fires */

  var behaviorSent = 0;
  function sendBehavior(final) {
    if (behaviorSent >= 2) return; behaviorSent++;
    B.keydownWithoutKeyup = pendingKeys;
    var b = {}; Object.keys(B).forEach(function (k) { b[k] = B[k]; });
    b.final = !!final; b.pageLife = pageLife();
    send('behavior', b, final);
  }
  setTimeout(function () { if (document.visibilityState === 'visible') sendBehavior(false); }, 20000);
  window.addEventListener('pagehide', function () { sendBehavior(true); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') sendBehavior(true); });
  window.LabCollect = { version: CVER, publicIpCheck: PUBLIC_IP_CHECK, collect: collectDevice };
})();
