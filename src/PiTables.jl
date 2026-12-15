"""
    PiTables

Interactive pivot tables in a standalone HTML page, from any Tables.jl table. The page holds the data, PivotTable.js,
which draws the drag-and-drop interface and aggregates in the browser, and ECharts, which draws the charts; it works
offline, in any browser. See [`pivot_table`](@ref) and [`save_html`](@ref).
"""
module PiTables

using Dates
using Tables

export pivot_table, save_html

const ASSETS = joinpath(dirname(@__DIR__), "assets")

"""The scripts of the page, in the order they load: jQuery, jQuery UI, PivotTable.js, ECharts, then the page's own."""
const SCRIPTS = ["jquery.min.js", "jquery-ui.min.js", "pivot.min.js", "echarts.min.js", "pitables.js"]
const STYLES = ["pivot.min.css", "pitables.css"]

"""
The aggregators of PivotTable.js, each with the number of columns it takes from `vals`: Count takes none, Sum one,
Sum over Sum two.
"""
const AGGREGATORS = Dict(
	"Count" => 0,
	"Count Unique Values" => 1,
	"List Unique Values" => 1,
	"Sum" => 1,
	"Integer Sum" => 1,
	"Average" => 1,
	"Median" => 1,
	"Sample Variance" => 1,
	"Sample Standard Deviation" => 1,
	"Minimum" => 1,
	"Maximum" => 1,
	"First" => 1,
	"Last" => 1,
	"Sum over Sum" => 2,
	"80% Upper Bound" => 2,
	"80% Lower Bound" => 2,
	"Sum as Fraction of Total" => 1,
	"Sum as Fraction of Rows" => 1,
	"Sum as Fraction of Columns" => 1,
	"Count as Fraction of Total" => 0,
	"Count as Fraction of Rows" => 0,
	"Count as Fraction of Columns" => 0,
)

"""The renderers: the tables and heatmaps of PivotTable.js, and the charts that PiTables draws with ECharts."""
const RENDERERS = [
	"Table", "Table Barchart", "Heatmap", "Row Heatmap", "Col Heatmap",
	"Bar Chart", "Stacked Bar Chart", "Horizontal Bar Chart", "Horizontal Stacked Bar Chart",
	"Line Chart", "Area Chart", "Scatter Chart", "Multiple Pie Chart",
]

"""The orders of the rows and columns of PivotTable.js: by key, or by the value of the totals."""
const ORDERS = ["key_a_to_z", "value_a_to_z", "value_z_to_a"]

"""
    PivotTable

A pivot table made by [`pivot_table`](@ref): the column names, the rows of values as the page holds them, and the
starting layout. Write it with [`save_html`](@ref); in a notebook it shows as the page itself.
"""
struct PivotTable
	title::String
	source::String
	names::Vector{String}
	rows::Vector{Vector{Any}}
	options::Dict{String, Any}
end

