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

	// The options of PivotTable.js from those of the page, with the totals shown or not, and for a table DuckDB has
	// reduced to groups, the aggregators that combine them
	function pivotOptions(settings, renderers, totals) {
		var options = {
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
			hiddenFromAggregators: settings.hiddenFromAggregators || [],
			hiddenFromDragDrop: settings.hiddenFromDragDrop || [],
			rendererOptions: { table: { rowTotals: totals, colTotals: totals } }
		};
		if (settings.preaggregated) {
			options.aggregators = preaggregatedAggregators();
		}
		return options;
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
