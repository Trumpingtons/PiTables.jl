# PiTables.jl

Interactive pivot tables from any [Tables.jl](https://github.com/JuliaData/Tables.jl) table or DuckDB query, in a standalone HTML page that works offline in any browser. In the page, columns are dragged into rows and columns, values filtered, and the aggregator and view chosen.

```julia
using PiTables
table = (class = [1, 1, 2, 3, 3], sex = ["female", "male", "female", "male", "female"], survived = [1, 0, 1, 0, 1])
page = pivot_table(table; rows = ["class"], cols = ["sex"], vals = ["survived"],
                   aggregator = "Average", renderer = "Heatmap", title = "Survival by Class and Sex")
save_html(page, "survival.html")
```

`pivot_table` sets the starting layout: `rows`, `cols`, `vals`, an `aggregator` (`"Count"`, `"Sum"`, `"Average"`, `"Median"`...) and a `renderer` (`"Heatmap"`, `"Bar Chart"`, `"Treemap"`, `"Box Plot"`, `"Choropleth Map"` with `map = :world`, `:europe`, `:japan` (one of 20) or GeoJSON...). Columns of dates gain their year, quarter, month and weekday. The page gives the Julia code of its layout, saves the table as CSV and the chart as PNG or SVG, and keeps it.

With [DuckDB.jl](https://github.com/duckdb/duckdb) loaded, `pivot_table(db, "sales")`, of a table, view or query, has DuckDB reduce the rows to one per group, which the page combines exactly; aggregators needing the rows, such as `"Median"`, are refused.

The interface is [PivotTable.js](https://github.com/nicolaskruchten/pivottable) by Nicolas Kruchten, and the charts are drawn by [Apache ECharts](https://echarts.apache.org); both, with jQuery and jQuery UI, ship with the package under their licences, in `assets/licenses`. [JSPlots.jl](https://github.com/s-baumann/JSPlots.jl) by Stuart Baumann showed how well PivotTable.js serves Julia.

The vignette, [vignette/PiTables.tex](vignette/PiTables.tex), has an example and checks.

PiTables.jl is MIT-licensed.
