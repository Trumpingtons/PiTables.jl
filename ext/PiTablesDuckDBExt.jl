"""
Pivot tables of DuckDB tables and queries: DuckDB reduces the rows to one row per group of the dimensions, with the
counts, sums, means, sums of squared deviations, minima and maxima of the measures, and the page combines the groups.
"""
module PiTablesDuckDBExt

using DuckDB
using PiTables
using Tables

const DBInterface = DuckDB.DBInterface

"""The aggregators a page of groups can give exactly, and why the others cannot be given."""
const REFUSED = Dict(
	"Median" => "needs the values themselves, which the groups no longer hold",
	"Count Unique Values" => "needs the values themselves, which the groups no longer hold",
	"List Unique Values" => "needs the values themselves, which the groups no longer hold",
	"First" => "depends on the order of the rows, which the groups no longer hold",
	"Last" => "depends on the order of the rows, which the groups no longer hold",
	"80% Upper Bound" => "is not combined from the sums of groups in PiTables",
	"80% Lower Bound" => "is not combined from the sums of groups in PiTables",
)
const AGGREGATORS = Dict(name => inputs for (name, inputs) in PiTables.AGGREGATORS if !haskey(REFUSED, name))

const NUMERIC = r"^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|REAL|DOUBLE|DECIMAL.*)$"i
const QUERY = r"^\s*(\(|SELECT\b|WITH\b|FROM\b|VALUES\b|PIVOT\b|UNPIVOT\b)"i
const STATISTICS = ["count", "sum", "mean", "m2", "min", "max"]

quoted(name::AbstractString) = "\"" * replace(name, "\"" => "\"\"") * "\""

function names_of(list)
	[string(name) for name in list]
end

