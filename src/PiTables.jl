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

# The version of ECharts in assets, which a page that links another copy loads from jsDelivr when that copy is missing
const ECHARTS_VERSION = "6.0.0"

"""The copy of ECharts that Pollis gives its Julia sessions as `POLLIS_ECHARTS`, when there is one, else `nothing`."""
function pollis_echarts()
	file = get(ENV, "POLLIS_ECHARTS", "")
	isempty(file) || !isfile(file) ? nothing : file
end

"""The address of `echarts`: a link as it is, a path as a `file://` address with the characters it cannot hold encoded."""
function echarts_url(echarts::AbstractString)
	occursin(r"^(https?|file)://"i, echarts) && return echarts
	unreserved(c) = isascii(c) && (isletter(c) || isdigit(c) || c in "/:-_.~")
	path = replace(abspath(echarts), '\\' => '/')
	encoded = join(unreserved(c) ? string(c) : join("%" * uppercase(string(b; base = 16, pad = 2)) for b in codeunits(string(c))) for c in path)
	startswith(encoded, "/") ? "file://" * encoded : "file:///" * encoded
end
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
	"Treemap", "Sunburst", "Calendar Heatmap", "Box Plot", "Waterfall Chart", "Choropleth Map",
]

"""
The maps that ship with PiTables, for `map`, from Natural Earth's boundaries, matched by name or code: the countries of
the world (`:world`, at 1:110m), of a part of it at 1:50m (`:europe`, with Turkey and the Caucasus; `:asia`, with
Russia; `:africa`; `:oceania`, Australia, New Zealand and the islands of the Pacific; `:north_america`;
`:central_america`, with the Caribbean; `:south_america`), the states of the United States (`:us_states`), and
the first-level divisions of eleven countries, at 1:10m: the regions of the United Kingdom (`:uk`, its 12 statistical
regions, ITL 1 and NUTS 1), the regions of France (`:france`, with the 5 overseas regions beside the mainland) and of
Italy (`:italy`), the states of Germany (`:germany`), Australia (`:australia`), Brazil (`:brazil`) and India
(`:india`, with its union territories), the federal subjects of Russia (`:russia`), the provinces of China (`:china`)
and Canada (`:canada`, with its territories), and the prefectures of Japan (`:japan`). A division is found by its
English name, its name in the country's language, other names it is known by, and its ISO 3166-2 code.
"""
const MAPS = Dict(:world => "world.geojson", :us_states => "us_states.geojson", :europe => "europe.geojson",
	:asia => "asia.geojson", :africa => "africa.geojson", :oceania => "oceania.geojson",
	:north_america => "north_america.geojson", :central_america => "central_america.geojson",
	:south_america => "south_america.geojson", :uk => "uk.geojson", :france => "france.geojson",
	:germany => "germany.geojson", :italy => "italy.geojson", :russia => "russia.geojson", :china => "china.geojson",
	:japan => "japan.geojson", :india => "india.geojson", :canada => "canada.geojson", :australia => "australia.geojson",
	:brazil => "brazil.geojson")

# The height of a degree of latitude against one of longitude on each map, near the cosine of its middle latitude; the
# maps of parts of the world are clipped to their frames, which they then fill. The longitudes of Oceania and Russia run
# past 180 degrees, as their files have them, so that each is in one piece
const MAP_VIEWS = Dict(
	:world => Dict("aspectScale" => 0.75), :us_states => Dict("aspectScale" => 0.79),
	:europe => Dict("aspectScale" => 0.62), :asia => Dict("aspectScale" => 0.82), :africa => Dict("aspectScale" => 1.0),
	:oceania => Dict("aspectScale" => 0.92), :north_america => Dict("aspectScale" => 0.65),
	:central_america => Dict("aspectScale" => 0.94), :south_america => Dict("aspectScale" => 0.94),
	:uk => Dict("aspectScale" => 0.6), :france => Dict("aspectScale" => 0.7), :germany => Dict("aspectScale" => 0.63),
	:italy => Dict("aspectScale" => 0.75), :russia => Dict("aspectScale" => 0.55), :china => Dict("aspectScale" => 0.82),
	:japan => Dict("aspectScale" => 0.82), :india => Dict("aspectScale" => 0.93), :canada => Dict("aspectScale" => 0.55),
	:australia => Dict("aspectScale" => 0.89), :brazil => Dict("aspectScale" => 0.97),
)

