// PiTables.jl: the page of a pivot table. The data and the starting layout come from two JSON scripts of the page;
// PivotTable.js draws the drag-and-drop interface and aggregates in the browser; the charts are drawn by ECharts,
// through the renderers below, which follow the interface of PivotTable.js's renderers: a function of the pivoted data
// and the options that returns the element to show.
(function () {
	'use strict';

	var charts = [];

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

	// A chart of the given size in a new element, not yet in the page: ECharts takes the size from the options
	function newChart(option) {
		disposeDetached();
		var size = chartSize();
		var element = document.createElement('div');
		element.className = 'pitables-chart';
		element.style.width = size.width + 'px';
		element.style.height = size.height + 'px';
		var chart = echarts.init(element, null, { renderer: 'canvas', width: size.width, height: size.height });
		chart.setOption(option);
		charts.push(chart);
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

	var echartsRenderers = {
		'Bar Chart': makeCartesianChart('bar', false, false),
		'Stacked Bar Chart': makeCartesianChart('bar', true, false),
		'Horizontal Bar Chart': makeCartesianChart('bar', false, true),
		'Horizontal Stacked Bar Chart': makeCartesianChart('bar', true, true),
		'Line Chart': makeCartesianChart('line', false, false),
		'Area Chart': makeCartesianChart('area', true, false),
		'Scatter Chart': makeScatterChart(),
		'Multiple Pie Chart': makePieCharts()
	};
	$.pivotUtilities.echarts_renderers = echartsRenderers;

	function readJson(id) {
		return JSON.parse(document.getElementById(id).textContent);
	}

	// The options of PivotTable.js from those of the page, with the totals shown or not
	function pivotOptions(settings, renderers, totals) {
		return {
			rows: settings.rows,
			cols: settings.cols,
			vals: settings.vals,
			aggregatorName: settings.aggregator,
			rendererName: settings.renderer,
			renderers: renderers,
			hiddenAttributes: settings.hidden,
			inclusions: settings.inclusions,
			exclusions: settings.exclusions,
			rowOrder: settings.rowOrder,
			colOrder: settings.colOrder,
			menuLimit: settings.menuLimit,
			unusedAttrsVertical: settings.unusedAttrsVertical,
			rendererOptions: { table: { rowTotals: totals, colTotals: totals } }
		};
	}

	function start() {
		var data = readJson('pitables-data');
		var settings = readJson('pitables-options');
		var renderers = $.extend({}, $.pivotUtilities.renderers, echartsRenderers);
		var output = $('#pitables-output');
		var totals = document.getElementById('pitables-totals');
		totals.checked = settings.totals;
		output.pivotUI(data, pivotOptions(settings, renderers, settings.totals));
		// Totals switched on or off keep the layout the user has made: the current options of the interface, read back
		totals.addEventListener('change', function () {
			var current = output.data('pivotUIOptions');
			var options = $.extend(true, {}, current);
			options.rendererOptions = $.extend(true, {}, current.rendererOptions, { table: { rowTotals: totals.checked, colTotals: totals.checked } });
			output.pivotUI(data, options, true);
		});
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
				chart.getDom().style.width = size.width + 'px';
				chart.getDom().style.height = size.height + 'px';
				chart.resize(size);
			});
		});
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', start);
	} else {
		start();
	}
}());
