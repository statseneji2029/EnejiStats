/* EnejiStats public live pages — shared helpers for Livescore and Match Report. */
(function (global) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function num(value) { var n = Number(value); return isFinite(n) ? n : 0; }
  function localDate(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function prettyDate(key) {
    if (!key) return '';
    var d = new Date(String(key).slice(0, 10) + 'T12:00:00');
    if (isNaN(d.getTime())) return String(key);
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
  function prettyTime(value) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
    if (!m) return String(value || '');
    var d = new Date(); d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }

  /* The DCO's clock is sent as "elapsed seconds in this period at clock_synced_at"; viewers tick it locally. */
  var skew = 0;   // server time minus this device's time, in ms
  function setServerTime(iso) { var t = Date.parse(iso || ''); if (!isNaN(t)) skew = t - Date.now(); }
  function elapsed(match) {
    var base = num(match.elapsed_seconds);
    if (!match.running) return base;
    var synced = Date.parse(match.clock_synced_at || '');
    if (isNaN(synced)) return base;
    return base + Math.max(0, Math.floor((Date.now() + skew - synced) / 1000));
  }
  function isLive(match) { return match.status === 'live' || match.status === 'half_time'; }
  function minuteLabel(match) {
    var period = num(match.period) || 1;
    var half = 45;
    var minute = Math.floor(elapsed(match) / 60) + 1;
    if (period >= 2) { return minute > half ? '90+' + (minute - half) + "'" : (half + minute) + "'"; }
    return minute > half ? '45+' + (minute - half) + "'" : minute + "'";
  }
  function stateLabel(match) {
    if (match.status === 'live') return minuteLabel(match);
    if (match.status === 'half_time') return 'HT';
    if (match.status === 'finished') return 'FT';
    if (match.status === 'postponed') return 'PP';
    return match.match_time ? prettyTime(match.match_time) : 'TBC';
  }

  /* Public feed socket with automatic reconnect; falls back to polling through onDown/onUp. */
  function connect(options) {
    var socket = null, timer = null, beat = null, attempt = 0, closed = false;
    function open() {
      if (closed) return;
      var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      var url = proto + '//' + location.host + '/ws/live' + (options.matchId ? '?match_id=' + encodeURIComponent(options.matchId) : '');
      try { socket = new WebSocket(url); } catch (e) { retry(); return; }
      socket.onopen = function () {
        attempt = 0;
        if (options.onUp) options.onUp();
        beat = setInterval(function () { if (socket && socket.readyState === 1) socket.send('ping'); }, 20000);
      };
      socket.onmessage = function (event) {
        if (event.data === 'pong') return;
        var data; try { data = JSON.parse(event.data); } catch (e) { return; }
        if (!data || data.type === 'ping') return;
        if (data.server_time) setServerTime(data.server_time);
        if (options.onMessage) options.onMessage(data);
      };
      socket.onclose = function () { clearInterval(beat); if (options.onDown) options.onDown(); retry(); };
      socket.onerror = function () { try { socket.close(); } catch (e) { /* already closing */ } };
    }
    function retry() {
      if (closed) return;
      clearTimeout(timer);
      attempt += 1;
      timer = setTimeout(open, Math.min(30000, 1000 * Math.pow(2, Math.min(attempt, 5))));
    }
    open();
    return { close: function () { closed = true; clearTimeout(timer); clearInterval(beat); if (socket) try { socket.close(); } catch (e) { /* ignore */ } } };
  }

  function getJson(url) {
    return fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' }).then(function (response) {
      if (!response.ok) { var error = new Error('Request failed (' + response.status + ')'); error.status = response.status; throw error; }
      return response.json();
    }).then(function (data) { if (data && data.server_time) setServerTime(data.server_time); return data; });
  }

  /** Address of a match page; the same rule as seo_matches.match_path on the server. */
  function slug(value) {
    var text = String(value || '');
    try { text = text.normalize('NFKD'); } catch (e) { /* older browsers keep the text as typed */ }
    return text.replace(/[^\x00-\x7F]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function matchUrl(m) {
    var name = slug((m.home_team || '') + ' vs ' + (m.away_team || '') + ' ' + String(m.match_date || '').slice(0, 10)) || 'match';
    return '/matches/' + encodeURIComponent(m.match_id) + '/' + name;
  }

  function mountNav() {
    var toggle = document.getElementById('navToggle'), nav = document.getElementById('siteNav');
    if (!toggle || !nav) return;
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  global.EnejiLive = { esc: esc, num: num, localDate: localDate, prettyDate: prettyDate, prettyTime: prettyTime, elapsed: elapsed, isLive: isLive,
    minuteLabel: minuteLabel, stateLabel: stateLabel, connect: connect, getJson: getJson, mountNav: mountNav, matchUrl: matchUrl };
})(window);
