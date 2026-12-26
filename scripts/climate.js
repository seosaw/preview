// Site climate page (climate.md). Draws scripts/climate.json, which
// climate/site_climate.py writes. Plain SVG, no libraries.
(function () {
	"use strict";

	var BASE = window.SEOSAW_BASEURL || "";
	var SVGNS = "http://www.w3.org/2000/svg";

	// Strong El Niño events since 1991 (peak Oceanic Niño Index >= 1.5,
	// NOAA CPC), labelled by the season they fall in.
	var EL_NINO = ["1991–92", "1997–98", "2009–10", "2015–16", "2023–24"];
	var DEFAULT_COMPARE = "2015–16";

	var COUNTRIES = {
		AGO: "Angola", COD: "DR Congo", COG: "Republic of the Congo",
		KEN: "Kenya", MDG: "Madagascar", MOZ: "Mozambique", MWI: "Malawi",
		NAM: "Namibia", TZA: "Tanzania", ZAF: "South Africa", ZMB: "Zambia",
		ZWE: "Zimbabwe"
	};
	var MONTHS_LONG = {
		Jan: "January", Feb: "February", Mar: "March", Apr: "April", May: "May",
		Jun: "June", Jul: "July", Aug: "August", Sep: "September",
		Oct: "October", Nov: "November", Dec: "December"
	};

	var PANELS = [
		{ key: "precip_cum", title: "Rainfall since the season started", unit: "mm", digits: 0, zero: true },
		{ key: "precip", title: "Monthly rainfall", unit: "mm", digits: 0, zero: true },
		{ key: "sm_0_100", title: "Soil moisture, 0–100 cm", unit: "m³/m³", digits: 3, zero: false },
		{ key: "tmax", title: "Daily maximum temperature, monthly mean", unit: "°C", digits: 1, zero: false }
	];

	var app = document.getElementById("climate-app");
	if (!app) return;
	var data, state = { site: null, compare: null };

	fetch(BASE + "/scripts/climate.json")
		.then(function (r) { return r.json(); })
		.then(function (d) { data = d; init(); })
		.catch(function () {
			app.textContent = "The climate data could not be loaded.";
		});

	// ------------------------------------------------------------ helpers

	function el(tag, attrs, parent, text) {
		var e = document.createElement(tag);
		for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
		if (text !== undefined) e.textContent = text;
		if (parent) parent.appendChild(e);
		return e;
	}
	function svg(tag, attrs, parent, text) {
		var e = document.createElementNS(SVGNS, tag);
		for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
		if (text !== undefined) e.textContent = text;
		if (parent) parent.appendChild(e);
		return e;
	}
	function fmt(v, digits) {
		if (v === null || v === undefined) return "–";
		return v.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
	}
	function ordinal(n) {
		var s = ["th", "st", "nd", "rd"], v = n % 100;
		return n + (s[(v - 20) % 10] || s[v] || s[0]);
	}
	function category(p) {
		if (p === null || p === undefined) return null;
		if (p < 10) return { word: "well below normal", level: -2 };
		if (p < 33) return { word: "below normal", level: -1 };
		if (p <= 67) return { word: "near normal", level: 0 };
		if (p <= 90) return { word: "above normal", level: 1 };
		return { word: "well above normal", level: 2 };
	}
	// "Gorongosa, Mozambique", or just the country when the name isn't known
	function place(s) {
		var country = COUNTRIES[s.country] || s.country;
		return s.site_name ? s.site_name + ", " + country : country;
	}
	function seasonName(label) {
		return EL_NINO.indexOf(label) >= 0 ? label + " (El Niño)" : label;
	}
	function previousSeason(site) {
		var labels = Object.keys(site.seasons);
		var i = labels.indexOf(site.current_season);
		return i > 0 ? labels[i - 1] : null;
	}
	function monthYear(ym) {
		var p = ym.split("-");
		var abbr = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
		return MONTHS_LONG[abbr[+p[1] - 1]] + " " + p[0];
	}
	function niceTicks(lo, hi, count) {
		var span = hi - lo || Math.abs(hi) || 1;
		var raw = span / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
		var n = raw / mag;
		var step = mag * (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10);
		var t0 = Math.floor(lo / step) * step, t1 = Math.ceil(hi / step) * step;
		var ticks = [];
		for (var t = t0; t <= t1 + step / 2; t += step) ticks.push(+t.toFixed(10));
		return { ticks: ticks, step: step };
	}

	// ------------------------------------------------------------ page

	function init() {
		app.textContent = "";
		var fromHash = decodeURIComponent(location.hash.slice(1));
		var site = data.sites.filter(function (s) { return s.site_code === fromHash; })[0] || data.sites[0];
		state.site = site;
		state.compare = DEFAULT_COMPARE;

		buildOverview();
		buildControls();
		var legend = el("div", { class: "climate-legend", "aria-label": "Key" }, app);
		var head = el("p", { class: "climate-sitehead" }, app);
		var grid = el("div", { class: "climate-grid" }, app);
		state.legend = legend; state.head = head; state.grid = grid;
		render();

		var timer;
		window.addEventListener("resize", function () {
			clearTimeout(timer);
			timer = setTimeout(renderPanels, 150);
		});
	}

	function buildOverview() {
		var wrap = el("div", { class: "climate-overview" }, app);
		el("h2", {}, wrap, "Where is the season unusual?");
		var month = data.data_through ? monthYear(data.data_through) : "";
		el("p", { class: "climate-small" }, wrap,
			"Data to the end of " + month + ", compared with " + data.baseline +
			". Select a site to see its charts.");
		var scroller = el("div", { class: "climate-scroll" }, wrap);
		var table = el("table", { class: "climate-table" }, scroller);
		var thead = el("thead", {}, table), tr = el("tr", {}, thead);
		["Site", "Rainfall this season", "Rainfall, last 3 months",
			"Soil moisture, latest month", "Max. temperature, latest month",
			"Forecast, next 3 months"]
			.forEach(function (h) { el("th", { scope: "col" }, tr, h); });
		var tbody = el("tbody", {}, table);
		state.rows = {};
		data.sites.forEach(function (s) {
			var row = el("tr", {}, tbody);
			state.rows[s.site_code] = row;
			var td = el("td", {}, row);
			var b = el("button", { type: "button", class: "climate-sitebtn" }, td, s.site_code);
			el("span", { class: "climate-sitename" }, td, " " + place(s));
			if (s.pi) {
				el("br", {}, td);
				el("span", { class: "climate-small" }, td, "PI " + s.pi);
			}
			b.addEventListener("click", function () { selectSite(s.site_code); });

			var sm = s.summary;
			cell(row, "rain", sm.season_to_date.percentile,
				fmt(sm.season_to_date.value, 0) + " mm",
				sm.season_to_date.pct_of_median === null ? "dry season" :
					fmt(sm.season_to_date.pct_of_median, 0) + "% of normal");
			cell(row, "rain", sm.precip_3m.percentile,
				fmt(sm.precip_3m.value, 0) + " mm",
				sm.precip_3m.pct_of_median === null ? "dry season" :
					fmt(sm.precip_3m.pct_of_median, 0) + "% of normal");
			cell(row, "rain", sm.sm_0_100.percentile,
				fmt(sm.sm_0_100.value, 3) + " m³/m³", null);
			var a = sm.tmax.anomaly;
			cell(row, "temp", sm.tmax.percentile,
				signed(a, 1) + " °C",
				fmt(sm.tmax.value, 1) + " °C");
			forecastCell(row, s.forecast);
		});
		el("p", { class: "climate-small" }, wrap,
			"Categories are percentiles of " + data.baseline + ": well below normal " +
			"(below the 10th), below (10th–33rd), near normal (33rd–67th), above " +
			"(67th–90th), well above (above the 90th). Rainfall percentiles are " +
			"left out in the dry season, when normal totals are under 10 mm. " +
			"Forecasts are the average of 51 ECMWF runs, compared with each " +
			"site's " + data.baseline + " normal.");
	}

	function signed(a, digits) {
		return (a > 0 ? "+" : a < 0 ? "−" : "±") + fmt(Math.abs(a), digits);
	}
	function monthSpan(from, n) {
		var abbr = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
		var m0 = +from.split("-")[1] - 1;
		return n > 1 ? abbr[m0] + "–" + abbr[(m0 + n - 1) % 12] : abbr[m0];
	}
	function forecastCell(row, fc) {
		var td = el("td", {}, row);
		if (!fc || !fc.next3) { el("span", { class: "climate-small" }, td, "none yet"); return; }
		var n = fc.next3;
		el("span", { class: "climate-val" }, td, "Rain " + fmt(n.precip_pct_of_normal, 0) + "%");
		el("span", { class: "climate-small" }, td, " of normal");
		el("br", {}, td);
		el("span", { class: "climate-val" }, td, "Temp. " + signed(n.temp_anomaly, 1) + " °C");
		el("br", {}, td);
		el("span", { class: "climate-catword" }, td, monthSpan(n.from, n.months));
	}

	function cell(row, kind, pct, main, sub) {
		var c = category(pct);
		var td = el("td", { class: c ? "climate-cat " + kind + (c.level < 0 ? "-lo" : "-hi") + Math.abs(c.level) : "" }, row);
		el("span", { class: "climate-val" }, td, main);
		if (sub) el("span", { class: "climate-small" }, td, " " + sub);
		if (c) {
			el("br", {}, td);
			el("span", { class: "climate-catword" }, td, c.word + " (" + ordinal(pct) + " percentile)");
		}
	}

	function buildControls() {
		var row = el("div", { class: "climate-controls" }, app);
		var l1 = el("label", {}, row, "Site ");
		var siteSel = el("select", { id: "climate-site" }, l1);
		data.sites.forEach(function (s) {
			el("option", { value: s.site_code }, siteSel,
				s.site_code + " – " + place(s));
		});
		siteSel.addEventListener("change", function () { selectSite(siteSel.value); });

		var l2 = el("label", {}, row, "Compare with ");
		var compSel = el("select", { id: "climate-compare" }, l2);
		compSel.addEventListener("change", function () {
			state.compare = compSel.value; render();
		});
		state.siteSel = siteSel; state.compSel = compSel;
	}

	function selectSite(code) {
		state.site = data.sites.filter(function (s) { return s.site_code === code; })[0];
		history.replaceState(null, "", "#" + encodeURIComponent(code));
		render();
	}

	function render() {
		var s = state.site;
		state.siteSel.value = s.site_code;
		for (var code in state.rows) state.rows[code].classList.toggle("is-selected", code === s.site_code);

		// Comparison seasons: all but the two shown, newest first.
		var last = previousSeason(s);
		var options = Object.keys(s.seasons).filter(function (k) {
			return k !== s.current_season && k !== last;
		}).reverse();
		if (options.indexOf(state.compare) < 0) {
			state.compare = options.filter(function (k) { return EL_NINO.indexOf(k) >= 0; })[0] || options[0];
		}
		state.compSel.textContent = "";
		options.forEach(function (k) { el("option", { value: k }, state.compSel, seasonName(k)); });
		state.compSel.value = state.compare;

		state.series = [
			{ id: "this", label: "This season, " + s.current_season, season: s.current_season, cls: "this", dots: true },
			{ id: "last", label: "Last season, " + last, season: last, cls: "last" },
			{ id: "comp", label: seasonName(state.compare), season: state.compare, cls: "comp" }
		];

		state.head.textContent = "";
		el("strong", {}, state.head, s.site_code + " – " + place(s));
		if (s.pi) state.head.appendChild(document.createTextNode(" · PI " + s.pi));
		state.head.appendChild(document.createTextNode(
			" · " + s.n_psp + " permanent plots · season runs " +
			MONTHS_LONG[s.months[0]] + " to " + MONTHS_LONG[s.months[11]]));

		buildLegend();
		renderPanels();
	}

	function buildLegend() {
		var lg = state.legend;
		lg.textContent = "";
		state.series.forEach(function (sr) {
			var k = el("span", { class: "climate-key" }, lg);
			var g = svg("svg", { width: 26, height: 12, "aria-hidden": "true" }, k);
			svg("line", { x1: 1, x2: 25, y1: 6, y2: 6, class: "s-line " + sr.cls }, g);
			if (sr.dots) svg("circle", { cx: 13, cy: 6, r: 4, class: "s-dot " + sr.cls }, g);
			k.appendChild(document.createTextNode(sr.label));
		});
		if (state.site.forecast) {
			var kf = el("span", { class: "climate-key" }, lg);
			var gf = svg("svg", { width: 26, height: 12, "aria-hidden": "true" }, kf);
			svg("line", { x1: 2, x2: 24, y1: 6, y2: 6, class: "s-line fc" }, gf);
			svg("circle", { cx: 13, cy: 6, r: 3.5, class: "s-dot fc" }, gf);
			kf.appendChild(document.createTextNode(forecastLabel()));
		}
		var kb = el("span", { class: "climate-key" }, lg);
		var gb = svg("svg", { width: 26, height: 12, "aria-hidden": "true" }, kb);
		svg("rect", { x: 1, y: 1, width: 24, height: 10, rx: 2, class: "band" }, gb);
		kb.appendChild(document.createTextNode(data.baseline + ", 10–90% range"));
		var km = el("span", { class: "climate-key" }, lg);
		var gm = svg("svg", { width: 26, height: 12, "aria-hidden": "true" }, km);
		svg("line", { x1: 1, x2: 25, y1: 6, y2: 6, class: "median" }, gm);
		km.appendChild(document.createTextNode(data.baseline + " median"));
	}

	function renderPanels() {
		state.grid.textContent = "";
		PANELS.forEach(function (p) { drawPanel(state.grid, p); });
	}

	// ------------------------------------------------------------ one chart

	function drawPanel(parent, panel) {
		var s = state.site, clim = s.clim[panel.key];
		var fig = el("figure", { class: "climate-panel" }, parent);
		var cap = el("figcaption", {}, fig, panel.title);
		el("span", { class: "unit" }, cap, " (" + panel.unit + ")");

		var W = Math.max(280, fig.clientWidth || 400), H = 210;
		var m = { l: 46, r: 14, t: 10, b: 24 };
		var pw = W - m.l - m.r, ph = H - m.t - m.b, step = pw / 12;
		var series = state.series.map(function (sr) {
			var vals = sr.season && s.seasons[sr.season] ? s.seasons[sr.season][panel.key] : [];
			return { sr: sr, vals: vals };
		});

		// y domain from the band and every series
		var all = clim.p10.concat(clim.p90);
		series.forEach(function (x) { all = all.concat(x.vals); });
		if (fcValues(panel)) all = all.concat(fcValues(panel));
		all = all.filter(function (v) { return v !== null && v !== undefined; });
		var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
		if (panel.zero) lo = 0;
		var pad = panel.zero ? 0 : (hi - lo) * 0.05;
		var nt = niceTicks(lo - pad, hi + pad, 4);
		var y0 = nt.ticks[0], y1 = nt.ticks[nt.ticks.length - 1];
		var tickDigits = Math.max(0, -Math.floor(Math.log10(nt.step)));
		function X(i) { return m.l + step * (i + 0.5); }
		function Y(v) { return m.t + ph - (v - y0) / (y1 - y0) * ph; }

		var g = svg("svg", {
			viewBox: "0 0 " + W + " " + H, width: W, height: H, tabindex: 0, role: "img",
			"aria-label": panel.title + " at " + s.site_code + ". Use the arrow keys to read the values."
		}, fig);

		nt.ticks.forEach(function (t) {
			svg("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === y0 ? "axis" : "grid" }, g);
			svg("text", { x: m.l - 6, y: Y(t), class: "tick", "text-anchor": "end", dy: "0.32em" }, g, fmt(t, tickDigits));
		});
		s.months.forEach(function (mo, i) {
			svg("text", { x: X(i), y: H - 6, class: "tick", "text-anchor": "middle" }, g, step < 28 ? mo[0] : mo);
		});

		// normal range and median
		var band = "";
		for (var i = 0; i < 12; i++) band += (i ? "L" : "M") + X(i) + "," + Y(clim.p90[i]);
		for (i = 11; i >= 0; i--) band += "L" + X(i) + "," + Y(clim.p10[i]);
		svg("path", { d: band + "Z", class: "band" }, g);
		svg("path", { d: linePath(clim.p50, X, Y), class: "median" }, g);

		// seasons: oldest drawn first, this season on top
		series.slice().reverse().forEach(function (x) {
			svg("path", { d: linePath(x.vals, X, Y), class: "s-line " + x.sr.cls }, g);
			if (x.sr.dots) x.vals.forEach(function (v, i) {
				if (v !== null && v !== undefined) svg("circle", { cx: X(i), cy: Y(v), r: 4, class: "s-dot " + x.sr.cls }, g);
			});
		});

		// forecast: dotted, from the last observed point
		var fcv = fcValues(panel);
		if (fcv) {
			var lastObs = -1;
			for (i = 0; i < 12; i++) if (series[0].vals[i] !== null && series[0].vals[i] !== undefined) lastObs = i;
			var joined = fcv.slice();
			if (lastObs >= 0 && (joined[lastObs] === null || joined[lastObs] === undefined)) joined[lastObs] = series[0].vals[lastObs];
			svg("path", { d: linePath(joined, X, Y), class: "s-line fc" }, g);
			fcv.forEach(function (v, i) {
				if (v !== null && v !== undefined) svg("circle", { cx: X(i), cy: Y(v), r: 3.5, class: "s-dot fc" }, g);
			});
		}

		// value at the end of this season's line
		var cur = series[0].vals, li = -1;
		for (i = 0; i < 12; i++) if (cur[i] !== null && cur[i] !== undefined) li = i;
		if (li >= 0) {
			var right = li > 8 || !!fcv;  // keep clear of the forecast line
			svg("text", {
				x: X(li) + (right ? -8 : 8), y: Y(cur[li]) - 8, class: "endlabel",
				"text-anchor": right ? "end" : "start"
			}, g, fmt(cur[li], panel.digits) + (panel.unit.length <= 2 ? " " + panel.unit : ""));
		}

		// hover / keyboard read-out
		var cross = svg("line", { y1: m.t, y2: m.t + ph, class: "cross", visibility: "hidden" }, g);
		var hit = svg("rect", { x: m.l, y: m.t, width: pw, height: ph, fill: "transparent" }, g);
		var tip = el("div", { class: "climate-tip", hidden: "" }, fig);
		var at = li >= 0 ? li : 0;

		function show(i) {
			at = i;
			cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i));
			cross.setAttribute("visibility", "visible");
			tip.textContent = "";
			el("div", { class: "climate-tiphead" }, tip, MONTHS_LONG[s.months[i]]);
			var f = fcValues(panel);
			var hasFc = f && f[i] !== null && f[i] !== undefined;
			series.forEach(function (x) {
				var v = x.vals[i];
				if (hasFc && x.sr.id === "this" && (v === null || v === undefined)) return;
				tipRow(tip, x.sr.cls, v, panel, x.sr.label);
			});
			if (f && f[i] !== null && f[i] !== undefined) tipRow(tip, "fc", f[i], panel, forecastLabel());
			tipRow(tip, "median", clim.p50[i], panel, data.baseline + " median");
			var r = el("div", { class: "climate-tiprow" }, tip);
			el("span", { class: "v" }, r, fmt(clim.p10[i], panel.digits) + "–" + fmt(clim.p90[i], panel.digits));
			el("span", { class: "n" }, r, " 10–90% range");
			tip.hidden = false;
			var left = X(i) / W * fig.clientWidth;
			var tw = tip.offsetWidth;
			tip.style.left = Math.min(Math.max(0, left + 12), fig.clientWidth - tw) + "px";
			if (left + 12 + tw > fig.clientWidth) tip.style.left = Math.max(0, left - tw - 12) + "px";
			tip.style.top = "28px";
		}
		function hide() { cross.setAttribute("visibility", "hidden"); tip.hidden = true; }
		hit.addEventListener("pointermove", function (e) {
			var box = g.getBoundingClientRect();
			var x = (e.clientX - box.left) * W / box.width;
			show(Math.max(0, Math.min(11, Math.floor((x - m.l) / step))));
		});
		hit.addEventListener("pointerleave", hide);
		g.addEventListener("focus", function () { show(at); });
		g.addEventListener("blur", hide);
		g.addEventListener("keydown", function (e) {
			if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
				e.preventDefault();
				show(Math.max(0, Math.min(11, at + (e.key === "ArrowRight" ? 1 : -1))));
			}
		});

		dataTable(fig, panel, series, clim);
	}

	function fcValues(panel) {
		var fc = state.site.forecast;
		return fc && fc[panel.key] ? fc[panel.key] : null;
	}
	function forecastLabel() {
		return "Forecast (ECMWF, issued " + monthYear(state.site.forecast.issued) + ")";
	}

	function linePath(vals, X, Y) {
		var d = "", pen = false;
		for (var i = 0; i < 12; i++) {
			var v = vals[i];
			if (v === null || v === undefined) { pen = false; continue; }
			d += (pen ? "L" : "M") + X(i) + "," + Y(v);
			pen = true;
		}
		return d || "M0,0";
	}

	function tipRow(tip, cls, v, panel, label) {
		var r = el("div", { class: "climate-tiprow" }, tip);
		var k = svg("svg", { width: 14, height: 8, "aria-hidden": "true" }, r);
		svg("line", { x1: 1, x2: 13, y1: 4, y2: 4, class: cls === "median" ? "median" : "s-line " + cls }, k);
		el("span", { class: "v" }, r, v === null || v === undefined ? "no data yet" : fmt(v, panel.digits) + " " + panel.unit);
		el("span", { class: "n" }, r, " " + label);
	}

	function dataTable(fig, panel, series, clim) {
		var det = el("details", { class: "climate-data" }, fig);
		el("summary", {}, det, "Show the numbers");
		var t = el("table", {}, det);
		var tr = el("tr", {}, el("thead", {}, t));
		var f = fcValues(panel);
		["Month"].concat(series.map(function (x) { return x.sr.season; }), f ? ["Forecast"] : [], ["Median", "10–90%"])
			.forEach(function (h) { el("th", { scope: "col" }, tr, h); });
		var tb = el("tbody", {}, t);
		state.site.months.forEach(function (mo, i) {
			var r = el("tr", {}, tb);
			el("th", { scope: "row" }, r, mo);
			series.forEach(function (x) { el("td", {}, r, fmt(x.vals[i], panel.digits)); });
			if (f) el("td", {}, r, fmt(f[i], panel.digits));
			el("td", {}, r, fmt(clim.p50[i], panel.digits));
			el("td", {}, r, fmt(clim.p10[i], panel.digits) + "–" + fmt(clim.p90[i], panel.digits));
		});
	}
})();
