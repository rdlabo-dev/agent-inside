// JNI uses byte arrays because Java's modified UTF-8 is not JSON UTF-8.
object Replay {
    init { System.loadLibrary("turn_jni") }
    private external fun open(steps: Long, catalog: ByteArray): Long
    private external fun configured(limits: ByteArray, catalog: ByteArray): Long
    private external fun canClassify(handle: Long): Boolean
    private external fun autoClassify(handle: Long, single: Boolean, publicOutput: Boolean, steered: Boolean): Boolean
    private external fun policy(): ByteArray
    private external fun usage(handle: Long): ByteArray
    private external fun submit(handle: Long, receipt: ByteArray?, cancel: Boolean): ByteArray?
    private external fun batchLength(total: Int, measured: Int, bytes: Int): Int
    private external fun summarySpace(before: Int, empty: Int): Int
    private external fun summaryTarget(available: Int): Int
    private external fun admit(advanced: Boolean, before: Int, after: Int): Boolean
    private external fun retain(handle: Long, json: ByteArray): ByteArray
    private external fun close(handle: Long)

    @JvmStatic fun main(args: Array<String>) {
        val source = System.`in`.bufferedReader(Charsets.UTF_8)
        val catalog = source.readLine().encodeToByteArray()
        val probe = args.first() == "--interrupt"
        val turn = if (probe) configured(args.last().encodeToByteArray(), catalog) else open(args.single().toLong(), catalog)
        check(turn != 0L)
        try {
            fun send(input: String?, cancel: Boolean = false) {
                val reply = submit(turn, input?.encodeToByteArray(), cancel)
                println(checkNotNull(reply).decodeToString(throwOnInvalidSequence = true))
            }
            if (probe) {
                check(batchLength(6, 1, 100) == -1)
                check(batchLength(6, 6, 600) == 6)
                check(summarySpace(100, 99) == 0 && summaryTarget(summarySpace(500, 99)) == 100)
                check(admit(true, 400, 399) && !admit(true, 400, 400))
                val corrections = """[["Italy","🍷"],["Italy"]]""".encodeToByteArray()
                check(retain(turn, corrections).decodeToString() == """["🍷","Italy"]""")
                val allowed = canClassify(turn)
                check(!autoClassify(turn, true, false, true))
                check(autoClassify(turn, true, true, false) == allowed)
                check(autoClassify(turn, false, false, false) == allowed)
                println(policy().decodeToString(throwOnInvalidSequence = true))
                println(allowed)
                // EOF before a step or while waiting means there is no unrecorded receipt.
                source.readLine()?.let { send(it) }
                val pending = source.readLine()
                send(pending, cancel = true)
                send(pending, cancel = true)
                println(usage(turn).decodeToString(throwOnInvalidSequence = true))
            } else {
                source.forEachLine { send(it) }
            }
        } finally {
            close(turn)
        }
    }
}