# Places far from the rest of their map, moved beside it as maps of their countries show them: Alaska and Hawaii, and
# the overseas regions of France, in a column west of Brittany
const MAP_AREAS = Dict(
	:us_states => Dict("Alaska" => Dict("left" => -131, "top" => 25, "width" => 15), "Hawaii" => Dict("left" => -110, "top" => 28, "width" => 5)),
	:france => Dict("Guadeloupe" => Dict("left" => -11, "top" => 50, "width" => 1.8), "Martinique" => Dict("left" => -10.6, "top" => 48.3, "width" => 1),
		"French Guiana" => Dict("left" => -11.2, "top" => 45, "width" => 2.2), "Réunion" => Dict("left" => -10.8, "top" => 43.3, "width" => 1.3),
		"Mayotte" => Dict("left" => -10.6, "top" => 41.6, "width" => 0.9)),
)

"""
The parts of a column of dates that the page derives as columns of their own, named as `"date (Year)"`: the year
(`2024`), the quarter (`2024-Q1`), the month (`2024-03`), the month of the year (`Mar`) and the weekday (`Mon`).
"""
const DATE_PARTS = ["Year", "Quarter", "Month", "Month of Year", "Weekday"]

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
                col_order = "key_a_to_z", totals = true, menu_limit = 500, missing_label = "missing",
                date_parts = PiTables.DATE_PARTS, map = nothing)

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
- `date_parts`: the parts of each column of `Date` or `DateTime` values that the page adds as columns of its own,
  named as `"date (Year)"`, which `rows`, `cols` and the filters can name: some of `PiTables.DATE_PARTS`, `"Year"`,
  `"Quarter"`, `"Month"`, `"Month of Year"` and `"Weekday"`, or none.

The renderers `"Treemap"` and `"Sunburst"` nest the rows, then the columns, sized by the cells' values, which add up as
counts and sums do; `"Calendar Heatmap"` colours each day of a column of dates put alone in the columns or the rows;
`"Box Plot"` shows the values of the column of the aggregator in each row, one box for each column key;
`"Waterfall Chart"` makes each row key (or column key, when the rows are empty) a step from the running total, rising or
falling by its value, and ends with the total of the steps, which add up as counts and sums do.

- `map`: the boundaries of a `"Choropleth Map"`, which colours each place by its total: `:world`, `:europe`,
  `:asia`, `:africa`, `:oceania`, `:north_america`, `:central_america`, `:south_america`, `:us_states`, or the
  divisions of `:uk`, `:france`, `:germany`, `:italy`, `:russia`, `:china`, `:japan`, `:india`, `:canada`,
  `:australia` or `:brazil` (see
  `PiTables.MAPS`), the path of a GeoJSON file, or a GeoJSON object as a dictionary. The values of the one
  column in the rows (or else in the columns) are matched to any name or code of the places, in capitals or not and
  with underscores for spaces;
  those that match none are listed under the map. The boundaries are written into the page only when `map` is given.