"""
    pivot_table(db::Union{DuckDB.DB, DuckDB.Connection}, from::AbstractString; dimensions = nothing,
                measures = nothing, max_groups = 100_000, kwargs...)

A pivot table of a table of DuckDB, which DuckDB first reduces to one row per group of the dimensions, so that a
table of millions of rows makes a small page. `from` is a table, a view or a table function, as
`read_parquet('sales.parquet')`, or a query starting with `SELECT`, `WITH`, `FROM` or `VALUES`.

- `dimensions`: the columns the page pivots and filters by. By default, the columns that are not numbers, with those
  named in `rows`, `cols`, `inclusions` and `exclusions`.
- `measures`: the columns of numbers the aggregators take. By default, the other columns of numbers.
- `max_groups`: the most groups the page takes; with more, leave some dimensions out.

For each group and measure, DuckDB gives the count, sum, mean, sum of squared deviations from the mean, minimum and
maximum of the values that are not missing, and the page combines the groups of each cell exactly: Count, Sum,
Integer Sum, Average, Sample Variance, Sample Standard Deviation, Minimum, Maximum, Sum over Sum and the fractions
give what the rows would. Median, Count Unique Values, List Unique Values, First, Last and the 80% bounds need the
rows themselves and are refused. The counts beside the values in the filter menus are counts of groups, not of rows.
The other keywords are those of `pivot_table` of a table.

# Example

```julia
using DuckDB, PiTables
db = DuckDB.DB()
page = pivot_table(db, "SELECT * FROM read_csv('trips.csv')"; rows = ["borough"], cols = ["month"],
                   vals = ["fare"], aggregator = "Average", renderer = "Heatmap")
save_html(page, "trips.html")
```
"""
function PiTables.pivot_table(db::Union{DuckDB.DB, DuckDB.Connection}, from::AbstractString;
		dimensions = nothing, measures = nothing, max_groups::Integer = 100_000,
		rows = String[], cols = String[], vals = String[], aggregator::AbstractString = "Count",
		inclusions = Dict{String, Vector{String}}(), exclusions = Dict{String, Vector{String}}(),
		hidden = String[], title::AbstractString = "Pivot Table", missing_label::AbstractString = "missing", kwargs...)
	max_groups > 0 || throw(ArgumentError("pivot_table: max_groups must be positive"))
	if haskey(REFUSED, aggregator)
		throw(ArgumentError("pivot_table: the aggregator \"$aggregator\" $(REFUSED[aggregator]); for it, read the rows into Julia and give them to pivot_table as a table"))
	end
	if get(kwargs, :renderer, "Table") == "Box Plot"
		throw(ArgumentError("pivot_table: the renderer \"Box Plot\" shows the values of each row, which the groups do not hold; for it, read the rows into Julia and give them to pivot_table as a table"))
	end
	relation = occursin(QUERY, from) ? "($from) AS pitables_source" : from
	described = Tables.columntable(DBInterface.execute(db, "DESCRIBE SELECT * FROM $relation"))
	columns = names_of(described.column_name)
	types = names_of(described.column_type)
	for name in columns
		startswith(name, "pitables:") && throw(ArgumentError("pivot_table: the column \"$name\" starts with \"pitables:\", which the page keeps for its own columns"))
	end
	numeric = Set(name for (name, type) in zip(columns, types) if occursin(NUMERIC, type))
	# A part of a column of dates, as "date (Year)", is chosen through its column, which the page derives it from
	base(name) = name in columns ? name : String(something(PiTables.date_part_base(name), name))
	chosen = unique([base(name) for name in
		names_of(vcat(names_of(rows), names_of(cols), names_of(keys(inclusions)), names_of(keys(exclusions))))])
	dimensions_ = dimensions === nothing ?
		[name for name in columns if !(name in numeric) || name in chosen] : names_of(dimensions)
	measures_ = measures === nothing ?
		[name for name in columns if name in numeric && !(name in dimensions_)] : names_of(measures)
	for name in vcat(dimensions_, measures_)
		name in columns || throw(ArgumentError("pivot_table: \"$name\" is not a column of $from; the columns are $(join(columns, ", "))"))
	end
	for name in measures_
		name in numeric || throw(ArgumentError("pivot_table: the measure \"$name\" is not a column of numbers"))
		name in dimensions_ && throw(ArgumentError("pivot_table: \"$name\" is both a dimension and a measure"))
	end
	isempty(dimensions_) && isempty(measures_) && throw(ArgumentError("pivot_table: there are no dimensions and no measures"))
	for name in chosen
		name in dimensions_ || throw(ArgumentError("pivot_table: \"$name\" is in rows, cols or a filter but is not a dimension; the dimensions are $(join(dimensions_, ", "))"))
	end
	for name in names_of(vals)
		name in measures_ || throw(ArgumentError("pivot_table: vals names \"$name\", which is not a measure; the measures are $(join(measures_, ", "))"))
	end
	selected = [quoted(name) for name in dimensions_]
	push!(selected, "count(*) AS " * quoted("pitables:n"))
	for name in measures_
		column = quoted(name)
		push!(selected,
			"count($column) AS " * quoted("pitables:count:$name"),
			"sum($column)::DOUBLE AS " * quoted("pitables:sum:$name"),
			"avg($column)::DOUBLE AS " * quoted("pitables:mean:$name"),
			"(var_pop($column) * count($column))::DOUBLE AS " * quoted("pitables:m2:$name"),
			"min($column)::DOUBLE AS " * quoted("pitables:min:$name"),
			"max($column)::DOUBLE AS " * quoted("pitables:max:$name"))
	end
	grouping = isempty(dimensions_) ? "" : " GROUP BY ALL"
	query = "SELECT $(join(selected, ", ")) FROM $relation$grouping LIMIT $(max_groups + 1)"
	result = Tables.columntable(DBInterface.execute(db, query))
	groups = length(getproperty(result, Symbol("pitables:n")))
	groups > max_groups && throw(ArgumentError("pivot_table: $from has more than $max_groups groups of $(join(dimensions_, ", ")); leave some dimensions out, or raise max_groups"))
	internal = vcat(["pitables:n"], ["pitables:$statistic:$name" for name in measures_ for statistic in STATISTICS])
	names = vcat(dimensions_, measures_, internal)
	data = AbstractVector[]
	for name in dimensions_
		push!(data, getproperty(result, Symbol(name)))
	end
	for _ in measures_
		push!(data, fill("", groups))
	end
	for name in internal
		push!(data, getproperty(result, Symbol(name)))
	end
	layout = Dict{String, Any}(
		"preaggregated" => true,
		"hiddenFromDragDrop" => measures_,
		"hiddenFromAggregators" => dimensions_,
	)
	PiTables.assemble(names, data; rows, cols, vals, aggregator, inclusions, exclusions, hidden, title, missing_label,
		aggregators = AGGREGATORS, internal, layout, kwargs...)
end

end
