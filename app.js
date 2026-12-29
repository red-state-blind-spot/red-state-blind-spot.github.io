/* Red State Blind Spot incident map. Static: reads incidents.json, no server. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var state = { all: [], from: "", to: "", q: "", selected: null, layer: null, markers: {}, first: "" };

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
  function groupByState(list) {
    var groups = {};
    list.forEach(function (i) {
      if (!groups[i.state]) groups[i.state] = { key: i.state, state_name: i.state_name, items: [] };
      groups[i.state].items.push(i);
    });
    return Object.keys(groups).map(function (k) {
      groups[k].items.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
      return groups[k];
    }).sort(function (a, b) { return b.items.length - a.items.length || a.state_name.localeCompare(b.state_name); });
  }
  // The slider works in whole days counted from the earliest incident.
  function dayNumber(first, iso) { return Math.round((Date.parse(iso) - Date.parse(first)) / 86400000); }
  function dayDate(first, n) { return new Date(Date.parse(first) + n * 86400000).toISOString().slice(0, 10); }
  // Dot diameter grows with the square root of the count, so area tracks the number.
  function dotSize(n) { return Math.round(Math.min(64, 18 + 10 * Math.sqrt(n - 1))); }
  window.IncidentMap = { filterIncidents: filterIncidents, groupByPlace: groupByPlace, groupByState: groupByState, dayNumber: dayNumber, dayDate: dayDate, dotSize: dotSize };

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
    var list = current(), groups = groupByPlace(list), states = groupByState(list);
    var sel = state.selected;
    if (state.layer) map.removeLayer(state.layer);
    state.layer = L.layerGroup();
    state.markers = {};
    groups.forEach(function (g) {
      var n = g.items.length, s = dotSize(n);
      var icon = L.divIcon({
        className: "dot-wrap",
        html: '<div class="dot' + (sel && (sel.type === "place" ? sel.key === g.key : sel.key === g.state) ? " selected" : "") + '" style="width:' + s + "px;height:" + s + 'px">' + (n > 1 ? n : "") + "</div>",
        iconSize: [s, s], iconAnchor: [s / 2, s / 2]
      });
      var m = L.marker([g.lat, g.lng], { icon: icon, title: g.key + ": " + n + (n === 1 ? " incident" : " incidents"), keyboard: true, riseOnHover: true, zIndexOffset: n * 10 });
      m.on("click", function () { select({ type: "place", key: g.key }, false); });
      m.addTo(state.layer);
      state.markers[g.key] = m;
    });
    state.layer.addTo(map);
    if (fit && groups.length) {
      map.fitBounds(L.latLngBounds(groups.map(function (g) { return [g.lat, g.lng]; })), { padding: [30, 30], maxZoom: 9 });
    }
    var found = sel && (sel.type === "place" ? groups : states).filter(function (g) { return g.key === sel.key; })[0];
    if (!found) state.selected = null;
    if (!found) showList(states);
    else if (sel.type === "place") showPlace(found);
    else showState(found);
  }

  function rangeText() {
    if (state.from && state.to) return fmtDate(state.from) + " to " + fmtDate(state.to);
    if (state.from) return "since " + fmtDate(state.from);
    if (state.to) return "through " + fmtDate(state.to);
    return "all dates";
  }

  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  function showList(states) {
    var total = states.reduce(function (a, g) { return a + g.items.length; }, 0);
    body.innerHTML = "";
    body.appendChild(el("p", { class: "stats", text: plural(total, "incident") + " in " + plural(states.length, "state") + ", " + rangeText() + (state.q ? ', matching "' + state.q + '"' : "") + ". Tap a state or a dot for details." }));
    if (!states.length) { body.appendChild(el("p", { class: "empty", text: "Nothing matches these filters." })); return; }
    var ul = el("ul", { class: "places" });
    states.forEach(function (g) {
      ul.appendChild(el("li", {}, [el("button", { type: "button", onclick: function () { select({ type: "state", key: g.key }, true); } }, [
        el("span", { text: g.state_name }), el("span", { class: "count", text: String(g.items.length) })
      ])]));
    });
    body.appendChild(ul);
  }

  function incidentCard(i, showCity) {
    var kids = [
      el("h3", { text: i.title || "Incident" }),
      el("p", { class: "meta" }, [document.createTextNode((showCity ? i.city + " \u00b7 " : "") + fmtDate(i.date))].concat((i.categories || []).map(function (c) { return el("span", { class: "tag", text: c }); })))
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

  function showDetail(heading, items, showCity) {
    var top = body.scrollTop, same = body.dataset.heading === heading;
    body.innerHTML = "";
    body.dataset.heading = heading;
    body.appendChild(el("button", { class: "back", type: "button", text: "\u2190 All states", onclick: function () { select(null, false); } }));
    body.appendChild(el("h2", { class: "place-title", text: heading }));
    body.appendChild(el("p", { class: "stats", text: plural(items.length, "incident") + ", " + rangeText() }));
    items.forEach(function (i) { body.appendChild(incidentCard(i, showCity)); });
    body.scrollTop = same ? top : 0;
  }
  function showPlace(g) { showDetail(g.city + ", " + g.state_name, g.items, false); }
  function showState(g) { showDetail(g.state_name, g.items, true); }

  function select(sel, move) {
    state.selected = sel;
    body.dataset.heading = "";
    render(false);
    if (sel && move && sel.type === "state") {
      var points = current().filter(function (i) { return i.state === sel.key; }).map(function (i) { return [i.lat, i.lng]; });
      // On a phone the list covers the bottom of the map, so keep the dots above it.
      var covered = mobile.matches ? Math.round(map.getSize().y * 0.4) : 0;
      map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [30, 30], paddingBottomRight: [30, 30 + covered], maxZoom: 9 });
    }
    // A state keeps the sheet low so its dots stay visible; a single place opens it.
    if (mobile.matches) {
      setSheet(sel && sel.type === "place" ? "open" : "");
      if (sel && sel.type === "place" && state.markers[sel.key]) keepAboveSheet(state.markers[sel.key].getLatLng());
    }
  }

  // On a phone the open list covers most of the map, so once it has slid up,
  // move the map until the chosen place sits in the middle of the strip still showing.
  function keepAboveSheet(latlng) {
    setTimeout(function () {
      var size = map.getSize(), shown = Math.max(40, size.y - panel.offsetHeight);
      var at = map.latLngToContainerPoint(latlng);
      map.panBy([at.x - size.x / 2, at.y - shown / 2]);
    }, 260);
  }

  // ---------- controls ----------
  var timer;
  $("q").addEventListener("input", function (e) {
    clearTimeout(timer);
    timer = setTimeout(function () { state.q = e.target.value.trim(); state.selected = null; render(true); }, 150);
  });
  var from = $("from"), to = $("to");

  // Read the two thumbs; an end left at the edge means "no limit" on that side.
  function readSlider() {
    var max = +from.max, a = +from.value, b = +to.value;
    state.from = a > 0 ? dayDate(state.first, a) : "";
    state.to = b < max ? dayDate(state.first, b) : "";
    var left = max ? a / max * 100 : 0, right = max ? b / max * 100 : 100;
    $("fill").style.left = left + "%";
    $("fill").style.width = (right - left) + "%";
    // Keep the start thumb reachable when both sit at the right-hand end.
    from.style.zIndex = a > max / 2 ? 3 : 1;
    var first = fmtDate(dayDate(state.first, a)), last = fmtDate(dayDate(state.first, b));
    $("range-label").textContent = first === last ? first : first + " \u2013 " + last;
    from.setAttribute("aria-valuetext", first);
    to.setAttribute("aria-valuetext", last);
  }
  function slide(e) {
    if (+from.value > +to.value) e.target.value = e.target === from ? to.value : from.value;
    readSlider();
    render(false);
  }
  from.addEventListener("input", slide);
  to.addEventListener("input", slide);
  $("reset").addEventListener("click", function () {
    $("q").value = ""; from.value = 0; to.value = to.max;
    state.q = ""; state.selected = null; readSlider(); render(true);
  });

  fetch("incidents.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (data) {
    state.all = data.incidents || [];
    var dates = state.all.map(function (i) { return i.date; }).sort();
    if (dates.length) {
      state.first = dates[0];
      from.max = to.max = dayNumber(dates[0], dates[dates.length - 1]);
      from.value = 0; to.value = to.max;
      readSlider();
    }
    render(true);
  }).catch(function () {
    body.textContent = "The incident list could not be loaded. Please try again later.";
  });
})();