In the page, Julia Code gives the call of `pivot_table` for the layout made there, CSV saves the table shown, PNG and
SVG the chart shown, and Reset Layout goes back to the layout the page was written with; the browser keeps the layout
made in the page for the next time it opens.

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
		missing_label::AbstractString = "missing", date_parts = DATE_PARTS, map = nothing, aggregators::AbstractDict = AGGREGATORS,
		internal::Vector{String} = String[], layout::AbstractDict = Dict{String, Any}())
	isempty(names) && throw(ArgumentError("pivot_table: the table has no columns"))
	allunique(names) || throw(ArgumentError("pivot_table: the column names are not unique"))
	length(data) == length(names) || throw(ArgumentError("pivot_table: there are $(length(names)) names for $(length(data)) columns"))
	visible = filter(!in(internal), names)
	parts = [string(part) for part in date_parts]
	for part in parts
		part in DATE_PARTS || throw(ArgumentError("pivot_table: date_parts names \"$part\"; the parts are $(join(DATE_PARTS, ", "))"))
	end
	# The columns of dates, and the parts of each that the page derives, unless a column of the table has that name
	dates = Dict{String, Vector{String}}()
	for (name, column) in zip(names, data)
		name in visible && isdates(column) || continue
		derived = [part for part in parts if !(date_part_name(name, part) in names)]
		isempty(derived) || (dates[name] = derived)
	end
	columns = vcat(visible, [date_part_name(name, part) for name in visible if haskey(dates, name) for part in dates[name]])
	known(list, what) = begin
		strings = [string(name) for name in list]
		for name in strings
			name in columns || throw(ArgumentError("pivot_table: $what names \"$name\", which is not a column of the table; the columns are $(join(columns, ", "))"))
		end
		strings
	end
	rows_, cols_, vals_, hidden_ = known(rows, "rows"), known(cols, "cols"), known(vals, "vals"), known(hidden, "hidden")
	haskey(aggregators, aggregator) || throw(ArgumentError("pivot_table: there is no aggregator \"$aggregator\" for this table; the aggregators are $(join(sort!(collect(keys(aggregators))), ", "))"))
	needed = aggregators[aggregator]
	length(vals_) == needed || throw(ArgumentError("pivot_table: the aggregator \"$aggregator\" takes $needed column$(needed == 1 ? "" : "s") in vals, and vals has $(length(vals_))"))
	renderer in RENDERERS || throw(ArgumentError("pivot_table: there is no renderer \"$renderer\"; the renderers are $(join(RENDERERS, ", "))"))
	renderer == "Choropleth Map" && map === nothing && throw(ArgumentError("pivot_table: the renderer \"Choropleth Map\" needs the boundaries of its places: give map = :world, :us_states, a GeoJSON file or a GeoJSON object"))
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
		"dates" => dates, "dateParts" => parts,
	)
	if map !== nothing
		boundaries, named = map_json(map)
		options["map"] = boundaries
		options["mapSource"] = named
		haskey(MAP_AREAS, map) && (options["mapAreas"] = MAP_AREAS[map])
		map isa Symbol && (options["mapView"] = MAP_VIEWS[map])
	end
	merge!(options, layout)
	PivotTable(String(title), String(source), names, records, options)
end

# JSON written as it is, as the boundaries of a map read from a file
struct RawJSON
	text::String
end

raw_json(text::AbstractString) = RawJSON(replace(text, '<' => "\\u003c", '>' => "\\u003e", '&' => "\\u0026"))

# The boundaries of a map as JSON for the page, with `<`, `>` and `&` written as escapes, which JSON allows only in
# its strings, so that no `</script>` can end the script that holds them; and how Julia code names them
function map_json(name::Symbol)
	haskey(MAPS, name) || throw(ArgumentError("pivot_table: there is no map :$name; the maps are $(join(sort!([":$key" for key in keys(MAPS)]), ", ")), or give a GeoJSON file or object"))
	(raw_json(read(joinpath(ASSETS, "maps", MAPS[name]), String)), ":$name")
end
function map_json(path::AbstractString)
	isfile(path) || throw(ArgumentError("pivot_table: map names \"$path\", which is not a file"))
	text = strip(read(path, String))
	startswith(text, "{") && occursin("\"features\"", text) || throw(ArgumentError("pivot_table: \"$path\" is not a GeoJSON collection of features"))
	(raw_json(text), String(path))
end
function map_json(geojson::AbstractDict)
	haskey(geojson, "features") || throw(ArgumentError("pivot_table: the map is not a GeoJSON collection of features"))
	(RawJSON(sprint(write_json, geojson)), "geojson")
end
map_json(other) = throw(ArgumentError("pivot_table: map is :world, :us_states, the path of a GeoJSON file or a GeoJSON object, not $(typeof(other))"))

# The name of a part of a column of dates, as the page derives it: "date (Year)"
date_part_name(column::AbstractString, part::AbstractString) = string(column, " (", part, ")")

# The base column of a name that is a part of a column of dates, as "date" of "date (Year)", or nothing
function date_part_base(name::AbstractString)
	for part in DATE_PARTS
		suffix = " (" * part * ")"
		endswith(name, suffix) && return chop(name; tail = ncodeunits(suffix))
	end
	nothing
end

# A column of dates, or of dates and times, with missing values or not: at least one date and nothing else
function isdates(column)
	seen = false
	for value in column
		if value isa Union{Date, DateTime}
			seen = true
		elseif !(value === missing || value === nothing)
			return false
		end
	end
	seen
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
write_json(io::IO, value::Integer) = write_json(io, Int64(value))
write_json(io::IO, value::Real) = write_json(io, Float64(value))
write_json(io::IO, ::Nothing) = print(io, "null")
write_json(io::IO, value::Symbol) = write_json(io, string(value))
write_json(io::IO, value::RawJSON) = print(io, value.text)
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
    html(page::PivotTable; assets = nothing, echarts = nothing)

