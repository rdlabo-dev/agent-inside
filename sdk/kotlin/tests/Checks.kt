package dev.agentinside

import com.google.gson.JsonParser
import java.io.File

private fun revokedDuringAnswer() {
    var allowed = true
    val stock =
        Read("stock", enabled = { allowed }) { sku ->
            check(sku == "赤🍷")
            12
        }
    val model =
        object : Model {
            override fun generate(prompt: Prompt): Proposal {
                val row = prompt.evidence.singleOrNull() ?: return Lookup("stock", "赤🍷")
                allowed = false
                return Answer(row.count.toString())
            }

            override fun review(
                prompt: Prompt,
                proposal: Proposal,
            ): Verdict = Verdict.Accept
        }
    val result = runCatching { Agent(model, listOf(stock)).run("Stock?") }
    check(!allowed && result.exceptionOrNull() is SecurityException)
}

private fun approval() {
    val fixture = JsonParser.parseString(File("../test/fixtures/tool-contract/approval.v1.json").readText()).asJsonObject
    val tool = fixture["tool"]
    val catalog = """[{"name":$tool,"kind":"action","contractVersion":"1","parameters":${fixture["parameters"]}}]"""
    val call = """{"name":$tool,"args":${fixture["input"]}}"""
    val preview = fixture["initialPreview"].asJsonObject
    val pending =
        """
        {"operation":"op","question":"book","state":"pending","contractVersion":"1","call":$call,"previewResult":$preview}
        """.trimIndent()
    val start = """{"value":null,"operation":"op","journal":{"question":"book","saved":$pending}}"""

    // Only a successful claim may cause a write, even when a response also has the expected field.
    fun Turn.exchange(
        receipt: String,
        expectExecution: Boolean = false,
    ) = JsonParser.parseString(step(receipt)).asJsonObject.also {
        check(it.has("execute") == expectExecution) { "Unexpected dispatch in $it" }
    }

    fun Turn.reply(value: String) = exchange("""{"value":$value}""")

    Turn.open(catalog).use { turn ->
        check(turn.exchange(Wire.START).has("generate"))
        check(!turn.reply("""{"calls":[{"name":$tool,"args":{}}]}""").has("review"))
    }
    val writes = mutableListOf<Int>()
    for (case in fixture.getAsJsonArray("cases").map { it.asJsonObject }) {
        if (case.has("versionAtWrite")) continue // Conditional updates belong to the host.
        Turn.open(0, catalog).use { turn ->
            check(turn.exchange(start)["preview"] == JsonParser.parseString(call))
            val request = turn.reply(case["resumedPreview"].toString())
            if (case["expected"].asJsonObject["requiresNewApproval"].asBoolean) {
                check(request["stop"].asString == "confirmation_required")
            } else {
                check(request["pending"] == JsonParser.parseString(pending))
                val facts = """"authorized":true,"valid":true,"revision":${preview["revision"]}"""
                val claim = turn.reply("""{"approved":$pending,$facts}""")["claim"]
                val write = turn.exchange("""{"value":{"claimed":$claim,$facts}}""", expectExecution = true)
                check(write["expectedVersion"] == preview["revision"])
                val action = write["execute"].asJsonArray.single().asJsonObject
                check(action == JsonParser.parseString(call))
                writes += action.getAsJsonObject("args")["guests"].asInt
            }
        }
    }
    check(writes == listOf(fixture.getAsJsonObject("input")["guests"].asInt))
}

fun main() {
    val conflicting = """{"complete":"partial","stop":"max_steps"}"""
    check(runCatching { Wire.request(conflicting) }.exceptionOrNull() is IllegalStateException)

    val mixed = """{"complete":"partial","claim":{}}"""
    check(runCatching { Wire.request(mixed) }.exceptionOrNull() is IllegalStateException)
    val turn = Turn.open(1, "[]")
    turn.close()
    turn.close()
    check(runCatching { turn.step(Wire.START) }.exceptionOrNull() is IllegalStateException)
    check(runCatching { Turn.open(-1, "[]").close() }.exceptionOrNull() is IllegalArgumentException)
    check(runCatching { Turn.open(UInt.MAX_VALUE.toLong() + 1, "[]").close() }.exceptionOrNull() is IllegalArgumentException)
    check(runCatching { Turn.open(1, "invalid").close() }.exceptionOrNull() is IllegalArgumentException)
    revokedDuringAnswer()
    approval()
    scenarios()
    corrections()
    println("Kotlin approval, revocation and ownership passed")
}
