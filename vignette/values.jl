# The values of the PiTables.jl vignette. Run from this folder, in an environment with PiTables, PollisDatasets,
# DuckDB and Tables:  julia values.jl
# It writes three pages to pages/: the Titanic passengers row by row (rows.html), the same through DuckDB (groups.html)
# and a table of 10 million rows that DuckDB makes (trips.html), and prints the sizes and times the vignette gives.
# The cells of rows.html and groups.html are then compared in a browser with cells.js (see its first lines).
using PiTables, PollisDatasets, DuckDB, Tables

folder = mkpath(joinpath(@__DIR__, "pages"))
data_bytes(page) = sizeof(sprint(io -> PiTables.write_json(io, vcat(Any[page.names], page.rows))))
db = DuckDB.DB()

# The Titanic passengers: the rows themselves, and the groups DuckDB makes of them
query = "SELECT pclass, sex, embarked, survived, age, fare FROM '$(datafile("titanic"))'"
rows = Tables.columntable(DuckDB.DBInterface.execute(db, query))
by_rows = pivot_table(rows; rows = ["pclass"], cols = ["sex"], vals = ["survived"], aggregator = "Average",
	renderer = "Heatmap", title = "Survival by Class and Sex",
	source = "Data obtained from http://hbiostat.org/data courtesy of the Vanderbilt University Department of Biostatistics")
by_groups = pivot_table(db, query; dimensions = ["pclass", "sex", "embarked"], measures = ["survived", "age", "fare"],
	rows = ["pclass"], cols = ["sex"], vals = ["survived"], aggregator = "Average", renderer = "Heatmap")
save_html(by_rows, joinpath(folder, "rows.html"))
save_html(by_groups, joinpath(folder, "groups.html"))
println("Titanic: ", length(rows.sex), " rows, ", length(by_groups.rows), " groups; data ", data_bytes(by_rows),
	" and ", data_bytes(by_groups), " bytes; pages ", filesize(joinpath(folder, "rows.html")), " and ",
	filesize(joinpath(folder, "groups.html")), " bytes")

# A table of 10 million trips that DuckDB makes, by day and zone, with a fare that cycles through 1,000 values
DuckDB.DBInterface.execute(db, """CREATE TABLE trips AS SELECT
	['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][1 + i % 7] AS day, 'Zone ' || lpad((i // 7 % 50)::VARCHAR, 2, '0') AS zone,
	(i * 7919 % 1000) / 10.0 AS fare FROM range(10000000) t(i)""")
pivot_table(db, "trips"; rows = ["zone"], cols = ["day"])
seconds = @elapsed trips = pivot_table(db, "trips"; rows = ["zone"], cols = ["day"], vals = ["fare"], aggregator = "Average",
	renderer = "Heatmap", title = "Fares by Zone and Day")
save_html(trips, joinpath(folder, "trips.html"))
println("Trips: ", length(trips.rows), " groups in ", round(seconds; digits = 2), " s; data ", data_bytes(trips),
	" bytes; page ", filesize(joinpath(folder, "trips.html")), " bytes")
println(Sys.cpu_info()[1].model, ", ", Sys.CPU_THREADS, " threads, Julia ", VERSION, ", DuckDB ", pkgversion(DuckDB))
DuckDB.close(db)
