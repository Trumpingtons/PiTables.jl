// The cells of a page of PiTables, for 15 aggregators, by class and port of embarkation in the rows and sex in the
// columns, with every port and without Southampton, totals included, as JSON. Run in the console of pages/rows.html
// and of pages/groups.html (values.jl writes them), or with agent-browser: agent-browser eval "$(cat cells.js)".
(() => {
	const data = JSON.parse(document.getElementById('pitables-data').textContent);
	const aggregators = $('#pitables-output').data('pivotUIOptions').aggregators;
	const cases = [['Count', []], ['Sum', ['fare']], ['Integer Sum', ['survived']], ['Average', ['age']],
		['Sample Variance', ['age']], ['Sample Standard Deviation', ['fare']], ['Minimum', ['age']], ['Maximum', ['fare']],
		['Sum over Sum', ['survived', 'age']], ['Sum as Fraction of Total', ['fare']], ['Sum as Fraction of Rows', ['fare']],
		['Sum as Fraction of Columns', ['survived']], ['Count as Fraction of Total', []], ['Count as Fraction of Rows', []],
		['Count as Fraction of Columns', []]];
	const out = {};
	for (const [name, vals] of cases) {
		for (const filtered of [false, true]) {
			const pivot = new $.pivotUtilities.PivotData(data, { rows: ['pclass', 'embarked'], cols: ['sex'], vals, aggregatorName: name,
				aggregator: aggregators[name](vals), filter: filtered ? (r => r.embarked !== 'S') : (() => true) });
			const cells = {};
			for (const r of pivot.getRowKeys().concat([[]])) {
				for (const c of pivot.getColKeys().concat([[]])) {
					cells[r.join('|') + '/' + c.join('|')] = pivot.getAggregator(r, c).value();
				}
			}
			out[name + (filtered ? ', not S' : '')] = cells;
		}
	}
	return JSON.stringify(out);
})()
