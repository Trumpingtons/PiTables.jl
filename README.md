# PiTables.jl

Interactive pivot tables from any [Tables.jl](https://github.com/JuliaData/Tables.jl) table or DuckDB query, in a standalone HTML page that works offline in any browser. In the page, columns are dragged into the rows and columns, values filtered from each column's menu, and the aggregator and view chosen from menus: tables, heatmaps and charts.

```julia
using PiTables
table = (class = [1, 1, 2, 3, 3], sex = ["female", "male", "female", "male", "female"], survived = [1, 0, 1, 0, 1])
page = pivot_table(table; rows = ["class"], cols = ["sex"], vals = ["survived"],
                   aggregator = "Average", renderer = "Heatmap", title = "Survival by Class and Sex")
save_html(page, "survival.html")
```

`pivot_table` sets the starting layout: `rows`, `cols`, `vals`, an `aggregator` (`"Count"`, `"Sum"`, `"Average"`, `"Median"`, fractions and others) and a `renderer` (`"Table"`, `"Heatmap"`, `"Bar Chart"`, `"Line Chart"`, `"Multiple Pie Chart"` and others). `save_html(page, path; inline = false)` links to one shared copy of the scripts.

With [DuckDB.jl](https://github.com/duckdb/duckdb) loaded, `pivot_table(db, "sales")`, of a table, view or query, has DuckDB reduce the rows to one per group, and the page combines the groups exactly; aggregators that need the rows themselves, such as `"Median"`, are refused.

The interface is [PivotTable.js](https://github.com/nicolaskruchten/pivottable) by Nicolas Kruchten, and the charts are drawn by [Apache ECharts](https://echarts.apache.org); both, with jQuery and jQuery UI, ship with the package under their licences, in `assets/licenses`. [JSPlots.jl](https://github.com/s-baumann/JSPlots.jl) by Stuart Baumann showed how well PivotTable.js serves Julia.

The vignette, [vignette/PiTables.tex](vignette/PiTables.tex), has a worked example and the checks.

PiTables.jl is MIT-licensed.
