using PiTables
using Dates
using DuckDB
using JSON
using Test

# The JSON of a script of the page, by its id
function script_json(page::AbstractString, id::AbstractString)
	start = findfirst("<script type=\"application/json\" id=\"$id\">", page)
	stop = findnext("</script>", page, last(start))
	JSON.parse(page[last(start) + 1:first(stop) - 1])
end

@testset "PiTables" begin
	table = (
		passenger = ["Allen", "Allison", "Andersson", "Barber"],
		class = [1, 1, 3, 2],
		fare = [211.3375, 151.55, missing, 13.0],
		boarded = [Date(1912, 4, 10), Date(1912, 4, 10), Date(1912, 4, 10), Date(1912, 4, 11)],
		survived = [true, false, false, true],
	)

	@testset "Data and layout in the page" begin
		page = pivot_table(table; rows = [:class], cols = ["survived"], vals = ["fare"], aggregator = "Average",
			renderer = "Bar Chart", title = "Fares", exclusions = Dict("class" => [2]), totals = false)
		text = PiTables.html(page)
		@test script_json(text, "pitables-data") == [
			["passenger", "class", "fare", "boarded", "survived"],
			["Allen", 1, 211.3375, "1912-04-10", "true"],
			["Allison", 1, 151.55, "1912-04-10", "false"],
			["Andersson", 3, "missing", "1912-04-10", "false"],
			["Barber", 2, 13, "1912-04-11", "true"],
		]
		@test script_json(text, "pitables-options") == Dict(
			"rows" => ["class"], "cols" => ["survived"], "vals" => ["fare"], "aggregator" => "Average",
			"renderer" => "Bar Chart", "hidden" => [], "inclusions" => Dict(), "exclusions" => Dict("class" => ["2"]),
			"rowOrder" => "key_a_to_z", "colOrder" => "key_a_to_z", "totals" => false, "menuLimit" => 500,
			"unusedAttrsVertical" => 85, "preaggregated" => false, "hiddenFromDragDrop" => [], "hiddenFromAggregators" => [],
			"dates" => Dict("boarded" => ["Year", "Quarter", "Month", "Month of Year", "Weekday"]),
			"dateParts" => ["Year", "Quarter", "Month", "Month of Year", "Weekday"],
		)
		@test occursin("<title>Fares</title>", text)
		@test sprint(show, MIME("text/plain"), page) == "PivotTable \"Fares\": 4 rows of 5 columns; Average, Bar Chart"
	end

	@testset "Text that could end a script stays in the data" begin
		hostile = (note = ["</script><script>alert(1)</script>", "a & b", "<!-- c -->"], n = [1, 2, 3])
		text = PiTables.html(pivot_table(hostile))
		# The two JSON scripts and the five scripts of the page, each ended once
		@test count("</script>", text) == 7
		@test script_json(text, "pitables-data")[2:end] == [["</script><script>alert(1)</script>", 1], ["a & b", 2], ["<!-- c -->", 3]]
	end

	@testset "Numbers that are not finite and other values" begin
		odd = (x = [NaN, Inf, 1 // 4, 2.5f0], y = [nothing, :a, 'b', big(10)^20])
		data = script_json(PiTables.html(pivot_table(odd; missing_label = "NA")), "pitables-data")
		@test data == [["x", "y"], ["NaN", "NA"], ["Inf", "a"], [0.25, "b"], [2.5, "100000000000000000000"]]
	end

	@testset "Layouts that cannot work are refused" begin
		@test_throws ArgumentError pivot_table(table; rows = ["deck"])
		@test_throws ArgumentError pivot_table(table; aggregator = "Mode")
		@test_throws ArgumentError pivot_table(table; aggregator = "Sum")
		@test_throws ArgumentError pivot_table(table; aggregator = "Sum over Sum", vals = ["fare"])
		@test_throws ArgumentError pivot_table(table; renderer = "Radar Chart")
		@test_throws ArgumentError pivot_table(table; row_order = "random")
		@test_throws ArgumentError pivot_table(table; inclusions = Dict("deck" => ["A"]))
		@test_throws ArgumentError pivot_table([1, 2, 3])
	end

	@testset "Pages that hold their scripts, and pages that link to them" begin
		folder = mktempdir()
		page = pivot_table(table; rows = ["class"])
		alone = withenv(() -> save_html(page, joinpath(folder, "alone.html")), "POLLIS_ECHARTS" => nothing)
		text = read(alone, String)
		@test !occursin("<script src=", text)
		@test occursin(read(joinpath(PiTables.ASSETS, "pitables.js"), String), text)
		linked = save_html(page, joinpath(folder, "linked.html"); inline = false, echarts = nothing)
		text = read(linked, String)
		@test count("<script src=\"pitables_assets/", text) == 5
		@test sort(readdir(joinpath(folder, "pitables_assets"))) ==
			["echarts.min.js", "jquery-ui.min.js", "jquery.min.js", "licenses", "pitables.css", "pitables.js", "pivot.min.css", "pivot.min.js"]
		@test length(readdir(joinpath(folder, "pitables_assets", "licenses"))) == 6
	end

	@testset "Pollis' copy of ECharts in place of the package's" begin
		folder = mktempdir()
		page = pivot_table(table; rows = ["class"])
		own = joinpath(folder, "my charts", "echarts.min.js")
		mkpath(dirname(own))
		write(own, "")
		text = withenv(() -> read(save_html(page, joinpath(folder, "pollis.html")), String), "POLLIS_ECHARTS" => own)
		@test occursin("<script src=\"file://" * replace(abspath(own), " " => "%20") * "\"></script>", text)
		@test occursin("https://cdn.jsdelivr.net/npm/echarts@$(PiTables.ECHARTS_VERSION)/dist/echarts.min.js", text)
		@test !occursin(read(joinpath(PiTables.ASSETS, "echarts.min.js"), String), text)
		@test occursin(read(joinpath(PiTables.ASSETS, "pitables.js"), String), text)
		# A copy that is not there, and a page asked to hold every script
		@test withenv(() -> PiTables.pollis_echarts(), "POLLIS_ECHARTS" => joinpath(folder, "none.js")) === nothing
		text = withenv(() -> read(save_html(page, joinpath(folder, "alone.html"); echarts = nothing), String), "POLLIS_ECHARTS" => own)
		@test !occursin("<script src=", text)
		# An address as it is, and linked pages that copy no ECharts of their own
		@test occursin("<script src=\"https://example.org/echarts.js\">", PiTables.html(page; echarts = "https://example.org/echarts.js"))
		linked = withenv(() -> read(save_html(page, joinpath(folder, "linked", "page.html"); inline = false), String), "POLLIS_ECHARTS" => own)
		@test count("<script src=\"pitables_assets/", linked) == 4
		@test !isfile(joinpath(folder, "linked", "pitables_assets", "echarts.min.js"))
		# In a notebook, the page holds its own copy, which a frame of the notebook can load
		@test occursin("echarts", withenv(() -> sprint(show, MIME("text/html"), page), "POLLIS_ECHARTS" => own))
		@test !occursin("file://", withenv(() -> sprint(show, MIME("text/html"), page), "POLLIS_ECHARTS" => own))
	end

	@testset "Parts of dates, the new renderers and the page's buttons" begin
		# The parts of a column of dates are columns the layout and the filters can name
		page = pivot_table(table; rows = ["boarded (Weekday)"], cols = ["boarded (Month)"], renderer = "Calendar Heatmap",
			exclusions = Dict("boarded (Year)" => ["1911"]))
		options = script_json(PiTables.html(page), "pitables-options")
		@test (options["rows"], options["cols"], options["exclusions"]) == (["boarded (Weekday)"], ["boarded (Month)"], Dict("boarded (Year)" => ["1911"]))
		# Only the parts asked for, none at all, and none that a column of the table already names
		@test PiTables.html(pivot_table(table; date_parts = ["Year"])) |> (t -> script_json(t, "pitables-options")["dates"]) == Dict("boarded" => ["Year"])
		@test PiTables.html(pivot_table(table; date_parts = String[])) |> (t -> script_json(t, "pitables-options")["dates"]) == Dict()
		clash = merge(table, (; Symbol("boarded (Year)") => [1, 2, 3, 4]))
		@test script_json(PiTables.html(pivot_table(clash)), "pitables-options")["dates"]["boarded"] == ["Quarter", "Month", "Month of Year", "Weekday"]
		# Dates and times, and dates with missing values, have parts too; text that looks like a date has none
		mixed = (stamp = [DateTime(2024, 1, 2, 10, 30), missing], day = Date[Date(2024, 5, 6), Date(2024, 5, 7)], text = ["2024-01-02", "2024-01-03"])
		@test sort(collect(keys(script_json(PiTables.html(pivot_table(mixed)), "pitables-options")["dates"]))) == ["day", "stamp"]
		@test_throws ArgumentError pivot_table(table; date_parts = ["Hour"])
		@test_throws ArgumentError pivot_table(table; rows = ["fare (Year)"])
		@test PiTables.date_part_base("boarded (Month of Year)") == "boarded"
		@test PiTables.date_part_base("boarded") === nothing
		# The new renderers, and the buttons of the page
		for renderer in ["Treemap", "Sunburst", "Calendar Heatmap", "Box Plot", "Waterfall Chart"]
			@test script_json(PiTables.html(pivot_table(table; renderer)), "pitables-options")["renderer"] == renderer
		end
		text = PiTables.html(pivot_table(table))
		@test all(id -> occursin("id=\"pitables-$id\"", text), ["julia", "csv", "png", "svg", "reset", "code", "copy", "close"])
	end

	@testset "Choropleth maps" begin
		states = (state = ["CALIFORNIA", "Texas", "NY", "Atlantis"], sales = [3, 2, 1, 4])
		page = pivot_table(states; rows = ["state"], vals = ["sales"], aggregator = "Sum", renderer = "Choropleth Map", map = :us_states,
			source = "Sales by state")
		options = script_json(PiTables.html(page), "pitables-options")
		@test page.source == "Sales by state" 
		@test (length(options["map"]["features"]), options["mapSource"], sort(collect(keys(options["mapAreas"])))) == (51, ":us_states", ["Alaska", "Hawaii"])
		@test Set(feature["properties"]["postal"] for feature in options["map"]["features"]) ⊇ Set(["CA", "TX", "NY", "DC", "AK", "HI"])
		world = script_json(PiTables.html(pivot_table(states; map = :world)), "pitables-options")
		@test (length(world["map"]["features"]), haskey(world, "mapAreas")) == (177, false)
		@test any(feature -> feature["properties"]["iso_a3"] == "FRA", world["map"]["features"])
		# Every map that ships, with its view; the regions at 1:50m keep the small states
		counts = Dict(:world => 177, :us_states => 51, :europe => 56, :asia => 55, :africa => 57, :oceania => 25,
			:north_america => 38, :central_america => 33, :south_america => 14, :uk => 12, :france => 18, :germany => 16,
			:italy => 20, :russia => 85, :china => 32, :japan => 47, :india => 36, :canada => 13, :australia => 9, :brazil => 27)
		@test Set(keys(PiTables.MAPS)) == Set(keys(counts))
		for (name, count) in counts
			options = script_json(PiTables.html(pivot_table(states; map = name)), "pitables-options")
			@test (length(options["map"]["features"]), options["mapSource"], haskey(options, "mapView")) == (count, ":$name", true)
		end
		europe = script_json(PiTables.html(pivot_table(states; map = :europe)), "pitables-options")
		@test Set(["Malta", "Monaco", "Andorra", "Liechtenstein", "San Marino", "Vatican", "Luxembourg"]) ⊆
			Set(feature["properties"]["name"] for feature in europe["map"]["features"])
		# The divisions of countries: the overseas regions of France beside the mainland, every place with its ISO code
		# but those of the United Kingdom's regions of England, which have their ITL 1 and NUTS 1 codes
		france = script_json(PiTables.html(pivot_table(states; map = :france)), "pitables-options")
		@test sort(collect(keys(france["mapAreas"]))) == ["French Guiana", "Guadeloupe", "Martinique", "Mayotte", "Réunion"]
		@test Set(feature["properties"]["name"] for feature in france["map"]["features"]) ⊇ keys(france["mapAreas"])
		for name in (:france, :germany, :italy, :russia, :china, :japan, :india, :canada, :australia, :brazil)
			features = script_json(PiTables.html(pivot_table(states; map = name)), "pitables-options")["map"]["features"]
			@test all(feature -> haskey(feature["properties"], "iso_3166_2"), features) || name in (:china, :australia)
		end
		uk = script_json(PiTables.html(pivot_table(states; map = :uk)), "pitables-options")["map"]["features"]
		@test sort([feature["properties"]["nuts1"] for feature in uk]) == ["UK" * letter for letter in "CDEFGHIJKLMN"]
		russia = Dict(feature["properties"]["iso_3166_2"] => feature["properties"]["name"] for feature in
			script_json(PiTables.html(pivot_table(states; map = :russia)), "pitables-options")["map"]["features"])
		@test (russia["RU-MOW"], russia["RU-MOS"], russia["RU-ALT"]) == ("Moscow", "Moscow Oblast", "Altai Krai")
		# A file, whose text that could end the script is written as escapes, and a GeoJSON object
		file = tempname() * ".geojson"
		write(file, """{"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": "A</script>B & C"}, "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}}]}""")
		text = PiTables.html(pivot_table(states; map = file))
		@test !occursin("</script>B", text)
		@test script_json(text, "pitables-options")["map"]["features"][1]["properties"]["name"] == "A</script>B & C"
		@test script_json(text, "pitables-options")["mapSource"] == file
		square = Dict("type" => "FeatureCollection", "features" => [Dict("type" => "Feature", "properties" => Dict("code" => "Q1"),
			"geometry" => Dict("type" => "Polygon", "coordinates" => [[[0, 0], [1, 0], [1, 1], [0, 0]]]))])
		@test script_json(PiTables.html(pivot_table(states; map = square)), "pitables-options")["map"]["features"][1]["properties"] == Dict("code" => "Q1")
		# No boundaries in a page without a map, and no map without boundaries
		@test !haskey(script_json(PiTables.html(pivot_table(states)), "pitables-options"), "map")
		@test_throws ArgumentError pivot_table(states; renderer = "Choropleth Map")
		@test_throws ArgumentError pivot_table(states; map = :mars)
		@test_throws ArgumentError pivot_table(states; map = tempname())
		@test_throws ArgumentError pivot_table(states; map = Dict("type" => "Point"))
	end

	@testset "Tables of DuckDB, reduced to groups" begin
		db = DuckDB.DB()
		DuckDB.DBInterface.execute(db, "CREATE TABLE shop (region VARCHAR, year INTEGER, sales DOUBLE, units INTEGER)")
		DuckDB.DBInterface.execute(db, """INSERT INTO shop VALUES ('North', 2020, 10, 1), ('North', 2020, 14, 3),
			('North', 2021, 6, NULL), ('South', 2020, 1, 2), ('South', 2020, NULL, 5)""")
		page = pivot_table(db, "shop"; rows = ["region"], cols = ["year"], vals = ["units"], aggregator = "Sample Variance")
		text = PiTables.html(page)
		data = script_json(text, "pitables-data")
		# Each group by hand: its rows, then for sales and for units the count, sum, mean, sum of squared deviations
		# from the mean, minimum and maximum of the values that are not missing
		@test data[1] == ["region", "year", "sales", "units", "pitables:n",
			"pitables:count:sales", "pitables:sum:sales", "pitables:mean:sales", "pitables:m2:sales", "pitables:min:sales", "pitables:max:sales",
			"pitables:count:units", "pitables:sum:units", "pitables:mean:units", "pitables:m2:units", "pitables:min:units", "pitables:max:units"]
		@test sort(data[2:end]; by = row -> (row[1], row[2])) == [
			["North", 2020, "", "", 2, 2, 24, 12, 8, 10, 14, 2, 4, 2, 2, 1, 3],
			["North", 2021, "", "", 1, 1, 6, 6, 0, 6, 6, 0, "missing", "missing", "missing", "missing", "missing"],
			["South", 2020, "", "", 2, 1, 1, 1, 0, 1, 1, 2, 7, 3.5, 4.5, 2, 5],
		]
		options = script_json(text, "pitables-options")
		@test (options["preaggregated"], options["hiddenFromDragDrop"], options["hiddenFromAggregators"], options["hidden"][1:2]) ==
			(true, ["sales", "units"], ["region", "year"], ["pitables:n", "pitables:count:sales"])
		# A query in place of a table, its dimensions and measures named
		query = pivot_table(db, "SELECT * FROM shop WHERE year = 2020"; dimensions = ["region"], measures = ["sales"])
		@test sort(script_json(PiTables.html(query), "pitables-data")[2:end]) ==
			[["North", "", 2, 2, 24, 12, 8, 10, 14], ["South", "", 2, 1, 1, 1, 0, 1, 1]]
		@test_throws ArgumentError pivot_table(db, "shop"; rows = ["region"], vals = ["sales"], aggregator = "Median")
		@test_throws ArgumentError pivot_table(db, "shop"; rows = ["region"], vals = ["region"], aggregator = "Sum")
		@test_throws ArgumentError pivot_table(db, "shop"; rows = ["region"], cols = ["year"], max_groups = 2)
		@test_throws ArgumentError pivot_table(db, "shop"; dimensions = ["region"], measures = ["region"])
		@test_throws ArgumentError pivot_table(db, "shop"; rows = ["region"], renderer = "Box Plot")
		# A part of a column of dates is chosen through its column, which becomes a dimension; the page derives the part
		DuckDB.DBInterface.execute(db, "CREATE TABLE days (day DATE, sales DOUBLE)")
		DuckDB.DBInterface.execute(db, "INSERT INTO days VALUES ('2024-01-31', 1), ('2024-02-01', 2), ('2024-02-01', 4)")
		dated = pivot_table(db, "days"; rows = ["day (Month)"], vals = ["sales"], aggregator = "Sum")
		options = script_json(PiTables.html(dated), "pitables-options")
		@test (options["rows"], options["dates"], options["hiddenFromAggregators"]) ==
			(["day (Month)"], Dict("day" => ["Year", "Quarter", "Month", "Month of Year", "Weekday"]), ["day"])
		@test sort(script_json(PiTables.html(dated), "pitables-data")[2:end]; by = first) ==
			[["2024-01-31", "", 1, 1, 1, 1, 0, 1, 1], ["2024-02-01", "", 2, 2, 6, 3, 2, 2, 4]]
		DuckDB.close(db)
	end
end
