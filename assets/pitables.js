// PiTables.jl: the page of a pivot table. The data and the starting layout come from two JSON scripts of the page;
// PivotTable.js draws the drag-and-drop interface and aggregates in the browser; the charts are drawn by ECharts,
// through the renderers below, which follow the interface of PivotTable.js's renderers: a function of the pivoted data
// and the options that returns the element to show.
(function () {
	'use strict';

	var charts = [];

	// What the page shows now: the pivoted data of the last rendering, its renderer, and its chart, if it is one
	var shown = { pivotData: null, chart: null, option: null, size: null };

	// The months and the weekdays as the date parts name them, in their order
	var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
	var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
	var DATE = /^(\d{4})-(\d{2})-(\d{2})/;
	var DATE_PARTS = ['Year', 'Quarter', 'Month', 'Month of Year', 'Weekday'];

	// A line in place of a chart that the layout cannot make, saying what it needs
	function notice(text) {
		var element = document.createElement('p');
		element.className = 'pitables-notice';
		element.textContent = text;
		return element;
	}

	// The ECharts instances of earlier renderings, which PivotTable.js has taken out of the page, are disposed of
	function disposeDetached() {
		charts = charts.filter(function (chart) {
			if (document.body.contains(chart.getDom())) {
				return true;
			}
			chart.dispose();
			return false;
		});
	}

	function chartSize() {
		return {
			width: Math.max(360, Math.round(window.innerWidth * 0.7)),
			height: Math.max(300, Math.round(window.innerHeight * 0.65))
		};
	}

	// A chart of the given size in a new element, not yet in the page: ECharts takes the size from the options. A
	// chart taller than the window, as a calendar of several years, gives its own height
	function newChart(option, height) {
		disposeDetached();
		var size = chartSize();
		if (height) {
			size.height = Math.max(size.height, height);
		}
		var element = document.createElement('div');
		element.className = 'pitables-chart';
		element.style.width = size.width + 'px';
		element.style.height = size.height + 'px';
		if (height) {
			element.dataset.height = String(height);
		}
		var chart = echarts.init(element, null, { renderer: 'canvas', width: size.width, height: size.height });
		chart.setOption(option);
		charts.push(chart);
		shown.chart = chart;
		shown.option = option;
		shown.size = size;
		return element;
	}

	// The name of the aggregator with its attributes, as Sum(fare)
	function aggregatorTitle(pivotData) {
		var name = pivotData.aggregatorName;
		return pivotData.valAttrs.length ? name + '(' + pivotData.valAttrs.join(', ') + ')' : name;
	}

	function keyLabel(key, fallback) {
		return key.length ? key.join('-') : fallback;
	}

	// The value of a cell as a number for the chart, or null where the aggregator has none
	function cellValue(pivotData, rowKey, colKey) {
		var value = parseFloat(pivotData.getAggregator(rowKey, colKey).value());
		return isFinite(value) ? value : null;
	}

	// The aggregator's own format, as the table shows the values, for the tooltips
	function formatter(pivotData) {
		var aggregator = pivotData.getAggregator([], []);
		return function (value) {
			return value === null || value === undefined ? '' : aggregator.format(value);
		};
	}

	// The series and categories of a chart: one series for each row key and one category for each column key, or the
	// other way round when transposed, as the horizontal charts are
	function seriesOf(pivotData, transpose) {
		var rowKeys = pivotData.getRowKeys().slice();
		var colKeys = pivotData.getColKeys().slice();
		if (!rowKeys.length) {
			rowKeys.push([]);
		}
		if (!colKeys.length) {
			colKeys.push([]);
		}
		var seriesKeys = transpose ? colKeys : rowKeys;
		var categoryKeys = transpose ? rowKeys : colKeys;
		var title = aggregatorTitle(pivotData);
		return {
			title: title,
			categories: categoryKeys.map(function (key) { return keyLabel(key, title); }),
			series: seriesKeys.map(function (seriesKey) {
				return {
					name: keyLabel(seriesKey, title),
					values: categoryKeys.map(function (categoryKey) {
						return transpose ? cellValue(pivotData, categoryKey, seriesKey) : cellValue(pivotData, seriesKey, categoryKey);
					})
				};
			}),
			axisTitle: (transpose ? pivotData.rowAttrs : pivotData.colAttrs).join('-'),
			groupTitle: (transpose ? pivotData.colAttrs : pivotData.rowAttrs).join('-')
		};
	}

	function chartTitle(parts, localeStrings) {
		var text = parts.title;
		if (parts.axisTitle) {
			text += ' ' + localeStrings.vs + ' ' + parts.axisTitle;
		}
		if (parts.groupTitle) {
			text += ' ' + localeStrings.by + ' ' + parts.groupTitle;
		}
		return text;
	}

	function localeOf(opts) {
		var strings = (opts && opts.localeStrings) || {};
		return { vs: strings.vs || 'vs', by: strings.by || 'by' };
	}

	// Bar, stacked bar, line and area charts, vertical or horizontal
	function makeCartesianChart(kind, stacked, horizontal) {
		return function (pivotData, opts) {
			var parts = seriesOf(pivotData, horizontal);
			var format = formatter(pivotData);
			var many = parts.categories.length > 25;
			var categoryAxis = {
				type: 'category',
				data: parts.categories,
				name: parts.axisTitle,
				nameLocation: 'middle',
				nameGap: horizontal ? 80 : 30,
				axisLabel: horizontal ? { width: 70, overflow: 'truncate' } : { rotate: many ? 45 : 0, hideOverlap: true }
			};
			var valueAxis = { type: 'value' };
			var option = {
				title: { text: chartTitle(parts, localeOf(opts)), left: 'center', textStyle: { fontSize: 14 } },
				tooltip: { trigger: 'axis', valueFormatter: format },
				legend: { show: parts.series.length > 1, type: 'scroll', bottom: 0 },
				grid: { left: horizontal ? 110 : 80, right: 30, top: 50, bottom: parts.series.length > 1 ? 90 : 60, containLabel: false },
				xAxis: horizontal ? valueAxis : categoryAxis,
				yAxis: horizontal ? categoryAxis : valueAxis,
				series: parts.series.map(function (series) {
					return {
						name: series.name,
						type: kind === 'bar' ? 'bar' : 'line',
						stack: stacked ? 'total' : undefined,
						areaStyle: kind === 'area' ? {} : undefined,
						connectNulls: false,
						emphasis: { focus: 'series' },
						data: series.values
					};
				})
			};
			if (many) {
				option.dataZoom = [{ type: 'inside', orient: horizontal ? 'vertical' : 'horizontal' }];
			}
			return newChart(option);
		};
	}

	// A bubble at each pair of a row key and a column key, sized by the value of the cell
	function makeScatterChart() {
		return function (pivotData, opts) {
			var rowKeys = pivotData.getRowKeys().slice();
			var colKeys = pivotData.getColKeys().slice();
			if (!rowKeys.length) {
				rowKeys.push([]);
			}
			if (!colKeys.length) {
				colKeys.push([]);
			}
			var title = aggregatorTitle(pivotData);
			var format = formatter(pivotData);
			var points = [];
			var largest = 0;
			rowKeys.forEach(function (rowKey, row) {
				colKeys.forEach(function (colKey, col) {
					var value = cellValue(pivotData, rowKey, colKey);
					if (value !== null) {
						points.push([col, row, value]);
						largest = Math.max(largest, Math.abs(value));
					}
				});
			});
			var rowLabels = rowKeys.map(function (key) { return keyLabel(key, title); });
			var colLabels = colKeys.map(function (key) { return keyLabel(key, title); });
			var option = {
				title: { text: chartTitle({ title: title, axisTitle: pivotData.colAttrs.join('-'), groupTitle: pivotData.rowAttrs.join('-') }, localeOf(opts)), left: 'center', textStyle: { fontSize: 14 } },
				tooltip: {
					trigger: 'item',
					formatter: function (item) {
						return rowLabels[item.value[1]] + ', ' + colLabels[item.value[0]] + ': ' + format(item.value[2]);
					}
				},
				grid: { left: 110, right: 30, top: 50, bottom: 60 },
				xAxis: { type: 'category', data: colLabels, name: pivotData.colAttrs.join('-'), nameLocation: 'middle', nameGap: 40, axisLabel: { hideOverlap: true } },
				yAxis: { type: 'category', data: rowLabels, name: pivotData.rowAttrs.join('-'), nameLocation: 'middle', nameGap: 80, axisLabel: { width: 70, overflow: 'truncate' } },
				series: [{
					type: 'scatter',
					data: points,
					symbolSize: function (value) {
						return largest > 0 ? 6 + 34 * Math.sqrt(Math.abs(value[2]) / largest) : 6;
					}
				}]
			};
			return newChart(option);
		};
	}

	// One pie for each row key, its slices the column keys, in a grid
	function makePieCharts() {
		return function (pivotData, opts) {
			var parts = seriesOf(pivotData, false);
			var format = formatter(pivotData);
			var count = parts.series.length;
			var columns = Math.ceil(Math.sqrt(count));
			var rows = Math.ceil(count / columns);
			var titles = [{ text: chartTitle(parts, localeOf(opts)), left: 'center', textStyle: { fontSize: 14 } }];
			var option = {
				title: titles,
				tooltip: { trigger: 'item', valueFormatter: format },
				legend: { show: parts.categories.length > 1, type: 'scroll', bottom: 0 },
				series: parts.series.map(function (series, index) {
					var column = index % columns;
					var row = Math.floor(index / columns);
					var centreX = (column + 0.5) / columns * 100;
					var centreY = 8 + (row + 0.5) / rows * 82;
					var radius = Math.min(80 / columns, 70 / rows) / 2;
					if (count > 1) {
						titles.push({ text: series.name, left: centreX + '%', top: (centreY - radius - 6) + '%', textAlign: 'center', textStyle: { fontSize: 12, fontWeight: 'normal' } });
					}
					return {
						name: series.name,
						type: 'pie',
						center: [centreX + '%', centreY + '%'],
						radius: radius + '%',
						label: { show: parts.categories.length <= 12 },
						data: parts.categories.map(function (category, i) {
							return { name: category, value: series.values[i] };
						}).filter(function (slice) { return slice.value !== null; })
					};
				})
			};
			return newChart(option);
		};
	}

	// Rows, then columns, as the levels of a hierarchy, each leaf the value of its cell; only cells of positive values,
	// as the areas of a treemap and the angles of a sunburst are their sizes
	function hierarchyOf(pivotData) {
		var rowKeys = pivotData.getRowKeys().slice();
		var colKeys = pivotData.getColKeys().slice();
		if (!rowKeys.length) {
			rowKeys.push([]);
		}
		if (!colKeys.length) {
			colKeys.push([]);
		}
		var root = { children: [], index: {} };
		function child(node, name) {
			if (!Object.prototype.hasOwnProperty.call(node.index, name)) {
				node.index[name] = { name: name, children: [], index: {} };
				node.children.push(node.index[name]);
			}
			return node.index[name];
		}
		rowKeys.forEach(function (rowKey) {
			colKeys.forEach(function (colKey) {
				var value = cellValue(pivotData, rowKey, colKey);
				if (value === null || value <= 0) {
					return;
				}
				var node = root;
				rowKey.concat(colKey).forEach(function (part) {
					node = child(node, String(part));
				});
				node.value = value;
			});
		});
		function plain(node) {
			return node.children.length ? { name: node.name, children: node.children.map(plain) } : { name: node.name, value: node.value };
		}
		return root.children.map(plain);
	}

	function hierarchyTitle(pivotData) {
		var levels = pivotData.rowAttrs.concat(pivotData.colAttrs);
		return aggregatorTitle(pivotData) + (levels.length ? ' by ' + levels.join(', then ') : '');
	}

	var NEEDS_LEVELS = 'Drag columns into the rows or the columns: their values make the levels of the chart. Its sizes add up, as those of counts and sums do.';

	// Nested rectangles, the rows the outer levels and the columns the inner ones, each sized by its value
	function makeTreemap() {
		return function (pivotData) {
			var data = hierarchyOf(pivotData);
			if (!data.length || (!pivotData.rowAttrs.length && !pivotData.colAttrs.length)) {
				return notice(NEEDS_LEVELS);
			}
			var format = formatter(pivotData);
			return newChart({
				title: { text: hierarchyTitle(pivotData), left: 'center', textStyle: { fontSize: 14 } },
				tooltip: { formatter: function (item) { return item.treePathInfo.slice(1).map(function (step) { return step.name; }).join(' / ') + ': ' + format(item.value); } },
				series: [{
					type: 'treemap',
					name: aggregatorTitle(pivotData),
					top: 50,
					bottom: 40,
					data: data,
					leafDepth: data.length > 1 && pivotData.rowAttrs.length + pivotData.colAttrs.length > 2 ? 2 : undefined,
					label: { show: true },
					upperLabel: { show: true, height: 20 },
					levels: [
						{ itemStyle: { borderWidth: 0, gapWidth: 3 } },
						{ itemStyle: { borderWidth: 3, gapWidth: 1, borderColorSaturation: 0.6 } },
						{ colorSaturation: [0.35, 0.5], itemStyle: { borderWidth: 3, gapWidth: 1, borderColorSaturation: 0.6 } }
					]
				}]
			});
		};
	}

	// Rings of the same levels, the rows inside and the columns outside, each slice's angle its value
	function makeSunburst() {
		return function (pivotData) {
			var data = hierarchyOf(pivotData);
			if (!data.length || (!pivotData.rowAttrs.length && !pivotData.colAttrs.length)) {
				return notice(NEEDS_LEVELS);
			}
			var format = formatter(pivotData);
			return newChart({
				title: { text: hierarchyTitle(pivotData), left: 'center', textStyle: { fontSize: 14 } },
				tooltip: { formatter: function (item) { return item.treePathInfo.slice(1).map(function (step) { return step.name; }).join(' / ') + ': ' + format(item.value); } },
				series: [{
					type: 'sunburst',
					data: data,
					center: ['50%', '54%'],
					radius: [0, '88%'],
					sort: undefined,
					emphasis: { focus: 'ancestor' },
					label: { rotate: 'radial', minAngle: 6 }
				}]
			});
		};
	}

	var NEEDS_STEPS = 'Drag a column into the rows (or the columns): each of its values makes one step of the waterfall, and the steps add up to the total, as counts and sums do.';

	// One bar for each row key (or column key, when the rows are empty), from the running total of the steps before it
	// to that total with its own value, rising or falling, and a last bar from zero to the total of all the steps
	function makeWaterfall() {
		var RISE = '#3ba272';
		var FALL = '#ee6666';
		var TOTAL = '#5470c6';
		return function (pivotData) {
			var byRows = pivotData.rowAttrs.length > 0;
			var keys = byRows ? pivotData.getRowKeys() : pivotData.getColKeys();
			if (!keys.length || (!pivotData.rowAttrs.length && !pivotData.colAttrs.length)) {
				return notice(NEEDS_STEPS);
			}
			var format = formatter(pivotData);
			var categories = [];
			var data = [];
			var running = 0;
			keys.forEach(function (key, i) {
				var value = byRows ? cellValue(pivotData, key, []) : cellValue(pivotData, [], key);
				value = value === null ? 0 : value;
				categories.push(keyLabel(key, ''));
				data.push({ value: [i, running, running + value, value], itemStyle: { color: value < 0 ? FALL : RISE } });
				running += value;
			});
			categories.push('Total');
			data.push({ value: [keys.length, 0, running, running], itemStyle: { color: TOTAL } });
			var many = categories.length > 25;
			var attributes = byRows ? pivotData.rowAttrs : pivotData.colAttrs;
			// The room of each step, against the widest name and value, for tilting the names and dropping the values
			// that would run into each other
			var slot = (chartSize().width - 110) / categories.length;
			var widest = function (texts) { return Math.max.apply(null, texts.map(function (text) { return String(text).length; })) * 6.5; };
			var tilt = !many && widest(categories) > slot - 6;
			var labelled = !many && widest(data.map(function (item) { return format(item.value[3]); })) <= slot + 4;
			var option = {
				title: { text: aggregatorTitle(pivotData) + ' by ' + attributes.join('-') + ', and their total', left: 'center', textStyle: { fontSize: 14 } },
				tooltip: {
					formatter: function (item) {
						var value = item.value;
						var last = value[0] === keys.length;
						return categories[value[0]] + ': ' + format(value[3]) + (last ? '' : ' (from ' + format(value[1]) + ' to ' + format(value[2]) + ')');
					}
				},
				grid: { left: 80, right: 30, top: 50, bottom: tilt ? 80 : 60, containLabel: false },
				xAxis: { type: 'category', data: categories, name: attributes.join('-'), nameLocation: 'middle', nameGap: tilt ? 55 : 30, axisLabel: many ? { rotate: 45, hideOverlap: true } : { interval: 0, rotate: tilt ? 40 : 0 } },
				yAxis: { type: 'value' },
				series: [{
					type: 'custom',
					encode: { x: 0, y: [1, 2] },
					data: data,
					renderItem: function (params, api) {
						var index = api.value(0);
						var start = api.coord([index, api.value(1)]);
						var end = api.coord([index, api.value(2)]);
						var width = api.size([1, 0])[0] * 0.6;
						var value = api.value(3);
						var children = [{
							type: 'rect',
							shape: { x: start[0] - width / 2, y: Math.min(start[1], end[1]), width: width, height: Math.max(1, Math.abs(start[1] - end[1])) },
							style: api.style(),
							textContent: { style: { text: labelled ? format(value) : '', fontSize: 11, fill: '#333' } },
							textConfig: { position: value < 0 ? 'bottom' : 'top' }
						}];
						if (index < keys.length) {
							var next = api.coord([index + 1, api.value(2)]);
							children.push({
								type: 'line',
								shape: { x1: start[0] + width / 2, y1: end[1], x2: next[0] - width / 2, y2: end[1] },
								style: { stroke: '#9aa4ae', lineDash: [3, 3], lineWidth: 1 }
							});
						}
						return { type: 'group', children: children };
					}
				}]
			};
			if (many) {
				option.dataZoom = [{ type: 'inside', orient: 'horizontal' }];
			}
			return newChart(option);
		};
	}

	// The dates of the one column of dates in the columns, or else in the rows, each with its total over the other
	function datedValues(pivotData) {
		function dated(keys) {
			return keys.length > 0 && keys.every(function (key) { return DATE.test(String(key[0])); });
		}
		var colKeys = pivotData.getColKeys();
		if (pivotData.colAttrs.length === 1 && dated(colKeys)) {
			return colKeys.map(function (key) { return [String(key[0]).slice(0, 10), cellValue(pivotData, [], key)]; });
		}
		var rowKeys = pivotData.getRowKeys();
		if (pivotData.rowAttrs.length === 1 && dated(rowKeys)) {
			return rowKeys.map(function (key) { return [String(key[0]).slice(0, 10), cellValue(pivotData, key, [])]; });
		}
		return null;
	}

	// A calendar for each year, a square for each day coloured by its value, over the totals of the other axis
	function makeCalendarHeatmap() {
		return function (pivotData) {
			var points = datedValues(pivotData);
			if (!points) {
				return notice('Drag a column of dates alone into the columns, or alone into the rows: each day is then a square of the calendar, coloured by its value.');
			}
			points = points.filter(function (point) { return point[1] !== null; });
			if (!points.length) {
				return notice('The days have no values to colour.');
			}
			var format = formatter(pivotData);
			var years = [];
			points.forEach(function (point) {
				var year = point[0].slice(0, 4);
				if (years.indexOf(year) < 0) {
					years.push(year);
				}
			});
			years.sort();
			var values = points.map(function (point) { return point[1]; });
			var low = Math.min.apply(null, values);
			var high = Math.max.apply(null, values);
			var axis = pivotData.colAttrs.length === 1 && DATE.test(String((pivotData.getColKeys()[0] || [''])[0])) ? pivotData.colAttrs[0] : pivotData.rowAttrs[0];
			return newChart({
				title: { text: aggregatorTitle(pivotData) + ' by ' + axis, left: 'center', textStyle: { fontSize: 14 } },
				tooltip: { formatter: function (item) { return item.value[0] + ': ' + format(item.value[1]); } },
				visualMap: { min: low, max: high === low ? low + 1 : high, calculable: true, orient: 'horizontal', left: 'center', bottom: 4, formatter: function (value) { return format(value); } },
				calendar: years.map(function (year, index) {
					return { top: 60 + index * 170, left: 60, right: 30, cellSize: ['auto', 16], range: year, yearLabel: { show: true }, dayLabel: { firstDay: 1 } };
				}),
				series: years.map(function (year, index) {
					return {
						type: 'heatmap',
						coordinateSystem: 'calendar',
						calendarIndex: index,
						data: points.filter(function (point) { return point[0].slice(0, 4) === year; })
					};
				})
			}, 110 + years.length * 170);
		};
	}

	// The quantile p of sorted values, linear between the two nearest, as R's type 7 and Julia's quantile give it
	function quantile(sorted, p) {
		var h = (sorted.length - 1) * p;
		var low = Math.floor(h);
		var high = Math.min(low + 1, sorted.length - 1);
		return sorted[low] + (h - low) * (sorted[high] - sorted[low]);
	}

	// The values of the value column in each cell, read again from the rows that the filters keep
	function valuesByCell(pivotData, attribute) {
		var cells = {};
		var separator = String.fromCharCode(0);
		$.pivotUtilities.PivotData.forEachRecord(pivotData.input, pivotData.derivedAttributes, function (record) {
			if (!pivotData.filter(record)) {
				return;
			}
			var value = parseFloat(record[attribute]);
			if (!isFinite(value)) {
				return;
			}
			var key = pivotData.rowAttrs.map(function (name) { return record[name]; }).join(separator) + separator + separator +
				pivotData.colAttrs.map(function (name) { return record[name]; }).join(separator);
			(cells[key] = cells[key] || []).push(value);
		});
		return function (rowKey, colKey) {
			return cells[rowKey.join(separator) + separator + separator + colKey.join(separator)] || [];
		};
	}

	// A box for the values of each row key, one series for each column key: the quartiles, whiskers to the furthest
	// values within 1.5 times the interquartile range of the box (Tukey), never inside it, and the values beyond them
	// as points
	function makeBoxPlot() {
		return function (pivotData, opts) {
			var attribute = pivotData.valAttrs[0];
			if (!attribute) {
				return notice('Choose an aggregator that takes a column, as Average, and the column in its menu: the boxes show the values of that column in each row.');
			}
			var rowKeys = pivotData.getRowKeys().slice();
			var colKeys = pivotData.getColKeys().slice();
			if (!rowKeys.length) {
				rowKeys.push([]);
			}
			if (!colKeys.length) {
				colKeys.push([]);
			}
			var valuesOf = valuesByCell(pivotData, attribute);
			var categories = rowKeys.map(function (key) { return keyLabel(key, attribute); });
			var boxes = [];
			var outliers = [];
			colKeys.forEach(function (colKey) {
				var name = keyLabel(colKey, attribute);
				var box = [];
				var beyond = [];
				rowKeys.forEach(function (rowKey, index) {
					var values = valuesOf(rowKey, colKey).slice().sort(function (a, b) { return a - b; });
					if (!values.length) {
						box.push([]);
						return;
					}
					var q1 = quantile(values, 0.25);
					var q3 = quantile(values, 0.75);
					var reach = 1.5 * (q3 - q1);
					var inside = values.filter(function (value) { return value >= q1 - reach && value <= q3 + reach; });
					// With few values the furthest value within reach can lie inside the box: the whisker then ends at it
					box.push([Math.min(inside[0], q1), q1, quantile(values, 0.5), q3, Math.max(inside[inside.length - 1], q3)]);
					values.forEach(function (value) {
						if (value < q1 - reach || value > q3 + reach) {
							beyond.push([index, value]);
						}
					});
				});
				boxes.push({ name: name, type: 'boxplot', data: box });
				outliers.push({ name: name, type: 'scatter', data: beyond, symbolSize: 5 });
			});
			var many = categories.length > 25;
			var option = {
				title: { text: chartTitle({ title: attribute, axisTitle: pivotData.rowAttrs.join('-'), groupTitle: pivotData.colAttrs.join('-') }, localeOf(opts)), left: 'center', textStyle: { fontSize: 14 } },
				tooltip: { trigger: 'item' },
				legend: { show: colKeys.length > 1, type: 'scroll', bottom: 0, data: boxes.map(function (box) { return box.name; }) },
				grid: { left: 80, right: 30, top: 50, bottom: colKeys.length > 1 ? 90 : 60 },
				xAxis: { type: 'category', data: categories, name: pivotData.rowAttrs.join('-'), nameLocation: 'middle', nameGap: 30, axisLabel: { rotate: many ? 45 : 0, hideOverlap: true } },
				yAxis: { type: 'value', name: attribute, scale: true },
				series: boxes.concat(outliers)
			};
			if (many) {
				option.dataZoom = [{ type: 'inside', orient: 'horizontal' }];
			}
			return newChart(option);
		};
	}

	// ── Choropleth maps, of the boundaries the page was written with ──
	var MAP_NAME = 'pitables';

	// A name or code as matched: in capitals, with underscores as spaces, and runs of spaces as one
	function placeKey(value) {
		return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_\s-]+/g, ' ').trim().toUpperCase();
	}

	// Each place named by the property "pitables:name", unique, and found by any name or code it has, in capitals
	function prepareMap(settings) {
		if (!settings.map) {
			return null;
		}
		var index = {};
		var used = {};
		(settings.map.features || []).forEach(function (feature, i) {
			var properties = feature.properties = feature.properties || {};
			var texts = Object.keys(properties).map(function (name) { return properties[name]; }).filter(function (value) { return typeof value === 'string' && value.trim(); });
			var label = String(properties.name || properties.NAME || texts[0] || 'Place ' + (i + 1));
			if (used[label]) {
				label += ' (' + (i + 1) + ')';
			}
			used[label] = true;
			properties['pitables:name'] = label;
			texts.concat([label]).forEach(function (value) {
				var key = placeKey(value);
				if (!Object.prototype.hasOwnProperty.call(index, key)) {
					index[key] = label;
				}
			});
		});
		echarts.registerMap(MAP_NAME, { geoJSON: settings.map, specialAreas: settings.mapAreas || {} });
		return index;
	}

	// Each place of the one column in the rows (or else in the columns), coloured by its total; the values that name
	// no place are listed under the map
	function makeChoroplethMap(index, view) {
		view = view || {};
		return function (pivotData) {
			var attribute;
			var places;
			if (pivotData.rowAttrs.length === 1) {
				attribute = pivotData.rowAttrs[0];
				places = pivotData.getRowKeys().map(function (key) { return [key[0], cellValue(pivotData, key, [])]; });
			} else if (!pivotData.rowAttrs.length && pivotData.colAttrs.length === 1) {
				attribute = pivotData.colAttrs[0];
				places = pivotData.getColKeys().map(function (key) { return [key[0], cellValue(pivotData, [], key)]; });
			} else {
				return notice('Drag the column that names the places alone into the rows: each place is then coloured by its total.');
			}
			var data = [];
			var missed = [];
			var taken = {};
			places.forEach(function (place) {
				var region = index[placeKey(place[0])];
				if (!region) {
					missed.push(String(place[0]));
				} else if (place[1] !== null && !taken[region]) {
					taken[region] = true;
					data.push({ name: region, value: place[1], key: String(place[0]) });
				}
			});
			if (!data.length) {
				return notice('No value of ' + attribute + ' names a place of the map, by any of its names or codes: ' + missed.slice(0, 5).join(', ') + (missed.length > 5 ? '...' : '') + '.');
			}
			var format = formatter(pivotData);
			var values = data.map(function (item) { return item.value; });
			var low = Math.min.apply(null, values);
			var high = Math.max.apply(null, values);
			var element = newChart({
				title: { text: aggregatorTitle(pivotData) + ' by ' + attribute, left: 'center', textStyle: { fontSize: 14 } },
				tooltip: {
					trigger: 'item',
					formatter: function (item) {
						return item.data ? (item.data.key === item.name ? item.name : item.data.key + ' (' + item.name + ')') + ': ' + format(item.value) : item.name;
					}
				},
				visualMap: { min: low, max: high === low ? low + 1 : high, calculable: true, left: 10, bottom: 10, formatter: function (value) { return format(value); } },
				series: [{
					type: 'map',
					map: MAP_NAME,
					nameProperty: 'pitables:name',
					roam: true,
					top: 50,
					bottom: 20,
					left: 90,
					right: 20,
					data: data,
					aspectScale: view.aspectScale,
					itemStyle: { areaColor: '#eef0f2', borderColor: '#9aa4ae', borderWidth: 0.5 },
					emphasis: { label: { show: true }, itemStyle: { areaColor: '#ffd666' } }
				}]
			});
			if (!missed.length) {
				return element;
			}
			var box = document.createElement('div');
			var note = document.createElement('p');
			note.className = 'pitables-note';
			note.textContent = 'Not on the map, naming no place of it: ' + missed.slice(0, 20).join(', ') + (missed.length > 20 ? ' and ' + (missed.length - 20) + ' more' : '') + '.';
			box.appendChild(element);
			box.appendChild(note);
			return box;
		};
	}

	var echartsRenderers = {
		'Bar Chart': makeCartesianChart('bar', false, false),
		'Stacked Bar Chart': makeCartesianChart('bar', true, false),
		'Horizontal Bar Chart': makeCartesianChart('bar', false, true),
		'Horizontal Stacked Bar Chart': makeCartesianChart('bar', true, true),
		'Line Chart': makeCartesianChart('line', false, false),
		'Area Chart': makeCartesianChart('area', true, false),
		'Scatter Chart': makeScatterChart(),
		'Multiple Pie Chart': makePieCharts(),
		'Treemap': makeTreemap(),
		'Sunburst': makeSunburst(),
		'Calendar Heatmap': makeCalendarHeatmap(),
		'Box Plot': makeBoxPlot(),
		'Waterfall Chart': makeWaterfall()
	};
	$.pivotUtilities.echarts_renderers = echartsRenderers;

	// Aggregators of a table that DuckDB has already reduced to one row per group: each row holds, for the group, its
	// number of rows in "pitables:n" and, for each measure m, "pitables:count:m" (its values that are not missing),
	// "pitables:sum:m", "pitables:mean:m", "pitables:m2:m" (the sum of squared deviations from the mean),
	// "pitables:min:m" and "pitables:max:m". The groups of a cell are combined exactly: counts and sums add, and means
	// and sums of squares merge as Chan, Golub and LeVeque give them, so that each cell is what the rows would give.
	function preaggregatedAggregators() {
		var format = $.pivotUtilities.numberFormat;
		var usFmt = format();
		var usFmtInt = format({ digitsAfterDecimal: 0 });
		var usFmtPct = format({ digitsAfterDecimal: 1, scaler: 100, suffix: '%' });
		var tpl = $.pivotUtilities.aggregatorTemplates;

		function number(record, key) {
			var value = parseFloat(record[key]);
			return isNaN(value) ? null : value;
		}

		function count(formatter) {
			return function () {
				return function () {
					return {
						n: 0,
						push: function (record) {
							this.n += number(record, 'pitables:n') || 0;
						},
						value: function () {
							return this.n;
						},
						format: formatter || usFmtInt,
						numInputs: 0
					};
				};
			};
		}

		function sum(formatter) {
			return function (arg) {
				var measure = arg[0];
				return function () {
					return {
						sum: 0,
						push: function (record) {
							this.sum += number(record, 'pitables:sum:' + measure) || 0;
						},
						value: function () {
							return this.sum;
						},
						format: formatter || usFmt,
						numInputs: measure != null ? 0 : 1
					};
				};
			};
		}

		// The count, mean and sum of squared deviations of the values of a cell, merged group by group
		function moments(mode, formatter) {
			return function (arg) {
				var measure = arg[0];
				return function () {
					return {
						n: 0,
						mean: 0,
						m2: 0,
						push: function (record) {
							var n = number(record, 'pitables:count:' + measure) || 0;
							if (n === 0) {
								return;
							}
							var mean = number(record, 'pitables:mean:' + measure);
							var m2 = number(record, 'pitables:m2:' + measure) || 0;
							var total = this.n + n;
							var delta = mean - this.mean;
							this.mean += delta * n / total;
							this.m2 += m2 + delta * delta * this.n * n / total;
							this.n = total;
						},
						value: function () {
							if (mode === 'mean') {
								return this.n === 0 ? NaN : this.mean;
							}
							if (this.n <= 1) {
								return 0;
							}
							return mode === 'var' ? this.m2 / (this.n - 1) : Math.sqrt(this.m2 / (this.n - 1));
						},
						format: formatter || usFmt,
						numInputs: measure != null ? 0 : 1
					};
				};
			};
		}

		function extreme(mode, formatter) {
			return function (arg) {
				var measure = arg[0];
				return function () {
					return {
						value_: null,
						push: function (record) {
							var x = number(record, 'pitables:' + mode + ':' + measure);
							if (x !== null && (this.value_ === null || (mode === 'min' ? x < this.value_ : x > this.value_))) {
								this.value_ = x;
							}
						},
						value: function () {
							return this.value_;
						},
						format: function (x) {
							return x === null ? '' : (formatter || usFmt)(x);
						},
						numInputs: measure != null ? 0 : 1
					};
				};
			};
		}

		function sumOverSum(formatter) {
			return function (arg) {
				var numerator = arg[0];
				var denominator = arg[1];
				return function () {
					return {
						numerator: 0,
						denominator: 0,
						push: function (record) {
							this.numerator += number(record, 'pitables:sum:' + numerator) || 0;
							this.denominator += number(record, 'pitables:sum:' + denominator) || 0;
						},
						value: function () {
							return this.numerator / this.denominator;
						},
						format: formatter || usFmt,
						numInputs: numerator != null && denominator != null ? 0 : 2
					};
				};
			};
		}

		return {
			'Count': count(),
			'Sum': sum(),
			'Integer Sum': sum(usFmtInt),
			'Average': moments('mean'),
			'Sample Variance': moments('var'),
			'Sample Standard Deviation': moments('stdev'),
			'Minimum': extreme('min'),
			'Maximum': extreme('max'),
			'Sum over Sum': sumOverSum(),
			'Sum as Fraction of Total': tpl.fractionOf(sum(), 'total', usFmtPct),
			'Sum as Fraction of Rows': tpl.fractionOf(sum(), 'row', usFmtPct),
			'Sum as Fraction of Columns': tpl.fractionOf(sum(), 'col', usFmtPct),
			'Count as Fraction of Total': tpl.fractionOf(count(), 'total', usFmtPct),
			'Count as Fraction of Rows': tpl.fractionOf(count(), 'row', usFmtPct),
			'Count as Fraction of Columns': tpl.fractionOf(count(), 'col', usFmtPct)
		};
	}

	function readJson(id) {
		return JSON.parse(document.getElementById(id).textContent);
	}

	// A part of a date written yyyy-mm-dd, as text that sorts in time; anything else, as the missing label, stays
	function datePart(part, text) {
		var match = DATE.exec(String(text));
		if (!match) {
			return text;
		}
		var month = +match[2];
		switch (part) {
			case 'Year': return match[1];
			case 'Quarter': return match[1] + '-Q' + Math.ceil(month / 3);
			case 'Month': return match[1] + '-' + match[2];
			case 'Month of Year': return MONTHS[month - 1];
			case 'Weekday': return WEEKDAYS[(new Date(Date.UTC(+match[1], month - 1, +match[3])).getUTCDay() + 6) % 7];
		}
		return text;
	}

	// The parts of the columns of dates, as columns of their own that the page derives, named as "date (Year)"
	function dateAttributes(settings) {
		var derived = {};
		var sorters = {};
		var names = [];
		Object.keys(settings.dates || {}).forEach(function (column) {
			settings.dates[column].forEach(function (part) {
				var name = column + ' (' + part + ')';
				derived[name] = function (record) { return datePart(part, record[column]); };
				names.push(name);
				if (part === 'Month of Year') {
					sorters[name] = $.pivotUtilities.sortAs(MONTHS);
				} else if (part === 'Weekday') {
					sorters[name] = $.pivotUtilities.sortAs(WEEKDAYS);
				}
			});
		});
		return { derived: derived, sorters: sorters, names: names };
	}

	// The options of PivotTable.js from those of the page, with the totals shown or not, and for a table DuckDB has
	// reduced to groups, the aggregators that combine them; the parts of dates of a dimension are dimensions too
	function pivotOptions(settings, renderers, totals) {
		var dates = dateAttributes(settings);
		var options = {
			rows: settings.rows,
			cols: settings.cols,
			vals: settings.vals,
			aggregatorName: settings.aggregator,
			rendererName: settings.renderer,
			renderers: renderers,
			derivedAttributes: dates.derived,
			sorters: dates.sorters,
			hiddenAttributes: settings.hidden,
			inclusions: settings.inclusions,
			exclusions: settings.exclusions,
			rowOrder: settings.rowOrder,
			colOrder: settings.colOrder,
			menuLimit: settings.menuLimit,
			unusedAttrsVertical: settings.unusedAttrsVertical,
			hiddenFromAggregators: (settings.hiddenFromAggregators || []).concat(settings.preaggregated ? dates.names : []),
			hiddenFromDragDrop: settings.hiddenFromDragDrop || [],
			rendererOptions: { table: { rowTotals: totals, colTotals: totals } }
		};
		if (settings.preaggregated) {
			options.aggregators = preaggregatedAggregators();
		}
		return options;
	}

	// ── The layout made in the page, kept in the browser for the next time the page opens ──
	// Kept under the path of the page and the layout it starts with, so that a page written again with another layout
	// starts with that one
	var LAYOUT_KEYS = ['rows', 'cols', 'vals', 'aggregatorName', 'rendererName', 'inclusions', 'exclusions', 'rowOrder', 'colOrder'];

	function layoutKey(settings, data) {
		var text = JSON.stringify(settings) + ':' + data.length;
		var hash = 0;
		for (var i = 0; i < text.length; i++) {
			hash = (hash * 31 + text.charCodeAt(i)) | 0;
		}
		return 'pitables:' + location.pathname + ':' + (hash >>> 0).toString(36);
	}

	function readLayout(key) {
		try {
			var text = window.localStorage.getItem(key);
			return text ? JSON.parse(text) : null;
		} catch (error) {
			return null;
		}
	}

	function writeLayout(key, layout) {
		try {
			if (layout) {
				window.localStorage.setItem(key, JSON.stringify(layout));
			} else {
				window.localStorage.removeItem(key);
			}
		} catch (error) {
			// A browser that keeps nothing for pages opened from files: the page starts each time as written
		}
	}

	// A kept layout applies only while every column it names is still one of the page's
	function applyLayout(options, layout, columns) {
		if (!layout) {
			return false;
		}
		var known = layout.rows.concat(layout.cols, layout.vals).every(function (name) { return columns.indexOf(name) >= 0; }) &&
			(layout.aggregatorName in (options.aggregators || $.pivotUtilities.aggregators)) && (layout.rendererName in options.renderers);
		if (!known) {
			return false;
		}
		LAYOUT_KEYS.forEach(function (name) {
			options[name] = layout[name];
		});
		return true;
	}

	// ── The layout as Julia code: the call of pivot_table that writes a page starting with it ──
	function juliaString(text) {
		return '"' + String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/\n/g, '\\n') + '"';
	}

	function juliaList(names) {
		return '[' + names.map(juliaString).join(', ') + ']';
	}

	function juliaFilters(filters) {
		return 'Dict(' + Object.keys(filters).map(function (name) { return juliaString(name) + ' => ' + juliaList(filters[name]); }).join(', ') + ')';
	}

	function juliaCode(config, settings, totals, internal) {
		var lines = [];
		lines.push('rows = ' + juliaList(config.rows) + ', cols = ' + juliaList(config.cols) + ', vals = ' + juliaList(config.vals));
		lines.push('aggregator = ' + juliaString(config.aggregatorName) + ', renderer = ' + juliaString(config.rendererName));
		// A column filtered by the values kept or by those left out, whichever list is shorter
		var inclusions = {};
		var exclusions = {};
		Object.keys(config.exclusions || {}).forEach(function (name) {
			var out = config.exclusions[name] || [];
			var kept = (config.inclusions || {})[name];
			if (!out.length) {
				return;
			}
			if (kept && kept.length < out.length) {
				inclusions[name] = kept;
			} else {
				exclusions[name] = out;
			}
		});
		if (Object.keys(inclusions).length) {
			lines.push('inclusions = ' + juliaFilters(inclusions));
		}
		if (Object.keys(exclusions).length) {
			lines.push('exclusions = ' + juliaFilters(exclusions));
		}
		if (config.rowOrder !== 'key_a_to_z' || config.colOrder !== 'key_a_to_z') {
			lines.push('row_order = ' + juliaString(config.rowOrder) + ', col_order = ' + juliaString(config.colOrder));
		}
		if (!totals) {
			lines.push('totals = false');
		}
		var hidden = (settings.hidden || []).filter(function (name) { return internal.indexOf(name) < 0; });
		if (hidden.length) {
			lines.push('hidden = ' + juliaList(hidden));
		}
		if (settings.menuLimit !== 500) {
			lines.push('menu_limit = ' + settings.menuLimit);
		}
		if (settings.mapSource) {
			lines.push('map = ' + (settings.mapSource.charAt(0) === ':' ? settings.mapSource : settings.mapSource === 'geojson' ? 'geojson' : juliaString(settings.mapSource)));
		}
		var parts = settings.dateParts || DATE_PARTS;
		if (parts.join() !== DATE_PARTS.join()) {
			lines.push('date_parts = ' + juliaList(parts));
		}
		var title = document.querySelector('.pitables-header h1');
		var source = document.querySelector('.pitables-source');
		lines.push('title = ' + juliaString(title ? title.textContent : 'Pivot Table') + (source ? ', source = ' + juliaString(source.textContent) : ''));
		var call = settings.preaggregated
			? 'page = pivot_table(db, from;  # db and from as in the code that wrote this page\n\tdimensions = ' + juliaList(settings.hiddenFromAggregators || []) + ', measures = ' + juliaList(settings.hiddenFromDragDrop || []) + ',\n\t'
			: 'page = pivot_table(table;\n\t';
		return call + lines.join(',\n\t') + ')\nsave_html(page, ' + juliaString(decodeURIComponent(location.pathname.split('/').pop() || 'pivot-table.html')) + ')\n';
	}

	// ── Exports of what the page shows: the table as CSV, the chart as PNG or SVG ──
	function csvField(value) {
		var text = value === null || value === undefined ? '' : String(value);
		return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
	}

	// The cells as the aggregator computes them, not as they are formatted, with the totals when the table shows them
	function csvOf(pivotData, totals) {
		var rowKeys = pivotData.getRowKeys().slice();
		var colKeys = pivotData.getColKeys().slice();
		var title = aggregatorTitle(pivotData);
		var hasRows = rowKeys.length > 0;
		var hasCols = colKeys.length > 0;
		if (!hasRows) {
			rowKeys.push([]);
		}
		if (!hasCols) {
			colKeys.push([]);
		}
		var raw = function (rowKey, colKey) {
			var value = pivotData.getAggregator(rowKey, colKey).value();
			return typeof value === 'number' && !isFinite(value) ? '' : value;
		};
		var header = (pivotData.rowAttrs.length ? pivotData.rowAttrs.slice() : ['']).concat(colKeys.map(function (key) { return keyLabel(key, title); }));
		if (totals && hasCols) {
			header.push('Totals');
		}
		var lines = [header];
		rowKeys.forEach(function (rowKey) {
			var line = (rowKey.length ? rowKey.slice() : [title]).concat(colKeys.map(function (colKey) { return raw(rowKey, colKey); }));
			if (totals && hasCols) {
				line.push(raw(rowKey, []));
			}
			lines.push(line);
		});
		if (totals && hasRows) {
			var line = ['Totals'];
			for (var i = 1; i < Math.max(1, pivotData.rowAttrs.length); i++) {
				line.push('');
			}
			line = line.concat(colKeys.map(function (colKey) { return raw([], colKey); }));
			if (hasCols) {
				line.push(raw([], []));
			}
			lines.push(line);
		}
		return lines.map(function (fields) { return fields.map(csvField).join(','); }).join('\r\n') + '\r\n';
	}

	// The chart again, drawn as SVG by ECharts on no element of the page, with no animation
	function svgOf(option, size) {
		var chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: size.width, height: size.height });
		chart.setOption($.extend({}, option, { animation: false }));
		var text = chart.renderToSVGString();
		chart.dispose();
		return text;
	}

	function fileName(extension) {
		var title = document.querySelector('.pitables-header h1');
		var name = (title ? title.textContent : 'pivot table').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ');
		return (name || 'pivot table') + '.' + extension;
	}

	function download(name, url) {
		var link = document.createElement('a');
		link.href = url;
		link.download = name;
		document.body.appendChild(link);
		link.click();
		setTimeout(function () {
			if (url.indexOf('blob:') === 0) {
				URL.revokeObjectURL(url);
			}
			link.remove();
		}, 1000);
	}

	function downloadText(name, text, type) {
		download(name, URL.createObjectURL(new Blob([text], { type: type })));
	}

	// The text in the box, copied: through the clipboard of the browser where it allows it, otherwise as selected text
	function copyText(box, done) {
		box.focus();
		box.select();
		if (navigator.clipboard && window.isSecureContext) {
			navigator.clipboard.writeText(box.value).then(function () { done(true); }, function () { done(document.execCommand('copy')); });
		} else {
			done(document.execCommand('copy'));
		}
	}

	function start() {
		var data = readJson('pitables-data');
		var settings = readJson('pitables-options');
		var columns = data[0].concat(dateAttributes(settings).names);
		var internal = data[0].filter(function (name) { return name.indexOf('pitables:') === 0; });
		var output = $('#pitables-output');
		var totals = document.getElementById('pitables-totals');
		var key = layoutKey(settings, data);
		var tools = {
			julia: document.getElementById('pitables-julia'),
			csv: document.getElementById('pitables-csv'),
			png: document.getElementById('pitables-png'),
			svg: document.getElementById('pitables-svg'),
			reset: document.getElementById('pitables-reset'),
			panel: document.getElementById('pitables-code'),
			box: document.querySelector('#pitables-code textarea'),
			copy: document.getElementById('pitables-copy'),
			close: document.getElementById('pitables-close'),
			copied: document.getElementById('pitables-copied')
		};

		// Each renderer, as PivotTable.js calls it, keeps what it shows, and the chart buttons follow
		var renderers = {};
		var allRenderers = $.extend({}, $.pivotUtilities.renderers, echartsRenderers);
		// A choropleth map only for a page written with the boundaries of its places
		var places = prepareMap(settings);
		if (places) {
			allRenderers['Choropleth Map'] = makeChoroplethMap(places, settings.mapView);
		}
		Object.keys(allRenderers).forEach(function (name) {
			// Box Plot reads the rows themselves, which a table that DuckDB has reduced to groups does not hold
			if (settings.preaggregated && name === 'Box Plot') {
				return;
			}
			renderers[name] = function (pivotData, opts) {
				shown.pivotData = pivotData;
				shown.chart = null;
				shown.option = null;
				var element = allRenderers[name](pivotData, opts);
				tools.png.hidden = tools.svg.hidden = !shown.chart;
				return element;
			};
		});

		var current = function () {
			return output.data('pivotUIOptions');
		};
		var options = pivotOptions(settings, renderers, settings.totals);
		var kept = readLayout(key);
		var totalsShown = settings.totals;
		if (applyLayout(options, kept, columns)) {
			totalsShown = kept.totals !== false;
			options.rendererOptions = { table: { rowTotals: totalsShown, colTotals: totalsShown } };
		}
		// Each new layout is kept, with the totals shown or not, and the Julia code, if open, follows it
		options.onRefresh = function (config) {
			var layout = { totals: totals.checked };
			LAYOUT_KEYS.forEach(function (name) {
				layout[name] = config[name];
			});
			writeLayout(key, layout);
			if (!tools.panel.hidden) {
				tools.box.value = juliaCode(config, settings, totals.checked, internal);
			}
		};
		totals.checked = totalsShown;
		output.pivotUI(data, options);
		// Totals switched on or off keep the layout the user has made: the current options of the interface, read back
		totals.addEventListener('change', function () {
			var options = $.extend(true, {}, current());
			options.rendererOptions = $.extend(true, {}, options.rendererOptions, { table: { rowTotals: totals.checked, colTotals: totals.checked } });
			output.pivotUI(data, options, true);
		});
		// Back to the layout the page was written with
		tools.reset.addEventListener('click', function () {
			writeLayout(key, null);
			totals.checked = settings.totals;
			var options = pivotOptions(settings, renderers, settings.totals);
			options.onRefresh = current().onRefresh;
			output.pivotUI(data, options, true);
		});
		tools.julia.addEventListener('click', function () {
			tools.box.value = juliaCode(current(), settings, totals.checked, internal);
			tools.box.rows = Math.min(16, tools.box.value.split('\n').length + 1);
			tools.copied.textContent = '';
			tools.panel.hidden = false;
		});
		tools.copy.addEventListener('click', function () {
			copyText(tools.box, function (copied) {
				tools.copied.textContent = copied ? 'Copied.' : 'Selected: press Ctrl+C or Cmd+C to copy it.';
			});
		});
		tools.close.addEventListener('click', function () {
			tools.panel.hidden = true;
		});
		tools.csv.addEventListener('click', function () {
			if (shown.pivotData) {
				downloadText(fileName('csv'), csvOf(shown.pivotData, totals.checked), 'text/csv;charset=utf-8');
			}
		});
		tools.png.addEventListener('click', function () {
			if (shown.chart) {
				download(fileName('png'), shown.chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' }));
			}
		});
		tools.svg.addEventListener('click', function () {
			if (shown.option) {
				downloadText(fileName('svg'), svgOf(shown.option, shown.size), 'image/svg+xml');
			}
		});
		// For checks and for scripts of the page: the CSV and the Julia code of what it shows
		window.pitables = {
			csv: function () { return shown.pivotData ? csvOf(shown.pivotData, totals.checked) : ''; },
			julia: function () { return juliaCode(current(), settings, totals.checked, internal); },
			svg: function () { return shown.option ? svgOf(shown.option, shown.size) : ''; }
		};
		// A column's filter menu opens under the triangle clicked, inside the window, rather than over the column's name
		output.on('click', '.pvtTriangle', function (event) {
			var triangle = event.currentTarget.getBoundingClientRect();
			setTimeout(function () {
				var box = $('.pvtFilterBox:visible').get(0);
				if (!box) {
					return;
				}
				var size = box.getBoundingClientRect();
				box.style.position = 'fixed';
				box.style.left = Math.max(4, Math.min(triangle.left, window.innerWidth - size.width - 4)) + 'px';
				box.style.top = Math.max(4, Math.min(triangle.bottom + 4, window.innerHeight - size.height - 4)) + 'px';
			}, 0);
		});
		window.addEventListener('resize', function () {
			var size = chartSize();
			disposeDetached();
			charts.forEach(function (chart) {
				var height = Math.max(size.height, parseInt(chart.getDom().dataset.height, 10) || 0);
				chart.getDom().style.width = size.width + 'px';
				chart.getDom().style.height = height + 'px';
				chart.resize({ width: size.width, height: height });
				if (shown.chart === chart) {
					shown.size = { width: size.width, height: height };
				}
			});
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', start);
	} else {
		start();
	}
}());
