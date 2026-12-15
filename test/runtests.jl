using PiTables
using Dates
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
			"unusedAttrsVertical" => 85,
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
		@test_throws ArgumentError pivot_table(table; renderer = "Treemap")
		@test_throws ArgumentError pivot_table(table; row_order = "random")
		@test_throws ArgumentError pivot_table(table; inclusions = Dict("deck" => ["A"]))
		@test_throws ArgumentError pivot_table([1, 2, 3])
	end

	@testset "Pages that hold their scripts, and pages that link to them" begin
		folder = mktempdir()
		page = pivot_table(table; rows = ["class"])
		alone = save_html(page, joinpath(folder, "alone.html"))
		text = read(alone, String)
		@test !occursin("<script src=", text)
		@test occursin(read(joinpath(PiTables.ASSETS, "pitables.js"), String), text)
		linked = save_html(page, joinpath(folder, "linked.html"); inline = false)
		text = read(linked, String)
		@test count("<script src=\"pitables_assets/", text) == 5
		@test sort(readdir(joinpath(folder, "pitables_assets"))) ==
			["echarts.min.js", "jquery-ui.min.js", "jquery.min.js", "licenses", "pitables.css", "pitables.js", "pivot.min.css", "pivot.min.js"]
		@test length(readdir(joinpath(folder, "pitables_assets", "licenses"))) == 5
	end
end
