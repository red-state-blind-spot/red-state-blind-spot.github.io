/* Red State Blind Spot incident map. Static: reads incidents.json, no server. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var state = { all: [], from: "", to: "", q: "", selected: null, layer: null, markers: {} };

  // ---------- helpers ----------
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "class") node.className = attrs[k];
      else if (k.indexOf("on") === 0) node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  function safeUrl(u) { return typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null; }
  function placeKey(i) { return i.city + ", " + i.state; }
  function fmtDate(iso) {
    var p = iso.split("-");
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return months[+p[1] - 1] + " " + (+p[2]) + ", " + p[0];
  }
  function haystack(i) {
    return [i.city, i.state, i.state_name, i.title, i.summary, i.people, i.motive,
      (i.categories || []).join(" "), (i.posts || []).map(function (p) { return p.text; }).join(" "),
      (i.sources || []).map(function (s) { return (s.label || "") + " " + (s.source || ""); }).join(" ")
    ].join(" ").toLowerCase();
  }

  // ---------- filtering (exported for tests) ----------
  function filterIncidents(all, from, to, q) {
    var words = (q || "").toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter(function (i) {
      if (from && i.date < from) return false;
      if (to && i.date > to) return false;
      if (!words.length) return true;
      var h = i._h || (i._h = haystack(i));
      return words.every(function (w) { return h.indexOf(w) !== -1; });
    });
  }
  function groupByPlace(list) {
    var groups = {};
    list.forEach(function (i) {
      var k = placeKey(i);
      if (!groups[k]) groups[k] = { key: k, city: i.city, state: i.state, state_name: i.state_name, lat: i.lat, lng: i.lng, items: [] };
      groups[k].items.push(i);
    });
    return Object.keys(groups).map(function (k) {
      groups[k].items.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
      return groups[k];
    }).sort(function (a, b) { return b.items.length - a.items.length || a.key.localeCompare(b.key); });
  }
  // Dot diameter grows with the square root of the count, so area tracks the number.
  function dotSize(n) { return Math.round(Math.min(64, 18 + 10 * Math.sqrt(n - 1))); }
  window.IncidentMap = { filterIncidents: filterIncidents, groupByPlace: groupByPlace, dotSize: dotSize };

  if (!$("map") || typeof L === "undefined") return;

  // ---------- map ----------
  var map = L.map("map", { zoomControl: true, attributionControl: false, minZoom: 3, maxZoom: 16 });
  L.control.attribution({ position: "topright", prefix: false }).addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  map.setView([34.5, -92], 5);

  var panel = $("panel"), body = $("panel-body");
  var mobile = window.matchMedia("(max-width: 760px)");

  function setSheet(mode) {
    panel.classList.remove("open", "min");
    if (mode) panel.classList.add(mode);
    setTimeout(function () { map.invalidateSize(); }, 220);
  }
  $("handle").addEventListener("click", function () {
    if (panel.classList.contains("open")) setSheet("min");
    else if (panel.classList.contains("min")) setSheet("");
    else setSheet("open");
  });

  function current() { return filterIncidents(state.all, state.from, state.to, state.q); }

  function render(fit) {
    var groups = groupByPlace(current());
    if (state.layer) map.removeLayer(state.layer);
    state.layer = L.layerGroup();
    state.markers = {};
    groups.forEach(function (g) {
      var n = g.items.length, s = dotSize(n);
      var icon = L.divIcon({
        className: "dot-wrap",
        html: '<div class="dot' + (state.selected === g.key ? " selected" : "") + '" style="width:' + s + "px;height:" + s + 'px">' + (n > 1 ? n : "") + "</div>",
        iconSize: [s, s], iconAnchor: [s / 2, s / 2]
      });
      var m = L.marker([g.lat, g.lng], { icon: icon, title: g.key + ": " + n + (n === 1 ? " incident" : " incidents"), keyboard: true, riseOnHover: true, zIndexOffset: n * 10 });
      m.on("click", function () { select(g.key, false); });
      m.addTo(state.layer);
      state.markers[g.key] = m;
    });
    state.layer.addTo(map);
    if (fit && groups.length) {
      map.fitBounds(L.latLngBounds(groups.map(function (g) { return [g.lat, g.lng]; })), { padding: [30, 30], maxZoom: 9 });
    }
    if (state.selected && !groups.some(function (g) { return g.key === state.selected; })) state.selected = null;
    if (state.selected) showPlace(groups.filter(function (g) { return g.key === state.selected; })[0]);
    else showList(groups);
  }

  function rangeText() {
    if (state.from && state.to) return fmtDate(state.from) + " to " + fmtDate(state.to);
    if (state.from) return "since " + fmtDate(state.from);
    if (state.to) return "through " + fmtDate(state.to);
    return "all dates";
  }

  function showList(groups) {
    var total = groups.reduce(function (a, g) { return a + g.items.length; }, 0);
    body.innerHTML = "";
    body.appendChild(el("p", { class: "stats", text: total + (total === 1 ? " incident" : " incidents") + " in " + groups.length + (groups.length === 1 ? " place" : " places") + ", " + rangeText() + (state.q ? ', matching "' + state.q + '"' : "") + ". Tap a dot or a place for details." }));
    if (!groups.length) { body.appendChild(el("p", { class: "empty", text: "Nothing matches these filters." })); return; }
    var ul = el("ul", { class: "places" });
    groups.forEach(function (g) {
      ul.appendChild(el("li", {}, [el("button", { type: "button", onclick: function () { select(g.key, true); } }, [
        el("span", { text: g.city + ", " + g.state_name }), el("span", { class: "count", text: String(g.items.length) })
      ])]));
    });
    body.appendChild(ul);
  }

  function incidentCard(i) {
    var kids = [
      el("h3", { text: i.title || "Incident" }),
      el("p", { class: "meta" }, [document.createTextNode(fmtDate(i.date))].concat((i.categories || []).map(function (c) { return el("span", { class: "tag", text: c }); })))
    ];
    if (i.summary) kids.push(el("p", { text: i.summary }));
    if (i.people) kids.push(el("p", {}, [el("span", { class: "label", text: "People: " }), document.createTextNode(i.people)]));
    if (i.motive) kids.push(el("p", {}, [el("span", { class: "label", text: "Motive: " }), document.createTextNode(i.motive)]));
    (i.posts || []).forEach(function (p) { kids.push(el("div", { class: "post", text: p.text })); });
    var links = (i.sources || []).filter(function (s) { return safeUrl(s.url); });
    if (links.length) {
      kids.push(el("ul", { class: "links" }, links.map(function (s) {
        return el("li", {}, [el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", text: (s.source ? s.source + ": " : "") + (s.label || "Source") })]);
      })));
    }
    return el("article", { class: "incident" }, kids);
  }

  function showPlace(g) {
    body.innerHTML = "";
    body.appendChild(el("button", { class: "back", type: "button", text: "\u2190 All places", onclick: function () { select(null, false); } }));
    body.appendChild(el("h2", { class: "place-title", text: g.city + ", " + g.state_name }));
    body.appendChild(el("p", { class: "stats", text: g.items.length + (g.items.length === 1 ? " incident" : " incidents") + ", " + rangeText() }));
    g.items.forEach(function (i) { body.appendChild(incidentCard(i)); });
    body.scrollTop = 0;
  }

  function select(key, pan) {
    state.selected = key;
    render(false);
    if (key && state.markers[key]) {
      if (pan) map.setView(state.markers[key].getLatLng(), Math.max(map.getZoom(), 8));
      if (mobile.matches) setSheet("open");
    } else if (mobile.matches) setSheet("");
  }

  // ---------- controls ----------
  var timer;
  $("q").addEventListener("input", function (e) {
    clearTimeout(timer);
    timer = setTimeout(function () { state.q = e.target.value.trim(); state.selected = null; render(true); }, 150);
  });
  $("from").addEventListener("change", function (e) { state.from = e.target.value; render(false); });
  $("to").addEventListener("change", function (e) { state.to = e.target.value; render(false); });
  $("reset").addEventListener("click", function () {
    $("q").value = ""; $("from").value = ""; $("to").value = "";
    state.q = state.from = state.to = ""; state.selected = null; render(true);
  });

  fetch("incidents.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (data) {
    state.all = data.incidents || [];
    var dates = state.all.map(function (i) { return i.date; }).sort();
    if (dates.length) {
      ["from", "to"].forEach(function (id) { $(id).min = dates[0]; $(id).max = dates[dates.length - 1]; });
    }
    render(true);
  }).catch(function () {
    body.textContent = "The incident list could not be loaded. Please try again later.";
  });
})();