"""
    pivot_table(table; rows = String[], cols = String[], vals = String[], aggregator = "Count",
                renderer = "Table", title = "Pivot Table", source = "", hidden = String[],
                inclusions = Dict(), exclusions = Dict(), row_order = "key_a_to_z",
                col_order = "key_a_to_z", totals = true, menu_limit = 500, missing_label = "missing")

A pivot table of `table`, any Tables.jl table, starting with the layout given; in the page, the columns are dragged
between the rows, the columns and the list of unused columns, and the aggregator, the values and the renderer chosen
from menus.

- `rows`, `cols`: the columns whose values make the rows and the columns of the table, as names (strings or symbols).
- `vals`: the columns the aggregator takes, as many as it needs: none for `"Count"`, one for `"Sum"` or `"Average"`,
  two for `"Sum over Sum"`.
- `aggregator`: one of `keys(PiTables.AGGREGATORS)`, such as `"Count"`, `"Sum"`, `"Average"`, `"Median"`,
  `"Sample Standard Deviation"` or `"Count as Fraction of Rows"`.
- `renderer`: one of `PiTables.RENDERERS`: `"Table"`, `"Heatmap"`, `"Bar Chart"`, `"Line Chart"` and others.
- `title`: the heading of the page; `source`: a line under it saying where the data come from.
- `hidden`: columns left out of the interface, though kept in the data.
- `inclusions`, `exclusions`: values of a column shown alone, or left out, as `Dict("sex" => ["female"])`.
- `row_order`, `col_order`: `"key_a_to_z"`, `"value_a_to_z"` or `"value_z_to_a"`.
- `totals`: whether the table shows its totals, which a box on the page switches.
- `menu_limit`: the most values a column's filter menu lists.
- `missing_label`: the text a `missing` value shows as; it counts as no number in sums and averages.

Values are kept as numbers when they are real numbers, and written as text otherwise: dates as `yyyy-mm-dd`, times
of day as `yyyy-mm-dd HH:MM:SS`, `true` and `false` as text.

# Example

```julia
using PiTables
table = (sex = ["female", "male", "male"], class = [1, 3, 3], survived = [1, 0, 1])
page = pivot_table(table; rows = ["class"], cols = ["sex"], vals = ["survived"], aggregator = "Average",
                   renderer = "Heatmap", title = "Survival by Class and Sex")
save_html(page, "survival.html")
```
"""
function pivot_table(table; kwargs...)
	Tables.istable(table) || throw(ArgumentError("pivot_table: the argument is not a Tables.jl table"))
	columns = Tables.columns(table)
	names = [string(name) for name in Tables.columnnames(columns)]
	assemble(names, [Tables.getcolumn(columns, Symbol(name)) for name in names]; kwargs...)
end

"""
The page of a pivot table from its columns: `names` and the values of each column in `data`. `internal` are columns
the page reads but never shows, and `layout` further options of PivotTable.js, as the pivot tables of a DuckDB query
set them; `aggregators` are those allowed, with the columns each takes.
"""
function assemble(names::Vector{String}, data::AbstractVector; rows = String[], cols = String[], vals = String[],
		aggregator::AbstractString = "Count", renderer::AbstractString = "Table", title::AbstractString = "Pivot Table",
		source::AbstractString = "", hidden = String[], inclusions = Dict{String, Vector{String}}(),
		exclusions = Dict{String, Vector{String}}(), row_order::AbstractString = "key_a_to_z",
		col_order::AbstractString = "key_a_to_z", totals::Bool = true, menu_limit::Integer = 500,
		missing_label::AbstractString = "missing", aggregators::AbstractDict = AGGREGATORS,
		internal::Vector{String} = String[], layout::AbstractDict = Dict{String, Any}())
	isempty(names) && throw(ArgumentError("pivot_table: the table has no columns"))
	allunique(names) || throw(ArgumentError("pivot_table: the column names are not unique"))
	visible = filter(!in(internal), names)
	known(list, what) = begin
		strings = [string(name) for name in list]
		for name in strings
			name in visible || throw(ArgumentError("pivot_table: $what names \"$name\", which is not a column of the table; the columns are $(join(visible, ", "))"))
		end
		strings
	end
	rows_, cols_, vals_, hidden_ = known(rows, "rows"), known(cols, "cols"), known(vals, "vals"), known(hidden, "hidden")
	haskey(aggregators, aggregator) || throw(ArgumentError("pivot_table: there is no aggregator \"$aggregator\" for this table; the aggregators are $(join(sort!(collect(keys(aggregators))), ", "))"))
	needed = aggregators[aggregator]
	length(vals_) == needed || throw(ArgumentError("pivot_table: the aggregator \"$aggregator\" takes $needed column$(needed == 1 ? "" : "s") in vals, and vals has $(length(vals_))"))
	renderer in RENDERERS || throw(ArgumentError("pivot_table: there is no renderer \"$renderer\"; the renderers are $(join(RENDERERS, ", "))"))
	row_order in ORDERS || throw(ArgumentError("pivot_table: row_order is one of $(join(ORDERS, ", "))"))
	col_order in ORDERS || throw(ArgumentError("pivot_table: col_order is one of $(join(ORDERS, ", "))"))
	menu_limit > 0 || throw(ArgumentError("pivot_table: menu_limit must be positive"))
	filters(dict, what) = Dict{String, Vector{String}}(only(known([key], what)) => [cell_text(value, missing_label) for value in values] for (key, values) in dict)
	cells = [[cell(value, missing_label) for value in column] for column in data]
	n = isempty(cells) ? 0 : length(first(cells))
	all(column -> length(column) == n, cells) || throw(ArgumentError("pivot_table: the columns are not all as long"))
	records = [Any[cells[j][i] for j in eachindex(names)] for i in 1:n]
	options = Dict{String, Any}(
		"rows" => rows_, "cols" => cols_, "vals" => vals_, "aggregator" => String(aggregator), "renderer" => String(renderer),
		"hidden" => vcat(hidden_, internal), "inclusions" => filters(inclusions, "inclusions"), "exclusions" => filters(exclusions, "exclusions"),
		"rowOrder" => String(row_order), "colOrder" => String(col_order), "totals" => totals, "menuLimit" => Int(menu_limit),
		"unusedAttrsVertical" => 85, "preaggregated" => false, "hiddenFromDragDrop" => String[], "hiddenFromAggregators" => String[],
	)
	merge!(options, layout)
	PivotTable(String(title), String(source), names, records, options)
