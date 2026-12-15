# PiTables.jl

Interactive pivot tables from any [Tables.jl](https://github.com/JuliaData/Tables.jl) table, in a standalone HTML page that works offline in any browser. In the page, columns are dragged into the rows and columns of the table, values are filtered from each column's menu, and the aggregator and the view are chosen from menus: tables, heatmaps and charts. No code is needed after the first call.

```julia
using PiTables
table = (class = [1, 1, 2, 3, 3], sex = ["female", "male", "female", "male", "female"], survived = [1, 0, 1, 0, 1])
page = pivot_table(table; rows = ["class"], cols = ["sex"], vals = ["survived"],
                   aggregator = "Average", renderer = "Heatmap", title = "Survival by Class and Sex")
save_html(page, "survival.html")
```

`pivot_table` sets the starting layout: `rows`, `cols`, `vals`, an `aggregator` (`"Count"`, `"Sum"`, `"Average"`, `"Median"`, `"Sample Standard Deviation"`, fractions of rows, columns or the total, and others) and a `renderer` (`"Table"`, `"Heatmap"`, `"Bar Chart"`, `"Stacked Bar Chart"`, `"Line Chart"`, `"Area Chart"`, `"Scatter Chart"`, `"Multiple Pie Chart"` and others). `save_html(page, path; inline = false)` links to one shared copy of the scripts instead of writing them into each page. In a notebook, a pivot table shows as the page itself.

The data are written into the page and aggregated by the browser. The interface is [PivotTable.js](https://github.com/nicolaskruchten/pivottable) by Nicolas Kruchten, and the charts are drawn by [Apache ECharts](https://echarts.apache.org); both, with jQuery and jQuery UI, ship with the package under their licences, in `assets/licenses`. [JSPlots.jl](https://github.com/s-baumann/JSPlots.jl) by Stuart Baumann showed how well PivotTable.js serves Julia.

PiTables.jl is MIT-licensed.
