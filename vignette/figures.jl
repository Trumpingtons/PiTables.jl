# The figures of the PiTables.jl vignette's section on maps, rings and steps. Run from this folder, in an environment
# with PiTables, PollisDatasets and Tables:  julia figures.jl
# It writes four pages to pages/ (states.html, canada.html, sunburst.html, waterfall.html); each figure is the chart of
# its page as a browser shows it, the page at 1000 by 700 pixels, for example with agent-browser:
#   agent-browser set viewport 1000 700; agent-browser open file://$PWD/pages/states.html
#   agent-browser screenshot ".pitables-chart" ./states.png
using PiTables, PollisDatasets, Tables, Dates

folder = mkpath(joinpath(@__DIR__, "pages"))

# Unemployment in the 48 contiguous states in April 2020, the states found by their postal codes
states = Tables.columntable(dataset("us_states_monthly"))
april = pivot_table(states; rows = ["stusps"], vals = ["unemployment"], aggregator = "Average",
	renderer = "Choropleth Map", map = :us_states, inclusions = Dict("month" => ["2020-04-01"]),
	title = "Unemployment by State, April 2020", source = "US Bureau of Labor Statistics, Local Area Unemployment Statistics")
save_html(april, joinpath(folder, "states.html"))

# The average age of the members of the House of Commons of Canada in 2012, by province; the dataset groups the
# members for the three territories as Territories, which is no place of the map
members = dataset("canadian_parliament_2012")
ages = pivot_table(members; rows = ["Province"], vals = ["Age"], aggregator = "Average", renderer = "Choropleth Map",
	map = :canada, exclusions = Dict("Province" => ["Territories"]), title = "Members of Parliament, 2012",
	source = "Kruchten, PivotTable.js, example dataset Canadian Parliament 2012")
save_html(ages, joinpath(folder, "canada.html"))

# The Titanic's passengers by class, sex and fate, as rings
titanic = Tables.columntable(dataset("titanic"))
passengers = (class = ["Class " * string(c) for c in titanic.pclass], sex = titanic.sex,
	fate = [s == 1 ? "Survived" : "Died" for s in titanic.survived])
rings = pivot_table(passengers; rows = ["class", "sex"], cols = ["fate"], renderer = "Sunburst",
	title = "Titanic Passengers", source = "Data obtained from http://hbiostat.org/data courtesy of the Vanderbilt University Department of Biostatistics")
save_html(rings, joinpath(folder, "sunburst.html"))

# The change in the payroll employment of the 48 states from each month of 2020 to the next, in thousands
year = sort!(filter(m -> Dates.year(m) == 2020, unique(states.month)))
employed(m) = sum(states.payroll[i] for i in eachindex(states.month) if states.month[i] == m)
changes = (month = [Dates.format(year[i], "yyyy-mm") for i in 2:length(year)],
	change = [round(Int, employed(year[i]) - employed(year[i - 1])) for i in 2:length(year)])
steps = pivot_table(changes; rows = ["month"], vals = ["change"], aggregator = "Integer Sum", renderer = "Waterfall Chart",
	title = "Payroll Employment, 2020", source = "US Bureau of Labor Statistics, Current Employment Statistics")
save_html(steps, joinpath(folder, "waterfall.html"))
println("The change from January to December 2020: ", round(sum(changes.change); digits = 1), " thousand; April: ",
	round(changes.change[3]; digits = 1), " thousand")