end

# A value as the page holds it: a finite real number stays a number, anything else becomes text
cell(value::Missing, missing_label) = missing_label
cell(value::Nothing, missing_label) = missing_label
cell(value::Bool, missing_label) = value ? "true" : "false"
cell(value::Integer, missing_label) = typemin(Int64) <= value <= typemax(Int64) ? Int64(value) : string(value)
cell(value::Real, missing_label) = (number = Float64(value); isfinite(number) ? number : string(value))
cell(value, missing_label) = cell_text(value, missing_label)

# A value as text, as the filter menus of the page list it
cell_text(value::Missing, missing_label) = String(missing_label)
cell_text(value::Nothing, missing_label) = String(missing_label)
cell_text(value::Date, missing_label) = Dates.format(value, dateformat"yyyy-mm-dd")
cell_text(value::DateTime, missing_label) = Dates.format(value, dateformat"yyyy-mm-dd HH:MM:SS")
cell_text(value::AbstractString, missing_label) = String(value)
cell_text(value::Real, missing_label) = (c = cell(value, missing_label); c isa AbstractString ? c : json_number(c))
cell_text(value, missing_label) = string(value)

json_number(value::Int64) = string(value)
json_number(value::Float64) = isinteger(value) && abs(value) < 1e15 ? string(Int64(value)) : string(value)

# JSON, written here so that `<` never appears as itself: no `</script>` can end the script that holds it
function write_json(io::IO, value::AbstractString)
	print(io, '"')
	for char in value
		if char == '"'
			print(io, "\\\"")
		elseif char == '\\'
			print(io, "\\\\")
		elseif char == '<'
			print(io, "\\u003c")
		elseif char == '>'
			print(io, "\\u003e")
		elseif char == '&'
			print(io, "\\u0026")
		elseif char == ' ' || char == ' ' || char < ' '
			print(io, "\\u", string(UInt32(char), base = 16, pad = 4))
		else
			print(io, char)
		end
	end
	print(io, '"')
end
write_json(io::IO, value::Bool) = print(io, value ? "true" : "false")
write_json(io::IO, value::Int64) = print(io, value)
write_json(io::IO, value::Float64) = print(io, json_number(value))
function write_json(io::IO, value::AbstractVector)
	print(io, '[')
	for (i, element) in enumerate(value)
		i > 1 && print(io, ',')
		write_json(io, element)
	end
	print(io, ']')