The HTML of the page. With `assets = nothing`, the scripts and styles are written into the page, which then works
alone, offline; with a path, relative to the page, the page links to them there instead. With `echarts`, a path or an
address of ECharts, the page links that copy in place of the package's own, and loads ECharts $(ECHARTS_VERSION) from
jsDelivr when the copy is not there.
"""
function html(page::PivotTable; assets::Union{Nothing, AbstractString} = nothing,
		echarts::Union{Nothing, AbstractString} = nothing)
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
	print(io, "<label><input type=\"checkbox\" id=\"pitables-totals\"> Totals</label>\n")
	print(io, "<span class=\"pitables-tools\">",
		"<button type=\"button\" id=\"pitables-julia\" title=\"The call of pivot_table that writes a page starting with this layout\">Julia Code</button>",
		"<button type=\"button\" id=\"pitables-csv\" title=\"Save the table shown as a CSV file\">CSV</button>",
		"<button type=\"button\" id=\"pitables-png\" title=\"Save the chart shown as a PNG picture\" hidden>PNG</button>",
		"<button type=\"button\" id=\"pitables-svg\" title=\"Save the chart shown as an SVG drawing\" hidden>SVG</button>",
		"<button type=\"button\" id=\"pitables-reset\" title=\"Go back to the layout the page was written with\">Reset Layout</button>",
		"</span>\n</div>\n")
	print(io, "<div id=\"pitables-code\" class=\"pitables-code\" hidden><textarea readonly spellcheck=\"false\" aria-label=\"Julia code\"></textarea>",
		"<div><button type=\"button\" id=\"pitables-copy\">Copy</button> <button type=\"button\" id=\"pitables-close\">Close</button> ",
		"<span id=\"pitables-copied\"></span></div></div>\n")
	isempty(page.source) || print(io, "<p class=\"pitables-source\">", html_escape(page.source), "</p>\n")
	print(io, "<div id=\"pitables-output\"></div>\n")
	print(io, "<script type=\"application/json\" id=\"pitables-data\">")
	write_json(io, vcat(Any[page.names], page.rows))
	print(io, "</script>\n<script type=\"application/json\" id=\"pitables-options\">")
	write_json(io, page.options)
	print(io, "</script>\n")
	for script in SCRIPTS
		if script == "echarts.min.js" && echarts !== nothing
			print(io, "<script src=\"", html_escape(echarts_url(echarts)), "\"></script>\n")
			print(io, "<script>window.echarts || document.write('<script src=\"https://cdn.jsdelivr.net/npm/echarts@",
				ECHARTS_VERSION, "/dist/echarts.min.js\"><\\/script>')</script>\n")
		elseif assets === nothing
			print(io, "<script>\n", read(joinpath(ASSETS, script), String), "\n</script>\n")
		else
			print(io, "<script src=\"", html_escape(assets * "/" * script), "\"></script>\n")
		end
	end
	print(io, "</body>\n</html>\n")
	String(take!(io))
end

"""
    save_html(page::PivotTable, path; inline = true, echarts)

Writes the page to `path` and returns `path`. With `inline = true`, the page holds its scripts and works alone,
offline, in any browser. With `inline = false`, the scripts and styles are copied to the folder `pitables_assets`
beside it, with their licences, and the page links to them: smaller pages that share one copy.

In Pollis, `echarts` is Pollis' own copy of ECharts, which the page links in place of the package's, and which it
loads from jsDelivr when opened where that copy is not; elsewhere it is `nothing`, the package's copy. Give
`echarts = nothing` for a page that holds every script, to be read offline on another computer.
"""
function save_html(page::PivotTable, path::AbstractString; inline::Bool = true,
		echarts::Union{Nothing, AbstractString} = pollis_echarts())
	folder = dirname(abspath(path))
	mkpath(folder)
	if inline
		write(path, html(page; echarts))
	else
		target = joinpath(folder, "pitables_assets")
		mkpath(joinpath(target, "licenses"))
		for file in vcat(SCRIPTS, STYLES)
			file == "echarts.min.js" && echarts !== nothing && continue
			cp(joinpath(ASSETS, file), joinpath(target, file); force = true)
		end
		for file in readdir(joinpath(ASSETS, "licenses"))
			cp(joinpath(ASSETS, "licenses", file), joinpath(target, "licenses", file); force = true)
		end
		write(path, html(page; assets = "pitables_assets", echarts))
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