end
function write_json(io::IO, value::AbstractDict)
	print(io, '{')
	for (i, key) in enumerate(sort!(collect(keys(value))))
		i > 1 && print(io, ',')
		write_json(io, string(key))
		print(io, ':')
		write_json(io, value[key])
	end
	print(io, '}')
end

function html_escape(text::AbstractString)
	replace(text, '&' => "&amp;", '<' => "&lt;", '>' => "&gt;", '"' => "&quot;")
end

"""
    html(page::PivotTable; assets = nothing)

The HTML of the page. With `assets = nothing`, the scripts and styles are written into the page, which then works
alone, offline; with a path, relative to the page, the page links to them there instead.
"""
function html(page::PivotTable; assets::Union{Nothing, AbstractString} = nothing)
	io = IOBuffer()
	print(io, "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n")
	print(io, "<meta name=\"generator\" content=\"PiTables.jl\">\n<title>", html_escape(page.title), "</title>\n")
	for style in STYLES
		if assets === nothing
			print(io, "<style>\n", read(joinpath(ASSETS, style), String), "\n</style>\n")
		else
			print(io, "<link rel=\"stylesheet\" href=\"", html_escape(assets * "/" * style), "\">\n")
		end
	end
	print(io, "</head>\n<body>\n<div class=\"pitables-header\">\n<h1>", html_escape(page.title), "</h1>\n")
	print(io, "<label><input type=\"checkbox\" id=\"pitables-totals\"> Totals</label>\n</div>\n")
	isempty(page.source) || print(io, "<p class=\"pitables-source\">", html_escape(page.source), "</p>\n")
	print(io, "<div id=\"pitables-output\"></div>\n")
	print(io, "<script type=\"application/json\" id=\"pitables-data\">")
	write_json(io, vcat(Any[page.names], page.rows))
	print(io, "</script>\n<script type=\"application/json\" id=\"pitables-options\">")
	write_json(io, page.options)
	print(io, "</script>\n")
	for script in SCRIPTS
		if assets === nothing
			print(io, "<script>\n", read(joinpath(ASSETS, script), String), "\n</script>\n")
		else
			print(io, "<script src=\"", html_escape(assets * "/" * script), "\"></script>\n")
		end
	end
	print(io, "</body>\n</html>\n")
	String(take!(io))
end

"""
    save_html(page::PivotTable, path; inline = true)

Writes the page to `path` and returns `path`. With `inline = true`, the page holds its scripts and works alone,
offline, in any browser. With `inline = false`, the scripts and styles are copied to the folder `pitables_assets`
beside it, with their licences, and the page links to them: smaller pages that share one copy.
"""
function save_html(page::PivotTable, path::AbstractString; inline::Bool = true)
	folder = dirname(abspath(path))
	mkpath(folder)
	if inline
		write(path, html(page))
	else
		target = joinpath(folder, "pitables_assets")
		mkpath(joinpath(target, "licenses"))
		for file in vcat(SCRIPTS, STYLES)
			cp(joinpath(ASSETS, file), joinpath(target, file); force = true)
		end
		for file in readdir(joinpath(ASSETS, "licenses"))
			cp(joinpath(ASSETS, "licenses", file), joinpath(target, "licenses", file); force = true)
		end
		write(path, html(page; assets = "pitables_assets"))
	end
	path
end

function Base.show(io::IO, ::MIME"text/plain", page::PivotTable)
	print(io, "PivotTable \"", page.title, "\": ", length(page.rows), " rows of ", length(page.names), " columns; ",
		page.options["aggregator"], ", ", page.options["renderer"])
end

# In a notebook, the page in a frame of its own, so that its scripts and styles stay apart from the notebook's
function Base.show(io::IO, ::MIME"text/html", page::PivotTable)
	print(io, "<iframe style=\"width: 100%; height: 720px; border: 1px solid #d0d7de;\" srcdoc=\"", html_escape(html(page)), "\"></iframe>")
end

end
